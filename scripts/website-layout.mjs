export const SITE_NAME = 'Yotara';
export const SITE_URL = 'https://yotara.website';
export const DEFAULT_SITE_IMAGE = 'assets/blog/security-hardening.webp';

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

export function renderNav(activePage = 'blog') {
  const idleClass =
    'nav-link text-on-surface-variant hover:text-primary rounded-xl px-4 py-2 font-medium transition-colors hover:bg-surface-container-high/50';
  const activeClass =
    'nav-link nav-link-active text-primary rounded-xl px-4 py-2 font-medium transition-colors hover:bg-surface-container-high/50';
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
            class="${activePage === 'help' ? activeClass : idleClass}"
            href="/help"${activePage === 'help' ? '\n            aria-current="page"' : ''}
            >Help</a
          >
          <a
            class="${activePage === 'blog' ? activeClass : idleClass}"
            href="/blog"${activePage === 'blog' ? '\n            aria-current="page"' : ''}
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

export function renderFooter() {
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
                href="/help"
                >Help &amp; guides</a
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

export function renderHead({
  title,
  description,
  canonicalUrl,
  ogType,
  imageUrl,
  imageAlt,
  imageWidth = 900,
  imageHeight = 506,
  publishedTime,
  authorName,
  extraHeadLinks = '',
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
    />${extraHeadLinks ? `\n${extraHeadLinks}` : ''}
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
    <meta property="og:image:width" content="${escapeAttr(imageWidth)}" />
    <meta property="og:image:height" content="${escapeAttr(imageHeight)}" />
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
