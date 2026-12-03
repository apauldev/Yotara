import { CommonModule } from '@angular/common';
import {
  Component,
  computed,
  inject,
  signal,
  viewChild,
  effect,
  ChangeDetectionStrategy,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Project, Task, SearchResponse, SearchTaskResult } from '@yotara/shared';
import { ProjectService } from '../../../../core/services/project.service';
import { TaskService } from '../../../../core/services/task.service';
import { LogService } from '../../../../core/services/log.service';
import { SearchService, SearchTab } from '../../../../core/services/search.service';
import { PersonalTaskCardComponent } from '../../components/personal-task-card.component';
import { PersonalTaskWorkspaceComponent } from '../../components/personal-task-workspace.component';
import { SectionHeaderComponent } from '../../../../shared/components/section-header/section-header.component';
import { PageHeaderComponent } from '../../../../shared/components/page-header/page-header.component';
import { PaginationComponent } from '../../../../shared/components/pagination/pagination.component';
import { EmptyStateComponent } from '../../../../shared/components/empty-state/empty-state.component';
import { HighlightPipe } from '../../../../shared/pipes/highlight.pipe';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, firstValueFrom, map, of, switchMap } from 'rxjs';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { LabelChipComponent } from '../../../../shared/ui/label-chip/label-chip.component';
import { PreferencesStore } from '../../../../core/services/preferences-store.service';
import { faPlus, faMagnifyingGlass } from '@fortawesome/free-solid-svg-icons';

export type TaskSortOption = 'date' | 'alpha';

