import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MarkdownComponent } from 'ngx-markdown';

import { MARKDOWN_UI_PROVIDERS } from '../../shared/ui/markdown/markdown.providers';
import { HelpContentService, HelpPage, HelpSearchResult } from './help-content.service';

@Component({
  selector: 'app-help-page',
  imports: [RouterLink, MarkdownComponent],
  providers: [...MARKDOWN_UI_PROVIDERS],
  templateUrl: './help-page.component.html',
  styleUrl: './help-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HelpPageComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly elementRef = inject(ElementRef<HTMLElement>);
  private readonly helpContent = inject(HelpContentService);

  protected readonly groups = this.helpContent.groups;
  protected readonly orderedPages = this.helpContent.orderedPages;

  protected readonly activeSlug = signal<string | null>(null);
  protected readonly page = signal<HelpPage | null>(null);
  protected readonly pageLoading = signal(false);
  protected readonly pageError = signal<string | null>(null);
  protected readonly manifestLoading = signal(true);
  protected readonly manifestError = signal<string | null>(null);

  protected readonly searchQuery = signal('');
  protected readonly searchResults = signal<readonly HelpSearchResult[]>([]);
  protected readonly searchBusy = signal(false);
  protected readonly searchError = signal(false);
  private searchSeq = 0;

  protected readonly pageIndex = computed(() => {
    const current = this.page();
    if (!current) return -1;
    return this.orderedPages().findIndex((candidate) => candidate.slug === current.slug);
  });

  protected readonly previousPage = computed(() => {
    const index = this.pageIndex();
    return index > 0 ? this.orderedPages()[index - 1] : null;
  });

  protected readonly nextPage = computed(() => {
    const index = this.pageIndex();
    const pages = this.orderedPages();
    return index >= 0 && index < pages.length - 1 ? pages[index + 1] : null;
  });

  constructor() {
    void this.loadManifest();
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const slug = params.get('slug');
      const changed = slug !== this.activeSlug();
      this.activeSlug.set(slug);
      if (changed) {
        this.scrollToTop();
      }
      if (slug) {
        void this.loadPage(slug);
      } else {
        this.page.set(null);
        this.pageError.set(null);
        this.pageLoading.set(false);
      }
    });
  }

  protected searchValue(event: Event): string {
    const target = event.target;
    return target instanceof HTMLInputElement ? target.value : '';
  }

  protected onSearchInput(value: string): void {
    this.searchQuery.set(value);
    const query = value.trim();
    const sequence = ++this.searchSeq;
    if (!query) {
      this.searchResults.set([]);
      this.searchBusy.set(false);
      this.searchError.set(false);
      return;
    }
    this.searchBusy.set(true);
    this.searchError.set(false);
    this.helpContent
      .search(query)
      .then((results) => {
        if (sequence !== this.searchSeq) return;
        this.searchResults.set(results);
      })
      .catch(() => {
        if (sequence !== this.searchSeq) return;
        this.searchResults.set([]);
        this.searchError.set(true);
      })
      .finally(() => {
        if (sequence === this.searchSeq) {
          this.searchBusy.set(false);
        }
      });
  }

  protected clearSearch(): void {
    this.searchSeq += 1;
    this.searchQuery.set('');
    this.searchResults.set([]);
    this.searchBusy.set(false);
    this.searchError.set(false);
  }

  protected onSearchSubmit(event: Event): void {
    event.preventDefault();
    const first = this.searchResults()[0];
    if (first) {
      this.openSearchResult(first);
    }
  }

  protected openSearchResult(result: HelpSearchResult): void {
    this.clearSearch();
    void this.router.navigate(['/help', result.slug]);
  }

  protected retry(): void {
    const slug = this.activeSlug();
    if (slug) {
      this.pageLoading.set(true);
      this.pageError.set(null);
    }
    void this.loadManifest().then((loaded) => {
      if (!slug || this.activeSlug() !== slug) return;
      if (loaded) {
        void this.loadPage(slug);
      } else {
        this.pageLoading.set(false);
      }
    });
  }

  protected onContentClick(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const anchor = target.closest('a');
    if (!(anchor instanceof HTMLAnchorElement)) return;
    const href = anchor.getAttribute('href');
    if (!href) return;
    if (
      href === '/help' ||
      href.startsWith('/help/') ||
      href.startsWith('/help?') ||
      href.startsWith('/help#')
    ) {
      event.preventDefault();
      this.clearSearch();
      void this.router.navigateByUrl(href);
      return;
    }
    if (/^https?:\/\//i.test(href)) {
      event.preventDefault();
      window.open(anchor.href, '_blank', 'noopener,noreferrer');
    }
  }

  protected onlineUrl(slug: string): string {
    return `https://yotara.website/help/${slug}`;
  }

  private scrollToTop(): void {
    const scrollContainer = this.elementRef.nativeElement.closest('.content');
    if (scrollContainer instanceof HTMLElement) {
      scrollContainer.scrollTo({ top: 0 });
    }
  }

  private async loadManifest(): Promise<boolean> {
    this.manifestLoading.set(true);
    this.manifestError.set(null);
    try {
      await this.helpContent.loadManifest();
      return true;
    } catch {
      this.manifestError.set('Help guides are unavailable right now.');
      return false;
    } finally {
      this.manifestLoading.set(false);
    }
  }

  private async loadPage(slug: string): Promise<void> {
    this.pageLoading.set(true);
    this.pageError.set(null);
    this.page.set(null);
    try {
      const loaded = await this.helpContent.loadPage(slug);
      if (this.activeSlug() !== slug) return;
      this.page.set(loaded);
    } catch {
      if (this.activeSlug() === slug) {
        this.pageError.set('That guide could not be found or loaded.');
      }
    } finally {
      if (this.activeSlug() === slug) {
        this.pageLoading.set(false);
      }
    }
  }
}
