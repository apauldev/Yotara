#!/usr/bin/env node

/**
 * Custom release script for Yotara.
 *
 * Replaces raw `commit-and-tag-version` because the default tool enables a
 * `preMajor` downgrade when version < 1.0.0, converting every `feat:` into a
 * patch bump instead of minor.
 *
 * This script:
 *   1. Reads ALL commits since the last tag (traversing merged branches).
 *   2. Analyses them for conventional-commit types.
 *   3. Determines the correct semver bump — WITHOUT the preMajor downgrade.
 *   4. Delegates to `commit-and-tag-version --release-as <type>` for the
 *      actual changelog generation, commit, and tagging.
 *
 * Usage:
 *   node scripts/release.mjs            # real release
 *   node scripts/release.mjs --dry-run  # preview only
 */

import { execSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';

// ---------------------------------------------------------------------------
// CLI flags
// ---------------------------------------------------------------------------

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run') || args.includes('-n');

if (dryRun) {
  console.log('═══════════════════════════════════════════');
  console.log('  DRY RUN — no files will be changed');
  console.log('═══════════════════════════════════════════\n');
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function run(cmd, opts = {}) {
  const result = execSync(cmd, { encoding: 'utf-8', ...opts });
  return result == null ? '' : result.trim();
}

/** Version in package.json before any bump. */
const currentVersion = JSON.parse(readFileSync('./package.json', 'utf-8')).version;

/** Emit machine-readable state to GitHub Actions (no-op outside CI / dry runs). */
function emitOutput(name, value) {
  if (!dryRun && process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
  }
}

/**
 * True only when this version's tag points exactly at HEAD — i.e. a release
 * commit was cut but a later publish step may have failed. A tag that is
 * merely an ancestor of HEAD (e.g. after a chore(deploy) pin) means the
 * release already finished and must not be republished.
 */
function headIsTaggedRelease() {
  const tag = `v${currentVersion}`;
  try {
    const taggedSha = run(`git rev-list -n 1 "${tag}" 2>/dev/null`);
    const headSha = run('git rev-parse HEAD 2>/dev/null');
    return !!taggedSha && taggedSha === headSha;
  } catch {
    return false;
  }
}

// Fresh runners need tags before deciding whether to bump or retry.
if (!dryRun) {
  try {
    run('git fetch --tags --force 2>/dev/null');
  } catch {
    /* no remote */
  }
}

/** Extract the subject (first line) from a raw commit message. */
function subject(raw) {
  return raw.split('\n')[0] ?? '';
}

// ---------------------------------------------------------------------------
// 1. Find the latest version tag
// ---------------------------------------------------------------------------

let latestTag;
try {
  latestTag = run('git describe --tags --abbrev=0 --match "v*" 2>/dev/null');
} catch {
  latestTag = null;
}

if (!latestTag) {
  console.log('ℹ️  No previous version tag found — this looks like a first release.');
}

// ---------------------------------------------------------------------------
// 2. Get all commit messages since that tag
// ---------------------------------------------------------------------------

// Format: full body (%B) followed by a unique delimiter + hash.
// Using git log's default traversal (both parents in merges) so commits
// from merged feature branches are included.
const delimiter = '---␞YOTARA␞---';
const range = latestTag ? `${latestTag}..HEAD` : 'HEAD';

const rawLog = run(`git log "${range}" --format="${delimiter}%n%B" --no-merges`, {
  maxBuffer: 10 * 1024 * 1024,
});

// Split on delimiter, drop empty entries at the start
const rawCommitsAll = rawLog
  .split(delimiter)
  .map((s) => s.trim())
  .filter(Boolean);

if (rawCommitsAll.length === 0) {
  console.log('ℹ️  No new commits since last release — nothing to bump.');
  emitOutput('released', 'false');
  emitOutput('retry', headIsTaggedRelease() ? 'true' : 'false');
  process.exit(0);
}

// Filter out deploy/release pins that must not trigger a version bump.
// These commits are intentionally pushed to main after a release to pin
// docker-compose.hub.yml. Every real PR (fix/feat/etc.) still bumps.
const IGNORED_PREFIXES = ['chore(release)', 'chore(deploy)'];
const ignoredRe = new RegExp(
  `^(${IGNORED_PREFIXES.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\s*:`,
  'i',
);
const rawCommits = rawCommitsAll.filter((msg) => !ignoredRe.test(subject(msg)));

if (rawCommits.length === 0) {
  console.log('ℹ️  Only chore(release)/chore(deploy) commits since last tag — nothing to bump.');
  emitOutput('released', 'false');
  emitOutput('retry', headIsTaggedRelease() ? 'true' : 'false');
  process.exit(0);
}

// ---------------------------------------------------------------------------
// 3. Classify each commit
//
// commitlint now enforces standard conventional-commit types on new commits,
// but older commits (pre-commitlint) used non-standard prefixes like:
//   Fixed:, Fix:, misc:, bug:, refactor:
// They all safely fall through to the default "patch" bump below.
// ---------------------------------------------------------------------------

let hasBreaking = false;
let hasFeat = false;
let hasFix = false;

for (const msg of rawCommits) {
  const subj = subject(msg);
  const body = msg; // full message including subject

  // --- BREAKING CHANGE detection ---
  // (a) "BREAKING CHANGE:" or "BREAKING:" in the body
  // (b) "feat!:" or "feat(scope)!:" — the ! before the colon
  const isBreaking =
    /^BREAKING\s+CHANGE[:\s]/im.test(body) ||
    /^BREAKING[:\s]/im.test(body) ||
    /^[a-zA-Z]+(\([^)]*\))?!:/i.test(subj);

  if (isBreaking) {
    hasBreaking = true;
  }

  // --- type detection ---
  // Match conventional-commit type prefixes: feat, fix, etc.
  const match = subj.match(/^([a-zA-Z]+)(\([^)]*\))?!?:/);
  const type = match ? match[1].toLowerCase() : null;

  if (type === 'feat' || type === 'feature') {
    hasFeat = true;
  } else if (type === 'fix') {
    hasFix = true;
  }
}

