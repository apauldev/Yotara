import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');

export const SITE_NAME = 'Yotara';
export const SITE_URL = 'https://yotara.website';
export const BLOG_DESCRIPTION =
  'Read Yotara dev notes on SQLite storage, self-hosting in Docker, privacy-first design, natural-language task capture, themes, and security hardening.';
export const DEFAULT_BLOG_IMAGE = 'assets/blog/security-hardening.webp';
export const SITE_AUTHOR = { name: 'apauldev', avatar: 'assets/author-thumb.jpg' };

export const STATIC_SITEMAP_URLS = [
  { loc: `${SITE_URL}/`, lastmod: '2026-12-06', changefreq: 'weekly', priority: '1.0' },
  { loc: `${SITE_URL}/features`, lastmod: '2026-12-06', changefreq: 'monthly', priority: '0.9' },
  { loc: `${SITE_URL}/install`, lastmod: '2026-12-06', changefreq: 'monthly', priority: '0.9' },
  { loc: `${SITE_URL}/blog`, lastmod: null, changefreq: 'weekly', priority: '0.8' },
  { loc: `${SITE_URL}/privacy/`, lastmod: '2026-12-06', changefreq: 'yearly', priority: '0.5' },
];

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function escapeAttr(str) {
  return escapeHtml(str).replace(/'/g, '&#39;');
}

export function escapeXml(str) {
  return escapeAttr(str);
}

export function slugFor(title) {
  return String(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

export function formatDate(iso) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatRssDate(iso) {
  return new Date(`${iso}T00:00:00Z`).toUTCString();
}

export function excerptFor(post) {
  if (post.excerpt) return post.excerpt;
  const text = post.content.join(' ').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
  const parts = text.split(/\s+/);
  if (parts.length <= 40) return text;
  return parts.slice(0, 40).join(' ') + '...';
}

export function readingTimeFor(content) {
  const words = content.join(' ').split(/\s+/).filter(Boolean).length;
  const minutes = Math.max(1, Math.ceil(words / 200));
  return `${minutes} min read`;
}

export function isRemoteUrl(path) {
  return /^https?:\/\//i.test(String(path));
}

export function normalizeAssetPath(path) {
  const value = String(path);
  if (isRemoteUrl(value)) return value;
  return '/' + value.replace(/^\/+/, '');
}

export function absoluteUrl(path) {
  const value = String(path);
  if (isRemoteUrl(value)) return value;
  return `${SITE_URL}${normalizeAssetPath(value)}`;
}

export function serializeJsonLd(schema) {
  return JSON.stringify(schema, null, 2).replace(/</g, '\\u003c');
}

export function preparePosts(rawPosts, websiteDir) {
  if (!Array.isArray(rawPosts) || rawPosts.length === 0) {
    throw new Error('data/blog.json must contain a non-empty array of posts.');
  }

  const sorted = [...rawPosts].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const seenSlugs = new Set();

  return sorted.map((post, index) => {
    if (
      !post.title ||
      !post.date ||
      !post.image ||
      !Array.isArray(post.content) ||
      post.content.length === 0
    ) {
      throw new Error(
        `Blog post at index ${index} is missing required fields (title, date, image, content).`,
      );
    }

    const slug = post.slug ? slugFor(post.slug) : slugFor(post.title);
    if (!slug) {
      throw new Error(`Could not derive a valid slug for post "${post.title}".`);
    }
    if (seenSlugs.has(slug)) {
      throw new Error(`Duplicate blog slug "${slug}" generated from post "${post.title}".`);
    }
    seenSlugs.add(slug);

    if (websiteDir && !isRemoteUrl(post.image)) {
      const imagePath = resolve(websiteDir, String(post.image).replace(/^\/+/, ''));
      if (!existsSync(imagePath)) {
        throw new Error(`Missing blog image "${post.image}" referenced by post "${post.title}".`);
      }
    }

    const author = {
      name: post.author?.name || SITE_AUTHOR.name,
      avatar: post.author?.avatar || SITE_AUTHOR.avatar,
    };

    return {
      ...post,
      slug,
      url: `${SITE_URL}/blog/${slug}`,
      pathname: `/blog/${slug}`,
      excerpt: excerptFor(post),
      readingTime: readingTimeFor(post.content),
      formattedDate: formatDate(post.date),
      author,
      imagePath: normalizeAssetPath(post.image),
      imageUrl: absoluteUrl(post.image),
      avatarPath: normalizeAssetPath(author.avatar),
    };
  });
}

function renderNav() {
  return `    <nav
      class="fixed top-0 w-full z-50 bg-surface/80 backdrop-blur-xl shadow-sm transition-all duration-300"
      aria-label="Main navigation"
    >
      <div
        class="nav-wrapper relative flex justify-between items-center px-8 py-4 max-w-7xl mx-auto"
      >
        <a
          class="text-[1.375rem] font-bold text-primary tracking-wide font-headline flex items-center gap-2"
          href="/"
        >
          <img src="/assets/logo.svg" alt="" class="h-8 w-8" />
          Yotara
        </a>
        <div
          id="nav-links"
          class="nav-links hidden md:flex items-center gap-8 text-[1.125rem] tracking-tight"
        >
          <a
            class="nav-link text-on-surface-variant hover:text-primary rounded-xl px-4 py-2 font-medium transition-colors hover:bg-surface-container-high/50"
            href="/"
            >Home</a
          >
          <a
            class="nav-link text-on-surface-variant hover:text-primary rounded-xl px-4 py-2 font-medium transition-colors hover:bg-surface-container-high/50"
            href="/features"
            >Features</a
          >
          <a
            class="nav-link text-on-surface-variant hover:text-primary rounded-xl px-4 py-2 font-medium transition-colors hover:bg-surface-container-high/50"
            href="/install"
            >Install</a
          >
          <a
            class="nav-link nav-link-active text-primary rounded-xl px-4 py-2 font-medium transition-colors hover:bg-surface-container-high/50"
            href="/blog"
            aria-current="page"
            >Blog</a
          >
          <a
            class="nav-link text-on-surface-variant hover:text-primary rounded-xl px-4 py-2 font-medium transition-colors hover:bg-surface-container-high/50 inline-flex items-center gap-1.5"
            href="https://github.com/apauldev/yotara"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Yotara on GitHub"
          >
            <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">
              <path
                d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"
              />
            </svg>
            <span class="github-star-count text-xs hidden"></span>
          </a>
        </div>
        <a
          class="btn-primary bg-primary text-on-primary px-6 py-3 rounded-2xl font-medium tracking-wide hidden md:inline-block text-center"
          href="https://beta.yotara.website/login"
        >
          Try the Beta
        </a>
        <button
          class="mobile-menu-btn md:hidden text-on-surface p-2"
          aria-label="Toggle navigation"
          aria-expanded="false"
          aria-controls="nav-links"
        >
          <span class="material-symbols-outlined text-3xl">menu</span>
        </button>
      </div>
    </nav>`;
}

function renderFooter() {
  return `    <footer class="w-full mt-auto bg-inverse-surface">
      <div class="max-w-7xl mx-auto py-16 px-8 grid grid-cols-1 md:grid-cols-4 gap-12">
        <div class="md:col-span-1">
          <p class="text-[1.25rem] font-bold text-surface-bright mb-4 font-headline">Yotara</p>
          <p class="leading-relaxed text-surface-variant mb-4">
            &copy; <span class="copyright-year">2026</span> Yotara. Built by
            <a href="https://github.com/apauldev" class="hover:underline">apauldev</a>.
          </p>
          <p class="text-xs text-surface-variant leading-relaxed">
            No cookies. No cross-site tracking. Cookieless Cloudflare analytics.
            <a href="/privacy/" class="underline hover:text-surface-bright">Privacy</a>
          </p>
        </div>
        <div>
          <h2 class="text-primary-fixed font-bold mb-4 font-headline tracking-wide">Pages</h2>
          <ul class="space-y-3">
            <li>
              <a
                class="text-surface-variant hover:text-surface-bright transition-colors hover:underline decoration-primary-fixed/30"
                href="/"
                >Home</a
              >
            </li>
            <li>
              <a
                class="text-surface-variant hover:text-surface-bright transition-colors hover:underline decoration-primary-fixed/30"
                href="/features"
                >Features</a
              >
            </li>
            <li>
              <a
                class="text-surface-variant hover:text-surface-bright transition-colors hover:underline decoration-primary-fixed/30"
                href="/install"
                >Install</a
              >
            </li>
          </ul>
        </div>
        <div>
          <h2 class="text-primary-fixed font-bold mb-4 font-headline tracking-wide">Resources</h2>
          <ul class="space-y-3">
            <li>
              <a
                class="text-surface-variant hover:text-surface-bright transition-colors hover:underline decoration-primary-fixed/30"
                href="https://github.com/apauldev/yotara"
                >Documentation</a
              >
            </li>
            <li>
              <a
                class="text-surface-variant hover:text-surface-bright transition-colors hover:underline decoration-primary-fixed/30"
                href="/blog"
                >Blog</a
              >
            </li>
            <li>
              <a
                class="text-surface-variant hover:text-surface-bright transition-colors hover:underline decoration-primary-fixed/30"
                href="/rss.xml"
                >RSS Feed</a
              >
            </li>
            <li>
              <a
                class="text-surface-variant hover:text-surface-bright transition-colors hover:underline decoration-primary-fixed/30"
                href="/privacy/"
                >Privacy</a
              >
            </li>
          </ul>
        </div>
        <div>
          <h2 class="text-primary-fixed font-bold mb-4 font-headline tracking-wide">GitHub</h2>
          <ul class="space-y-3">
            <li>
              <a
                class="text-surface-variant hover:text-surface-bright transition-colors hover:underline decoration-primary-fixed/30"
                href="https://github.com/apauldev/yotara"
                >Source Code</a
              >
            </li>
            <li>
              <a
                class="text-surface-variant hover:text-surface-bright transition-colors hover:underline decoration-primary-fixed/30"
                href="https://github.com/apauldev/yotara/issues"
                >Issue Tracker</a
              >
            </li>
            <li>
              <a
                class="text-surface-variant hover:text-surface-bright transition-colors hover:underline decoration-primary-fixed/30"
                href="https://github.com/apauldev/yotara/releases"
                >Releases</a
              >
            </li>
          </ul>
        </div>
      </div>
    </footer>`;
}

function renderHead({
  title,
  description,
  canonicalUrl,
  ogType,
  imageUrl,
  imageAlt,
  publishedTime,
  authorName,
  jsonLdScripts,
}) {
  const articleMeta =
    ogType === 'article' && publishedTime
      ? `\n    <meta property="article:published_time" content="${escapeAttr(publishedTime)}" />` +
        (authorName
          ? `\n    <meta property="article:author" content="${escapeAttr(authorName)}" />`
          : '')
      : '';

  return `  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeAttr(description)}" />
    <meta name="theme-color" content="#0d2a1d" />
    <link rel="canonical" href="${escapeAttr(canonicalUrl)}" />
    <link
      rel="alternate"
      type="application/rss+xml"
      title="${SITE_NAME} Blog RSS"
      href="${SITE_URL}/rss.xml"
    />
    <link rel="icon" type="image/svg+xml" href="/assets/favicon.svg" />
    <link rel="icon" type="image/x-icon" href="/assets/favicon.ico" />

    <!-- Open Graph / Social -->
    <meta property="og:title" content="${escapeAttr(title)}" />
    <meta property="og:description" content="${escapeAttr(description)}" />
    <meta property="og:url" content="${escapeAttr(canonicalUrl)}" />
    <meta property="og:type" content="${escapeAttr(ogType)}" />
    <meta property="og:site_name" content="${SITE_NAME}" />
    <meta property="og:locale" content="en_US" />${articleMeta}
    <meta property="og:image" content="${escapeAttr(imageUrl)}" />
    <meta property="og:image:alt" content="${escapeAttr(imageAlt)}" />
    <meta property="og:image:width" content="900" />
    <meta property="og:image:height" content="506" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@apauldev" />
    <meta name="twitter:title" content="${escapeAttr(title)}" />
    <meta name="twitter:description" content="${escapeAttr(description)}" />
    <meta name="twitter:image" content="${escapeAttr(imageUrl)}" />

${jsonLdScripts}
    <link
      rel="preload"
      href="/assets/fonts/manrope-latin.woff2"
      as="font"
      type="font/woff2"
      crossorigin
    />
    <link
      rel="preload"
      href="/assets/fonts/material-symbols-outlined.woff2"
      as="font"
      type="font/woff2"
      crossorigin
    />
    <style>
      @font-face {
        font-family: 'Manrope';
        font-style: normal;
        font-weight: 100 900;
        font-display: swap;
        src: url('/assets/fonts/manrope-latin.woff2') format('woff2');
      }
      @font-face {
        font-family: 'Material Symbols Outlined';
        font-style: normal;
        font-weight: 100 700;
        font-display: swap;
        src: url('/assets/fonts/material-symbols-outlined.woff2') format('woff2');
      }
    </style>
    <link rel="stylesheet" href="/css/tailwind.min.css" />
    <link rel="stylesheet" href="/css/styles.css" />
  </head>`;
}

function buildBlogJsonLd(posts) {
  const publisher = {
    '@type': 'Organization',
    name: SITE_NAME,
    url: SITE_URL,
    logo: { '@type': 'ImageObject', url: `${SITE_URL}/assets/logo.svg` },
  };

  return {
    '@context': 'https://schema.org',
    '@type': 'Blog',
    name: `${SITE_NAME} Blog`,
    description: BLOG_DESCRIPTION,
    url: `${SITE_URL}/blog`,
    publisher,
    blogPost: posts.map((post) => ({
      '@type': 'BlogPosting',
      headline: post.title,
      description: post.excerpt,
      datePublished: post.date,
      dateModified: post.date,
      image: post.imageUrl,
      url: post.url,
      author: {
        '@type': 'Person',
        name: post.author.name,
      },
      publisher,
    })),
  };
}

function buildBlogBreadcrumbsJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
      { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE_URL}/blog` },
    ],
  };
}

function buildPostJsonLd(post) {
  const publisher = {
    '@type': 'Organization',
    name: SITE_NAME,
    url: SITE_URL,
    logo: { '@type': 'ImageObject', url: `${SITE_URL}/assets/logo.svg` },
  };

  return {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: post.title,
    description: post.excerpt,
    datePublished: post.date,
    dateModified: post.date,
    image: post.imageUrl,
    url: post.url,
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': post.url,
    },
    author: {
      '@type': 'Person',
      name: post.author.name,
    },
    publisher,
  };
}

function buildPostBreadcrumbsJsonLd(post) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
      { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE_URL}/blog` },
      { '@type': 'ListItem', position: 3, name: post.title, item: post.url },
    ],
  };
}

