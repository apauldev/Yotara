import assert from 'node:assert/strict';
import test from 'node:test';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  checkWebsiteBlogArtifacts,
  preparePosts,
  renderBlogIndexHtml,
  renderPostHtml,
  renderRssXml,
  renderSitemapXml,
  slugFor,
  writeWebsiteBlogArtifacts,
} from './generate-website-blog.mjs';
import { loadHelpContent } from './help-content.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const websiteDir = resolve(root, 'apps/yotara-website');

test('generated website blog files are up to date with data/blog.json', () => {
  const issues = checkWebsiteBlogArtifacts(websiteDir);
  assert.deepEqual(
    issues,
    [],
    `Website blog artifacts are out of sync (${issues.join('; ')}). Run "pnpm website:blog".`,
  );
});

test('slugFor creates clean lowercase URL slugs', () => {
  assert.equal(slugFor('Why SQLite?'), 'why-sqlite');
  assert.equal(
    slugFor('A Quiet Month Locking All the Side Doors'),
    'a-quiet-month-locking-all-the-side-doors',
  );
  assert.equal(slugFor('Type It Like You Say It'), 'type-it-like-you-say-it');
});

test('preparePosts rejects duplicate slugs and missing images', () => {
  assert.throws(
    () =>
      preparePosts([
        { date: '2026-07-08', title: 'Same Title', image: 'assets/logo.svg', content: ['One'] },
        { date: '2026-07-07', title: 'Same Title!', image: 'assets/logo.svg', content: ['Two'] },
      ]),
    /Duplicate blog slug/,
  );

  assert.throws(
    () =>
      preparePosts(
        [
          {
            date: '2026-07-08',
            title: 'Missing Img',
            image: 'assets/does-not-exist.webp',
            content: ['One'],
          },
        ],
        websiteDir,
      ),
    /Missing blog image/,
  );
});

test('rendered index, post, sitemap, and rss include crawlable links and canonical metadata', () => {
  const raw = JSON.parse(readFileSync(resolve(websiteDir, 'data/blog.json'), 'utf8'));
  const posts = preparePosts(raw, websiteDir);

  const indexHtml = renderBlogIndexHtml(posts);
  for (const post of posts) {
    assert.ok(
      indexHtml.includes(`href="${post.pathname}"`),
      `blog.html should link to ${post.pathname}`,
    );
  }
  assert.ok(!indexHtml.includes('blog-full hidden'), 'blog.html must not hide full posts');
  assert.ok(
    !indexHtml.includes('class="page-btn'),
    'blog.html must not gate posts behind JS buttons',
  );

  const sample = posts[0];
  const postHtml = renderPostHtml(sample, null, posts[1]);
  assert.ok(postHtml.includes(`<link rel="canonical" href="${sample.url}" />`));
  assert.ok(postHtml.includes(`<meta property="og:type" content="article" />`));
  assert.ok(postHtml.includes(sample.content[0].trim().slice(0, 40)));

  const sitemap = renderSitemapXml(posts);
  assert.ok(sitemap.includes('<loc>https://yotara.website/blog</loc>'));
  for (const post of posts) {
    assert.ok(sitemap.includes(`<loc>${post.url}</loc>`));
  }

  const rss = renderRssXml(posts);
  assert.ok(rss.includes('<rss version="2.0"'));
  for (const post of posts) {
    assert.ok(rss.includes(`<link>${post.url}</link>`));
  }
});

test('sitemap includes the help center and every help guide', () => {
  const raw = JSON.parse(readFileSync(resolve(websiteDir, 'data/blog.json'), 'utf8'));
  const posts = preparePosts(raw, websiteDir);
  const { pages, updated } = loadHelpContent();
  const sitemap = renderSitemapXml(posts, pages, updated || undefined);

  assert.ok(
    sitemap.includes(`<loc>https://yotara.website/help</loc><lastmod>${updated}</lastmod>`),
  );
  for (const page of pages) {
    assert.ok(
      sitemap.includes(
        `<loc>https://yotara.website/help/${page.slug}</loc><lastmod>${updated}</lastmod>`,
      ),
    );
  }
});

test('preparePosts preserves absolute image and author avatar URLs', () => {
  const remoteImage = 'https://cdn.example/cover.webp';
  const remoteAvatar = 'https://cdn.example/avatar.jpg';
  const [post] = preparePosts(
    [
      {
        date: '2026-12-08',
        title: 'Remote Assets',
        image: remoteImage,
        author: { name: 'apauldev', avatar: remoteAvatar },
        content: ['Paragraph one.'],
      },
    ],
    websiteDir,
  );

  assert.equal(post.imagePath, remoteImage);
  assert.equal(post.imageUrl, remoteImage);
  assert.equal(post.avatarPath, remoteAvatar);

  const indexHtml = renderBlogIndexHtml([post]);
  assert.ok(indexHtml.includes(`src="${remoteImage}"`));
  assert.ok(indexHtml.includes(`src="${remoteAvatar}"`));
  assert.ok(!indexHtml.includes(`/https://`));

  const postHtml = renderPostHtml(post, null, null);
  assert.ok(postHtml.includes(`src="${remoteImage}"`));
  assert.ok(postHtml.includes(`src="${remoteAvatar}"`));
  assert.ok(!postHtml.includes(`/https://`));
});

test('writeWebsiteBlogArtifacts removes orphaned post files and passes check', () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'yotara-blog-gen-'));
  try {
    cpSync(resolve(websiteDir, 'data'), resolve(tempDir, 'data'), { recursive: true });
    cpSync(resolve(websiteDir, 'assets'), resolve(tempDir, 'assets'), { recursive: true });

    writeWebsiteBlogArtifacts(tempDir);
    assert.deepEqual(checkWebsiteBlogArtifacts(tempDir), []);

    writeFileSync(resolve(tempDir, 'blog/old-deleted-post.html'), '<html></html>');
    const orphanIssues = checkWebsiteBlogArtifacts(tempDir);
    assert.ok(
      orphanIssues.some((msg) =>
        msg.includes('orphaned file in blog/: blog/old-deleted-post.html'),
      ),
    );

    writeWebsiteBlogArtifacts(tempDir);
    assert.deepEqual(checkWebsiteBlogArtifacts(tempDir), []);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});
