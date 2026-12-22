import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { marked } from 'marked';

import { DEFAULT_HELP_CONTENT_DIR, loadHelpContent } from './help-content.mjs';
import {
  SITE_NAME,
  SITE_URL,
  escapeAttr,
  escapeHtml,
  renderFooter,
  renderHead,
  renderNav,
  serializeJsonLd,
  slugFor,
} from './website-layout.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
export const DEFAULT_HELP_WEBSITE_DIR = resolve(root, 'apps/yotara-website');
const MINISEARCH_UMD_PATH = resolve(root, 'node_modules/minisearch/dist/umd/index.js');
const HELP_TITLE = 'Help & guides';
const HELP_OG_IMAGE = 'assets/inbox.webp';
const HELP_OG_IMAGE_WIDTH = 1400;
const HELP_OG_IMAGE_HEIGHT = 875;
const HELP_INDEX_DESCRIPTION =
  'Short, practical guides for using Yotara — capturing tasks, planning your day, organizing projects, managing your data, and self-hosting.';

function removeHtmlTags(input) {
  let out = '';
  let inTag = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (ch === '<') {
      inTag = true;
      continue;
    }
    if (ch === '>' && inTag) {
      inTag = false;
      continue;
    }
    if (!inTag) out += ch;
  }
  return out;
}

export function stripHtmlToText(html) {
  const spaced = String(html).replace(
    /<\/?(?:p|div|li|ul|ol|h[1-6]|pre|blockquote|tr|td|th|table|section|br)\b[^>]*>/gi,
    ' ',
  );
  return removeHtmlTags(spaced)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

export function renderHelpMarkdown(markdown) {
  const rendered = marked.parse(markdown, { gfm: true, async: false });
  const html = typeof rendered === 'string' ? rendered : '';
  const usedIds = new Map();
  const headings = [];
  const htmlWithIds = html.replace(/<h([1-6])>([\s\S]*?)<\/h\1>/g, (_match, level, inner) => {
    const text = stripHtmlToText(inner);
    let id = slugFor(text) || 'section';
    const seen = usedIds.get(id) ?? 0;
    usedIds.set(id, seen + 1);
    if (seen > 0) id = `${id}-${seen + 1}`;
    if (level === '2' || level === '3') headings.push({ id, text, level: Number(level) });
    return `<h${level} id="${escapeAttr(id)}">${inner}</h${level}>`;
  });
  const htmlWithTables = htmlWithIds.replace(
    /<table>([\s\S]*?)<\/table>/g,
    '<div class="help-table-wrap"><table>$1</table></div>',
  );
  return { html: htmlWithTables, headings };
}

function prepareHelpPages(content) {
  return content.pages.map((page) => {
    const { html, headings } = renderHelpMarkdown(page.markdown);
    return {
      ...page,
      path: `/help/${page.slug}`,
      url: `${SITE_URL}/help/${page.slug}`,
      html,
      headings,
    };
  });
}

function buildSearchIndex(categories, pages) {
  return {
    version: 1,
    categories: categories.map(({ id, title }) => ({ id, title })),
    pages: pages.map((page) => ({
      slug: page.slug,
      path: page.path,
      title: page.title,
      description: page.description,
      category: page.category,
      categoryTitle: page.categoryTitle,
      headings: page.headings.map((heading) => heading.text),
      text: stripHtmlToText(page.html),
    })),
  };
}

export function buildHelpSearchIndex(content) {
  return buildSearchIndex(content.categories, prepareHelpPages(content));
}

function publisherJsonLd() {
  return {
    '@type': 'Organization',
    name: SITE_NAME,
    url: SITE_URL,
    logo: { '@type': 'ImageObject', url: `${SITE_URL}/assets/logo.svg` },
  };
}

function buildHelpIndexJsonLd(categories, pages, updated) {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: `${SITE_NAME} ${HELP_TITLE}`,
    description: HELP_INDEX_DESCRIPTION,
    url: `${SITE_URL}/help`,
    ...(updated ? { dateModified: updated } : {}),
    hasPart: pages.map((page) => ({
      '@type': 'TechArticle',
      headline: page.title,
      description: page.description,
      url: page.url,
    })),
  };
}

function buildHelpIndexBreadcrumbsJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
      { '@type': 'ListItem', position: 2, name: 'Help', item: `${SITE_URL}/help` },
    ],
  };
}

function buildHelpPageJsonLd(page, updated) {
  return {
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    headline: page.title,
    description: page.description,
    url: page.url,
    mainEntityOfPage: { '@type': 'WebPage', '@id': page.url },
    ...(updated ? { dateModified: updated } : {}),
    publisher: publisherJsonLd(),
  };
}

export function renderHelpPageMarkdown(page) {
  return `# ${page.title}

> ${page.description}

Category: ${page.categoryTitle}
Canonical URL: ${page.url}

${page.markdown.trim()}
`;
}

export function renderLlmsTxt(content, pages = prepareHelpPages(content)) {
  const sections = content.categories
    .map((category) => {
      const items = pages
        .filter((page) => page.category === category.id)
        .map(
          (page) =>
            `- [${page.title}](${SITE_URL}/help/${page.slug}.md): ${page.description} (HTML: ${page.url})`,
        )
        .join('\n');
      return `### ${category.title}\n\n${items}`;
    })
    .join('\n\n');

  const updatedLine = content.updated ? `\nLast updated: ${content.updated}\n` : '\n';
  return `# ${SITE_NAME}

> Lightweight, self-hosted task manager backed by SQLite. Capture tasks fast, plan your day, organize projects, connect read-only ICS calendars, and keep your data in your own hands.
${updatedLine}
## Core pages

- [Home](${SITE_URL}/): Product overview
- [Features](${SITE_URL}/features): Feature walkthrough
- [Install](${SITE_URL}/install): Self-hosting quick start
- [Help & guides](${SITE_URL}/help): Full user help center
- [Blog](${SITE_URL}/blog): Engineering notes and release posts

## Help guides (Markdown)

${sections}

## Technical reference

- [DOCKER.md](https://github.com/apauldev/yotara/blob/main/DOCKER.md): Docker Compose, backups, upgrades, rollback, and secret rotation
- [docs/CONFIGURATION.md](https://github.com/apauldev/yotara/blob/main/docs/CONFIGURATION.md): Environment variables and defaults
- [docs/LOCAL-ACCOUNTS.md](https://github.com/apauldev/yotara/blob/main/docs/LOCAL-ACCOUNTS.md): Email-free local accounts mode and user management CLI
`;
}

function buildHelpPageBreadcrumbsJsonLd(page) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
      { '@type': 'ListItem', position: 2, name: 'Help', item: `${SITE_URL}/help` },
      { '@type': 'ListItem', position: 3, name: page.title, item: page.url },
    ],
  };
}

function renderHelpSearchBox() {
  return `        <div class="help-search" data-help-search>
          <label class="help-search-label" for="help-search-input">Search help</label>
          <input
            id="help-search-input"
            class="help-search-input"
            type="search"
            name="q"
            placeholder="Search guides"
            autocomplete="off"
            spellcheck="false"
            role="combobox"
            aria-expanded="false"
            aria-controls="help-search-results"
            aria-autocomplete="list"
            data-help-search-input
          />
          <ul
            id="help-search-results"
            class="help-search-results"
            role="listbox"
            aria-label="Search results"
            data-help-search-results
            hidden
          ></ul>
        </div>`;
}

