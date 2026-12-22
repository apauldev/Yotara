import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import MiniSearch from 'minisearch';

import { LogService } from '../../core/services/log.service';

export interface HelpCategory {
  readonly id: string;
  readonly title: string;
  readonly description: string;
}

export interface HelpPageMeta {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly category: string;
  readonly order: number;
}

export interface HelpManifest {
  readonly categories: readonly HelpCategory[];
  readonly pages: readonly HelpPageMeta[];
}

export interface HelpPage extends HelpPageMeta {
  readonly markdown: string;
  readonly categoryTitle: string;
}

export interface HelpGroup extends HelpCategory {
  readonly pages: readonly HelpPageMeta[];
}

export interface HelpSearchResult {
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly categoryTitle: string;
}

type HelpSearchRecord = {
  slug: string;
  title: string;
  description: string;
  categoryTitle: string;
  body: string;
};

const SKIP_HEADERS: Readonly<Record<string, string>> = {
  'X-Skip-Loading': 'true',
  'X-Skip-Error': 'true',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isHelpCategory(value: unknown): value is HelpCategory {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value['id']) &&
    isNonEmptyString(value['title']) &&
    isNonEmptyString(value['description'])
  );
}

function isHelpPageMeta(value: unknown): value is HelpPageMeta {
  if (!isRecord(value)) return false;
  const order = value['order'];
  return (
    isNonEmptyString(value['slug']) &&
    isNonEmptyString(value['title']) &&
    isNonEmptyString(value['description']) &&
    isNonEmptyString(value['category']) &&
    typeof order === 'number' &&
    Number.isInteger(order) &&
    order > 0
  );
}

export function isHelpManifest(value: unknown): value is HelpManifest {
  if (!isRecord(value)) return false;
  const categories = value['categories'];
  const pages = value['pages'];
  return (
    Array.isArray(categories) &&
    categories.length > 0 &&
    categories.every(isHelpCategory) &&
    Array.isArray(pages) &&
    pages.length > 0 &&
    pages.every(isHelpPageMeta)
  );
}