function renderIndexCard(post, index) {
  const loading = index < 2 ? 'eager' : 'lazy';
  return `        <article
          class="blog-card group bg-surface-container-low rounded-2xl overflow-hidden transition-shadow duration-300"
          data-slug="${escapeAttr(post.slug)}"
          data-url="${escapeAttr(post.url)}"
        >
          <a
            href="${escapeAttr(post.pathname)}"
            class="block aspect-[16/9] overflow-hidden bg-surface-container-lowest"
          >
            <img
              class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
              src="${escapeAttr(post.imagePath)}"
              width="900"
              height="506"
              alt="${escapeAttr(post.title)}"
              loading="${loading}"
            />
          </a>
          <div class="p-6 md:p-8">
            <div class="flex items-center gap-2 text-sm text-outline tracking-wide mb-3 flex-wrap">
              <time datetime="${escapeAttr(post.date)}">${escapeHtml(post.formattedDate)}</time>
              <span aria-hidden="true">·</span>
              <span class="flex items-center gap-2">
                <img
                  class="blog-author-avatar"
                  src="${escapeAttr(post.avatarPath)}"
                  alt="${escapeAttr(post.author.name)}"
                  width="36"
                  height="36"
                  loading="lazy"
                />
                <span>${escapeHtml(post.author.name)}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span>${escapeHtml(post.readingTime)}</span>
            </div>
            <h2
              class="text-xl md:text-2xl font-display font-bold text-on-surface mb-3 group-hover:text-primary transition-colors"
            >
              <a href="${escapeAttr(post.pathname)}" class="hover:underline"
                >${escapeHtml(post.title)}</a
              >
            </h2>
            <div class="text-on-surface-variant leading-relaxed">
              <div class="blog-excerpt">${escapeHtml(post.excerpt)}</div>
            </div>
            <div class="mt-4 flex flex-wrap items-center gap-4">
              <a
                href="${escapeAttr(post.pathname)}"
                class="inline-flex items-center gap-2 text-primary font-semibold hover:text-primary-container transition-colors"
              >
                <span>Read article</span>
                <span class="material-symbols-outlined text-sm" aria-hidden="true"
                  >arrow_forward</span
                >
              </a>
              <button
                type="button"
                class="blog-share-link text-sm text-on-surface-variant hover:text-primary transition-colors inline-flex items-center gap-1"
                data-url="${escapeAttr(post.url)}"
              >
                <span class="material-symbols-outlined text-base" aria-hidden="true">link</span>
                <span>Copy link</span>
              </button>
            </div>
          </div>
        </article>`;
}