function renderHelpSidebar(categories, pages, activeSlug) {
  const groups = categories
    .map((category) => {
      const items = pages
        .filter((page) => page.category === category.id)
        .map((page) => {
          const active = page.slug === activeSlug;
          return `            <li>
              <a
                class="help-nav-link${active ? ' help-nav-link-active' : ''}"
                href="${escapeAttr(page.path)}"
                ${active ? 'aria-current="page"' : ''}
              >${escapeHtml(page.title)}</a>
            </li>`;
        })
        .join('\n');
      return `          <div class="help-nav-group">
            <p class="help-nav-category">${escapeHtml(category.title)}</p>
            <ul class="help-nav-list">
${items}
            </ul>
          </div>`;
    })
    .join('\n');

  const homeActive = activeSlug === null;
  return `${renderHelpSearchBox()}
        <nav class="help-nav" aria-label="Help topics">
          <a
            class="help-nav-link help-nav-home${homeActive ? ' help-nav-link-active' : ''}"
            href="/help"
            ${homeActive ? 'aria-current="page"' : ''}
          >All guides</a>
${groups}
        </nav>`;
}

function renderHeadFor({
  title,
  description,
  canonicalUrl,
  ogType,
  imageAlt = 'Yotara help and guides',
  extraHeadLinks = '',
  jsonLdScripts,
}) {
  return renderHead({
    title,
    description,
    canonicalUrl,
    ogType,
    imageUrl: `${SITE_URL}/${HELP_OG_IMAGE}`,
    imageAlt,
    imageWidth: HELP_OG_IMAGE_WIDTH,
    imageHeight: HELP_OG_IMAGE_HEIGHT,
    extraHeadLinks,
    jsonLdScripts,
  });
}

function renderPageShell({ head, sidebar, content }) {
  return `<!doctype html>
<html class="light" lang="en">
${head}
  <body
    class="bg-surface text-on-surface font-body antialiased min-h-screen flex flex-col selection:bg-primary-fixed selection:text-on-primary-fixed"
  >
    <a class="skip-link" href="#main-content">Skip to main content</a>

${renderNav('help')}

    <main id="main-content" class="flex-grow pt-24 pb-24 px-4 sm:px-6 lg:px-8">
      <div class="help-shell">
        <div class="help-layout">
          <aside class="help-sidebar" aria-label="Help navigation">
${sidebar}
          </aside>
          <div class="help-content">
${content}
          </div>
        </div>
      </div>
    </main>

${renderFooter()}

    <script src="/js/scripts.js"></script>
    <script src="/js/minisearch.js"></script>
    <script src="/js/help.js"></script>
  </body>
</html>
`;
}

export function renderHelpIndexHtml(content, pages = prepareHelpPages(content)) {
  const jsonLdScripts = `    <script id="ld-help" type="application/ld+json">
${serializeJsonLd(buildHelpIndexJsonLd(content.categories, pages, content.updated))}
    </script>
    <script id="ld-breadcrumbs" type="application/ld+json">
${serializeJsonLd(buildHelpIndexBreadcrumbsJsonLd())}
    </script>`;

  const head = renderHeadFor({
    title: `${HELP_TITLE} — ${SITE_NAME}`,
    description: HELP_INDEX_DESCRIPTION,
    canonicalUrl: `${SITE_URL}/help`,
    ogType: 'website',
    extraHeadLinks: `    <link rel="alternate" type="text/plain" title="LLMs guide index" href="${SITE_URL}/llms.txt" />`,
    jsonLdScripts,
  });

  const sections = content.categories
    .map((category) => {
      const items = pages
        .filter((page) => page.category === category.id)
        .map(
          (page) => `            <li class="help-index-item">
              <a class="help-index-link" href="${escapeAttr(page.path)}">
                <span class="help-index-title">${escapeHtml(page.title)}</span>
                <span class="help-index-desc">${escapeHtml(page.description)}</span>
              </a>
            </li>`,
        )
        .join('\n');
      return `          <section class="help-category">
            <h2 class="help-category-title">${escapeHtml(category.title)}</h2>
            <p class="help-category-desc">${escapeHtml(category.description)}</p>
            <ul class="help-index-list">
${items}
            </ul>
          </section>`;
    })
    .join('\n');

  const sidebar = renderHelpSidebar(content.categories, pages, null);
  const contentHtml = `            <header class="help-header">
              <h1 class="text-5xl md:text-6xl font-display font-bold text-on-surface tracking-tight">
                ${escapeHtml(HELP_TITLE)}
              </h1>
              <p class="help-lead">
                Short, practical guides for getting things done in Yotara.
              </p>
            </header>
            <div class="help-categories">
${sections}
            </div>`;

  return renderPageShell({ head, sidebar, content: contentHtml });
}