// ---------------------------------------------------------------------------
// 4. Determine the correct bump type
// ---------------------------------------------------------------------------
//
// The official `conventional-changelog-conventionalcommits` preset enables a
// `preMajor` flag when version < 1.0.0, which downgrades every bump:
//   major → minor,  minor → patch.
//
// Since we want standard semver behaviour (feat = minor, breaking = major)
// even during pre-1.0 development, we detect the bump WITHOUT that downgrade.

let bumpType;
if (hasBreaking) {
  bumpType = 'major';
} else if (hasFeat) {
  bumpType = 'minor';
} else {
  // Default: patch. This covers fix, docs, refactor, chore, etc.
  bumpType = 'patch';
}

// ---------------------------------------------------------------------------
// 5. Pre-flight summary
// ---------------------------------------------------------------------------

console.log('');
console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
console.log('  Yotara Release');
console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
console.log(`  Current version   ${currentVersion}`);
console.log(`  Latest tag        ${latestTag || '(none)'}`);
console.log(`  Commits analysed  ${rawCommits.length} (total ${rawCommitsAll.length})`);
if (rawCommitsAll.length !== rawCommits.length) {
  console.log(
    `  Ignored pins      ${rawCommitsAll.length - rawCommits.length} (chore deploy/release)`,
  );
}
console.log(`  Breaking changes  ${hasBreaking ? '⚠️  YES' : 'no'}`);
console.log(`  Features          ${hasFeat ? '✨ YES' : 'no'}`);
console.log(`  Fixes             ${hasFix ? '🔧 YES' : 'no'}`);
console.log(`  ───────────────────────────────────`);
console.log(`  → Bump type:      ${bumpType}`);
console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

// ---------------------------------------------------------------------------
// 6. Idempotency: clean up existing tag for the target version
// ---------------------------------------------------------------------------
//
// If the release was partially run (e.g. CI retry or post-release step
// failed), the tag for the target version may already exist. We need to
// handle two scenarios:
//
//   A) Tag exists only locally (push step never ran) — delete & retag.
//   B) Tag exists on the remote too (push succeeded, later step failed) —
//      skip this version entirely since it was already released.

if (!dryRun) {
  const [major, minor, patch] = currentVersion.split('.').map(Number);
  const targetVersion =
    bumpType === 'major'
      ? `${major + 1}.0.0`
      : bumpType === 'minor'
        ? `${major}.${minor + 1}.0`
        : `${major}.${minor}.${patch + 1}`;

  const targetTag = `v${targetVersion}`;

  // Check remote first (scenario B).
  let remoteExists = false;
  try {
    remoteExists = !!run(`git ls-remote --tags origin "${targetTag}"`);
  } catch {
    /* no remote configured */
  }

  if (remoteExists) {
    console.log(`  Tag ${targetTag} already exists on remote — release was already completed.`);
    console.log(`  Nothing to do.`);
    emitOutput('released', 'false');
    emitOutput('retry', 'false');
    process.exit(0);
  }

  // Delete local tag if present (scenario A).
  try {
    const localExists = run(`git tag -l "${targetTag}"`);
    if (localExists) {
      run(`git tag -d "${targetTag}" 2>/dev/null`);
    }
  } catch {
    // tag -l returned empty
  }
}

// ---------------------------------------------------------------------------
// 7. Delegate to commit-and-tag-version
// ---------------------------------------------------------------------------

const dryRunFlag = dryRun ? ' --dry-run' : '';
const cmd = `npx --no-install commit-and-tag-version --release-as ${bumpType}${dryRunFlag}`;

try {
  run(cmd, { stdio: 'inherit' });
  if (!dryRun) {
    console.log(`✅ Release complete: ${bumpType} bump applied.`);
    emitOutput('released', 'true');
    emitOutput('retry', 'false');
  }
} catch (err) {
  console.error('❌ Release failed:', err.message);
  process.exit(1);
}