export function renderBlogIndexHtml(posts) {
  const jsonLdScripts = `    <script id="ld-blog" type="application/ld+json">
${serializeJsonLd(buildBlogJsonLd(posts))}
    </script>
    <script id="ld-breadcrumbs" type="application/ld+json">
${serializeJsonLd(buildBlogBreadcrumbsJsonLd())}
    </script>`;

  const head = renderHead({
    title: `${SITE_NAME} Blog — Dev Notes, Releases & Self-Hosting`,
    description: BLOG_DESCRIPTION,
    canonicalUrl: `${SITE_URL}/blog`,
    ogType: 'website',
    imageUrl: `${SITE_URL}/${DEFAULT_BLOG_IMAGE}`,
    imageAlt: 'Yotara blog editorial cover artwork',
    jsonLdScripts,
  });

  const cardsHtml = posts.map((post, idx) => renderIndexCard(post, idx)).join('\n');

  return `<!doctype html>
<html class="light" lang="en">
${head}
  <body
    class="bg-surface text-on-surface font-body antialiased min-h-screen flex flex-col selection:bg-primary-fixed selection:text-on-primary-fixed"
  >
    <a class="skip-link" href="#main-content">Skip to main content</a>

${renderNav()}

    <main id="main-content" class="flex-grow pt-24 pb-24 px-4 sm:px-6 lg:px-8">
      <header class="max-w-4xl mx-auto pb-12 pt-12">
        <h1 class="text-5xl md:text-6xl font-display font-bold text-on-surface tracking-tight">
          Blog
        </h1>
      </header>

      <div id="blog-container" class="max-w-4xl mx-auto space-y-8">
${cardsHtml}
      </div>
    </main>

${renderFooter()}

    <script src="/js/scripts.js"></script>
    <script src="/js/blog.js"></script>
  </body>
</html>
`;
}