export function renderHelpPageHtml(page, content, pages = prepareHelpPages(content)) {
  const index = pages.findIndex((candidate) => candidate.slug === page.slug);
  const prevPage = index > 0 ? pages[index - 1] : null;
  const nextPage = index >= 0 && index < pages.length - 1 ? pages[index + 1] : null;

  const jsonLdScripts = `    <script id="ld-help" type="application/ld+json">
${serializeJsonLd(buildHelpPageJsonLd(page, content.updated))}
    </script>
    <script id="ld-breadcrumbs" type="application/ld+json">
${serializeJsonLd(buildHelpPageBreadcrumbsJsonLd(page))}
    </script>`;

  const head = renderHeadFor({
    title: `${page.title} — ${SITE_NAME} Help`,
    description: page.description,
    canonicalUrl: page.url,
    ogType: 'article',
    imageAlt: `${page.title} — Yotara help guide`,
    extraHeadLinks: `    <link rel="alternate" type="text/markdown" title="${escapeAttr(page.title)} (Markdown)" href="${escapeAttr(`${SITE_URL}/help/${page.slug}.md`)}" />`,
    jsonLdScripts,
  });

  const tocItems = page.headings
    .map(
      (heading) => `                <li class="help-toc-item help-toc-level-${heading.level}">
                  <a href="#${escapeAttr(heading.id)}">${escapeHtml(heading.text)}</a>
                </li>`,
    )
    .join('\n');
  const tocHtml =
    page.headings.length >= 3
      ? `            <nav class="help-toc" aria-label="On this page">
              <p class="help-toc-title">On this page</p>
              <ul class="help-toc-list">
${tocItems}
              </ul>
            </nav>`
      : '';

  const pagerLinks = [];
  if (prevPage) {
    pagerLinks.push(`              <a class="help-pager-link help-pager-prev" href="${escapeAttr(prevPage.path)}" rel="prev">
                <span class="help-pager-label">Previous</span>
                <span class="help-pager-title">${escapeHtml(prevPage.title)}</span>
              </a>`);
  }
  if (nextPage) {
    pagerLinks.push(`              <a class="help-pager-link help-pager-next" href="${escapeAttr(nextPage.path)}" rel="next">
                <span class="help-pager-label">Next</span>
                <span class="help-pager-title">${escapeHtml(nextPage.title)}</span>
              </a>`);
  }
  const pagerHtml =
    pagerLinks.length > 0
      ? `\n            <nav class="help-pager" aria-label="More guides">\n${pagerLinks.join('\n')}\n            </nav>`
      : '';

  const contentHtml = `            <article class="help-article">
              <div class="help-article-head">
                <a class="help-back-link" href="/help">
                  <span class="material-symbols-outlined text-base" aria-hidden="true">arrow_back</span>
                  <span>All guides</span>
                </a>
                <p class="help-category-label">${escapeHtml(page.categoryTitle)}</p>
                <h1 class="help-article-title">${escapeHtml(page.title)}</h1>
              </div>
${tocHtml}
              <div class="blog-full help-prose text-on-surface-variant leading-relaxed">
                <div class="pt-4 border-t border-outline-variant/20">
${page.html}
                </div>
              </div>
            </article>${pagerHtml}`;

  const sidebar = renderHelpSidebar(content.categories, pages, page.slug);
  return renderPageShell({ head, sidebar, content: contentHtml });
}

