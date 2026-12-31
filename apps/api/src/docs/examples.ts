export type OpenApiJsonContent = {
  example?: unknown;
};

export type OpenApiResponse = {
  content?: Record<string, OpenApiJsonContent>;
};

export type OpenApiOperation = {
  responses?: Record<string, OpenApiResponse>;
  requestBody?: {
    content?: Record<string, OpenApiJsonContent>;
  };
};

export type OpenApiPathRecord = Record<
  string,
  Partial<Record<'get' | 'post' | 'patch' | 'delete', OpenApiOperation>>
>;

export const examples = {
  apiInfo: {
    name: 'Yotara API',
    version: '0.1.0',
  },
  health: {
    status: 'ok',
    timestamp: '2026-03-16T12:00:00.000Z',
  },
  task: {
    id: '9fd8141d-e282-43b8-96d5-a19e6b6f0c8f',
    title: 'Write API docs',
    description: 'Document every route with OpenAPI',
    status: 'today',
    priority: 'high',
    completed: false,
    dueDate: '2026-03-18',
    projectId: '16f9232b-1dc3-4a8b-afec-0d6df02a4aa2',
    order: 0,
    createdAt: '2026-03-16T12:00:00.000Z',
    updatedAt: '2026-03-16T12:00:00.000Z',
  },
  createTask: {
    title: 'Write API docs',
    description: 'Document every route with OpenAPI',
    status: 'today',
    priority: 'high',
    dueDate: '2026-03-18',
    projectId: '16f9232b-1dc3-4a8b-afec-0d6df02a4aa2',
    recurrenceRule: {
      frequency: 'weekly',
      interval: 2,
    },
  },
  updateTask: {
    completed: true,
    status: 'done',
    projectId: null,
  },
  batchUpdateTasks: {
    taskIds: ['9fd8141d-e282-43b8-96d5-a19e6b6f0c8f', '3f2c1b7a-9d84-4f2e-b0a1-5c7d8e9f0a1b'],
    patch: {
      projectId: '16f9232b-1dc3-4a8b-afec-0d6df02a4aa2',
      priority: 'high',
    },
  },
  batchUpdateTasksResponse: {
    ok: true,
    updated: 2,
    missing: [],
  },
  paginatedTasks: {
    data: [
      {
        id: '9fd8141d-e282-43b8-96d5-a19e6b6f0c8f',
        title: 'Write API docs',
        description: 'Document every route with OpenAPI',
        status: 'today',
        priority: 'high',
        completed: false,
        dueDate: '2026-03-18',
        order: 0,
        createdAt: '2026-03-16T12:00:00.000Z',
        updatedAt: '2026-03-16T12:00:00.000Z',
      },
    ],
    meta: {
      total: 1,
      page: 1,
      pageSize: 50,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    },
  },
  project: {
    id: '16f9232b-1dc3-4a8b-afec-0d6df02a4aa2',
    name: 'Launch Yotara MVP',
    description: 'Defining the core user experience and visual language for the initial release.',
    color: 'sage',
    kind: 'project',
    sortOrder: 0,
    pinned: false,
    ownerId: 'user_123',
    taskCount: 18,
    completedTaskCount: 11,
    openTaskCount: 7,
    createdAt: '2026-03-16T12:00:00.000Z',
    updatedAt: '2026-03-18T09:30:00.000Z',
  },
  createProject: {
    name: 'Launch Yotara MVP',
    description: 'Defining the core user experience and visual language for the initial release.',
    color: 'sage',
  },
  updateProject: {
    description: 'Updated direction for the initial release',
    color: 'forest',
  },
  projects: [
    {
      id: '16f9232b-1dc3-4a8b-afec-0d6df02a4aa2',
      name: 'Launch Yotara MVP',
      description: 'Defining the core user experience and visual language for the initial release.',
      color: 'sage',
      kind: 'project',
      sortOrder: 0,
      pinned: false,
      ownerId: 'user_123',
      taskCount: 18,
      completedTaskCount: 11,
      openTaskCount: 7,
      createdAt: '2026-03-16T12:00:00.000Z',
      updatedAt: '2026-03-18T09:30:00.000Z',
    },
  ],
  calendarSource: {
    id: '3f2c1b7a-9d84-4f2e-b0a1-5c7d8e9f0a1b',
    name: 'Work',
    color: 'teal',
    enabled: true,
    host: 'calendar.google.com',
    eventCount: 24,
    lastFetchedAt: '2026-03-18T09:30:00.000Z',
    lastSuccessAt: '2026-03-18T09:30:00.000Z',
    lastError: null,
    createdAt: '2026-03-16T12:00:00.000Z',
    updatedAt: '2026-03-18T09:30:00.000Z',
  },
  createCalendarSource: {
    url: 'https://calendar.google.com/calendar/ical/example/basic.ics',
    name: 'Work',
    color: 'teal',
  },
  updateCalendarSource: {
    name: 'Work (renamed)',
    color: 'forest',
    enabled: true,
  },
  calendarSources: [
    {
      id: '3f2c1b7a-9d84-4f2e-b0a1-5c7d8e9f0a1b',
      name: 'Work',
      color: 'teal',
      enabled: true,
      host: 'calendar.google.com',
      eventCount: 24,
      lastFetchedAt: '2026-03-18T09:30:00.000Z',
      lastSuccessAt: '2026-03-18T09:30:00.000Z',
      lastError: null,
      createdAt: '2026-03-16T12:00:00.000Z',
      updatedAt: '2026-03-18T09:30:00.000Z',
    },
  ],
  calendarEvent: {
    id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
    sourceId: '3f2c1b7a-9d84-4f2e-b0a1-5c7d8e9f0a1b',
    sourceName: 'Work',
    sourceColor: 'teal',
    summary: 'Team standup',
    description: 'Daily sync',
    location: 'Room 3',
    allDay: false,
    dayKeys: ['2026-03-18'],
    startTime: '09:00',
    endTime: '09:30',
    floating: false,
    timezone: 'America/New_York',
    status: 'CONFIRMED',
  },
  calendarEvents: [
    {
      id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
      sourceId: '3f2c1b7a-9d84-4f2e-b0a1-5c7d8e9f0a1b',
      sourceName: 'Work',
      sourceColor: 'teal',
      summary: 'Team standup',
      description: 'Daily sync',
      location: 'Room 3',
      allDay: false,
      dayKeys: ['2026-03-18'],
      startTime: '09:00',
      endTime: '09:30',
      floating: false,
      timezone: 'America/New_York',
      status: 'CONFIRMED',
    },
  ],
  calendarSyncStatus: {
    sourceId: '3f2c1b7a-9d84-4f2e-b0a1-5c7d8e9f0a1b',
    eventCount: 24,
    lastFetchedAt: '2026-03-18T09:30:00.000Z',
    lastSuccessAt: '2026-03-18T09:30:00.000Z',
    lastError: null,
    truncated: false,
  },
  me: {
    user: {
      id: 'user_123',
      email: 'demo@example.com',
      name: 'Demo User',
      image: null,
      emailVerified: false,
      passwordSetupRequired: false,
      workspaceMode: null,
      onboardingCompleted: false,
      archiveAutoDelete: true,
      captureBehavior: 'quick',
      timezone: null,
      mcpEnabled: false,
      createdAt: '2026-03-16T12:00:00.000Z',
      updatedAt: '2026-03-16T12:00:00.000Z',
    },
  },
  apiError: (message: string) => ({ message }),
  authSignUp: {
    email: 'demo@example.com',
    password: 'Password123!',
    name: 'Demo User',
  },
  authSignIn: {
    email: 'demo@example.com',
    password: 'Password123!',
  },
  authChangePassword: {
    currentPassword: 'Password123!',
    newPassword: 'NewPassword123!',
    revokeOtherSessions: true,
  },
  deleteAccount: {
    password: 'Password123!',
  },
  authUser: {
    user: {
      id: 'user_123',
      email: 'demo@example.com',
      name: 'Demo User',
      image: null,
      emailVerified: false,
      passwordSetupRequired: false,
      workspaceMode: null,
      onboardingCompleted: false,
      archiveAutoDelete: true,
      captureBehavior: 'quick',
      createdAt: 1773652800000,
      updatedAt: 1773652800000,
    },
  },
  authSession: {
    session: {
      id: 'session_123',
      userId: 'user_123',
      expiresAt: 1774257600000,
      createdAt: 1773652800000,
      updatedAt: 1773652800000,
      ipAddress: '127.0.0.1',
      userAgent: 'Mozilla/5.0',
    },
    user: {
      id: 'user_123',
      email: 'demo@example.com',
      name: 'Demo User',
      image: null,
      emailVerified: false,
      passwordSetupRequired: false,
      workspaceMode: null,
      onboardingCompleted: false,
      archiveAutoDelete: true,
      captureBehavior: 'quick',
      createdAt: 1773652800000,
      updatedAt: 1773652800000,
    },
  },
  authSignOut: {
    success: true,
  },
  authError: {
    message: 'Invalid email or password',
    code: 'INVALID_CREDENTIALS',
    status: 401,
  },
  searchResults: {
    query: 'search',
    normalizedQuery: 'search',
    tasks: [
      {
        task: {
          id: '9fd8141d-e282-43b8-96d5-a19e6b6f0c8f',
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
          id: '16f9232b-1dc3-4a8b-afec-0d6df02a4aa2',
          name: 'Launch Yotara MVP',
          description: 'Core release scope.',
          color: 'sage',
          kind: 'project',
          sortOrder: 0,
          pinned: false,
          ownerId: 'user_123',
          taskCount: 0,
          completedTaskCount: 0,
          openTaskCount: 0,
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
          id: '16f9232b-1dc3-4a8b-afec-0d6df02a4aa2',
          name: 'Launch Yotara MVP',
          description: 'Core release scope.',
          color: 'sage',
          kind: 'project',
          sortOrder: 0,
          pinned: false,
          ownerId: 'user_123',
          taskCount: 18,
          completedTaskCount: 11,
          openTaskCount: 7,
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
          id: 'f47ac10b-58cc-4372-a567-0e02b2c3d479',
          name: 'enhancement',
          color: '#3b82f6',
          icon: 'lightbulb',
          pinned: false,
          userId: 'user_123',
          taskCount: 3,
        },
        score: 100,
        matchReasons: ['label'],
      },
    ],
  },
} as const;

