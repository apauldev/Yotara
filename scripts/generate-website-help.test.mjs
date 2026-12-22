import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_HELP_CONTENT_DIR,
  loadHelpContent,
  validateHelpManifest,
} from './help-content.mjs';
import {
  buildWebsiteHelpArtifacts,
  checkWebsiteHelpArtifacts,
  renderHelpIndexHtml,
  renderHelpMarkdown,
  renderHelpPageHtml,
  stripHtmlToText,
  writeWebsiteHelpArtifacts,
} from './generate-website-help.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const websiteDir = resolve(root, 'apps/yotara-website');

const baseManifest = {
  categories: [
    {
      id: 'basics',
      title: 'Basics',
      description: 'Start here with the essentials.',
    },
  ],
  pages: [
    {
      slug: 'first-guide',
      title: 'First guide',
      description: 'The first guide description.',
      category: 'basics',
      order: 1,
    },
    {
      slug: 'second-guide',
      title: 'Second guide',
      description: 'The second guide description.',
      category: 'basics',
      order: 2,
    },
  ],
};

const baseMarkdown = {
  'first-guide': `## First heading

Intro paragraph with **bold** text and a [link](https://example.com).

### A detail

- One item
- Another item

\`\`\`js
const example = 1;
\`\`\`

## First heading

Repeated heading text to check id suffixing.
`,
  'second-guide': `## Only section

Second guide body referencing [the first guide](/help/first-guide).
`,
};