export function buildWebsiteHelpArtifacts(
  websiteDir = DEFAULT_HELP_WEBSITE_DIR,
  contentDir = DEFAULT_HELP_CONTENT_DIR,
) {
  if (!existsSync(MINISEARCH_UMD_PATH)) {
    throw new Error(`MiniSearch UMD bundle not found at ${MINISEARCH_UMD_PATH}. Run pnpm install.`);
  }
  const content = loadHelpContent(contentDir);
  const pages = prepareHelpPages(content);
  const files = new Map();

  files.set('help.html', renderHelpIndexHtml(content, pages));
  files.set('llms.txt', renderLlmsTxt(content, pages));
  files.set(
    'help/search-index.json',
    JSON.stringify(buildSearchIndex(content.categories, pages), null, 2) + '\n',
  );
  for (const page of pages) {
    files.set(`help/${page.slug}.html`, renderHelpPageHtml(page, content, pages));
    files.set(`help/${page.slug}.md`, renderHelpPageMarkdown(page));
  }
  files.set('js/minisearch.js', readFileSync(MINISEARCH_UMD_PATH, 'utf8'));

  return { content, pages, files };
}

export function checkWebsiteHelpArtifacts(
  websiteDir = DEFAULT_HELP_WEBSITE_DIR,
  contentDir = DEFAULT_HELP_CONTENT_DIR,
) {
  const { files } = buildWebsiteHelpArtifacts(websiteDir, contentDir);
  const issues = [];

  for (const [relPath, expected] of files.entries()) {
    const absPath = resolve(websiteDir, relPath);
    if (!existsSync(absPath)) {
      issues.push(`missing generated file: ${relPath}`);
      continue;
    }
    const actual = readFileSync(absPath, 'utf8');
    if (actual !== expected) {
      issues.push(`stale generated file: ${relPath}`);
    }
  }

  const helpDir = resolve(websiteDir, 'help');
  if (existsSync(helpDir)) {
    for (const entry of readdirSync(helpDir)) {
      const relPath = `help/${entry}`;
      if (!files.has(relPath)) {
        issues.push(`orphaned file in help/: ${relPath}`);
      }
    }
  }

  return issues;
}

export function writeWebsiteHelpArtifacts(
  websiteDir = DEFAULT_HELP_WEBSITE_DIR,
  contentDir = DEFAULT_HELP_CONTENT_DIR,
) {
  const { content, files } = buildWebsiteHelpArtifacts(websiteDir, contentDir);
  const helpDir = resolve(websiteDir, 'help');
  mkdirSync(helpDir, { recursive: true });

  const expectedEntries = new Set(
    [...files.keys()]
      .filter((relPath) => relPath.startsWith('help/'))
      .map((relPath) => relPath.slice('help/'.length)),
  );
  for (const entry of readdirSync(helpDir)) {
    if (!expectedEntries.has(entry)) {
      rmSync(resolve(helpDir, entry), { recursive: true, force: true });
    }
  }

  for (const [relPath, body] of files.entries()) {
    const absPath = resolve(websiteDir, relPath);
    mkdirSync(dirname(absPath), { recursive: true });
    writeFileSync(absPath, body);
  }

  return { pagesCount: content.pages.length, filesCount: files.size };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const checkOnly = process.argv.includes('--check');
  if (checkOnly) {
    const issues = checkWebsiteHelpArtifacts();
    if (issues.length > 0) {
      console.error('Website help artifacts are out of sync with the help content:');
      for (const issue of issues) {
        console.error(`  - ${issue}`);
      }
      console.error('Run: pnpm website:help');
      process.exit(1);
    }
    console.log('Website help artifacts are up to date.');
  } else {
    const { pagesCount, filesCount } = writeWebsiteHelpArtifacts();
    console.log(`Generated ${filesCount} website help files for ${pagesCount} guides.`);
  }
}