export function renderPostHtml(post, prevPost, nextPost) {
  const jsonLdScripts = `    <script id="ld-post" type="application/ld+json">
${serializeJsonLd(buildPostJsonLd(post))}
    </script>
    <script id="ld-breadcrumbs" type="application/ld+json">
${serializeJsonLd(buildPostBreadcrumbsJsonLd(post))}
    </script>`;

  const head = renderHead({
    title: `${post.title} — ${SITE_NAME}`,
    description: post.excerpt,
    canonicalUrl: post.url,
    ogType: 'article',
    imageUrl: post.imageUrl,
    imageAlt: post.title,
    publishedTime: post.date,
    authorName: post.author.name,
    jsonLdScripts,
  });

  const paragraphsHtml = post.content
    .map((paragraph) => `            <p>${escapeHtml(paragraph.trim())}</p>`)
    .join('\n');

  const neighborLinks = [];
  if (prevPost) {
    neighborLinks.push(`          <a
            href="${escapeAttr(prevPost.pathname)}"
            class="text-sm text-primary font-semibold hover:underline inline-flex items-center gap-1"
          >
            <span class="material-symbols-outlined text-base" aria-hidden="true">arrow_back</span>
            <span>Newer: ${escapeHtml(prevPost.title)}</span>
          </a>`);
  }
  if (nextPost) {
    neighborLinks.push(`          <a
            href="${escapeAttr(nextPost.pathname)}"
            class="text-sm text-primary font-semibold hover:underline inline-flex items-center gap-1"
          >
            <span>Older: ${escapeHtml(nextPost.title)}</span>
            <span class="material-symbols-outlined text-base" aria-hidden="true"
              >arrow_forward</span
            >
          </a>`);
  }

  const neighborNav =
    neighborLinks.length > 0
      ? `\n      <nav
        aria-label="More blog posts"
        class="max-w-4xl mx-auto pt-8 flex flex-wrap justify-between items-center gap-4"
      >
${neighborLinks.join('\n')}
      </nav>`
      : '';

  return `<!doctype html>
<html class="light" lang="en">
${head}
  <body
    class="bg-surface text-on-surface font-body antialiased min-h-screen flex flex-col selection:bg-primary-fixed selection:text-on-primary-fixed"
  >
    <a class="skip-link" href="#main-content">Skip to main content</a>

${renderNav()}

    <main id="main-content" class="flex-grow pt-24 pb-24 px-4 sm:px-6 lg:px-8">
      <div class="max-w-4xl mx-auto pt-12 mb-6">
        <a
          href="/blog"
          class="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline"
        >
          <span class="material-symbols-outlined text-base" aria-hidden="true">arrow_back</span>
          <span>All posts</span>
        </a>
      </div>

      <article
        class="blog-card max-w-4xl mx-auto bg-surface-container-low rounded-2xl overflow-hidden"
      >
        <div class="aspect-[16/9] overflow-hidden bg-surface-container-lowest">
          <img
            class="w-full h-full object-cover"
            src="${escapeAttr(post.imagePath)}"
            width="900"
            height="506"
            alt="${escapeAttr(post.title)}"
          />
        </div>
        <div class="p-6 md:p-8">
          <div class="flex items-center gap-2 text-sm text-outline tracking-wide mb-4 flex-wrap">
            <time datetime="${escapeAttr(post.date)}">${escapeHtml(post.formattedDate)}</time>
            <span aria-hidden="true">·</span>
            <span class="flex items-center gap-2">
              <img
                class="blog-author-avatar"
                src="${escapeAttr(post.avatarPath)}"
                alt="${escapeAttr(post.author.name)}"
                width="36"
                height="36"
              />
              <span>${escapeHtml(post.author.name)}</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>${escapeHtml(post.readingTime)}</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              class="blog-share-link text-sm text-on-surface-variant hover:text-primary transition-colors inline-flex items-center gap-1"
              data-url="${escapeAttr(post.url)}"
            >
              <span class="material-symbols-outlined text-base" aria-hidden="true">link</span>
              <span>Copy link</span>
            </button>
          </div>
          <h1
            class="text-3xl font-display font-bold text-on-surface mb-6 tracking-tight leading-tight"
          >
            ${escapeHtml(post.title)}
          </h1>
          <div class="blog-full text-on-surface-variant leading-relaxed">
            <div class="pt-4 border-t border-outline-variant/20">
${paragraphsHtml}
            </div>
          </div>
        </div>
      </article>${neighborNav}
    </main>

${renderFooter()}

    <script src="/js/scripts.js"></script>
    <script src="/js/blog.js"></script>
  </body>
</html>
`;
}