function withTempContent(manifest, markdownBySlug, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'yotara-help-content-'));
  try {
    writeFileSync(resolve(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
    for (const [slug, markdown] of Object.entries(markdownBySlug)) {
      writeFileSync(resolve(dir, `${slug}.md`), markdown);
    }
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function makeTempFixture() {
  const contentDir = mkdtempSync(join(tmpdir(), 'yotara-help-content-'));
  writeFileSync(resolve(contentDir, 'manifest.json'), JSON.stringify(baseManifest, null, 2));
  for (const [slug, markdown] of Object.entries(baseMarkdown)) {
    writeFileSync(resolve(contentDir, `${slug}.md`), markdown);
  }
  const targetWebsiteDir = mkdtempSync(join(tmpdir(), 'yotara-help-site-'));
  return { contentDir, targetWebsiteDir };
}

test('generated website help files are up to date with the help content', () => {
  const issues = checkWebsiteHelpArtifacts(websiteDir);
  assert.deepEqual(
    issues,
    [],
    `Website help artifacts are out of sync (${issues.join('; ')}). Run "pnpm website:help".`,
  );
});

test('loadHelpContent rejects an unknown category reference', () => {
  assert.throws(
    () =>
      validateHelpManifest({
        categories: baseManifest.categories,
        pages: [
          {
            slug: 'orphan',
            title: 'Orphan',
            description: 'Bad category.',
            category: 'missing',
            order: 1,
          },
        ],
      }),
    /unknown category "missing"/,
  );
});

test('loadHelpContent rejects duplicate slugs and duplicate orders', () => {
  assert.throws(
    () =>
      validateHelpManifest({
        categories: baseManifest.categories,
        pages: [baseManifest.pages[0], { ...baseManifest.pages[1], slug: 'first-guide' }],
      }),
    /duplicate page slug "first-guide"/,
  );

  assert.throws(
    () =>
      validateHelpManifest({
        categories: baseManifest.categories,
        pages: [baseManifest.pages[0], { ...baseManifest.pages[1], order: 1 }],
      }),
    /duplicate order 1 in category "basics"/,
  );
});

test('loadHelpContent rejects malformed slugs and empty categories', () => {
  assert.throws(
    () =>
      validateHelpManifest({
        categories: baseManifest.categories,
        pages: [{ ...baseManifest.pages[0], slug: 'Bad_Slug' }],
      }),
    /must use lowercase letters, numbers, and hyphens/,
  );

  assert.throws(
    () =>
      validateHelpManifest({
        categories: [
          ...baseManifest.categories,
          { id: 'empty', title: 'Empty', description: 'None.' },
        ],
        pages: baseManifest.pages,
      }),
    /category "empty" has no pages/,
  );
});

test('loadHelpContent rejects missing, empty, and orphaned markdown files', () => {
  withTempContent(baseManifest, { 'first-guide': baseMarkdown['first-guide'] }, (dir) => {
    assert.throws(() => loadHelpContent(dir), /missing second-guide\.md/);
  });

  withTempContent(baseManifest, { ...baseMarkdown, 'second-guide': '   \n' }, (dir) => {
    assert.throws(() => loadHelpContent(dir), /empty second-guide\.md/);
  });

  withTempContent(baseManifest, { ...baseMarkdown, 'orphan-guide': '# Orphan' }, (dir) => {
    assert.throws(() => loadHelpContent(dir), /contains "orphan-guide\.md"/);
  });
});

test('renderHelpMarkdown renders GFM, heading ids, duplicate suffixes, and a heading list', () => {
  const { html, headings } = renderHelpMarkdown(baseMarkdown['first-guide']);

  assert.ok(html.includes('<h2 id="first-heading">First heading</h2>'));
  assert.ok(html.includes('<h3 id="a-detail">A detail</h3>'));
  assert.ok(html.includes('<h2 id="first-heading-2">First heading</h2>'));
  assert.ok(html.includes('<strong>bold</strong>'));
  assert.ok(html.includes('<a href="https://example.com">link</a>'));
  assert.ok(html.includes('<li>One item</li>'));
  assert.ok(html.includes('<pre><code class="language-js">const example = 1;'));

  assert.deepEqual(
    headings.map((heading) => [heading.id, heading.text, heading.level]),
    [
      ['first-heading', 'First heading', 2],
      ['a-detail', 'A detail', 3],
      ['first-heading-2', 'First heading', 2],
    ],
  );
});

test('stripHtmlToText removes tags, decodes entities, and collapses whitespace', () => {
  assert.equal(
    stripHtmlToText('<p>One &amp; two</p>\n<p>&quot;quoted&quot; <strong>text</strong></p>'),
    'One & two "quoted" text',
  );
  assert.equal(stripHtmlToText('<scr<script>ipt>alert(1)</script>ok'), 'ipt>alert(1)ok');
});

test('loadHelpContent rejects malformed updated date', () => {
  assert.throws(
    () => validateHelpManifest({ ...baseManifest, updated: 'not-a-date' }),
    /must be an ISO date/,
  );
  assert.equal(
    validateHelpManifest({ ...baseManifest, updated: '2026-12-22' }).updated,
    '2026-12-22',
  );
});

test('rendered help index and pages include canonical metadata, sidebar state, and pager links', () => {
  const { contentDir, targetWebsiteDir } = makeTempFixture();
  try {
    const { content, pages } = buildWebsiteHelpArtifacts(targetWebsiteDir, contentDir);
    const indexHtml = renderHelpIndexHtml(content, pages);

    assert.ok(indexHtml.includes('<link rel="canonical" href="https://yotara.website/help" />'));
    assert.ok(
      indexHtml.includes(
        '<link rel="alternate" type="text/plain" title="LLMs guide index" href="https://yotara.website/llms.txt" />',
      ),
    );
    assert.ok(
      indexHtml.includes(
        '<meta property="og:image" content="https://yotara.website/assets/inbox.webp" />',
      ),
    );
    assert.ok(indexHtml.includes('<meta property="og:image:width" content="1400" />'));
    assert.ok(indexHtml.includes('<meta property="og:image:height" content="875" />'));
    assert.ok(indexHtml.includes('href="/help/first-guide"'));
    assert.ok(indexHtml.includes('href="/help/second-guide"'));
    assert.ok(indexHtml.includes('id="ld-help"'));
    assert.ok(indexHtml.includes('"@type": "CollectionPage"'));
    assert.ok(indexHtml.includes('"@type": "BreadcrumbList"'));
    assert.ok(indexHtml.includes('/js/minisearch.js'));
    assert.ok(indexHtml.includes('/js/help.js'));
    assert.ok(indexHtml.includes('data-help-search'));
    assert.ok(indexHtml.includes('>Help</a'));
    assert.ok(indexHtml.includes('aria-current="page"'));
    assert.ok(indexHtml.includes('help-sidebar'));
    assert.ok(indexHtml.includes('Help &amp; guides'));

    const first = pages.find((page) => page.slug === 'first-guide');
    const firstHtml = renderHelpPageHtml(first, content, pages);
    assert.ok(firstHtml.includes('>Help</a'));
    assert.ok(firstHtml.includes('Help &amp; guides'));
    assert.ok(
      firstHtml.includes('<link rel="canonical" href="https://yotara.website/help/first-guide" />'),
    );
    assert.ok(
      firstHtml.includes('<meta name="description" content="The first guide description." />'),
    );
    assert.ok(firstHtml.includes('<title>First guide — Yotara Help</title>'));
    assert.ok(firstHtml.includes('href="/help/first-guide"'));
    assert.ok(firstHtml.includes('aria-current="page"'));
    assert.ok(firstHtml.includes('class="help-pager-link help-pager-next"'));
    assert.ok(firstHtml.includes('href="/help/second-guide" rel="next"'));
    assert.ok(!firstHtml.includes('help-pager-prev'));
    assert.ok(firstHtml.includes('<h2 id="first-heading">First heading</h2>'));
    assert.ok(firstHtml.includes('"@type": "TechArticle"'));
    assert.ok(firstHtml.includes('dateModified') === false);
    assert.ok(
      renderHelpPageHtml(first, { ...content, updated: '2026-12-22' }, pages).includes(
        '"dateModified": "2026-12-22"',
      ),
    );
    assert.ok(
      firstHtml.includes(
        '<link rel="alternate" type="text/markdown" title="First guide (Markdown)" href="https://yotara.website/help/first-guide.md" />',
      ),
    );
    assert.ok(firstHtml.includes('help-toc'));

    const second = pages.find((page) => page.slug === 'second-guide');
    const secondHtml = renderHelpPageHtml(second, content, pages);
    assert.ok(secondHtml.includes('href="/help/first-guide" rel="prev"'));
    assert.ok(!secondHtml.includes('help-pager-next'));
    assert.ok(!secondHtml.includes('help-toc'));
  } finally {
    rmSync(contentDir, { recursive: true, force: true });
    rmSync(targetWebsiteDir, { recursive: true, force: true });
  }
});

test('search index includes every page in reading order with plain text and deterministic output', () => {
  const { contentDir, targetWebsiteDir } = makeTempFixture();
  try {
    const first = buildWebsiteHelpArtifacts(targetWebsiteDir, contentDir);
    const second = buildWebsiteHelpArtifacts(targetWebsiteDir, contentDir);

    const indexJson = first.files.get('help/search-index.json');
    assert.equal(indexJson, second.files.get('help/search-index.json'));

    const index = JSON.parse(indexJson);
    assert.equal(index.version, 1);
    assert.deepEqual(
      index.categories.map((category) => category.id),
      ['basics'],
    );
    assert.deepEqual(
      index.pages.map((page) => page.slug),
      ['first-guide', 'second-guide'],
    );

    const firstPage = index.pages[0];
    assert.equal(firstPage.path, '/help/first-guide');
    assert.equal(firstPage.categoryTitle, 'Basics');
    assert.deepEqual(firstPage.headings, ['First heading', 'A detail', 'First heading']);
    assert.ok(!firstPage.text.includes('##'));
    assert.ok(!firstPage.text.includes('[link]'));
    assert.ok(firstPage.text.includes('Intro paragraph with bold text and a link.'));
  } finally {
    rmSync(contentDir, { recursive: true, force: true });
    rmSync(targetWebsiteDir, { recursive: true, force: true });
  }
});

test('writeWebsiteHelpArtifacts removes orphaned files and passes the drift check', () => {
  const { contentDir, targetWebsiteDir } = makeTempFixture();
  try {
    writeWebsiteHelpArtifacts(targetWebsiteDir, contentDir);
    assert.deepEqual(checkWebsiteHelpArtifacts(targetWebsiteDir, contentDir), []);
    assert.ok(existsSync(resolve(targetWebsiteDir, 'help.html')));
    assert.ok(existsSync(resolve(targetWebsiteDir, 'llms.txt')));
    assert.ok(existsSync(resolve(targetWebsiteDir, 'help/first-guide.html')));
    assert.ok(existsSync(resolve(targetWebsiteDir, 'help/first-guide.md')));
    assert.ok(existsSync(resolve(targetWebsiteDir, 'help/search-index.json')));
    assert.ok(existsSync(resolve(targetWebsiteDir, 'js/minisearch.js')));

    const llms = readFileSync(resolve(targetWebsiteDir, 'llms.txt'), 'utf8');
    assert.ok(llms.includes('# Yotara'));
    assert.ok(llms.includes('https://yotara.website/help/first-guide.md'));
    assert.ok(llms.includes('https://yotara.website/help/second-guide.md'));

    writeFileSync(resolve(targetWebsiteDir, 'help/removed-guide.html'), '<html></html>');
    const orphanIssues = checkWebsiteHelpArtifacts(targetWebsiteDir, contentDir);
    assert.ok(
      orphanIssues.some((message) =>
        message.includes('orphaned file in help/: help/removed-guide.html'),
      ),
      `expected orphan issue, got: ${orphanIssues.join('; ')}`,
    );

    writeWebsiteHelpArtifacts(targetWebsiteDir, contentDir);
    assert.deepEqual(checkWebsiteHelpArtifacts(targetWebsiteDir, contentDir), []);
  } finally {
    rmSync(contentDir, { recursive: true, force: true });
    rmSync(targetWebsiteDir, { recursive: true, force: true });
  }
});

test('repo help content loads with valid manifest and markdown', () => {
  const content = loadHelpContent(DEFAULT_HELP_CONTENT_DIR);
  assert.ok(content.categories.length > 0);
  assert.ok(content.pages.length > 0);
  for (const page of content.pages) {
    assert.ok(page.markdown.length > 100, `${page.slug}.md should have real content`);
  }
});
