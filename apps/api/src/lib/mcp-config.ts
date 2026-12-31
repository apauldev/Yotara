import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getAllowedRequestOrigins } from './auth-origins.js';

const DEFAULT_MCP_RATE_LIMIT_MAX = 120;
const DEFAULT_MCP_RATE_LIMIT_WINDOW_MINUTES = 1;
const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'] as const;

let cachedRootVersion: string | null = null;

/**
 * Instance-level MCP kill-switch configuration (`MCP_ENABLED`).
 *
 * Per-user `user.mcpEnabled` defaults to `false` and is turned on in the
 * Settings → Integrations & AI (MCP) wizard. `MCP_ENABLED` stays `true` by default so
 * the wizard works out of the box without editing `.env` or restarting the
 * container; operators who want to forbid MCP server-wide can set
 * `MCP_ENABLED=false`.
 *
 * Strict parsing fails fast on typos (anything outside `undefined`, `''`,
 * `'true'`, `'false'`), matching Yotara's fail-fast config style.
 */
export function parseMcpEnabledEnv(rawValue: string | undefined): boolean {
  if (rawValue === undefined || rawValue.trim() === '') {
    return true;
  }

  const normalized = rawValue.trim().toLowerCase();
  if (normalized === 'true') {
    return true;
  }
  if (normalized === 'false') {
    return false;
  }

  throw new Error(
    `Invalid MCP_ENABLED "${rawValue}": must be "true" or "false" (or unset to default to true).`,
  );
}

/**
 * Whether MCP is available at the instance level (`MCP_ENABLED !== 'false'`).
 * Read dynamically so tests can toggle `process.env['MCP_ENABLED']`.
 */
export function mcpServerEnabled(): boolean {
  return parseMcpEnabledEnv(process.env['MCP_ENABLED']);
}

/**
 * Allowed `Host` header hostnames for `/mcp` DNS-rebinding protection:
 * hostnames from `getAllowedRequestOrigins()` ∪ loopback names ∪ optional
 * comma-separated `MCP_ALLOWED_HOSTS` entries (no ports; bracket IPv6).
 */
export function getMcpAllowedHosts(): string[] {
  const hosts = new Set<string>(LOOPBACK_HOSTS);

  for (const origin of getAllowedRequestOrigins()) {
    try {
      const hostname = new URL(origin).hostname.toLowerCase();
      if (hostname) {
        hosts.add(hostname.includes(':') && !hostname.startsWith('[') ? `[${hostname}]` : hostname);
      }
    } catch {
      // Malformed origins cannot authorize a Host header.
    }
  }

  const extra = process.env['MCP_ALLOWED_HOSTS'];
  if (extra) {
    for (const raw of extra.split(',')) {
      const normalized = raw.trim().toLowerCase();
      if (normalized) {
        hosts.add(normalized);
      }
    }
  }

  return [...hosts];
}

export function getMcpRateLimitMax(): number {
  const raw = Number(process.env['MCP_RATE_LIMIT_MAX']);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_MCP_RATE_LIMIT_MAX;
}

export function getMcpRateLimitWindowMs(): number {
  const raw = Number(process.env['MCP_RATE_LIMIT_WINDOW_MINUTES']);
  const minutes = Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_MCP_RATE_LIMIT_WINDOW_MINUTES;
  return minutes * 60 * 1000;
}

/**
 * Read Yotara's canonical version string from root `package.json`, which is
 * copied to `/app/package.json` in every stage of `apps/api/Dockerfile`.
 */
export function getAppPackageVersion(): string {
  if (cachedRootVersion !== null) {
    return cachedRootVersion;
  }
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const rootPkgPath = resolve(currentDir, '../../../../package.json');
  let version = '0.0.0';
  try {
    const parsed: unknown = JSON.parse(readFileSync(rootPkgPath, 'utf8'));
    if (
      parsed &&
      typeof parsed === 'object' &&
      'version' in parsed &&
      typeof parsed.version === 'string' &&
      parsed.version.trim() !== ''
    ) {
      version = parsed.version.trim();
    }
  } catch {
    version = '0.0.0';
  }
  cachedRootVersion = version;
  return version;
}

/** Validate `MCP_ENABLED` at module load so typos fail fast at boot. */
export function assertMcpConfigConfigured(): void {
  mcpServerEnabled();
}

assertMcpConfigConfigured();