export function renderSitemapXml(posts) {
  const latestPostDate = posts[0]?.date || '2026-12-06';
  const staticUrls = STATIC_SITEMAP_URLS.map((entry) => ({
    ...entry,
    lastmod: entry.lastmod || latestPostDate,
  }));
  const postUrls = posts.map((post) => ({
    loc: post.url,
    lastmod: post.date,
    changefreq: 'monthly',
    priority: '0.7',
  }));

  const lines = [...staticUrls, ...postUrls].map(
    (entry) =>
      `  <url><loc>${escapeXml(entry.loc)}</loc><lastmod>${escapeXml(entry.lastmod)}</lastmod><changefreq>${escapeXml(entry.changefreq)}</changefreq><priority>${escapeXml(entry.priority)}</priority></url>`,
  );

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${lines.join('\n')}
</urlset>
`;
}

export function renderRssXml(posts) {
  const lastBuildDate = formatRssDate(posts[0]?.date || '2026-12-06');
  const items = posts
    .map(
      (post) => `    <item>
      <title>${escapeXml(post.title)}</title>
      <link>${escapeXml(post.url)}</link>
      <guid isPermaLink="true">${escapeXml(post.url)}</guid>
      <pubDate>${escapeXml(formatRssDate(post.date))}</pubDate>
      <description>${escapeXml(post.excerpt)}</description>
    </item>`,
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${SITE_NAME} Blog</title>
    <link>${SITE_URL}/blog</link>
    <description>${escapeXml(BLOG_DESCRIPTION)}</description>
    <language>en-us</language>
    <lastBuildDate>${escapeXml(lastBuildDate)}</lastBuildDate>
    <atom:link href="${SITE_URL}/rss.xml" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`;
}

