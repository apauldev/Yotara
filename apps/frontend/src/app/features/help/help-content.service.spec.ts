import { provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { LogService } from '../../core/services/log.service';
import {
  HelpContentService,
  HelpManifest,
  isHelpManifest,
  markdownToPlainText,
} from './help-content.service';

const manifest: HelpManifest = {
  categories: [
    { id: 'basics', title: 'Basics', description: 'Start here.' },
    { id: 'advanced', title: 'Advanced', description: 'Go further.' },
  ],
  pages: [
    {
      slug: 'advanced-guide',
      title: 'Advanced guide',
      description: 'Advanced topics.',
      category: 'advanced',
      order: 2,
    },
    {
      slug: 'first-guide',
      title: 'First guide',
      description: 'First steps.',
      category: 'basics',
      order: 1,
    },
    {
      slug: 'second-guide',
      title: 'Second guide',
      description: 'More steps.',
      category: 'basics',
      order: 2,
    },
  ],
};

const markdownBySlug: Record<string, string> = {
  'first-guide': '# First guide\n\nCapture tasks with **labels** and #tags.',
  'second-guide': '# Second guide\n\nPlan your week on the calendar.',
  'advanced-guide': '# Advanced guide\n\nKeyboard shortcuts and search tips.',
};

async function settle(): Promise<void> {
  for (let index = 0; index < 5; index += 1) {
    await Promise.resolve();
  }
}

describe('HelpContentService', () => {
  let service: HelpContentService;
  let httpMock: HttpTestingController;
  let logSpy: jasmine.Spy;
  let warnSpy: jasmine.Spy;

  beforeEach(() => {
    logSpy = jasmine.createSpy('error');
    warnSpy = jasmine.createSpy('warn');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        { provide: LogService, useValue: { error: logSpy, warn: warnSpy } },
      ],
    });

    service = TestBed.inject(HelpContentService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('loads the manifest once, sends skip headers, and exposes sorted groups', async () => {
    const loadPromise = service.loadManifest();
    const request = httpMock.expectOne('/help-content/manifest.json');

    expect(request.request.headers.get('Accept')).toBe('application/json');
    expect(request.request.headers.get('X-Skip-Loading')).toBe('true');
    expect(request.request.headers.get('X-Skip-Error')).toBe('true');

    request.flush(manifest);
    await loadPromise;

    expect(service.loaded()).toBeTrue();
    expect(service.manifest()).toEqual(manifest);
    expect(service.orderedPages().map((page) => page.slug)).toEqual([
      'first-guide',
      'second-guide',
      'advanced-guide',
    ]);
    expect(service.groups().map((group) => group.id)).toEqual(['basics', 'advanced']);
    expect(service.groups()[0].pages.map((page) => page.slug)).toEqual([
      'first-guide',
      'second-guide',
    ]);

    await service.loadManifest();
    httpMock.expectNone('/help-content/manifest.json');
  });

  it('coalesces concurrent manifest loads', async () => {
    const firstLoad = service.loadManifest();
    const secondLoad = service.loadManifest();

    const requests = httpMock.match('/help-content/manifest.json');
    expect(requests).toHaveSize(1);
    requests[0].flush(manifest);
    await Promise.all([firstLoad, secondLoad]);

    expect(service.manifest()).toEqual(manifest);
  });

  it('rejects a manifest with an unexpected shape', async () => {
    const loadPromise = service.loadManifest();
    httpMock.expectOne('/help-content/manifest.json').flush({ categories: [], pages: [] });

    await expectAsync(loadPromise).toBeRejectedWithError(/unexpected shape/);
    expect(service.loaded()).toBeTrue();
    expect(service.manifest()).toBeNull();
    expect(logSpy).toHaveBeenCalled();
  });

  it('loads and caches a guide after the manifest', async () => {
    const loadPromise = service.loadPage('first-guide');

    httpMock.expectOne('/help-content/manifest.json').flush(manifest);
    await settle();
    const markdownRequest = httpMock.expectOne('/help-content/first-guide.md');
    expect(markdownRequest.request.responseType).toBe('text');
    expect(markdownRequest.request.headers.get('X-Skip-Loading')).toBe('true');
    markdownRequest.flush(markdownBySlug['first-guide']);

    const page = await loadPromise;
    expect(page.title).toBe('First guide');
    expect(page.categoryTitle).toBe('Basics');
    expect(page.markdown).toContain('Capture tasks');

    const cached = await service.loadPage('first-guide');
    expect(cached).toEqual(page);
    httpMock.expectNone('/help-content/first-guide.md');
  });

  it('rejects an unknown guide slug without requesting markdown', async () => {
    const loadPromise = service.loadPage('missing-guide');
    httpMock.expectOne('/help-content/manifest.json').flush(manifest);

    await expectAsync(loadPromise).toBeRejectedWithError(/Unknown help guide: missing-guide/);
    httpMock.expectNone('/help-content/missing-guide.md');
  });

  it('returns no results for an empty query without fetching', async () => {
    expect(await service.search('   ')).toEqual([]);
    httpMock.expectNone('/help-content/manifest.json');
  });

  it('builds the search index from all guides and ranks title matches first', async () => {
    const manifestPromise = service.loadManifest();
    httpMock.expectOne('/help-content/manifest.json').flush(manifest);
    await manifestPromise;

    for (const [slug, markdown] of Object.entries(markdownBySlug)) {
      const pagePromise = service.loadPage(slug);
      await settle();
      httpMock.expectOne(`/help-content/${slug}.md`).flush(markdown);
      await pagePromise;
    }

    const results = await service.search('first');
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].slug).toBe('first-guide');
    expect(results[0].title).toBe('First guide');
    expect(results[0].categoryTitle).toBe('Basics');

    const shortcutResults = await service.search('shortcuts');
    expect(shortcutResults.map((result) => result.slug)).toContain('advanced-guide');
  });

  it('keeps search working when an individual guide fails to load', async () => {
    const searchPromise = service.search('first');
    httpMock.expectOne('/help-content/manifest.json').flush(manifest);
    await settle();
    httpMock.expectOne('/help-content/first-guide.md').flush(markdownBySlug['first-guide']);
    httpMock.expectOne('/help-content/second-guide.md').flush(markdownBySlug['second-guide']);
    httpMock
      .expectOne('/help-content/advanced-guide.md')
      .flush('Server error', { status: 500, statusText: 'Server Error' });

    const results = await searchPromise;
    expect(results.map((result) => result.slug)).toContain('first-guide');
    expect(warnSpy).toHaveBeenCalled();
  });

  it('validates manifest shapes and strips markdown for search text', () => {
    expect(isHelpManifest(manifest)).toBeTrue();
    expect(isHelpManifest({ categories: manifest.categories, pages: [] })).toBeFalse();
    expect(isHelpManifest(null)).toBeFalse();
    expect(isHelpManifest({ categories: manifest.categories, pages: [{ slug: 'x' }] })).toBeFalse();

    expect(
      markdownToPlainText('## Heading\n\nUse **bold** and [a link](https://example.com).'),
    ).toBe('Heading Use bold and a link.');
    expect(markdownToPlainText('```js\nconst value = 1;\n```')).toBe('const value = 1;');
    expect(markdownToPlainText('| Keys | Action |\n|:---|:---|\n| `Q` | Quick capture |')).toBe(
      'Keys Action Q Quick capture',
    );
  });
});