export function markdownToPlainText(markdown: string): string {
  return markdown
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, ' $1 ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/gm, ' ')
    .replace(/\|/g, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/[*_`>~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

@Injectable({ providedIn: 'root' })
export class HelpContentService {
  private readonly http = inject(HttpClient);
  private readonly log = inject(LogService);

  private readonly manifestState = signal<HelpManifest | null>(null);
  private readonly loadedState = signal(false);
  private manifestPromise: Promise<HelpManifest> | null = null;
  private readonly pagePromises = new Map<string, Promise<HelpPage>>();
  private searchIndexPromise: Promise<MiniSearch<HelpSearchRecord>> | null = null;

  readonly manifest = this.manifestState.asReadonly();
  readonly loaded = this.loadedState.asReadonly();

  readonly categories = computed<readonly HelpCategory[]>(
    () => this.manifestState()?.categories ?? [],
  );

  readonly orderedPages = computed<readonly HelpPageMeta[]>(() => {
    const manifest = this.manifestState();
    if (!manifest) return [];
    const categoryIndex = new Map(
      manifest.categories.map((category, index) => [category.id, index]),
    );
    return [...manifest.pages].sort(
      (left, right) =>
        (categoryIndex.get(left.category) ?? 0) - (categoryIndex.get(right.category) ?? 0) ||
        left.order - right.order,
    );
  });

  readonly groups = computed<readonly HelpGroup[]>(() => {
    const pages = this.orderedPages();
    return this.categories().map((category) => ({
      ...category,
      pages: pages.filter((page) => page.category === category.id),
    }));
  });

  loadManifest(): Promise<HelpManifest> {
    const current = this.manifestState();
    if (current) return Promise.resolve(current);
    if (this.manifestPromise) return this.manifestPromise;

    this.manifestPromise = firstValueFrom(
      this.http.get<unknown>('/help-content/manifest.json', {
        headers: { Accept: 'application/json', ...SKIP_HEADERS },
      }),
    )
      .then((value) => {
        if (!isHelpManifest(value)) {
          throw new Error('Help manifest has an unexpected shape.');
        }
        this.manifestState.set(value);
        return value;
      })
      .catch((error: unknown) => {
        this.log.error('Failed to load the help manifest', error, 'HelpContentService');
        throw error;
      })
      .finally(() => {
        this.loadedState.set(true);
        this.manifestPromise = null;
      });

    return this.manifestPromise;
  }

  loadPage(slug: string): Promise<HelpPage> {
    const cached = this.pagePromises.get(slug);
    if (cached) return cached;

    const request = (async () => {
      const manifest = await this.loadManifest();
      const meta = manifest.pages.find((page) => page.slug === slug);
      if (!meta) {
        throw new Error(`Unknown help guide: ${slug}`);
      }
      const markdown = await firstValueFrom(
        this.http.get(`/help-content/${slug}.md`, {
          responseType: 'text',
          headers: SKIP_HEADERS,
        }),
      );
      if (typeof markdown !== 'string' || markdown.trim().length === 0) {
        throw new Error(`Help guide "${slug}" is empty.`);
      }
      const categoryTitle =
        manifest.categories.find((category) => category.id === meta.category)?.title ??
        meta.category;
      return { ...meta, markdown, categoryTitle };
    })();

    this.pagePromises.set(slug, request);
    request.catch(() => {
      this.pagePromises.delete(slug);
    });
    return request;
  }

  async search(query: string): Promise<readonly HelpSearchResult[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const index = await this.ensureSearchIndex();
    const manifest = this.manifestState();
    const results: HelpSearchResult[] = [];

    for (const match of index.search(trimmed)) {
      const slug = typeof match.id === 'string' ? match.id : '';
      const meta = manifest?.pages.find((page) => page.slug === slug);
      if (!meta) continue;
      const categoryTitle =
        manifest?.categories.find((category) => category.id === meta.category)?.title ??
        meta.category;
      results.push({
        slug: meta.slug,
        title: meta.title,
        description: meta.description,
        categoryTitle,
      });
      if (results.length >= 8) break;
    }
    return results;
  }

  private ensureSearchIndex(): Promise<MiniSearch<HelpSearchRecord>> {
    if (this.searchIndexPromise) return this.searchIndexPromise;

    this.searchIndexPromise = (async () => {
      const manifest = await this.loadManifest();
      const settled = await Promise.allSettled(
        manifest.pages.map((page) => this.loadPage(page.slug)),
      );
      const pages: HelpPage[] = [];
      let firstError: unknown = null;
      for (const result of settled) {
        if (result.status === 'fulfilled') {
          pages.push(result.value);
        } else if (firstError === null) {
          firstError = result.reason;
        }
      }
      if (pages.length === 0) {
        throw firstError ?? new Error('No help guides could be loaded.');
      }
      if (firstError !== null) {
        this.log.warn(
          'Some help guides failed to load while building the search index',
          firstError,
          'HelpContentService',
        );
      }
      const index = new MiniSearch<HelpSearchRecord>({
        idField: 'slug',
        fields: ['title', 'description', 'body'],
        storeFields: ['title', 'description', 'categoryTitle'],
        searchOptions: { prefix: true, fuzzy: 0.2, boost: { title: 3, description: 2 } },
      });
      index.addAll(
        pages.map((page) => ({
          slug: page.slug,
          title: page.title,
          description: page.description,
          categoryTitle: page.categoryTitle,
          body: markdownToPlainText(page.markdown),
        })),
      );
      return index;
    })().catch((error: unknown) => {
      this.searchIndexPromise = null;
      this.log.error('Failed to build the help search index', error, 'HelpContentService');
      throw error;
    });

    return this.searchIndexPromise;
  }
}