export function buildWebsiteBlogArtifacts(websiteDir) {
  const blogJsonPath = resolve(websiteDir, 'data/blog.json');
  const rawPosts = JSON.parse(readFileSync(blogJsonPath, 'utf8'));
  const posts = preparePosts(rawPosts, websiteDir);

  const files = new Map();
  files.set('blog.html', renderBlogIndexHtml(posts));
  files.set('sitemap.xml', renderSitemapXml(posts));
  files.set('rss.xml', renderRssXml(posts));

  posts.forEach((post, idx) => {
    const prevPost = idx > 0 ? posts[idx - 1] : null;
    const nextPost = idx < posts.length - 1 ? posts[idx + 1] : null;
    files.set(`blog/${post.slug}.html`, renderPostHtml(post, prevPost, nextPost));
  });

  return { posts, files };
}

export function checkWebsiteBlogArtifacts(websiteDir) {
  const { files } = buildWebsiteBlogArtifacts(websiteDir);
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

  const blogDir = resolve(websiteDir, 'blog');
  if (existsSync(blogDir)) {
    for (const entry of readdirSync(blogDir)) {
      const relPath = `blog/${entry}`;
      if (!files.has(relPath)) {
        issues.push(`orphaned file in blog/: ${relPath}`);
      }
    }
  }

  return issues;
}