@Component({
  selector: 'app-search-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    PersonalTaskCardComponent,
    PersonalTaskWorkspaceComponent,
    SectionHeaderComponent,
    PageHeaderComponent,
    PaginationComponent,
    EmptyStateComponent,
    HighlightPipe,
    FontAwesomeModule,
    LabelChipComponent,
  ],
  templateUrl: './search-page.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './search-page.component.scss',
})
export class SearchPageComponent {
  protected readonly taskService = inject(TaskService);
  private readonly projectService = inject(ProjectService);
  private readonly searchService = inject(SearchService);
  private readonly logService = inject(LogService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly preferences = inject(PreferencesStore);

  protected readonly workspace = viewChild(PersonalTaskWorkspaceComponent);
  protected readonly faPlus = faPlus;
  protected readonly faMagnifyingGlass = faMagnifyingGlass;

  protected readonly sortOption = signal<TaskSortOption>('date');
  protected readonly pageSize = signal<10 | 25>(10);
  protected readonly currentPage = signal(1);

  protected readonly subtasksByParent = computed(() => {
    const all = this.taskService.allActiveTasks();
    const map = new Map<string, Task[]>();
    for (const task of all) {
      if (task.parentId) {
        const list = map.get(task.parentId) ?? [];
        list.push(task);
        map.set(task.parentId, list);
      }
    }
    return map;
  });

  private readonly queryParamMap = toSignal(
    this.route.queryParamMap.pipe(
      map((params) => ({
        q: params.get('q')?.trim() ?? '',
        tab: normalizeTab(params.get('tab')),
      })),
    ),
    {
      initialValue: {
        q: this.route.snapshot.queryParamMap.get('q')?.trim() ?? '',
        tab: normalizeTab(this.route.snapshot.queryParamMap.get('tab')),
      },
    },
  );

  protected readonly searchQuery = computed(() => this.queryParamMap().q);
  protected readonly draftQuery = signal(this.queryParamMap().q);
  protected readonly activeTab = computed(() => this.queryParamMap().tab);

  private readonly retryCounter = signal(0);
  private readonly searchTrigger = computed(() => ({
    query: this.searchQuery(),
    retry: this.retryCounter(),
  }));

  // Error state is per stream: the "all" and "tasks" tabs issue separate
  // requests on every query change, so one must not clear the other's failure.
  protected readonly allTasksError = signal<string | null>(null);
  protected readonly searchError = signal<string | null>(null);

  protected readonly allTaskResults = toSignal(
    toObservable(this.searchTrigger).pipe(
      switchMap(({ query }) => {
        this.allTasksError.set(null);
        return this.searchService
          .searchAllTasks(query, (error) => {
            this.allTasksError.set('Could not load all task results. Please try again.');
            this.logService.warn('Paginated task search failed', error, 'SearchPage');
          })
          .pipe(
            catchError((error) => {
              this.allTasksError.set('Could not load task results. Please try again.');
              this.logService.warn('Task search failed', error, 'SearchPage');
              return of([] as SearchTaskResult[]);
            }),
          );
      }),
    ),
    { initialValue: [] },
  );

  protected readonly results = toSignal(
    toObservable(this.searchTrigger).pipe(
      switchMap(({ query }) => {
        this.searchError.set(null);
        return this.searchService.search(query).pipe(
          catchError((error) => {
            this.searchError.set('Could not load search results. Please try again.');
            this.logService.warn('Search request failed', error, 'SearchPage');
            return of(emptySearchResponse);
          }),
        );
      }),
    ),
    { initialValue: emptySearchResponse },
  );

  // Subtasks are rendered nested under their parents, never as top-level
  // rows. Filter them before slicing/paginating so counts and pages agree.
  protected readonly visibleResultsTasks = computed(() =>
    this.results().tasks.filter((result) => !result.task.parentId),
  );
  protected readonly visibleAllTaskResults = computed(() =>
    this.allTaskResults().filter((result) => !result.task.parentId),
  );

  protected readonly taskResults = computed(() => {
    const raw =
      this.activeTab() === 'all' ? this.visibleResultsTasks() : this.visibleAllTaskResults();
    if (this.activeTab() === 'all') return raw.slice(0, 5);
    return this.sortAndPaginate(raw, (r) => r.task);
  });
  protected readonly projectResults = computed(() =>
    this.activeTab() === 'all' ? this.results().projects.slice(0, 3) : this.results().projects,
  );
  protected readonly labelResults = computed(() =>
    this.activeTab() === 'all' ? this.results().labels.slice(0, 5) : this.results().labels,
  );
  protected readonly resultCount = computed(
    () =>
      this.visibleResultsTasks().length +
      this.results().projects.length +
      this.results().labels.length,
  );
  protected readonly hasVisibleResults = computed(() =>
    this.activeTab() === 'tasks' ? this.visibleAllTaskResults().length > 0 : this.resultCount() > 0,
  );

  protected readonly searchingArchive = signal(false);
  protected readonly archiveResults = signal<SearchTaskResult[]>([]);
  protected readonly totalArchiveMatches = signal(0);
  protected readonly archiveResultsTruncated = computed(() => this.totalArchiveMatches() === 100);
  protected readonly archiveSearched = signal(false);

  protected readonly tabItems: { value: SearchTab; label: string; count?: () => number }[] = [
    { value: 'all', label: 'All' },
    { value: 'tasks', label: 'Tasks', count: () => this.visibleAllTaskResults().length },
    { value: 'projects', label: 'Projects', count: () => this.results().projects.length },
    { value: 'labels', label: 'Labels', count: () => this.results().labels.length },
  ];

  protected readonly pageTitle = 'Search';

  protected readonly totalTasksCount = computed(() =>
    this.activeTab() === 'tasks'
      ? this.visibleAllTaskResults().length
      : this.visibleResultsTasks().length,
  );

  protected readonly totalPages = computed(() =>
    Math.max(1, Math.ceil(this.totalTasksCount() / this.pageSize())),
  );

  constructor() {
    effect(() => {
      this.draftQuery.set(this.queryParamMap().q);
    });

    effect(() => {
      this.searchQuery();
      this.sortOption();
      this.pageSize();
      this.currentPage.set(1);
    });

    // Clear archive results whenever the search query changes.
    // This covers all query-change paths (form submit, URL edit, browser nav),
    // not just the explicit clear in navigateToSearchQuery.
    effect(() => {
      this.searchQuery();
      this.archiveResults.set([]);
      this.totalArchiveMatches.set(0);
      this.archiveSearched.set(false);
    });
  }

  private sortAndPaginate<T>(
    items: T[],
    getTask: (item: T) => Task = (i: unknown) => i as Task,
  ): T[] {
    const sorted = [...items].sort((a, b) => {
      const taskA = getTask(a);
      const taskB = getTask(b);

      if (this.sortOption() === 'alpha') {
        return taskA.title.localeCompare(taskB.title);
      }

      const dateA = new Date(taskA.updatedAt).getTime();
      const dateB = new Date(taskB.updatedAt).getTime();
      return dateB - dateA;
    });

    const start = (this.currentPage() - 1) * this.pageSize();
    return sorted.slice(start, start + this.pageSize());
  }

  protected projectLabel(project: Project) {
    if (project.openTaskCount === 1) {
      return '1 open task';
    }
    return `${project.openTaskCount} open tasks`;
  }

  protected retrySearch() {
    this.retryCounter.update((count) => count + 1);
  }

  protected async submitSearch() {
    const query = this.draftQuery().trim();
    const sameQuery = query === this.searchQuery();
    await this.navigateToSearchQuery(query, this.activeTab());
    if (sameQuery && (this.searchError() || this.allTasksError())) {
      this.retrySearch();
    }
  }

  protected async chooseSearchTab(tab: SearchTab) {
    await this.navigateToSearchQuery(this.draftQuery().trim(), tab);
  }

  private async navigateToSearchQuery(query: string, tab: SearchTab) {
    this.archiveResults.set([]);
    this.totalArchiveMatches.set(0);
    this.archiveSearched.set(false);
    await this.router.navigate(['/search'], {
      queryParams: {
        q: query || null,
        tab: tab === 'all' ? null : tab,
      },
      replaceUrl: true,
    });
  }

  protected openCreateTaskModal() {
    this.workspace()?.openCreateTaskModal();
  }

  protected editTask(task: Task) {
    this.workspace()?.editTask(task);
  }

  protected async searchArchive() {
    if (this.searchingArchive() || !this.searchQuery()) return;

    this.searchingArchive.set(true);
    try {
      const results = await firstValueFrom(this.searchService.searchArchive(this.searchQuery()));
      this.archiveResults.set(results.tasks);
      this.totalArchiveMatches.set(results.total);
      this.archiveSearched.set(true);
    } catch (error) {
      this.logService.error('Failed to search archive', error, 'SearchPage');
    } finally {
      this.searchingArchive.set(false);
    }
  }

  protected handleTaskSaved(_mode: 'create' | 'update') {}
}

function normalizeTab(value: string | null): SearchTab {
  if (value === 'tasks' || value === 'projects' || value === 'labels') {
    return value;
  }
  return 'all';
}

const emptySearchResponse: SearchResponse = {
  query: '',
  normalizedQuery: '',
  tasks: [],
  projects: [],
  labels: [],
};