function ensureJsonContent(operation: OpenApiOperation, statusCode: string) {
  const response = (operation.responses ?? {})[statusCode] ?? {};
  response.content ??= {};
  response.content['application/json'] ??= {};
  operation.responses ??= {};
  operation.responses[statusCode] = response;
  return response.content['application/json'];
}

export function addOpenApiExamples(paths: OpenApiPathRecord) {
  const rootGet = paths['/']?.get;
  if (rootGet) {
    ensureJsonContent(rootGet, '200').example = examples.apiInfo;
  }

  const healthGet = paths['/health']?.get;
  if (healthGet) {
    ensureJsonContent(healthGet, '200').example = examples.health;
  }

  const meGet = paths['/me']?.get;
  if (meGet) {
    ensureJsonContent(meGet, '200').example = examples.me;
    ensureJsonContent(meGet, '401').example = examples.apiError('Unauthorized');
  }

  const meDelete = paths['/me']?.delete;
  if (meDelete) {
    ensureJsonContent(meDelete, '200').example = { ok: true };
    ensureJsonContent(meDelete, '401').example = examples.apiError('Unauthorized');
    ensureJsonContent(meDelete, '403').example = examples.apiError('Incorrect password');
    ensureJsonContent(meDelete, '429').example = examples.apiError('Too Many Requests');
    if (meDelete.requestBody) {
      meDelete.requestBody.content ??= {};
      meDelete.requestBody.content['application/json'] ??= {};
      meDelete.requestBody.content['application/json'].example = examples.deleteAccount;
    }
  }

  const tasksListGet = paths['/tasks']?.get;
  if (tasksListGet) {
    ensureJsonContent(tasksListGet, '200').example = examples.paginatedTasks;
    ensureJsonContent(tasksListGet, '401').example = examples.apiError('Unauthorized');
  }

  const tasksSearchGet = paths['/tasks/search']?.get;
  if (tasksSearchGet) {
    ensureJsonContent(tasksSearchGet, '200').example = examples.searchResults;
    ensureJsonContent(tasksSearchGet, '400').example = examples.apiError(
      'Query parameter q is required',
    );
    ensureJsonContent(tasksSearchGet, '401').example = examples.apiError('Unauthorized');
  }

  const tasksPost = paths['/tasks']?.post;
  if (tasksPost) {
    tasksPost.requestBody ??= { content: { 'application/json': {} } };
    tasksPost.requestBody.content ??= {};
    tasksPost.requestBody.content['application/json'] ??= {};
    tasksPost.requestBody.content['application/json'].example = examples.createTask;
    ensureJsonContent(tasksPost, '201').example = examples.task;
    ensureJsonContent(tasksPost, '400').example = examples.apiError('Task title is required');
    ensureJsonContent(tasksPost, '401').example = examples.apiError('Unauthorized');
    ensureJsonContent(tasksPost, '404').example = examples.apiError('Project not found');
    ensureJsonContent(tasksPost, '500').example = examples.apiError('Failed to create task');
  }

  const tasksBatchPatch = paths['/tasks']?.patch;
  if (tasksBatchPatch) {
    tasksBatchPatch.requestBody ??= { content: { 'application/json': {} } };
    tasksBatchPatch.requestBody.content ??= {};
    tasksBatchPatch.requestBody.content['application/json'] ??= {};
    tasksBatchPatch.requestBody.content['application/json'].example = examples.batchUpdateTasks;
    ensureJsonContent(tasksBatchPatch, '200').example = examples.batchUpdateTasksResponse;
    ensureJsonContent(tasksBatchPatch, '400').example = examples.apiError('Invalid batch payload');
    ensureJsonContent(tasksBatchPatch, '401').example = examples.apiError('Unauthorized');
    ensureJsonContent(tasksBatchPatch, '404').example = examples.apiError('Project not found');
    ensureJsonContent(tasksBatchPatch, '500').example = examples.apiError('Failed to update tasks');
  }

  const projectsGet = paths['/projects']?.get;
  if (projectsGet) {
    ensureJsonContent(projectsGet, '200').example = examples.projects;
    ensureJsonContent(projectsGet, '401').example = examples.apiError('Unauthorized');
  }

  const projectsPost = paths['/projects']?.post;
  if (projectsPost) {
    projectsPost.requestBody ??= { content: { 'application/json': {} } };
    projectsPost.requestBody.content ??= {};
    projectsPost.requestBody.content['application/json'] ??= {};
    projectsPost.requestBody.content['application/json'].example = examples.createProject;
    ensureJsonContent(projectsPost, '201').example = examples.project;
    ensureJsonContent(projectsPost, '400').example = examples.apiError('Project name is required');
    ensureJsonContent(projectsPost, '401').example = examples.apiError('Unauthorized');
    ensureJsonContent(projectsPost, '500').example = examples.apiError('Failed to create project');
  }

  const projectByIdGet = paths['/projects/{id}']?.get;
  if (projectByIdGet) {
    ensureJsonContent(projectByIdGet, '200').example = examples.project;
    ensureJsonContent(projectByIdGet, '401').example = examples.apiError('Unauthorized');
    ensureJsonContent(projectByIdGet, '404').example = examples.apiError('Project not found');
  }

  const projectByIdPatch = paths['/projects/{id}']?.patch;
  if (projectByIdPatch) {
    projectByIdPatch.requestBody ??= { content: { 'application/json': {} } };
    projectByIdPatch.requestBody.content ??= {};
    projectByIdPatch.requestBody.content['application/json'] ??= {};
    projectByIdPatch.requestBody.content['application/json'].example = examples.updateProject;
    ensureJsonContent(projectByIdPatch, '200').example = {
      ...examples.project,
      ...examples.updateProject,
    };
    ensureJsonContent(projectByIdPatch, '400').example = examples.apiError(
      'Project name is required',
    );
    ensureJsonContent(projectByIdPatch, '401').example = examples.apiError('Unauthorized');
    ensureJsonContent(projectByIdPatch, '404').example = examples.apiError('Project not found');
    ensureJsonContent(projectByIdPatch, '500').example = examples.apiError(
      'Failed to update project',
    );
  }

  const projectTasksGet = paths['/projects/{id}/tasks']?.get;
  if (projectTasksGet) {
    ensureJsonContent(projectTasksGet, '200').example = examples.paginatedTasks.data;
    ensureJsonContent(projectTasksGet, '401').example = examples.apiError('Unauthorized');
    ensureJsonContent(projectTasksGet, '404').example = examples.apiError('Project not found');
  }

  const calendarSourcesGet = paths['/calendar/sources']?.get;
  if (calendarSourcesGet) {
    ensureJsonContent(calendarSourcesGet, '200').example = examples.calendarSources;
    ensureJsonContent(calendarSourcesGet, '401').example = examples.apiError('Unauthorized');
  }

  const calendarSourcesPost = paths['/calendar/sources']?.post;
  if (calendarSourcesPost) {
    calendarSourcesPost.requestBody ??= { content: { 'application/json': {} } };
    calendarSourcesPost.requestBody.content ??= {};
    calendarSourcesPost.requestBody.content['application/json'] ??= {};
    calendarSourcesPost.requestBody.content['application/json'].example =
      examples.createCalendarSource;
    ensureJsonContent(calendarSourcesPost, '201').example = examples.calendarSource;
    ensureJsonContent(calendarSourcesPost, '400').example = examples.apiError('Bad request');
    ensureJsonContent(calendarSourcesPost, '401').example = examples.apiError('Unauthorized');
    ensureJsonContent(calendarSourcesPost, '409').example = examples.apiError(
      'That calendar is already connected.',
    );
    ensureJsonContent(calendarSourcesPost, '422').example = examples.apiError(
      'That URL did not return a calendar feed.',
    );
  }

  const calendarSourcePatch = paths['/calendar/sources/{id}']?.patch;
  if (calendarSourcePatch) {
    calendarSourcePatch.requestBody ??= { content: { 'application/json': {} } };
    calendarSourcePatch.requestBody.content ??= {};
    calendarSourcePatch.requestBody.content['application/json'] ??= {};
    calendarSourcePatch.requestBody.content['application/json'].example =
      examples.updateCalendarSource;
    ensureJsonContent(calendarSourcePatch, '200').example = {
      ...examples.calendarSource,
      ...examples.updateCalendarSource,
    };
    ensureJsonContent(calendarSourcePatch, '401').example = examples.apiError('Unauthorized');
    ensureJsonContent(calendarSourcePatch, '404').example = examples.apiError('Calendar not found');
  }

  const calendarSourceDelete = paths['/calendar/sources/{id}']?.delete;
  if (calendarSourceDelete) {
    ensureJsonContent(calendarSourceDelete, '200').example = { ok: true };
    ensureJsonContent(calendarSourceDelete, '401').example = examples.apiError('Unauthorized');
    ensureJsonContent(calendarSourceDelete, '404').example =
      examples.apiError('Calendar not found');
  }

  const calendarSourceRefresh = paths['/calendar/sources/{id}/refresh']?.post;
  if (calendarSourceRefresh) {
    ensureJsonContent(calendarSourceRefresh, '200').example = examples.calendarSyncStatus;
    ensureJsonContent(calendarSourceRefresh, '401').example = examples.apiError('Unauthorized');
    ensureJsonContent(calendarSourceRefresh, '404').example =
      examples.apiError('Calendar not found');
  }

  const calendarEventsGet = paths['/calendar/events']?.get;
  if (calendarEventsGet) {
    ensureJsonContent(calendarEventsGet, '200').example = examples.calendarEvents;
    ensureJsonContent(calendarEventsGet, '400').example = examples.apiError('Bad request');
    ensureJsonContent(calendarEventsGet, '401').example = examples.apiError('Unauthorized');
  }

  const taskByIdGet = paths['/tasks/{id}']?.get;
  if (taskByIdGet) {
    ensureJsonContent(taskByIdGet, '200').example = examples.task;
    ensureJsonContent(taskByIdGet, '401').example = examples.apiError('Unauthorized');
    ensureJsonContent(taskByIdGet, '404').example = examples.apiError('Task not found');
  }

  const taskByIdPatch = paths['/tasks/{id}']?.patch;
  if (taskByIdPatch) {
    taskByIdPatch.requestBody ??= { content: { 'application/json': {} } };
    taskByIdPatch.requestBody.content ??= {};
    taskByIdPatch.requestBody.content['application/json'] ??= {};
    taskByIdPatch.requestBody.content['application/json'].example = examples.updateTask;
    ensureJsonContent(taskByIdPatch, '200').example = {
      ...examples.task,
      completed: true,
      status: 'done',
    };
    ensureJsonContent(taskByIdPatch, '401').example = examples.apiError('Unauthorized');
    ensureJsonContent(taskByIdPatch, '404').example = examples.apiError('Task not found');
    ensureJsonContent(taskByIdPatch, '500').example = examples.apiError('Failed to update task');
  }

  const taskByIdDelete = paths['/tasks/{id}']?.delete;
  if (taskByIdDelete) {
    ensureJsonContent(taskByIdDelete, '200').example = { ok: true };
    ensureJsonContent(taskByIdDelete, '401').example = examples.apiError('Unauthorized');
    ensureJsonContent(taskByIdDelete, '404').example = examples.apiError('Task not found');
  }
}
