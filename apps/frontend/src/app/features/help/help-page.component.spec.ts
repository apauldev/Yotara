import { computed, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  ActivatedRoute,
  ParamMap,
  Router,
  convertToParamMap,
  provideRouter,
} from '@angular/router';
import { provideMarkdown } from 'ngx-markdown';
import { BehaviorSubject } from 'rxjs';

import {
  HelpContentService,
  HelpGroup,
  HelpManifest,
  HelpPage,
  HelpSearchResult,
} from './help-content.service';
import { HelpPageComponent } from './help-page.component';

const manifest: HelpManifest = {
  categories: [{ id: 'basics', title: 'Basics', description: 'Start here.' }],
  pages: [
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

const pagesBySlug: Record<string, HelpPage> = {
  'first-guide': {
    ...manifest.pages[0],
    categoryTitle: 'Basics',
    markdown:
      '## First steps\n\nHello **world** and see [all guides](/help), [the next guide](/help/second-guide), or [an external page](https://example.com).',
  },
  'second-guide': {
    ...manifest.pages[1],
    categoryTitle: 'Basics',
    markdown: '## More steps\n\nSecond guide body.',
  },
};

const searchResults: readonly HelpSearchResult[] = [
  {
    slug: 'second-guide',
    title: 'Second guide',
    description: 'More steps.',
    categoryTitle: 'Basics',
  },
];

type HelpContentStub = Pick<
  HelpContentService,
  | 'manifest'
  | 'loaded'
  | 'categories'
  | 'orderedPages'
  | 'groups'
  | 'loadManifest'
  | 'loadPage'
  | 'search'
>;

describe('HelpPageComponent', () => {
  let paramMap: BehaviorSubject<ParamMap>;
  let contentStub: HelpContentStub;

  function configure(slug?: string): void {
    paramMap = new BehaviorSubject<ParamMap>(convertToParamMap(slug ? { slug } : {}));
    contentStub = {
      manifest: signal<HelpManifest | null>(manifest),
      loaded: signal(true),
      categories: computed(() => manifest.categories),
      orderedPages: computed(() => manifest.pages),
      groups: computed<readonly HelpGroup[]>(() => [
        { ...manifest.categories[0], pages: manifest.pages },
      ]),
      loadManifest: jasmine.createSpy('loadManifest').and.resolveTo(manifest),
      loadPage: jasmine.createSpy('loadPage').and.callFake((pageSlug: string) => {
        const page = pagesBySlug[pageSlug];
        return page ? Promise.resolve(page) : Promise.reject(new Error('missing'));
      }),
      search: jasmine.createSpy('search').and.resolveTo(searchResults),
    };

    TestBed.configureTestingModule({
      imports: [HelpPageComponent],
      providers: [
        provideMarkdown(),
        provideRouter([]),
        { provide: HelpContentService, useValue: contentStub },
        { provide: ActivatedRoute, useValue: { paramMap: paramMap.asObservable() } },
      ],
    });
  }

  async function render(slug?: string): Promise<ComponentFixture<HelpPageComponent>> {
    configure(slug);
    const fixture = TestBed.createComponent(HelpPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    return fixture;
  }

  it('renders the help index with categories and guide cards', async () => {
    const fixture = await render();
    const element: HTMLElement = fixture.nativeElement;

    expect(element.querySelector('.help-page-header h1')?.textContent).toContain('Help & guides');
    expect(element.querySelectorAll('.help-category-card').length).toBe(1);
    expect(element.querySelector('.help-category-title')?.textContent).toContain('Basics');
    expect(element.querySelectorAll('.help-card-link').length).toBe(2);
    expect(element.querySelector('.help-nav-home')?.getAttribute('aria-current')).toBe('page');
  });

  it('renders a guide with rendered markdown, active sidebar state, and next link', async () => {
    const fixture = await render('first-guide');
    const element: HTMLElement = fixture.nativeElement;

    expect(element.querySelector('h1.help-article-title')?.textContent).toContain('First guide');
    expect(element.querySelector('.help-page-header h1')).toBeNull();
    expect(element.querySelector('.help-category-label')?.textContent).toContain('Basics');
    expect(element.querySelector('.help-markdown h2')?.textContent).toContain('First steps');
    expect(element.querySelector('.help-markdown strong')?.textContent).toContain('world');

    const activeLink = element.querySelector('.help-nav-link.help-nav-active');
    expect(activeLink?.textContent).toContain('First guide');
    expect(activeLink?.getAttribute('aria-current')).toBe('page');

    const nextLink = element.querySelector('.help-pager-next');
    expect(nextLink?.getAttribute('href')).toBe('/help/second-guide');
    expect(element.querySelector('.help-pager-link:not(.help-pager-next)')).toBeNull();
  });

  it('shows a helpful message for an unknown guide slug', async () => {
    const fixture = await render('missing-guide');
    const element: HTMLElement = fixture.nativeElement;

    expect(element.querySelector('[role="alert"]')?.textContent).toContain(
      'could not be found or loaded',
    );
    expect(element.querySelector('.help-retry')?.getAttribute('href')).toBe('/help');
  });

  it('searches guides and opens the selected result', async () => {
    const fixture = await render();
    const element: HTMLElement = fixture.nativeElement;
    const input = element.querySelector('.help-search-input');
    if (!(input instanceof HTMLInputElement)) throw new Error('search input missing');

    input.value = 'second';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(contentStub.search).toHaveBeenCalledWith('second');
    const resultButtons = element.querySelectorAll('.help-search-result');
    expect(resultButtons.length).toBe(1);

    const router = TestBed.inject(Router);
    const navigateSpy = spyOn(router, 'navigate').and.resolveTo(true);
    const firstResult = resultButtons[0];
    if (!(firstResult instanceof HTMLButtonElement)) throw new Error('search result missing');
    firstResult.click();

    expect(navigateSpy).toHaveBeenCalledWith(['/help', 'second-guide']);
  });

  it('routes internal guide links and opens external links in a new tab', async () => {
    const fixture = await render('first-guide');
    const element: HTMLElement = fixture.nativeElement;
    const router = TestBed.inject(Router);
    const navigateByUrlSpy = spyOn(router, 'navigateByUrl').and.resolveTo(true);
    const openSpy = spyOn(window, 'open');

    const helpIndex = element.querySelector('.help-markdown a[href="/help"]');
    const internal = element.querySelector('.help-markdown a[href="/help/second-guide"]');
    const external = element.querySelector('.help-markdown a[href^="https://example.com"]');
    if (
      !(helpIndex instanceof HTMLAnchorElement) ||
      !(internal instanceof HTMLAnchorElement) ||
      !(external instanceof HTMLAnchorElement)
    ) {
      throw new Error('markdown links missing');
    }

    helpIndex.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(navigateByUrlSpy).toHaveBeenCalledWith('/help');

    internal.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(navigateByUrlSpy).toHaveBeenCalledWith('/help/second-guide');

    external.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(openSpy).toHaveBeenCalledWith(external.href, '_blank', 'noopener,noreferrer');
  });

  it('retries loading the manifest and active guide after a manifest error on a slug route', async () => {
    paramMap = new BehaviorSubject<ParamMap>(convertToParamMap({ slug: 'first-guide' }));
    const manifestSignal = signal<HelpManifest | null>(null);
    const loadedSignal = signal(false);
    let manifestAttempts = 0;

    contentStub = {
      manifest: manifestSignal,
      loaded: loadedSignal,
      categories: computed(() => manifestSignal()?.categories ?? []),
      orderedPages: computed(() => manifestSignal()?.pages ?? []),
      groups: computed<readonly HelpGroup[]>(() => {
        const current = manifestSignal();
        return current ? [{ ...current.categories[0], pages: current.pages }] : [];
      }),
      loadManifest: jasmine.createSpy('loadManifest').and.callFake(() => {
        manifestAttempts += 1;
        if (manifestAttempts === 1) {
          loadedSignal.set(true);
          return Promise.reject(new Error('network error'));
        }
        manifestSignal.set(manifest);
        loadedSignal.set(true);
        return Promise.resolve(manifest);
      }),
      loadPage: jasmine.createSpy('loadPage').and.callFake((pageSlug: string) => {
        if (!manifestSignal()) return Promise.reject(new Error('manifest missing'));
        const page = pagesBySlug[pageSlug];
        return page ? Promise.resolve(page) : Promise.reject(new Error('missing'));
      }),
      search: jasmine.createSpy('search').and.resolveTo(searchResults),
    };

    TestBed.configureTestingModule({
      imports: [HelpPageComponent],
      providers: [
        provideMarkdown(),
        provideRouter([]),
        { provide: HelpContentService, useValue: contentStub },
        { provide: ActivatedRoute, useValue: { paramMap: paramMap.asObservable() } },
      ],
    });

    const fixture = TestBed.createComponent(HelpPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelector('[role="alert"]')?.textContent).toContain(
      'Help guides are unavailable right now.',
    );

    const retryButton = element.querySelector('button.help-retry');
    if (!(retryButton instanceof HTMLButtonElement)) throw new Error('retry button missing');
    retryButton.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(contentStub.loadManifest).toHaveBeenCalledTimes(2);
    expect(contentStub.loadPage).toHaveBeenCalledTimes(2);
    expect(element.querySelector('.help-article-title')?.textContent).toContain('First guide');
  });
});