export function writeWebsiteBlogArtifacts(websiteDir) {
  const { posts, files } = buildWebsiteBlogArtifacts(websiteDir);
  const blogDir = resolve(websiteDir, 'blog');
  mkdirSync(blogDir, { recursive: true });

  for (const entry of readdirSync(blogDir)) {
    const relPath = `blog/${entry}`;
    if (!files.has(relPath)) {
      rmSync(resolve(blogDir, entry), { recursive: true, force: true });
    }
  }

  for (const [relPath, content] of files.entries()) {
    const absPath = resolve(websiteDir, relPath);
    mkdirSync(dirname(absPath), { recursive: true });
    writeFileSync(absPath, content);
  }

  return { postsCount: posts.length, filesCount: files.size };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const websiteDir = resolve(root, 'apps/yotara-website');
  const checkOnly = process.argv.includes('--check');

  if (checkOnly) {
    const issues = checkWebsiteBlogArtifacts(websiteDir);
    if (issues.length > 0) {
      console.error('Website blog artifacts are out of sync with data/blog.json:');
      for (const issue of issues) {
        console.error(`  - ${issue}`);
      }
      console.error('Run: pnpm website:blog');
      process.exit(1);
    }
    console.log('Website blog artifacts are up to date.');
  } else {
    const { postsCount, filesCount } = writeWebsiteBlogArtifacts(websiteDir);
    console.log(`Generated ${filesCount} website blog files for ${postsCount} posts.`);
  }
}
