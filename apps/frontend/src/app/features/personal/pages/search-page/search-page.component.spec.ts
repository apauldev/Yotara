import { signal } from '@angular/core';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { provideMarkdown } from 'ngx-markdown';
import { BehaviorSubject, of, throwError } from 'rxjs';
import { SearchPageComponent } from './search-page.component';
import { SearchService } from '../../../../core/services/search.service';
import { TaskService } from '../../../../core/services/task.service';
import { ProjectService } from '../../../../core/services/project.service';
import { LabelService } from '../../../../core/services/label.service';
import type { SearchResponse } from '@yotara/shared';

describe('SearchPageComponent', () => {
  const queryParams$ = new BehaviorSubject(convertToParamMap({}));

  const mockTasks = signal([
    {
      id: 'task-1',
      title: 'Polish search results',
      description: 'Tune the global search page copy and ranking.',
      status: 'today' as const,
      priority: 'high' as const,
      completed: false,
      dueDate: '2026-04-24',
      simpleMode: false,
      projectId: 'project-1',
      parentId: null,
      order: 0,
      createdAt: '2026-04-20T10:00:00.000Z',
      updatedAt: '2026-04-23T10:00:00.000Z',
    },
  ]);

  const mockProjects = signal([
    {
      id: 'project-1',
      name: 'Launch Yotara MVP',
      description: 'Core release scope',
      color: 'sage' as const,
      ownerId: 'user-1',
      taskCount: 1,
      completedTaskCount: 0,
      openTaskCount: 1,
      createdAt: '2026-04-01T10:00:00.000Z',
      updatedAt: '2026-04-03T10:00:00.000Z',
    },
  ]);

  const mockLabels = signal([
    {
      id: 'label-1',
      name: 'bug',
      color: '#ef4444',
      icon: 'flame',
      pinned: false,
      userId: 'user-1',
      taskCount: 2,
    },
    {
      id: 'label-2',
      name: 'enhancement',
      color: '#3b82f6',
      icon: 'lightbulb',
      pinned: false,
      userId: 'user-1',
      taskCount: 1,
    },
  ]);

  const mockSearchResults: SearchResponse = {
    query: '',
    normalizedQuery: '',
    tasks: [
      {
        task: {
          id: 'task-1',
          title: 'Polish search results',
          description: 'Tune the global search page copy and ranking.',
          status: 'today',
          priority: 'high',
          completed: false,
          dueDate: '2026-04-24',
          order: 0,
          createdAt: '2026-04-20T10:00:00.000Z',
          updatedAt: '2026-04-23T10:00:00.000Z',
        },
        project: {
          id: 'project-1',
          name: 'Launch Yotara MVP',
          description: 'Core release scope',
          color: 'sage',
          kind: 'project',
          sortOrder: 0,
          pinned: false,
          ownerId: 'user-1',
          taskCount: 1,
          completedTaskCount: 0,
          openTaskCount: 1,
          createdAt: '2026-04-01T10:00:00.000Z',
          updatedAt: '2026-04-03T10:00:00.000Z',
        },
        score: 120,
        matchReasons: ['title'],
      },
    ],
    projects: [
      {
        project: {
          id: 'project-1',
          name: 'Launch Yotara MVP',
          description: 'Core release scope',
          color: 'sage',
          kind: 'project',
          sortOrder: 0,
          pinned: false,
          ownerId: 'user-1',
          taskCount: 1,
          completedTaskCount: 0,
          openTaskCount: 1,
          createdAt: '2026-04-01T10:00:00.000Z',
          updatedAt: '2026-04-03T10:00:00.000Z',
        },
        score: 100,
        matchReasons: ['project'],
      },
    ],
    labels: [
      {
        label: {
          id: 'label-1',
          name: 'bug',
          color: '#ef4444',
          userId: 'user-1',
          icon: 'lightbulb',
          pinned: false,
          openTaskCount: 2,
          completedTaskCount: 1,
          totalTaskCount: 3,
          taskCount: 3,
        },
        score: 80,
        matchReasons: ['label'],
      },
    ],
  };

  const emptySearchResults: SearchResponse = {
    query: 'zzzznonexistent',
    normalizedQuery: 'zzzznonexistent',
    tasks: [],
    projects: [],
    labels: [],
  };

  let router: Router;
  let navigateSpy: jasmine.Spy;
  let searchServiceSpy: jasmine.SpyObj<SearchService>;

  beforeEach(async () => {
    queryParams$.next(convertToParamMap({}));

    searchServiceSpy = jasmine.createSpyObj('SearchService', [
      'search',
      'searchArchive',
      'searchAllTasks',
    ]);
    searchServiceSpy.search.and.callFake((query: string) =>
      of(query && query !== 'zzzznonexistent' ? mockSearchResults : emptySearchResults),
    );
    searchServiceSpy.searchArchive.and.callFake(() => of({ tasks: [], total: 0 }));
    searchServiceSpy.searchAllTasks.and.callFake((query: string) =>
      of(query && query !== 'zzzznonexistent' ? mockSearchResults.tasks : []),
    );

    await TestBed.configureTestingModule({
      imports: [SearchPageComponent],
      providers: [
        provideRouter([]),
        provideMarkdown(),
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: queryParams$.asObservable(),
            snapshot: { queryParamMap: convertToParamMap({}) },
          },
        },
        {
          provide: TaskService,
          useValue: {
            allActiveTasks: mockTasks,
            recentlyCompleted: signal([]),
            error: signal<string | null>(null),
            creating: signal(false),
            createTask: jasmine.createSpy('createTask').and.resolveTo(undefined),
            updateTask: jasmine.createSpy('updateTask').and.resolveTo(undefined),
          },
        },
        {
          provide: ProjectService,
          useValue: {
            projects: mockProjects,
            refresh: jasmine.createSpy('refresh'),
          },
        },
        {
          provide: LabelService,
          useValue: {
            labels: mockLabels,
            labelById: () => new Map(),
          },
        },
        { provide: SearchService, useValue: searchServiceSpy },
      ],
    }).compileComponents();

    router = TestBed.inject(Router);
    navigateSpy = spyOn(router, 'navigate').and.resolveTo(true);
  });

  it('shows an empty state when no search query is provided', () => {
    const fixture = TestBed.createComponent(SearchPageComponent);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Start with a title, project, or keyword');
  });

  it('shows an empty state when the query matches nothing', fakeAsync(() => {
    searchServiceSpy.search.and.returnValue(of(emptySearchResults));

    queryParams$.next(convertToParamMap({ q: 'zzzznonexistent' }));
    const fixture = TestBed.createComponent(SearchPageComponent);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('No matches found');
  }));

  it('renders task results for a matching query', fakeAsync(() => {
    queryParams$.next(convertToParamMap({ q: 'search' }));
    const fixture = TestBed.createComponent(SearchPageComponent);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Polish search results');
    expect(text).toContain('1 matches');
  }));

  it('survives a failed search request and recovers on the next query', fakeAsync(() => {
    searchServiceSpy.search.and.callFake((query: string) =>
      query === 'broken'
        ? throwError(() => new Error('boom'))
        : of(query ? mockSearchResults : emptySearchResults),
    );
    searchServiceSpy.searchAllTasks.and.callFake((query: string) =>
      query === 'broken'
        ? throwError(() => new Error('boom'))
        : of(query ? mockSearchResults.tasks : []),
    );

    queryParams$.next(convertToParamMap({ q: 'broken' }));
    const fixture = TestBed.createComponent(SearchPageComponent);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Could not load search results');
    expect(fixture.nativeElement.textContent).not.toContain('No matches found');

    queryParams$.next(convertToParamMap({ q: 'search' }));
    tick();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Polish search results');
    expect(fixture.nativeElement.textContent).not.toContain('Could not load search results');
  }));

  it('retries the same query when resubmitting the search form after an error', fakeAsync(() => {
    let attempts = 0;
    searchServiceSpy.search.and.callFake(() => {
      attempts += 1;
      return attempts === 1 ? throwError(() => new Error('boom')) : of(mockSearchResults);
    });
    searchServiceSpy.searchAllTasks.and.returnValue(of(mockSearchResults.tasks));

    queryParams$.next(convertToParamMap({ q: 'search' }));
    const fixture = TestBed.createComponent(SearchPageComponent);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Could not load search results');

    const form = fixture.nativeElement.querySelector('form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Polish search results');
    expect(fixture.nativeElement.textContent).not.toContain('Could not load search results');
  }));

  it('renders task results on the Tasks tab when search() fails but searchAllTasks() succeeds', fakeAsync(() => {
    searchServiceSpy.search.and.returnValue(throwError(() => new Error('boom')));
    searchServiceSpy.searchAllTasks.and.returnValue(of(mockSearchResults.tasks));

    queryParams$.next(convertToParamMap({ q: 'search', tab: 'tasks' }));
    const fixture = TestBed.createComponent(SearchPageComponent);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Could not load search results');
    expect(fixture.nativeElement.textContent).toContain('Polish search results');
    expect(fixture.nativeElement.querySelectorAll('app-personal-task-card').length).toBe(1);
    expect(fixture.nativeElement.textContent).not.toContain('No matches found');
  }));

  it('retries the same query when clicking Try again', fakeAsync(() => {
    let attempts = 0;
    searchServiceSpy.search.and.callFake(() => {
      attempts += 1;
      return attempts === 1 ? throwError(() => new Error('boom')) : of(mockSearchResults);
    });
    searchServiceSpy.searchAllTasks.and.returnValue(of(mockSearchResults.tasks));

    queryParams$.next(convertToParamMap({ q: 'search' }));
    const fixture = TestBed.createComponent(SearchPageComponent);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Could not load search results');
    expect(fixture.nativeElement.textContent).not.toContain('No matches found');

    const retryButton = fixture.nativeElement.querySelector(
      '.search-retry-button',
    ) as HTMLButtonElement;
    expect(retryButton).toBeTruthy();
    retryButton.click();
    tick();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Polish search results');
    expect(fixture.nativeElement.textContent).not.toContain('Could not load search results');
  }));

  it('surfaces partial task-pagination errors from searchAllTasks', fakeAsync(() => {
    searchServiceSpy.search.and.returnValue(of(mockSearchResults));
    searchServiceSpy.searchAllTasks.and.callFake(
      (_query: string, onPartialError?: (error: unknown) => void) => {
        onPartialError?.(new Error('page 2 failed'));
        return of(mockSearchResults.tasks);
      },
    );

    queryParams$.next(convertToParamMap({ q: 'search', tab: 'tasks' }));
    const fixture = TestBed.createComponent(SearchPageComponent);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Could not load all task results');
    expect(fixture.nativeElement.textContent).toContain('Polish search results');
  }));

  it('excludes subtask results from task counts and pagination', fakeAsync(() => {
    const parent = mockSearchResults.tasks[0];
    // Include 10 subtasks so unfiltered results (11 items) would spill onto page 2
    // with the default pageSize of 10 and leave page 1 devoid of top-level cards.
    const subtasks = Array.from({ length: 10 }, (_, i) => ({
      ...parent,
      task: {
        ...parent.task,
        id: `subtask-${i + 1}`,
        title: `Hidden subtask ${i + 1}`,
        parentId: 'task-1',
      },
      matchReasons: [],
    }));
    const combined = [...subtasks, parent];
    searchServiceSpy.search.and.returnValue(of({ ...mockSearchResults, tasks: combined }));
    searchServiceSpy.searchAllTasks.and.returnValue(of(combined));

    queryParams$.next(convertToParamMap({ q: 'search', tab: 'tasks' }));
    const fixture = TestBed.createComponent(SearchPageComponent);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    const tasksTabChip = fixture.nativeElement.querySelectorAll('.tab-chip')[1] as HTMLElement;
    expect(tasksTabChip.textContent).toContain('1');
    const sectionHeader = fixture.nativeElement.querySelector('app-section-header') as HTMLElement;
    expect(sectionHeader.textContent).toContain('1 matches');
    expect(fixture.nativeElement.querySelectorAll('app-personal-task-card').length).toBe(1);
    expect(fixture.nativeElement.textContent).toContain('Polish search results');
    expect(fixture.nativeElement.textContent).not.toContain('Hidden subtask');
    expect(fixture.nativeElement.querySelector('.pagination-container')).toBeNull();
  }));

  it('navigates to /search with the query on form submit', fakeAsync(() => {
    const fixture = TestBed.createComponent(SearchPageComponent);
    fixture.detectChanges();
    tick();

    const input = fixture.nativeElement.querySelector('input[type="search"]') as HTMLInputElement;
    input.value = 'test query';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const form = fixture.nativeElement.querySelector('form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    tick();

    expect(navigateSpy).toHaveBeenCalledWith(['/search'], {
      queryParams: { q: 'test query', tab: null },
      replaceUrl: true,
    });
  }));

  it('navigates with the tab param when a tab chip is clicked', fakeAsync(() => {
    queryParams$.next(convertToParamMap({ q: 'search' }));
    const fixture = TestBed.createComponent(SearchPageComponent);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    const tabButtons = [...fixture.nativeElement.querySelectorAll('.tab-chip')];
    const tasksTab = tabButtons.find((btn: Element) =>
      btn.textContent?.trim().startsWith('Tasks'),
    ) as HTMLElement;
    expect(tasksTab).toBeTruthy();
    tasksTab.click();
    fixture.detectChanges();
    tick();

    expect(navigateSpy).toHaveBeenCalledWith(['/search'], {
      queryParams: { q: 'search', tab: 'tasks' },
      replaceUrl: true,
    });
  }));

  it('renders project results in the All tab when the query matches a project', fakeAsync(() => {
    queryParams$.next(convertToParamMap({ q: 'launch' }));
    const fixture = TestBed.createComponent(SearchPageComponent);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Launch Yotara MVP');
    expect(text).toContain('Projects');
  }));

  it('switches to the labels tab and shows label results', fakeAsync(() => {
    queryParams$.next(convertToParamMap({ q: 'bug', tab: 'labels' }));
    const fixture = TestBed.createComponent(SearchPageComponent);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('bug');
  }));

  it('label results link to the label pane with the open count and no raw hex', fakeAsync(() => {
    queryParams$.next(convertToParamMap({ q: 'bug', tab: 'labels' }));
    const fixture = TestBed.createComponent(SearchPageComponent);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    const labelCard = fixture.debugElement.query(By.css('a.project-card'))?.nativeElement as
      | HTMLAnchorElement
      | undefined;
    expect(labelCard).toBeTruthy();
    expect(labelCard!.getAttribute('href')).toContain('/labels?label=label-1');
    // Truthful open count from the API, never the stored color.
    expect(labelCard!.textContent).toContain('2 open');
    expect(labelCard!.textContent).not.toContain('#ef4444');
  }));

  it('toggles sort option via pill buttons', fakeAsync(() => {
    queryParams$.next(convertToParamMap({ q: 'search', tab: 'tasks' }));
    const fixture = TestBed.createComponent(SearchPageComponent);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    const pills = [...fixture.nativeElement.querySelectorAll('.control-pill')];
    const datePill = pills.find(
      (btn: Element) => btn.textContent?.trim() === 'Date',
    ) as HTMLElement;
    const alphaPill = pills.find(
      (btn: Element) => btn.textContent?.trim() === 'A-Z',
    ) as HTMLElement;
    expect(datePill.classList.contains('active')).toBeTrue();
    expect(alphaPill.classList.contains('active')).toBeFalse();

    alphaPill.click();
    fixture.detectChanges();

    expect(datePill.classList.contains('active')).toBeFalse();
    expect(alphaPill.classList.contains('active')).toBeTrue();
  }));

  it('toggles page size via pill buttons', fakeAsync(() => {
    queryParams$.next(convertToParamMap({ q: 'search', tab: 'tasks' }));
    const fixture = TestBed.createComponent(SearchPageComponent);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    const pills = [...fixture.nativeElement.querySelectorAll('.control-pill')];
    const tenPill = pills.find((btn: Element) => btn.textContent?.trim() === '10') as HTMLElement;
    const twentyFivePill = pills.find(
      (btn: Element) => btn.textContent?.trim() === '25',
    ) as HTMLElement;
    expect(tenPill.classList.contains('active')).toBeTrue();
    expect(twentyFivePill.classList.contains('active')).toBeFalse();

    twentyFivePill.click();
    fixture.detectChanges();

    expect(tenPill.classList.contains('active')).toBeFalse();
    expect(twentyFivePill.classList.contains('active')).toBeTrue();
  }));

  it('shows the result count in the header chip', fakeAsync(() => {
    queryParams$.next(convertToParamMap({ q: 'search' }));
    const fixture = TestBed.createComponent(SearchPageComponent);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    const chip = fixture.nativeElement.querySelector('.header-chip');
    expect(chip).toBeTruthy();
    expect(chip.textContent).toContain('3');
  }));

  it('clears the tab param when switching to the All tab', fakeAsync(() => {
    queryParams$.next(convertToParamMap({ q: 'search', tab: 'tasks' }));
    const fixture = TestBed.createComponent(SearchPageComponent);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    const tabButtons = [...fixture.nativeElement.querySelectorAll('.tab-chip')];
    const allTab = tabButtons.find(
      (btn: Element) => btn.textContent?.trim() === 'All',
    ) as HTMLElement;
    allTab.click();
    fixture.detectChanges();
    tick();

    expect(navigateSpy).toHaveBeenCalledWith(['/search'], {
      queryParams: { q: 'search', tab: null },
      replaceUrl: true,
    });
  }));

  describe('Archive search', () => {
    it('shows archive promo when a regular search yields results', fakeAsync(() => {
      queryParams$.next(convertToParamMap({ q: 'search', tab: 'tasks' }));
      const fixture = TestBed.createComponent(SearchPageComponent);
      fixture.detectChanges();
      tick();
      fixture.detectChanges();

      const text = fixture.nativeElement.textContent;
      expect(text).toContain("Don't see what you're looking for");
      expect(text).toContain('Search Completed');
    }));

    it('hides archive promo when there is no search query', () => {
      const fixture = TestBed.createComponent(SearchPageComponent);
      fixture.detectChanges();

      const text = fixture.nativeElement.textContent;
      expect(text).not.toContain("Don't see what you're looking for");
    });
  });
});
