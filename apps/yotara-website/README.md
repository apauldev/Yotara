# Yotara Website

The static marketing site at [yotara.website](https://yotara.website).

Plain HTML, CSS, and JavaScript — no framework, no build step, and no package
manifest. Open a page in a browser, or serve the directory, and it works.

## Pages

| File | Path |
|:---|:---|
| `index.html` | `/` — landing page |
| `features.html` | `/features` |
| `install.html` | `/install` — install instructions for the public site |
| `help.html` | `/help` — generated help center index from `apps/frontend/public/help-content/` |
| `help/<slug>.html` | `/help/<slug>` — generated help guides |
| `blog.html` | `/blog` — generated blog index from `data/blog.json` |
| `blog/<slug>.html` | `/blog/<slug>` — generated static post pages from `data/blog.json` |
| `privacy/index.html` | `/privacy` |
| `404.html` | Not-found page |

## Content

- `data/blog.json` — every blog post, as an array of `{date, title, image, author, excerpt, content}`. Post images live in `assets/blog/`. After editing this file, run `pnpm website:blog` from the repo root to regenerate `blog.html`, `blog/<slug>.html`, `sitemap.xml`, and `rss.xml`.
- `../frontend/public/help-content/` — the canonical help guides. `manifest.json` owns categories plus page titles, descriptions, and order; each `<slug>.md` holds the Markdown body for that page. After editing, run `pnpm website:help` to regenerate `help.html`, `help/<slug>.html`, `help/<slug>.md` (clean Markdown alternates for AI readers), `llms.txt`, `help/search-index.json`, and the vendored MiniSearch bundle at `js/minisearch.js`. `pnpm website:content` runs both generators (and refreshes `sitemap.xml`, which includes `/help` and every guide); `pnpm website:content:check` verifies everything is in sync for CI.
- `js/help.js` — help search box: loads `/help/search-index.json`, builds a MiniSearch index in the browser, and shows ranked results with keyboard navigation
- `js/blog.js` — redirects legacy `/blog#<slug>` links and handles `Copy link` buttons
- `js/scripts.js` — shared page behaviour
- `css/` — styles
- `assets/` — images, fonts, and the logo

## Deployment

Hosted on Cloudflare Pages, which reads two conventions from this directory:

- `_headers` — response headers applied to every route (nosniff, DENY framing, strict-origin-when-cross-origin referrer policy, same-origin COOP)
- `functions/api/stars.js` — a Pages Function serving `GET /api/stars`, which proxies the GitHub star count with a one-hour in-memory cache. It uses an optional `GITHUB_TOKEN` environment variable; without it, the unauthenticated GitHub rate limit applies server-side. **Important:** in Cloudflare Pages settings, set the project's **Root directory** to `apps/yotara-website` (and Build output directory `.`) so Cloudflare discovers `functions/api/stars.js` instead of looking at the monorepo root.

`robots.txt`, `sitemap.xml`, and `rss.xml` are served as-is (`sitemap.xml` and `rss.xml` are updated by `pnpm website:blog`; `pnpm website:content` updates both and includes `/help` plus every guide in `sitemap.xml` — update `STATIC_SITEMAP_URLS` in `scripts/generate-website-blog.mjs` when adding another top-level page). Help page titles, descriptions, and the sitemap `updated` date live in `../frontend/public/help-content/manifest.json` (with `DEFAULT_HELP_SITEMAP_LASTMOD` in `scripts/generate-website-blog.mjs` as a fallback); `help/` is generated output — edit `../frontend/public/help-content/` instead.

Cloudflare Pages serves `/help` and `/help/<slug>` as pretty URLs. When previewing with a plain static server (below), request the `.html` paths directly.

## Release version badge

The footer badge and the `softwareVersion` JSON-LD value in `index.html` are
written by [`scripts/sync-website-version.mjs`](../../scripts/sync-website-version.mjs).
That script runs automatically during releases via the `postbump` hook in
[`.versionrc.json`](../../.versionrc.json), so the footer tracks the monorepo
version without manual edits. `commitAll` is enabled there so the stamped
`index.html` is included in the release commit — the hook stages the file, and
without `commitAll` `commit-and-tag-version` would commit only `package.json`
and `CHANGELOG.md`, silently dropping the stamp.

The same script stamps the image tags in
[`docker-compose.selfhost.yml`](../../docker-compose.selfhost.yml) — the compose
file the install page tells self-hosters to curl. A stale tag there would serve
an old build to every new self-hoster, which is exactly how
`docker-compose.hub.yml` ended up pinned eight releases behind. Do not hand-edit
either file; they are overwritten at the next release.

Do not hand-edit the version badge — it will be overwritten at the next release.
[`scripts/sync-website-version.test.mjs`](../../scripts/sync-website-version.test.mjs)
fails CI when the badge, `softwareVersion`, or the compose image tags drift from
the root `package.json`.

## Local preview

Any static server works:

```bash
cd apps/yotara-website
python3 -m http.server 8080
# Then open http://localhost:8080
```

The `/api/stars` function only runs on Cloudflare Pages, so the star count will
not resolve locally. That is expected.

There is no test suite for this app itself; the version-drift test in
`scripts/sync-website-version.test.mjs` runs with `pnpm test` in CI and fails
when the badge or `softwareVersion` is out of date.
