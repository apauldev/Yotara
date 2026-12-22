import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

export const DEFAULT_HELP_CONTENT_DIR = resolve(__dirname, '../apps/frontend/public/help-content');

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function nonEmptyString(value, label) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Help manifest: ${label} must be a non-empty string.`);
  }
  return value.trim();
}

function slugValue(value, label) {
  const slug = nonEmptyString(value, label);
  if (!SLUG_PATTERN.test(slug)) {
    throw new Error(
      `Help manifest: ${label} "${slug}" must use lowercase letters, numbers, and hyphens.`,
    );
  }
  return slug;
}

export function validateHelpManifest(rawManifest) {
  if (!rawManifest || typeof rawManifest !== 'object' || Array.isArray(rawManifest)) {
    throw new Error('Help manifest must be a JSON object with "categories" and "pages".');
  }
  if (!Array.isArray(rawManifest.categories) || rawManifest.categories.length === 0) {
    throw new Error('Help manifest: "categories" must be a non-empty array.');
  }
  if (!Array.isArray(rawManifest.pages) || rawManifest.pages.length === 0) {
    throw new Error('Help manifest: "pages" must be a non-empty array.');
  }

  const categories = [];
  const categoryIds = new Set();
  rawManifest.categories.forEach((raw, index) => {
    const label = `categories[${index}]`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error(`Help manifest: ${label} must be an object.`);
    }
    const id = slugValue(raw.id, `${label}.id`);
    if (categoryIds.has(id)) {
      throw new Error(`Help manifest: duplicate category id "${id}".`);
    }
    categoryIds.add(id);
    categories.push({
      id,
      title: nonEmptyString(raw.title, `${label}.title`),
      description: nonEmptyString(raw.description, `${label}.description`),
    });
  });

  const pages = [];
  const slugs = new Set();
  const ordersByCategory = new Map();
  rawManifest.pages.forEach((raw, index) => {
    const label = `pages[${index}]`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error(`Help manifest: ${label} must be an object.`);
    }
    const slug = slugValue(raw.slug, `${label}.slug`);
    if (slugs.has(slug)) {
      throw new Error(`Help manifest: duplicate page slug "${slug}".`);
    }
    slugs.add(slug);
    const category = nonEmptyString(raw.category, `${label}.category`);
    if (!categoryIds.has(category)) {
      throw new Error(`Help manifest: page "${slug}" references unknown category "${category}".`);
    }
    if (!Number.isInteger(raw.order) || raw.order < 1) {
      throw new Error(`Help manifest: page "${slug}" order must be a positive integer.`);
    }
    const orders = ordersByCategory.get(category) ?? new Set();
    if (orders.has(raw.order)) {
      throw new Error(`Help manifest: duplicate order ${raw.order} in category "${category}".`);
    }
    orders.add(raw.order);
    ordersByCategory.set(category, orders);
    pages.push({
      slug,
      title: nonEmptyString(raw.title, `${label}.title`),
      description: nonEmptyString(raw.description, `${label}.description`),
      category,
      order: raw.order,
    });
  });

  for (const category of categories) {
    if (!ordersByCategory.has(category.id)) {
      throw new Error(`Help manifest: category "${category.id}" has no pages.`);
    }
  }

  const categoryIndex = new Map(categories.map((category, index) => [category.id, index]));
  const categoryTitles = new Map(categories.map((category) => [category.id, category.title]));
  pages.sort(
    (a, b) => categoryIndex.get(a.category) - categoryIndex.get(b.category) || a.order - b.order,
  );

  let updated = null;
  if (rawManifest.updated !== undefined) {
    const value = nonEmptyString(rawManifest.updated, 'updated');
    if (!ISO_DATE_PATTERN.test(value)) {
      throw new Error(`Help manifest: "updated" must be an ISO date (YYYY-MM-DD), got "${value}".`);
    }
    updated = value;
  }

  return {
    updated,
    categories,
    pages: pages.map((page) => ({ ...page, categoryTitle: categoryTitles.get(page.category) })),
  };
}

export function loadHelpContent(contentDir = DEFAULT_HELP_CONTENT_DIR) {
  const manifestPath = resolve(contentDir, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error(`Help manifest not found: ${manifestPath}`);
  }
  let rawManifest;
  try {
    rawManifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (error) {
    throw new Error(`Could not parse help manifest ${manifestPath}: ${error.message}`);
  }
  const { updated, categories, pages } = validateHelpManifest(rawManifest);
  const expectedMarkdown = new Set(pages.map((page) => `${page.slug}.md`));

  for (const entry of readdirSync(contentDir).sort()) {
    if (entry === 'manifest.json' || entry === '.DS_Store') continue;
    if (expectedMarkdown.has(entry)) continue;
    throw new Error(
      `Help content directory contains "${entry}", which is not listed in manifest.json.`,
    );
  }

  for (const page of pages) {
    const markdownPath = resolve(contentDir, `${page.slug}.md`);
    if (!existsSync(markdownPath)) {
      throw new Error(`Help page "${page.slug}" is missing ${page.slug}.md.`);
    }
    const markdown = readFileSync(markdownPath, 'utf8').trim();
    if (!markdown) {
      throw new Error(`Help page "${page.slug}" has an empty ${page.slug}.md.`);
    }
    page.markdown = markdown;
  }

  return { updated, categories, pages };
}
