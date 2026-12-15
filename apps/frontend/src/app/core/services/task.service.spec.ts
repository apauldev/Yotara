import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { TaskService } from './task.service';
import { TaskListStore } from './task-list.store';
import { AuthStateService } from './auth-state.service';
import { LabelService } from './label.service';
import { ProjectService } from './project.service';
import { Task } from '@yotara/shared';
import { DateTime } from 'luxon';

describe('TaskService', () => {
  const initialized = signal(false);
  const isAuthenticated = signal(false);
  const currentUserId = signal<string | null>(null);
  let labelServiceStub: { refresh: jasmine.Spy };
  let projectServiceStub: { projects: ReturnType<typeof signal>; refresh: jasmine.Spy };

  const ACTIVE_URL =
    'http://localhost:3000/tasks?page=1&pageSize=3000&completed=false&includeSubtasks=true';
  const COMPLETED_URL =
    'http://localhost:3000/tasks?page=1&pageSize=100&completed=true&includeSubtasks=true';

  function dayOffset(offset: number) {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return date.toISOString();
  }

  function daysAgo(offset: number) {
    const date = new Date();
    date.setDate(date.getDate() - offset);
    return date.toISOString();
  }

  function paginated(tasks: Task[], meta: { total?: number } = {}) {
    return {
      data: tasks,
      meta: {
        total: meta.total ?? tasks.length,
        page: 1,
        pageSize: 100,
        totalPages: tasks.length === 0 ? 0 : 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    };
  }

  function flushDefaultViews(http: HttpTestingController) {
    // Flush per-view requests
    const viewMatch = http.match(
      (req) =>
        req.urlWithParams.includes('/tasks') &&
        (req.urlWithParams.includes('view=') ||
          req.urlWithParams.includes('overdue=') ||
          req.urlWithParams.includes('completedSince=')),
    );
    viewMatch.forEach((req) => {
      if (!req.cancelled) {
        req.flush(paginated([]));
      }
    });
    // Flush allActiveTasks request
    const activeMatch = http.match((req) => req.urlWithParams.includes(ACTIVE_URL));
    activeMatch.forEach((req) => {
      if (!req.cancelled) {
        req.flush(paginated([]));
      }
    });
    // Flush undatedTasks request
    const undatedMatch = http.match((req) => req.urlWithParams.includes('hasDueDate=false'));
    undatedMatch.forEach((req) => {
      if (!req.cancelled) {
        req.flush(paginated([]));
      }
    });
    // Flush recentlyCompleted request
    const completedMatch = http.match((req) => req.urlWithParams.includes(COMPLETED_URL));
    completedMatch.forEach((req) => {
      if (!req.cancelled) {
        req.flush(paginated([]));
      }
    });
  }

  function flushView(
    http: HttpTestingController,
    query: string,
    tasks: Task[] = [],
    total?: number,
  ) {
    const match = http.match((req) => req.urlWithParams.includes(query));
    match.forEach((req) => {
      if (!req.cancelled) {
        req.flush(paginated(tasks, total === undefined ? {} : { total }));
      }
    });
  }

  function flushCompletedTasks(http: HttpTestingController, tasks: Task[] = []) {
    const req = http.expectOne(COMPLETED_URL);
    req.flush(paginated(tasks));
  }

  beforeEach(() => {
    localStorage.clear();
    initialized.set(false);
    isAuthenticated.set(false);
    currentUserId.set(null);
    projectServiceStub = {
      projects: signal([]),
      refresh: jasmine.createSpy('refresh'),
    };
    labelServiceStub = {
      refresh: jasmine.createSpy('refresh'),
    };

    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [
        TaskService,
        {
          provide: AuthStateService,
          useValue: {
            initialized,
            isAuthenticated,
            currentUserId,
          },
        },
        {
          provide: ProjectService,
          useValue: projectServiceStub,
        },
        {
          provide: LabelService,
          useValue: labelServiceStub,
        },
      ],
    });
  });

  afterEach(() => {
    const http = TestBed.inject(HttpTestingController);
    flushDefaultViews(http);
    http.verify();
    TestBed.resetTestingModule();
  });

  it('does not request tasks before auth initialization completes', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    tick();

    expect(service.allActiveTasks()).toEqual([]);
    http.expectNone(ACTIVE_URL);
    http.expectNone(COMPLETED_URL);
  }));

  it('does not request tasks when the user is not authenticated', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    tick();

    expect(service.allActiveTasks()).toEqual([]);
    http.expectNone(ACTIVE_URL);
    http.expectNone(COMPLETED_URL);
  }));

  it('clears the previous user data and refetches when the active account changes', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    http.expectOne(ACTIVE_URL).flush(
      paginated([
        {
          id: 'user-1-task',
          title: 'User one task',
          status: 'inbox',
          priority: 'medium',
          completed: false,
          simpleMode: true,
          order: 0,
          createdAt: dayOffset(0),
          updatedAt: dayOffset(0),
        },
      ]),
    );
    flushCompletedTasks(http);
    tick();

    expect(service.allActiveTasks().map((task) => task.id)).toEqual(['user-1-task']);

    currentUserId.set(null);
    isAuthenticated.set(false);
    tick();

    expect(service.allActiveTasks()).toEqual([]);
    http.expectNone(ACTIVE_URL);

    isAuthenticated.set(true);
    currentUserId.set('user-2');
    tick();

    http.expectOne(ACTIVE_URL).flush(
      paginated([
        {
          id: 'user-2-task',
          title: 'User two task',
          status: 'today',
          priority: 'high',
          completed: false,
          simpleMode: false,
          order: 0,
          createdAt: dayOffset(1),
          updatedAt: dayOffset(1),
        },
      ]),
    );
    flushCompletedTasks(http);
    tick();

    expect(service.allActiveTasks().map((task) => task.id)).toEqual(['user-2-task']);
  }));

  it('resets the calendar load flags on sign-out so the next user gets the loading state', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    service.loadUndatedTasks();
    tick();

    service.setCalendarRange({
      grid: { from: '2026-10-01', to: '2026-11-11' },
      focus: { from: '2026-01-04', to: '2026-01-10' },
    });
    tick();

    http
      .expectOne((r) => r.urlWithParams.includes('dueFrom=2026-10-01'))
      .flush(paginated([calendarTask('grid-1', '2026-10-02')], { total: 4000 }));
    http
      .expectOne((r) => r.urlWithParams.includes('dueFrom=2026-01-04'))
      .flush(paginated([calendarTask('focus-1', '2026-01-05')]));
    http
      .expectOne((r) => r.urlWithParams.includes('hasDueDate=false'))
      .flush(paginated([calendarTask('undated-1', '')], { total: 5000 }));
    tick();

    expect(service.calendarRangeLoaded()).toBe(true);
    expect(service.calendarRangeTruncated()).toBe(true);
    expect(service.undatedTruncated()).toBe(true);

    // Signing out drops the sticky flags, so nothing carries over between
    // accounts sharing the tab.
    currentUserId.set(null);
    isAuthenticated.set(false);
    tick();

    expect(service.calendarRangeTasks()).toEqual([]);
    expect(service.calendarRangeLoaded()).toBe(false);
    expect(service.calendarRangeTruncated()).toBe(false);
    expect(service.undatedTruncated()).toBe(false);

    // The next user therefore starts from the loading state, not a stale
    // empty calendar, until their own fetch lands.
    isAuthenticated.set(true);
    currentUserId.set('user-2');
    tick();

    expect(service.calendarRangeLoaded()).toBe(false);

    http.expectOne((r) => r.urlWithParams.includes('dueFrom=2026-10-01')).flush(paginated([]));
    http.expectOne((r) => r.urlWithParams.includes('dueFrom=2026-01-04')).flush(paginated([]));
    tick();

    expect(service.calendarRangeLoaded()).toBe(true);
  }));

  it('returns an empty list when the tasks endpoint responds with 401', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    const request = http.expectOne(ACTIVE_URL);
    expect(request.request.withCredentials).toBeTrue();
    request.flush({ message: 'Unauthorized' }, { status: 401, statusText: 'Unauthorized' });

    const completedReq = http.expectOne(COMPLETED_URL);
    completedReq.flush({ message: 'Unauthorized' }, { status: 401, statusText: 'Unauthorized' });
    tick();

    expect(service.allActiveTasks()).toEqual([]);
    expect(service.recentlyCompleted()).toEqual([]);
  }));

  it('derives inbox, overdue, today, and upcoming selectors from the fetched tasks', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    const activeTasks: Task[] = [
      {
        id: 'inbox-1',
        title: 'Inbox item',
        status: 'inbox',
        priority: 'medium',
        completed: false,
        simpleMode: true,
        order: 0,
        createdAt: dayOffset(-1),
        updatedAt: dayOffset(-1),
      },
      {
        id: 'overdue-1',
        title: 'Overdue item',
        status: 'today',
        priority: 'high',
        completed: false,
        dueDate: dayOffset(-1),
        simpleMode: false,
        order: 1,
        createdAt: dayOffset(-2),
        updatedAt: dayOffset(-2),
      },
      {
        id: 'today-1',
        title: 'Today item',
        status: 'today',
        priority: 'medium',
        completed: false,
        dueDate: dayOffset(0),
        simpleMode: false,
        order: 2,
        createdAt: dayOffset(-1),
        updatedAt: dayOffset(-1),
      },
      {
        id: 'upcoming-1',
        title: 'Upcoming item',
        status: 'upcoming',
        priority: 'low',
        completed: false,
        dueDate: dayOffset(5),
        simpleMode: false,
        order: 4,
        createdAt: dayOffset(-1),
        updatedAt: dayOffset(-1),
      },
      {
        id: 'inbox-due-today',
        title: 'Inbox item due today',
        status: 'inbox',
        priority: 'medium',
        completed: false,
        dueDate: dayOffset(0),
        simpleMode: false,
        order: 5,
        createdAt: dayOffset(-1),
        updatedAt: dayOffset(-1),
      },
      {
        id: 'inbox-due-upcoming',
        title: 'Inbox item due later',
        status: 'inbox',
        priority: 'medium',
        completed: false,
        dueDate: dayOffset(5),
        simpleMode: false,
        order: 6,
        createdAt: dayOffset(-1),
        updatedAt: dayOffset(-1),
      },
      {
        id: 'upcoming-overdue',
        title: 'Upcoming item now overdue',
        status: 'upcoming',
        priority: 'high',
        completed: false,
        dueDate: dayOffset(-2),
        simpleMode: false,
        order: 7,
        createdAt: dayOffset(-3),
        updatedAt: dayOffset(-3),
      },
    ];

    const completedTasks: Task[] = [
      {
        id: 'done-1',
        title: 'Completed item',
        status: 'today',
        priority: 'low',
        completed: true,
        dueDate: dayOffset(0),
        simpleMode: false,
        order: 3,
        createdAt: dayOffset(-1),
        updatedAt: dayOffset(-1),
      },
    ];

    http.expectOne(ACTIVE_URL).flush(paginated(activeTasks));
    http.expectOne(COMPLETED_URL).flush(paginated(completedTasks));
    tick();

    // Flush today view
    flushView(http, 'view=today', [
      activeTasks.find((t) => t.id === 'today-1')!,
      activeTasks.find((t) => t.id === 'inbox-due-today')!,
    ]);

    // Flush overdue view
    flushView(http, 'overdue=true', [
      activeTasks.find((t) => t.id === 'overdue-1')!,
      activeTasks.find((t) => t.id === 'upcoming-overdue')!,
    ]);

    // Flush inbox view
    flushView(http, 'view=inbox', [activeTasks.find((t) => t.id === 'inbox-1')!]);

    // Flush upcoming view
    flushView(http, 'view=upcoming', [
      activeTasks.find((t) => t.id === 'upcoming-1')!,
      activeTasks.find((t) => t.id === 'inbox-due-upcoming')!,
    ]);

    // Flush completedSince view
    flushView(http, 'completedSince=', completedTasks);

    tick();

    expect(service.inboxTasks().map((task) => task.id)).toEqual(['inbox-1']);
    expect(service.overdueTasks().map((task) => task.id)).toEqual([
      'overdue-1',
      'upcoming-overdue',
    ]);
    expect(service.todayTasks().map((task) => task.id)).toEqual(['today-1', 'inbox-due-today']);
    expect(service.todayCompletedTasks().map((task) => task.id)).toEqual(['done-1']);
    expect(service.upcomingTasks().map((task) => task.id)).toEqual([
      'upcoming-1',
      'inbox-due-upcoming',
    ]);
    expect(service.recentlyCompleted().map((task) => task.id)).toEqual(['done-1']);
    expect(service.upcomingTaskGroups()).toEqual([
      {
        label: 'This Week',
        tasks: [
          jasmine.objectContaining({ id: 'upcoming-1' }),
          jasmine.objectContaining({ id: 'inbox-due-upcoming' }),
        ],
      },
    ]);
  }));

  it('loads every page of tasks completed today', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);
    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    const pageOne = http.expectOne(
      (request) =>
        request.urlWithParams.includes('completedSince=') &&
        request.urlWithParams.includes('page=1'),
    );
    expect(pageOne.request.urlWithParams).toContain('pageSize=3000');
    flushDefaultViews(http);

    const firstTask: Task = {
      id: 'completed-today-1',
      title: 'First completion',
      status: 'today',
      priority: 'medium',
      completed: true,
      order: 0,
      createdAt: '2026-06-12T10:00:00.000Z',
      updatedAt: '2026-06-12T10:00:00.000Z',
    };
    pageOne.flush({
      data: [firstTask],
      meta: {
        total: 3001,
        page: 1,
        pageSize: 3000,
        totalPages: 2,
        hasNextPage: true,
        hasPreviousPage: false,
      },
    });
    tick();

    const pageTwo = http.expectOne(
      (request) =>
        request.urlWithParams.includes('completedSince=') &&
        request.urlWithParams.includes('page=2'),
    );
    const secondTask: Task = { ...firstTask, id: 'completed-today-3001' };
    pageTwo.flush({
      data: [secondTask],
      meta: {
        total: 3001,
        page: 2,
        pageSize: 3000,
        totalPages: 2,
        hasNextPage: false,
        hasPreviousPage: true,
      },
    });
    tick();

    expect(service.todayCompletedTasks().map((task) => task.id)).toEqual([
      'completed-today-1',
      'completed-today-3001',
    ]);
  }));

  it('refreshes the completed-today query when the user timezone reaches a new day', fakeAsync(() => {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    const beforeMidnight = DateTime.fromISO('2026-06-12T23:59:30', {
      zone: timezone,
    }) as DateTime<true>;
    const afterMidnight = beforeMidnight.plus({ minutes: 2 });
    spyOn(DateTime, 'now').and.returnValues(beforeMidnight, afterMidnight);

    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);
    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    const beforeDate = beforeMidnight.toFormat('yyyy-MM-dd');
    const initialRequest = http.expectOne((request) =>
      request.urlWithParams.includes(`completedSince=${beforeDate}`),
    );
    flushDefaultViews(http);
    initialRequest.flush(paginated([]));
    tick();

    tick(60_000);
    const afterDate = afterMidnight.toFormat('yyyy-MM-dd');
    const nextDayRequest = http.expectOne((request) =>
      request.urlWithParams.includes(`completedSince=${afterDate}`),
    );
    nextDayRequest.flush(paginated([]));
    tick();

    expect(service.todayCompletedTasks()).toEqual([]);
  }));

  it('treats date-only due dates as local calendar days', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);
    const today = new Date();
    const todayDateOnly = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, '0'),
      String(today.getDate()).padStart(2, '0'),
    ].join('-');

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    http.expectOne(ACTIVE_URL).flush(
      paginated([
        {
          id: 'date-only-today',
          title: 'Date-only today',
          status: 'inbox',
          priority: 'medium',
          completed: false,
          dueDate: todayDateOnly,
          simpleMode: false,
          order: 0,
          createdAt: dayOffset(0),
          updatedAt: dayOffset(0),
        },
      ]),
    );
    flushCompletedTasks(http);
    tick();

    flushView(http, 'view=today', [
      {
        id: 'date-only-today',
        title: 'Date-only today',
        status: 'inbox',
        priority: 'medium',
        completed: false,
        dueDate: todayDateOnly,
        simpleMode: false,
        order: 0,
        createdAt: dayOffset(0),
        updatedAt: dayOffset(0),
      },
    ]);

    flushView(http, 'view=inbox', []);

    tick();

    expect(service.todayTasks().map((task) => task.id)).toEqual(['date-only-today']);
    expect(service.inboxTasks()).toEqual([]);
  }));

  it('includes all completed tasks in the archive selector', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    const completedTasks: Task[] = [
      {
        id: 'recent-done',
        title: 'Recent completed task',
        status: 'done',
        priority: 'medium',
        completed: true,
        simpleMode: true,
        order: 0,
        createdAt: daysAgo(3),
        updatedAt: daysAgo(3),
      },
      {
        id: 'old-done',
        title: 'Old completed task',
        status: 'done',
        priority: 'medium',
        completed: true,
        simpleMode: true,
        order: 1,
        createdAt: daysAgo(40),
        updatedAt: daysAgo(40),
      },
    ];

    http.expectOne(ACTIVE_URL).flush(paginated([]));
    http.expectOne(COMPLETED_URL).flush(paginated(completedTasks));
    tick();

    expect(service.recentlyCompleted().map((task) => task.id)).toEqual(['recent-done', 'old-done']);
  }));

  it('creates a task and refreshes the fetched list', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    http.expectOne(ACTIVE_URL).flush(paginated([]));
    flushCompletedTasks(http);
    tick();

    let createdTask: Task | undefined;
    void service
      .createTask({
        title: 'New capture',
        status: 'inbox',
        priority: 'medium',
        simpleMode: true,
      })
      .then((task) => {
        createdTask = task;
      });

    const postRequest = http.expectOne(
      (req) => req.url.startsWith('http://localhost:3000/tasks') && req.method === 'POST',
    );
    expect(postRequest.request.withCredentials).toBeTrue();
    postRequest.flush({
      id: 'created-1',
      title: 'New capture',
      status: 'inbox',
      priority: 'medium',
      completed: false,
      simpleMode: true,
      order: 0,
      createdAt: dayOffset(0),
      updatedAt: dayOffset(0),
    });
    tick();

    http.expectOne(ACTIVE_URL).flush(
      paginated([
        {
          id: 'created-1',
          title: 'New capture',
          status: 'inbox',
          priority: 'medium',
          completed: false,
          simpleMode: true,
          order: 0,
          createdAt: dayOffset(0),
          updatedAt: dayOffset(0),
        },
      ]),
    );
    flushCompletedTasks(http);
    tick();

    flushView(http, 'view=inbox', [
      {
        id: 'created-1',
        title: 'New capture',
        status: 'inbox',
        priority: 'medium',
        completed: false,
        simpleMode: true,
        order: 0,
        createdAt: dayOffset(0),
        updatedAt: dayOffset(0),
      },
    ]);

    tick();

    expect(createdTask?.id).toBe('created-1');
    expect(service.inboxTasks().map((task) => task.id)).toEqual(['created-1']);
    expect(labelServiceStub.refresh).toHaveBeenCalled();
    expect(projectServiceStub.refresh).toHaveBeenCalled();
  }));

  it('updates a task with metadata and refreshes the list', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    http.expectOne(ACTIVE_URL).flush(paginated([]));
    flushCompletedTasks(http);
    tick();

    void service.updateTask('task-1', {
      title: 'Refined task',
      simpleMode: false,
      dueDate: '2026-04-08',
    });

    const patchRequest = http.expectOne(
      (req) => req.method === 'PATCH' && req.url.startsWith('http://localhost:3000/tasks/task-1'),
    );
    expect(patchRequest.request.withCredentials).toBeTrue();
    patchRequest.flush({
      id: 'task-1',
      title: 'Refined task',
      status: 'inbox',
      priority: 'medium',
      completed: false,
      simpleMode: false,
      dueDate: '2026-04-08',
      order: 0,
      createdAt: dayOffset(0),
      updatedAt: dayOffset(0),
    });
    tick();

    http.expectOne(ACTIVE_URL).flush(
      paginated([
        {
          id: 'task-1',
          title: 'Refined task',
          status: 'inbox',
          priority: 'medium',
          completed: false,
          simpleMode: false,
          dueDate: '2026-04-08',
          order: 0,
          createdAt: dayOffset(0),
          updatedAt: dayOffset(0),
        },
      ]),
    );
    flushCompletedTasks(http);
    tick();

    flushView(http, 'view=inbox', [
      {
        id: 'task-1',
        title: 'Refined task',
        status: 'inbox',
        priority: 'medium',
        completed: false,
        simpleMode: false,
        dueDate: '2026-04-08',
        order: 0,
        createdAt: dayOffset(0),
        updatedAt: dayOffset(0),
      },
    ]);

    tick();

    expect(service.inboxTasks()[0]?.simpleMode).toBeFalse();
    expect(labelServiceStub.refresh).toHaveBeenCalled();
    expect(projectServiceStub.refresh).toHaveBeenCalled();
  }));

  it('refreshes recentlyCompleted when refreshState increments', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    http.expectOne(ACTIVE_URL).flush(paginated([]));
    http.expectOne(COMPLETED_URL).flush(
      paginated([
        {
          id: 'completed-1',
          title: 'First batch',
          status: 'done' as const,
          priority: 'medium' as const,
          completed: true,
          simpleMode: true,
          order: 0,
          createdAt: daysAgo(5),
          updatedAt: daysAgo(5),
        },
      ]),
    );
    tick();

    expect(service.recentlyCompleted().map((t) => t.id)).toEqual(['completed-1']);

    service.refresh();
    tick();

    http.expectOne(ACTIVE_URL).flush(paginated([]));
    http.expectOne(COMPLETED_URL).flush(
      paginated([
        {
          id: 'completed-1',
          title: 'First batch',
          status: 'done' as const,
          priority: 'medium' as const,
          completed: true,
          simpleMode: true,
          order: 0,
          createdAt: daysAgo(5),
          updatedAt: daysAgo(5),
        },
        {
          id: 'completed-2',
          title: 'Just finished',
          status: 'done' as const,
          priority: 'high' as const,
          completed: true,
          simpleMode: false,
          order: 1,
          createdAt: daysAgo(1),
          updatedAt: daysAgo(1),
        },
      ]),
    );
    tick();

    expect(service.recentlyCompleted().map((t) => t.id)).toEqual(['completed-1', 'completed-2']);
  }));

  it('surfaces any failed stream as the composite Today view error', () => {
    const service = TestBed.inject(TaskService);
    const store = TestBed.inject(TaskListStore);

    expect(service.todayViewError()).toBeNull();
    store.setError('Overdue failed', 'overdue');
    expect(service.todayViewError()).toBe('Overdue failed');

    store.setError(null, 'overdue');
    store.setError('Completed failed', 'completed');
    expect(service.todayViewError()).toBe('Completed failed');
  });

  it('deletes a task and refreshes the list', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    http.expectOne(ACTIVE_URL).flush(paginated([]));
    flushCompletedTasks(http);
    tick();

    void service.deleteTask('task-to-delete');

    const deleteRequest = http.expectOne('http://localhost:3000/tasks/task-to-delete');
    expect(deleteRequest.request.method).toBe('DELETE');
    expect(deleteRequest.request.withCredentials).toBeTrue();
    deleteRequest.flush({ ok: true });
    tick();

    http.expectOne(ACTIVE_URL).flush(paginated([]));
    flushCompletedTasks(http);
    tick();

    expect(service.error()).toBeNull();
    expect(labelServiceStub.refresh).toHaveBeenCalled();
    expect(projectServiceStub.refresh).toHaveBeenCalled();
  }));

  it('clears completed tasks and bumps the fetch version', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    http.expectOne(ACTIVE_URL).flush(paginated([]));
    flushCompletedTasks(http);
    tick();

    const versionBefore = service.version();

    let result: { ok: boolean; removed: number } | undefined;
    void service.clearCompletedTasks().then((value) => (result = value));

    const clearRequest = http.expectOne('http://localhost:3000/tasks/completed');
    expect(clearRequest.request.method).toBe('DELETE');
    expect(clearRequest.request.withCredentials).toBeTrue();
    clearRequest.flush({ ok: true, removed: 3 });
    tick();

    expect(result).toEqual({ ok: true, removed: 3 });
    expect(service.version()).toBeGreaterThan(versionBefore);
    expect(labelServiceStub.refresh).toHaveBeenCalled();
    expect(projectServiceStub.refresh).toHaveBeenCalled();
  }));

  it('fetches soft-deleted tasks from Trash', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    http.expectOne(ACTIVE_URL).flush(paginated([]));
    flushCompletedTasks(http);
    tick();

    const trashed = { id: 'trashed-1', title: 'Deleted with project' } as Task;
    let received: Task[] = [];
    service.getDeletedTasks(2, 25).subscribe((response) => (received = response.data));

    const request = http.expectOne(
      'http://localhost:3000/tasks?deleted=true&includeSubtasks=true&page=2&pageSize=25',
    );
    expect(request.request.method).toBe('GET');
    expect(request.request.withCredentials).toBeTrue();
    request.flush(paginated([trashed]));
    tick();

    expect(received.map((task) => task.id)).toEqual(['trashed-1']);
  }));

  it('restores a task from Trash and refreshes dependent state', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    http.expectOne(ACTIVE_URL).flush(paginated([]));
    flushCompletedTasks(http);
    tick();

    const versionBefore = service.version();
    void service.restoreTask('trashed-1');

    const request = http.expectOne('http://localhost:3000/tasks/trashed-1/restore');
    expect(request.request.method).toBe('POST');
    expect(request.request.withCredentials).toBeTrue();
    request.flush({ ok: true });
    tick();

    expect(service.error()).toBeNull();
    expect(service.version()).toBeGreaterThan(versionBefore);
    expect(labelServiceStub.refresh).toHaveBeenCalled();
    expect(projectServiceStub.refresh).toHaveBeenCalled();

    http.expectOne(ACTIVE_URL).flush(paginated([]));
    flushCompletedTasks(http);
    tick();
  }));

  it('fetches unassigned tasks for the project picker', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    http.expectOne(ACTIVE_URL).flush(paginated([]));
    flushCompletedTasks(http);
    tick();

    let received: Task[] = [];
    service.getUnassignedTasks().subscribe((response) => (received = response.data));

    const request = http.expectOne(
      'http://localhost:3000/tasks?unassigned=true&completed=false&page=1&pageSize=3000',
    );
    expect(request.request.method).toBe('GET');
    request.flush(paginated([{ id: 'loose-1', title: 'Loose task' } as Task]));
    tick();

    expect(received.map((task) => task.id)).toEqual(['loose-1']);
  }));

  it('updates several tasks in one batch request', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    http.expectOne(ACTIVE_URL).flush(paginated([]));
    flushCompletedTasks(http);
    tick();

    const versionBefore = service.version();
    const patch = { projectId: 'project-1', sectionId: 'section-1', priority: 'high' as const };
    void service.updateTasks(['loose-1', 'loose-2'], patch);

    const request = http.expectOne('http://localhost:3000/tasks');
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({ taskIds: ['loose-1', 'loose-2'], patch });
    request.flush({ ok: true, updated: 2 });
    tick();

    expect(service.version()).toBeGreaterThan(versionBefore);
    expect(labelServiceStub.refresh).toHaveBeenCalled();
    expect(projectServiceStub.refresh).toHaveBeenCalled();

    http.expectOne(ACTIVE_URL).flush(paginated([]));
    flushCompletedTasks(http);
    tick();
  }));

  describe('error handling', () => {
    it('sets error state when allActiveTasks fetch fails with a network error', fakeAsync(() => {
      const service = TestBed.inject(TaskService);
      const http = TestBed.inject(HttpTestingController);

      initialized.set(true);
      isAuthenticated.set(true);
      currentUserId.set('user-1');
      tick();

      const req = http.expectOne(ACTIVE_URL);
      req.error(new ProgressEvent('error'));
      tick();

      expect(service.allActiveTasks()).toEqual([]);
      expect(service.error()).toBe('Could not load tasks right now.');
    }));

    it('sets error state when allActiveTasks fetch fails with a 500', fakeAsync(() => {
      const service = TestBed.inject(TaskService);
      const http = TestBed.inject(HttpTestingController);

      initialized.set(true);
      isAuthenticated.set(true);
      currentUserId.set('user-1');
      tick();

      const req = http.expectOne(ACTIVE_URL);
      req.flush(
        { message: 'Internal Server Error' },
        { status: 500, statusText: 'Internal Server Error' },
      );
      tick();

      expect(service.allActiveTasks()).toEqual([]);
      expect(service.error()).toBe('Could not load tasks right now.');
    }));

    it('does not set error state when allActiveTasks fetch fails with a 401', fakeAsync(() => {
      const service = TestBed.inject(TaskService);
      const http = TestBed.inject(HttpTestingController);

      initialized.set(true);
      isAuthenticated.set(true);
      currentUserId.set('user-1');
      tick();

      const req = http.expectOne(ACTIVE_URL);
      req.flush({ message: 'Unauthorized' }, { status: 401, statusText: 'Unauthorized' });
      tick();

      expect(service.allActiveTasks()).toEqual([]);
      expect(service.error()).toBeNull();
    }));

    it('sets error state when todayTasks fetch fails', fakeAsync(() => {
      const service = TestBed.inject(TaskService);
      const http = TestBed.inject(HttpTestingController);

      initialized.set(true);
      isAuthenticated.set(true);
      currentUserId.set('user-1');
      tick();

      // Flush allActiveTasks and recentlyCompleted first
      http.expectOne(ACTIVE_URL).flush(paginated([]));
      http.expectOne(COMPLETED_URL).flush(paginated([]));

      // Now fail the todayTasks request
      const todayReq = http.match((req) => req.urlWithParams.includes('view=today'))[0];
      todayReq.error(new ProgressEvent('error'));
      tick();

      // Flush remaining view requests
      flushDefaultViews(http);

      expect(service.todayTasks()).toEqual([]);
      expect(service.error()).toBe('Could not load today tasks right now.');
    }));

    it('clears error state on successful load after a failure', fakeAsync(() => {
      const service = TestBed.inject(TaskService);
      const http = TestBed.inject(HttpTestingController);

      initialized.set(true);
      isAuthenticated.set(true);
      currentUserId.set('user-1');
      tick();

      // First load fails
      http.expectOne(ACTIVE_URL).error(new ProgressEvent('error'));
      tick();
      expect(service.error()).toBe('Could not load tasks right now.');

      // Trigger a refresh
      service.refresh();
      tick();

      // Second load succeeds
      http.expectOne(ACTIVE_URL).flush(paginated([]));
      flushDefaultViews(http);
      tick();

      expect(service.error()).toBeNull();
    }));

    it('sets error state when overdueTasks fetch fails', fakeAsync(() => {
      const service = TestBed.inject(TaskService);
      const http = TestBed.inject(HttpTestingController);

      initialized.set(true);
      isAuthenticated.set(true);
      currentUserId.set('user-1');
      tick();

      http.expectOne(ACTIVE_URL).flush(paginated([]));
      http.expectOne(COMPLETED_URL).flush(paginated([]));

      const overdueReq = http.match((req) => req.urlWithParams.includes('overdue=true'))[0];
      overdueReq.error(new ProgressEvent('error'));
      tick();

      flushDefaultViews(http);

      expect(service.overdueTasks()).toEqual([]);
      expect(service.error()).toBe('Could not load overdue tasks right now.');
    }));

    it('sets error state when inboxTasks fetch fails', fakeAsync(() => {
      const service = TestBed.inject(TaskService);
      const http = TestBed.inject(HttpTestingController);

      initialized.set(true);
      isAuthenticated.set(true);
      currentUserId.set('user-1');
      tick();

      http.expectOne(ACTIVE_URL).flush(paginated([]));
      http.expectOne(COMPLETED_URL).flush(paginated([]));

      const inboxReq = http.match((req) => req.urlWithParams.includes('view=inbox'))[0];
      inboxReq.error(new ProgressEvent('error'));
      tick();

      flushDefaultViews(http);

      expect(service.inboxTasks()).toEqual([]);
      expect(service.error()).toBe('Could not load inbox tasks right now.');
    }));

    it('sets error state when upcomingTasks fetch fails', fakeAsync(() => {
      const service = TestBed.inject(TaskService);
      const http = TestBed.inject(HttpTestingController);

      initialized.set(true);
      isAuthenticated.set(true);
      currentUserId.set('user-1');
      tick();

      http.expectOne(ACTIVE_URL).flush(paginated([]));
      http.expectOne(COMPLETED_URL).flush(paginated([]));

      const upcomingReq = http.match((req) => req.urlWithParams.includes('view=upcoming'))[0];
      upcomingReq.error(new ProgressEvent('error'));
      tick();

      flushDefaultViews(http);

      expect(service.upcomingTasks()).toEqual([]);
      expect(service.error()).toBe('Could not load upcoming tasks right now.');
    }));

    it('does not set inline error state when createTask fails', fakeAsync(() => {
      const service = TestBed.inject(TaskService);
      const http = TestBed.inject(HttpTestingController);

      initialized.set(true);
      isAuthenticated.set(true);
      currentUserId.set('user-1');
      tick();

      http.expectOne(ACTIVE_URL).flush(paginated([]));
      flushCompletedTasks(http);
      tick();

      let thrown = false;
      void service
        .createTask({
          title: 'Failing task',
          status: 'inbox',
          priority: 'medium',
        })
        .catch(() => {
          thrown = true;
        });

      const postReq = http.expectOne(
        (req) => req.url.startsWith('http://localhost:3000/tasks') && req.method === 'POST',
      );
      postReq.flush(
        { message: 'Internal Server Error' },
        { status: 500, statusText: 'Internal Server Error' },
      );
      tick();

      expect(thrown).toBeTrue();
      expect(service.error()).toBeNull();
    }));

    it('does not set inline error state when updateTask fails', fakeAsync(() => {
      const service = TestBed.inject(TaskService);
      const http = TestBed.inject(HttpTestingController);

      initialized.set(true);
      isAuthenticated.set(true);
      currentUserId.set('user-1');
      tick();

      http.expectOne(ACTIVE_URL).flush(paginated([]));
      flushCompletedTasks(http);
      tick();

      let thrown = false;
      void service.updateTask('task-1', { title: 'Updated' }).catch(() => {
        thrown = true;
      });

      const patchReq = http.expectOne(
        (req) => req.method === 'PATCH' && req.url.startsWith('http://localhost:3000/tasks/task-1'),
      );
      patchReq.flush(
        { message: 'Internal Server Error' },
        { status: 500, statusText: 'Internal Server Error' },
      );
      tick();

      expect(thrown).toBeTrue();
      expect(service.error()).toBeNull();
    }));

    it('does not set inline error state when deleteTask fails', fakeAsync(() => {
      const service = TestBed.inject(TaskService);
      const http = TestBed.inject(HttpTestingController);

      initialized.set(true);
      isAuthenticated.set(true);
      currentUserId.set('user-1');
      tick();

      http.expectOne(ACTIVE_URL).flush(paginated([]));
      flushCompletedTasks(http);
      tick();

      let thrown = false;
      void service.deleteTask('task-1').catch(() => {
        thrown = true;
      });

      const deleteReq = http.expectOne('http://localhost:3000/tasks/task-1');
      deleteReq.flush(
        { message: 'Internal Server Error' },
        { status: 500, statusText: 'Internal Server Error' },
      );
      tick();

      expect(thrown).toBeTrue();
      expect(service.error()).toBeNull();
    }));

    it('leaves a load error intact when a mutation fails', fakeAsync(() => {
      const service = TestBed.inject(TaskService);
      const http = TestBed.inject(HttpTestingController);

      initialized.set(true);
      isAuthenticated.set(true);
      currentUserId.set('user-1');
      tick();

      const loadReq = http.expectOne(ACTIVE_URL);
      loadReq.flush(
        { message: 'Internal Server Error' },
        { status: 500, statusText: 'Internal Server Error' },
      );
      tick();
      expect(service.error()).toBe('Could not load tasks right now.');

      let thrown = false;
      void service
        .createTask({ title: 'Failing task', status: 'inbox', priority: 'medium' })
        .catch(() => {
          thrown = true;
        });

      const postReq = http.expectOne(
        (req) => req.url.startsWith('http://localhost:3000/tasks') && req.method === 'POST',
      );
      postReq.flush(
        { message: 'Internal Server Error' },
        { status: 500, statusText: 'Internal Server Error' },
      );
      tick();

      expect(thrown).toBeTrue();
      expect(service.error()).toBe('Could not load tasks right now.');
    }));
  });

  it('fetchAllTasks returns all tasks from the export endpoint', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    let result: Task[] | undefined;
    void service.fetchAllTasks().then((tasks) => {
      result = tasks;
    });

    const req = http.expectOne(
      (r) => r.urlWithParams.includes('/tasks') && r.urlWithParams.includes('export=true'),
    );
    req.flush(
      paginated([
        {
          id: 't1',
          title: 'Task 1',
          status: 'inbox',
          priority: 'medium',
          completed: false,
          order: 0,
          createdAt: '',
          updatedAt: '',
        },
        {
          id: 't2',
          title: 'Task 2',
          status: 'done',
          priority: 'low',
          completed: true,
          order: 1,
          createdAt: '',
          updatedAt: '',
        },
      ]),
    );
    tick();

    expect(result?.length).toBe(2);
    expect(result?.map((t) => t.id)).toEqual(['t1', 't2']);
  }));

  it('cleanupRetention swallows a failure without raising inline error state', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    let result: boolean | undefined;
    void service.cleanupRetention().then((value) => {
      result = value;
    });
    const req = http.expectOne((r) => r.url.endsWith('/tasks/retention/cleanup'));
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('X-Skip-Error')).toBe('true');
    req.flush({ message: 'Server Error' }, { status: 500, statusText: 'Server Error' });
    tick();

    expect(result).toBeFalse();
    expect(service.error()).toBeNull();
  }));

  it('cleanupRetention reports success to the caller', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    let result: boolean | undefined;
    void service.cleanupRetention().then((value) => {
      result = value;
    });

    const req = http.expectOne((r) => r.url.endsWith('/tasks/retention/cleanup'));
    req.flush({ ok: true });
    tick();

    expect(result).toBeTrue();
  }));

  it('fetchSubtasks returns subtasks for a given parent', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    let result: Task[] | undefined;
    void service.fetchSubtasks('parent-1').then((tasks) => {
      result = tasks;
    });

    const req = http.expectOne(
      (r) =>
        r.urlWithParams.includes('parentId=parent-1') && r.urlWithParams.includes('pageSize=100'),
    );
    req.flush(
      paginated([
        {
          id: 'sub-1',
          title: 'Subtask 1',
          status: 'inbox',
          priority: 'low',
          completed: false,
          order: 0,
          createdAt: '',
          updatedAt: '',
          parentId: 'parent-1',
        },
      ]),
    );
    tick();

    expect(result?.length).toBe(1);
    expect(result?.[0].id).toBe('sub-1');
  }));

  it('fetchSubtasks returns empty array on error', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    let result: Task[] | undefined;
    void service.fetchSubtasks('parent-1').then((tasks) => {
      result = tasks;
    });

    const req = http.expectOne((r) => r.urlWithParams.includes('parentId=parent-1'));
    req.flush(
      { message: 'Internal Server Error' },
      { status: 500, statusText: 'Internal Server Error' },
    );
    tick();

    expect(result).toEqual([]);
  }));

  it('formatTaskDate returns formatted date string', () => {
    const service = TestBed.inject(TaskService);
    const result = service.formatTaskDate('2026-04-08');
    expect(result).toBeTruthy();
    expect(result).toContain('Apr');
    expect(result).toContain('8');
  });

  it('formatTaskDate returns empty string for null input', () => {
    const service = TestBed.inject(TaskService);
    expect(service.formatTaskDate(null)).toBe('');
    expect(service.formatTaskDate(undefined)).toBe('');
  });

  it('upcomingBucketForTask returns Later for tasks without due date', () => {
    const service = TestBed.inject(TaskService);
    const task: Task = {
      id: 'no-due',
      title: 'No due date',
      status: 'inbox',
      priority: 'medium',
      completed: false,
      order: 0,
      createdAt: '',
      updatedAt: '',
    };
    expect(service.upcomingBucketForTask(task)).toBe('Later');
  });

  it('upcomingBucketForTask returns This Week for tasks due within 7 days', () => {
    const service = TestBed.inject(TaskService);
    const task: Task = {
      id: 'this-week',
      title: 'This week',
      status: 'inbox',
      priority: 'medium',
      completed: false,
      order: 0,
      createdAt: '',
      updatedAt: '',
      dueDate: dayOffset(3),
    };
    expect(service.upcomingBucketForTask(task)).toBe('This Week');
  });

  it('upcomingBucketForTask returns Next Week for tasks due in 8-14 days', () => {
    const service = TestBed.inject(TaskService);
    const task: Task = {
      id: 'next-week',
      title: 'Next week',
      status: 'inbox',
      priority: 'medium',
      completed: false,
      order: 0,
      createdAt: '',
      updatedAt: '',
      dueDate: dayOffset(10),
    };
    expect(service.upcomingBucketForTask(task)).toBe('Next Week');
  });

  it('upcomingBucketForTask returns Later for tasks due beyond 14 days', () => {
    const service = TestBed.inject(TaskService);
    const task: Task = {
      id: 'far-out',
      title: 'Far out',
      status: 'inbox',
      priority: 'medium',
      completed: false,
      order: 0,
      createdAt: '',
      updatedAt: '',
      dueDate: dayOffset(21),
    };
    expect(service.upcomingBucketForTask(task)).toBe('Later');
  });

  it('getArchivedTasks returns an observable with paginated tasks', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    let result: any;
    service.getArchivedTasks(1, 20).subscribe((res) => {
      result = res;
    });

    const req = http.expectOne(
      (r) =>
        r.urlWithParams.includes('page=1') &&
        r.urlWithParams.includes('pageSize=20') &&
        r.urlWithParams.includes('completed=true'),
    );
    req.flush(
      paginated([
        {
          id: 'archived-1',
          title: 'Archived',
          status: 'done',
          priority: 'low',
          completed: true,
          order: 0,
          createdAt: '',
          updatedAt: '',
        },
      ]),
    );
    tick();

    expect(result.data.length).toBe(1);
    expect(result.data[0].id).toBe('archived-1');
  }));

  it('fetchUndatedTasks$ requests active tasks without a due date', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    let result: Task[] | undefined;
    service.fetchUndatedTasks$().subscribe((response) => {
      result = response.data;
    });

    const req = http.expectOne(
      (r) =>
        r.urlWithParams.includes('hasDueDate=false') && r.urlWithParams.includes('pageSize=3000'),
    );
    expect(req.request.urlWithParams).toContain('completed=false');
    expect(req.request.urlWithParams).toContain('tz=');
    req.flush(
      paginated([
        {
          id: 'undated-1',
          title: 'No date',
          status: 'inbox',
          priority: 'medium',
          completed: false,
          order: 0,
          createdAt: '',
          updatedAt: '',
        },
      ]),
    );
    tick();

    expect(result?.map((task) => task.id)).toEqual(['undated-1']);
  }));

  it('fetchTasksDueBetween$ sends the inclusive calendar-date bounds', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    let result: Task[] | undefined;
    service.fetchTasksDueBetween$('2026-05-10', '2026-05-13').subscribe((response) => {
      result = response.data;
    });

    const req = http.expectOne(
      (r) =>
        r.urlWithParams.includes('dueFrom=2026-05-10') &&
        r.urlWithParams.includes('dueTo=2026-05-13'),
    );
    expect(req.request.urlWithParams).toContain('pageSize=3000');
    expect(req.request.urlWithParams).toContain('tz=');
    req.flush(paginated([]));
    tick();

    expect(result).toEqual([]);
  }));

  it('loads undatedTasks on first open', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    http.expectNone((r) => r.urlWithParams.includes('hasDueDate=false'));

    service.loadUndatedTasks();
    tick();

    http
      .expectOne((r) => r.urlWithParams.includes('hasDueDate=false'))
      .flush(
        paginated([
          {
            id: 'undated-1',
            title: 'No date',
            status: 'inbox',
            priority: 'medium',
            completed: false,
            order: 0,
            createdAt: '',
            updatedAt: '',
          },
        ]),
      );
    tick();

    expect(service.undatedTasks().map((task) => task.id)).toEqual(['undated-1']);

    // Already loaded: reopening the drawer reuses the list.
    service.loadUndatedTasks();
    tick();
    http.expectNone((r) => r.urlWithParams.includes('hasDueDate=false'));
  }));

  it('ignores loadUndatedTasks before auth is ready', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    service.loadUndatedTasks();
    tick();

    http.expectNone((r) => r.urlWithParams.includes('hasDueDate=false'));
    expect(service.undatedLoading()).toBe(false);
    expect(service.undatedLoaded()).toBe(false);
  }));

  it('reloads undated tasks after a failed request', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    service.loadUndatedTasks();
    tick();
    http
      .expectOne((r) => r.urlWithParams.includes('hasDueDate=false'))
      .flush('boom', { status: 500, statusText: 'Server Error' });
    tick();

    expect(service.undatedLoading()).toBe(false);
    expect(service.undatedLoaded()).toBe(false);
    expect(service.undatedTruncated()).toBe(false);

    service.loadUndatedTasks();
    tick();
    http
      .expectOne((r) => r.urlWithParams.includes('hasDueDate=false'))
      .flush(paginated([calendarTask('undated-2', '')]));
    tick();

    expect(service.undatedLoaded()).toBe(true);
    expect(service.undatedTasks().map((task) => task.id)).toEqual(['undated-2']);
  }));

  it('exposes calendarRangeReady only once the current range has settled', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    expect(service.calendarRangeReady()).toBe(false);

    service.setCalendarRange({
      grid: { from: '2026-10-01', to: '2026-11-11' },
      focus: { from: '2026-10-05', to: '2026-10-11' },
    });
    tick();
    expect(service.calendarRangeReady()).toBe(false);

    http.expectOne((r) => r.urlWithParams.includes('dueFrom=2026-10-01')).flush(paginated([]));
    tick();
    expect(service.calendarRangeReady()).toBe(true);

    service.setCalendarRange({
      grid: { from: '2026-11-01', to: '2026-12-12' },
      focus: { from: '2026-11-05', to: '2026-11-11' },
    });
    tick();
    expect(service.calendarRangeReady()).toBe(false);

    http.expectOne((r) => r.urlWithParams.includes('dueFrom=2026-11-01')).flush(paginated([]));
    tick();
    expect(service.calendarRangeReady()).toBe(true);
  }));

  function calendarTask(id: string, dueDate: string): Task {
    return {
      id,
      title: id,
      status: 'inbox',
      priority: 'medium',
      completed: false,
      dueDate,
      order: 0,
      createdAt: '',
      updatedAt: '',
    };
  }

  it('fetches the grid and the open day separately and merges the results', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    service.setCalendarRange({
      grid: { from: '2026-10-01', to: '2026-11-11' },
      focus: { from: '2026-01-04', to: '2026-01-10' },
    });
    tick();

    const gridReq = http.expectOne(
      (r) =>
        r.urlWithParams.includes('dueFrom=2026-10-01') &&
        r.urlWithParams.includes('dueTo=2026-11-11'),
    );
    const focusReq = http.expectOne(
      (r) =>
        r.urlWithParams.includes('dueFrom=2026-01-04') &&
        r.urlWithParams.includes('dueTo=2026-01-10'),
    );

    gridReq.flush(paginated([calendarTask('grid-1', '2026-10-02')]));
    // The grid task repeats in the focus window; the merged list keeps one copy.
    focusReq.flush(
      paginated([calendarTask('focus-1', '2026-01-05'), calendarTask('grid-1', '2026-10-02')]),
    );
    tick();

    expect(service.calendarRangeTasks().map((task) => task.id)).toEqual(['grid-1', 'focus-1']);
  }));

  it('reuses the grid data while the open day stays inside it', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    service.setCalendarRange({
      grid: { from: '2026-10-01', to: '2026-11-11' },
      focus: { from: '2026-10-04', to: '2026-10-10' },
    });
    tick();

    http
      .expectOne((r) => r.urlWithParams.includes('dueFrom=2026-10-01'))
      .flush(paginated([calendarTask('grid-1', '2026-10-02')]));
    tick();

    expect(service.calendarRangeTasks().map((task) => task.id)).toEqual(['grid-1']);
    http.expectNone((r) => r.urlWithParams.includes('dueFrom=2026-10-04'));

    // Moving the open day inside the grid changes its week, but the grid data
    // already covers it, so no request goes out.
    service.setCalendarRange({
      grid: { from: '2026-10-01', to: '2026-11-11' },
      focus: { from: '2026-10-11', to: '2026-10-17' },
    });
    tick();

    http.expectNone((r) => r.urlWithParams.includes('dueFrom=2026-10-01'));
  }));

  it('flags the calendar range as truncated when a window exceeds the page cap', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    service.setCalendarRange({
      grid: { from: '2026-10-01', to: '2026-11-11' },
      focus: { from: '2026-01-04', to: '2026-01-10' },
    });
    tick();

    http
      .expectOne((r) => r.urlWithParams.includes('dueFrom=2026-10-01'))
      .flush(paginated([calendarTask('grid-1', '2026-10-02')], { total: 4000 }));
    http
      .expectOne((r) => r.urlWithParams.includes('dueFrom=2026-01-04'))
      .flush(paginated([calendarTask('focus-1', '2026-01-05')]));
    tick();

    // The grid holds a page of its 4000-task total, so days are incomplete.
    expect(service.calendarRangeTruncated()).toBe(true);

    // A refetch that fits within the cap clears the flag.
    service.refresh();
    tick();
    http
      .expectOne((r) => r.urlWithParams.includes('dueFrom=2026-10-01'))
      .flush(paginated([calendarTask('grid-1', '2026-10-02')]));
    http
      .expectOne((r) => r.urlWithParams.includes('dueFrom=2026-01-04'))
      .flush(paginated([calendarTask('focus-1', '2026-01-05')]));
    tick();

    expect(service.calendarRangeTruncated()).toBe(false);
  }));

  it('flags the No date list as truncated when it exceeds the page cap', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    service.loadUndatedTasks();
    tick();

    http
      .expectOne((r) => r.urlWithParams.includes('hasDueDate=false'))
      .flush(paginated([calendarTask('undated-1', '')], { total: 5000 }));
    tick();

    expect(service.undatedTruncated()).toBe(true);
    expect(service.undatedTasks().map((task) => task.id)).toEqual(['undated-1']);
  }));

  it('flags task views that exceed the page cap and clears them on refetch', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();

    flushView(http, 'view=today', [calendarTask('today-1', '2026-10-19')], 4000);
    flushView(http, 'overdue=true', [calendarTask('overdue-1', '2026-10-01')]);
    flushView(http, 'view=inbox', [calendarTask('inbox-1', '')]);
    flushView(http, 'view=upcoming', [calendarTask('upcoming-1', '2026-11-01')]);
    tick();

    // Only Today holds more tasks than a page holds.
    expect(service.todayTruncated()).toBe(true);
    expect(service.overdueTruncated()).toBe(false);
    expect(service.inboxTruncated()).toBe(false);
    expect(service.upcomingTruncated()).toBe(false);

    // A refetch that fits within the cap clears the flag.
    service.refresh();
    tick();
    flushView(http, 'view=today', [calendarTask('today-1', '2026-10-19')]);
    flushView(http, 'overdue=true', [calendarTask('overdue-1', '2026-10-01')]);
    flushView(http, 'view=inbox', [calendarTask('inbox-1', '')]);
    flushView(http, 'view=upcoming', [calendarTask('upcoming-1', '2026-11-01')]);
    tick();

    expect(service.todayTruncated()).toBe(false);
  }));

  it('flags a new filter as pending and surfaces filter truncation', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();
    flushDefaultViews(http);
    tick();

    expect(service.filterPending()).toBeFalse();

    service.setFilters({
      labelIds: ['label-1'],
      labelMode: 'any',
      projectId: null,
      priority: null,
    });
    tick();

    expect(service.filterPending()).toBeTrue();

    const labeledTask: Task = {
      id: 'labeled-1',
      title: 'Labeled task',
      status: 'inbox',
      priority: 'medium',
      completed: false,
      createdAt: dayOffset(0),
      updatedAt: dayOffset(0),
      order: 0,
    };
    http
      .expectOne((request) => request.urlWithParams.includes('labelIds=label-1'))
      .flush(paginated([labeledTask], { total: 5000 }));
    tick();

    expect(service.filterPending()).toBeFalse();
    expect(service.filterTruncated()).toBeTrue();
    expect(service.filteredTasks().map((task) => task.id)).toEqual(['labeled-1']);
  }));

  it('sends project and priority alongside the label filter', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    initialized.set(true);
    isAuthenticated.set(true);
    currentUserId.set('user-1');
    tick();
    flushDefaultViews(http);
    tick();

    service.setFilters({
      labelIds: ['label-1'],
      labelMode: 'all',
      projectId: 'project-1',
      priority: 'high',
    });
    tick();

    const request = http.expectOne((candidate) =>
      candidate.urlWithParams.includes('projectId=project-1'),
    );
    expect(request.request.urlWithParams).toContain('labelIds=label-1');
    expect(request.request.urlWithParams).toContain('labelMode=all');
    expect(request.request.urlWithParams).toContain('priority=high');
    request.flush(paginated([], { total: 0 }));
    tick();

    expect(service.filterPending()).toBeFalse();
  }));

  it('imports normalized CSV data and refreshes tasks, labels, and projects', fakeAsync(() => {
    const service = TestBed.inject(TaskService);
    const http = TestBed.inject(HttpTestingController);

    let resolvedResult: unknown;
    void service
      .importData({
        idempotencyKey: 'import-key-1',
        projects: [],
        sections: [],
        labels: [],
        tasks: [],
      })
      .then((res) => {
        resolvedResult = res;
      });
    tick();

    const request = http.expectOne((candidate) => candidate.url.includes('/tasks/import'));
    expect(request.request.method).toBe('POST');
    expect(request.request.body.idempotencyKey).toBe('import-key-1');
    const mockResult = {
      created: { projects: 1, sections: 0, labels: 1, tasks: 2 },
      matched: { projects: 0, sections: 0, labels: 0 },
      warnings: [],
    };
    request.flush(mockResult);
    tick();

    expect(resolvedResult).toEqual(mockResult);
    expect(labelServiceStub.refresh).toHaveBeenCalled();
    expect(projectServiceStub.refresh).toHaveBeenCalled();
  }));
});
