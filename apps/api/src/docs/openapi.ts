import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { FastifyInstance, FastifySchema, RouteOptions } from 'fastify';
import {
  LABEL_ICON_KEYS,
  YOTARA_IMPORT_MAX_LABELS,
  YOTARA_IMPORT_MAX_PROJECTS,
  YOTARA_IMPORT_MAX_SECTIONS,
  YOTARA_IMPORT_MAX_TASK_LABELS,
  YOTARA_IMPORT_MAX_TASKS,
} from '@yotara/shared';

type OpenApiJsonContent = {
  example?: unknown;
};

type OpenApiResponse = {
  content?: Record<string, OpenApiJsonContent>;
};

type OpenApiOperation = {
  responses?: Record<string, OpenApiResponse>;
  requestBody?: {
    content?: Record<string, OpenApiJsonContent>;
  };
};

type OpenApiPathRecord = Record<
  string,
  Partial<Record<'get' | 'post' | 'patch' | 'delete', OpenApiOperation>>
>;

const nonEmptyTextSchema = {
  type: 'string',
  minLength: 1,
  pattern: '.*\\S.*',
} as const;

const dateTimeSchema = {
  type: 'string',
  format: 'date-time',
} as const;

const timeOfDaySchema = {
  type: 'string',
  pattern: '^([01]\\d|2[0-3]):[0-5]\\d$',
} as const;

const authTimestampSchema = {
  anyOf: [dateTimeSchema, { type: 'integer' }],
} as const;

const taskSchema = {
  $id: 'Task',
  type: 'object',
  required: ['id', 'title', 'status', 'priority', 'completed', 'order', 'createdAt', 'updatedAt'],
  properties: {
    id: { type: 'string', format: 'uuid' },
    title: { type: 'string' },
    description: { type: 'string' },
    status: {
      type: 'string',
      enum: ['inbox', 'today', 'upcoming', 'done', 'archived'],
    },
    priority: {
      type: 'string',
      enum: ['low', 'medium', 'high'],
    },
    completed: { type: 'boolean' },
    dueDate: { type: 'string', format: 'date' },
    dueTime: timeOfDaySchema,
    simpleMode: { type: 'boolean' },
    projectId: { type: 'string', format: 'uuid' },
    sectionId: { type: 'string', format: 'uuid' },
    parentId: { type: 'string' },
    recurrenceRule: { $ref: 'RecurrenceRule#' },
    baseTaskId: { type: 'string' },
    subtaskCount: { type: 'integer', minimum: 0 },
    subtaskCompletedCount: { type: 'integer', minimum: 0 },
    archivedAt: { type: 'string', format: 'date-time' },
    deletedAt: { type: 'string', format: 'date-time' },
    deletedProjectName: { type: 'string' },
    permanentArchive: { type: 'boolean' },
    labels: {
      type: 'array',
      items: { type: 'string' },
    },
    order: { type: 'integer' },
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
  },
} as const;

const createTaskSchema = {
  $id: 'CreateTaskDto',
  type: 'object',
  required: ['title'],
  properties: {
    title: nonEmptyTextSchema,
    description: { type: 'string' },
    status: {
      type: 'string',
      enum: ['inbox', 'today', 'upcoming', 'done', 'archived'],
    },
    priority: {
      type: 'string',
      enum: ['low', 'medium', 'high'],
    },
    dueDate: { type: 'string', format: 'date' },
    dueTime: timeOfDaySchema,
    simpleMode: { type: 'boolean' },
    projectId: {
      anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }],
    },
    sectionId: {
      anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }],
    },
    parentId: { type: 'string' },
    recurrenceRule: { $ref: 'RecurrenceRule#' },
    labels: {
      type: 'array',
      maxItems: 50,
      items: { type: 'string' },
    },
    subtasks: {
      type: 'array',
      maxItems: 50,
      items: {
        type: 'object',
        required: ['title'],
        properties: {
          title: { type: 'string' },
          completed: { type: 'boolean' },
        },
      },
    },
  },
  additionalProperties: false,
} as const;

const updateTaskSchema = {
  $id: 'UpdateTaskDto',
  type: 'object',
  properties: {
    title: nonEmptyTextSchema,
    description: { type: 'string' },
    status: {
      type: 'string',
      enum: ['inbox', 'today', 'upcoming', 'done', 'archived'],
    },
    priority: {
      type: 'string',
      enum: ['low', 'medium', 'high'],
    },
    dueDate: {
      anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }],
    },
    dueTime: {
      anyOf: [timeOfDaySchema, { type: 'null' }],
    },
    simpleMode: { type: 'boolean' },
    projectId: {
      anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }],
    },
    sectionId: {
      anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }],
    },
    parentId: {
      anyOf: [{ type: 'string' }, { type: 'null' }],
    },
    recurrenceRule: {
      anyOf: [{ $ref: 'RecurrenceRule#' }, { type: 'null' }],
    },
    labels: {
      type: 'array',
      maxItems: 50,
      items: { type: 'string' },
    },
    completed: { type: 'boolean' },
    order: { type: 'integer' },
    permanentArchive: { type: 'boolean' },
    subtasks: {
      type: 'array',
      maxItems: 50,
      items: {
        type: 'object',
        required: ['title'],
        properties: {
          title: { type: 'string' },
          completed: { type: 'boolean' },
        },
      },
    },
  },
  additionalProperties: false,
} as const;

const labelSchema = {
  $id: 'Label',
  type: 'object',
  required: ['id', 'name', 'color', 'icon', 'pinned', 'userId'],
  properties: {
    id: { type: 'string', format: 'uuid' },
    name: { type: 'string' },
    color: { type: 'string' },
    icon: { type: 'string', enum: [...LABEL_ICON_KEYS] },
    pinned: { type: 'boolean' },
    userId: { type: 'string' },
    taskCount: { type: 'integer', minimum: 0 },
    openTaskCount: { type: 'integer', minimum: 0 },
    completedTaskCount: { type: 'integer', minimum: 0 },
    totalTaskCount: { type: 'integer', minimum: 0 },
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
  },
} as const;

const createLabelSchema = {
  $id: 'CreateLabelDto',
  type: 'object',
  required: ['name'],
  properties: {
    name: nonEmptyTextSchema,
    color: { type: 'string' },
    icon: { type: 'string', enum: [...LABEL_ICON_KEYS] },
    pinned: { type: 'boolean' },
  },
  additionalProperties: false,
} as const;

const updateLabelSchema = {
  $id: 'UpdateLabelDto',
  type: 'object',
  properties: {
    name: nonEmptyTextSchema,
    color: { type: 'string' },
    icon: { type: 'string', enum: [...LABEL_ICON_KEYS] },
    pinned: { type: 'boolean' },
  },
  additionalProperties: false,
} as const;

const mergeLabelSchema = {
  $id: 'MergeLabelDto',
  type: 'object',
  required: ['targetId'],
  properties: {
    targetId: { type: 'string', format: 'uuid' },
  },
  additionalProperties: false,
} as const;

const labelMergeResultSchema = {
  $id: 'LabelMergeResult',
  type: 'object',
  required: ['movedTaskCount'],
  properties: {
    movedTaskCount: { type: 'integer', minimum: 0 },
  },
} as const;

const projectColorSchema = {
  $id: 'ProjectColor',
  type: 'string',
  enum: ['sage', 'teal', 'olive', 'clay', 'forest', 'deep-ocean'],
} as const;

const projectKindSchema = {
  $id: 'ProjectKind',
  type: 'string',
  enum: ['project', 'ongoing'],
} as const;

const calendarSourceSchema = {
  $id: 'CalendarSource',
  type: 'object',
  required: [
    'id',
    'name',
    'color',
    'enabled',
    'host',
    'eventCount',
    'lastFetchedAt',
    'lastSuccessAt',
    'lastError',
    'createdAt',
    'updatedAt',
  ],
  properties: {
    id: { type: 'string', format: 'uuid' },
    name: { type: 'string' },
    color: { $ref: 'ProjectColor#' },
    enabled: { type: 'boolean' },
    host: {
      type: 'string',
      description:
        'The host of the feed URL. The URL itself is a credential and is never returned.',
    },
    eventCount: { type: 'integer', minimum: 0 },
    lastFetchedAt: { type: ['string', 'null'], format: 'date-time' },
    lastSuccessAt: { type: ['string', 'null'], format: 'date-time' },
    lastError: {
      type: ['string', 'null'],
      description: 'A short description of the last failure. Never contains the URL.',
    },
    createdAt: { type: 'string', format: 'date-time' },
    updatedAt: { type: 'string', format: 'date-time' },
  },
} as const;

const createCalendarSourceSchema = {
  $id: 'CreateCalendarSource',
  type: 'object',
  required: ['url'],
  properties: {
    url: {
      type: 'string',
      description: 'The ICS feed URL. It is stored encrypted, never returned, and never logged.',
    },
    name: { type: 'string', description: 'A label for the source. Defaults to the host.' },
    color: { $ref: 'ProjectColor#' },
  },
} as const;

const updateCalendarSourceSchema = {
  $id: 'UpdateCalendarSource',
  type: 'object',
  properties: {
    name: { type: 'string' },
    color: { $ref: 'ProjectColor#' },
    enabled: { type: 'boolean' },
  },
} as const;

const calendarEventSchema = {
  $id: 'CalendarEvent',
  type: 'object',
  required: [
    'id',
    'sourceId',
    'sourceName',
    'sourceColor',
    'summary',
    'description',
    'location',
    'allDay',
    'dayKeys',
    'startTime',
    'endTime',
    'floating',
    'timezone',
    'status',
  ],
  properties: {
    id: { type: 'string' },
    sourceId: { type: 'string', format: 'uuid' },
    sourceName: { type: 'string' },
    sourceColor: { $ref: 'ProjectColor#' },
    summary: { type: 'string' },
    description: { type: ['string', 'null'] },
    location: { type: ['string', 'null'] },
    allDay: { type: 'boolean' },
    dayKeys: {
      type: 'array',
      items: { type: 'string', format: 'date' },
      description: 'The reader-local days this event occupies.',
    },
    startTime: {
      type: ['string', 'null'],
      description: 'Reader-local start time (HH:mm). Null for an all-day event.',
    },
    endTime: {
      type: ['string', 'null'],
      description: 'Reader-local end time (HH:mm). Null for an all-day event.',
    },
    floating: {
      type: 'boolean',
      description: 'True when the feed gave no zone: the times are the source’s own wall clock.',
    },
    timezone: { type: ['string', 'null'] },
    status: { type: ['string', 'null'] },
  },
} as const;

const calendarSyncStatusSchema = {
  $id: 'CalendarSyncStatus',
  type: 'object',
  required: ['sourceId', 'eventCount', 'lastFetchedAt', 'lastSuccessAt', 'lastError', 'truncated'],
  properties: {
    sourceId: { type: 'string', format: 'uuid' },
    eventCount: { type: 'integer', minimum: 0 },
    lastFetchedAt: { type: ['string', 'null'], format: 'date-time' },
    lastSuccessAt: { type: ['string', 'null'], format: 'date-time' },
    lastError: { type: ['string', 'null'] },
    truncated: {
      type: 'boolean',
      description: 'True when a limit cut the stored set short.',
    },
  },
} as const;

const projectSchema = {
  $id: 'Project',
  type: 'object',
  required: [
    'id',
    'name',
    'kind',
    'sortOrder',
    'pinned',
    'ownerId',
    'taskCount',
    'completedTaskCount',
    'openTaskCount',
    'createdAt',
    'updatedAt',
  ],
  properties: {
    id: { type: 'string', format: 'uuid' },
    name: { type: 'string' },
    description: { type: 'string' },
    color: { $ref: 'ProjectColor#' },
    kind: { $ref: 'ProjectKind#' },
    targetDate: { anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }] },
    completedAt: { anyOf: [dateTimeSchema, { type: 'null' }] },
    archivedAt: { anyOf: [dateTimeSchema, { type: 'null' }] },
    sortOrder: { type: 'integer' },
    pinned: { type: 'boolean' },
    ownerId: { type: 'string' },
    taskCount: { type: 'integer', minimum: 0 },
    completedTaskCount: { type: 'integer', minimum: 0 },
    openTaskCount: { type: 'integer', minimum: 0 },
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
  },
} as const;

const appUserSchema = {
  $id: 'AppUser',
  type: 'object',
  required: [
    'id',
    'email',
    'name',
    'image',
    'emailVerified',
    'passwordSetupRequired',
    'workspaceMode',
    'onboardingCompleted',
    'archiveAutoDelete',
    'captureBehavior',
    'createdAt',
    'updatedAt',
  ],
  properties: {
    id: { type: 'string' },
    email: { type: 'string', format: 'email' },
    name: { type: 'string' },
    image: { anyOf: [{ type: 'string', maxLength: 200000 }, { type: 'null' }] },
    emailVerified: { type: 'boolean' },
    passwordSetupRequired: { type: 'boolean' },
    workspaceMode: {
      anyOf: [{ type: 'string', enum: ['personal', 'team'] }, { type: 'null' }],
    },
    onboardingCompleted: { type: 'boolean' },
    archiveAutoDelete: { type: 'boolean' },
    captureBehavior: { type: 'string', enum: ['quick', 'capture'] },
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
  },
} as const;

const createProjectSchema = {
  $id: 'CreateProjectDto',
  type: 'object',
  required: ['name'],
  properties: {
    name: nonEmptyTextSchema,
    description: { type: 'string' },
    color: { $ref: 'ProjectColor#' },
    kind: { $ref: 'ProjectKind#' },
    targetDate: { anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }] },
    pinned: { type: 'boolean' },
  },
  additionalProperties: false,
} as const;

const updateProjectSchema = {
  $id: 'UpdateProjectDto',
  type: 'object',
  properties: {
    name: nonEmptyTextSchema,
    description: { anyOf: [{ type: 'string' }, { type: 'null' }] },
    color: { anyOf: [{ $ref: 'ProjectColor#' }, { type: 'null' }] },
    kind: { $ref: 'ProjectKind#' },
    targetDate: { anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }] },
    pinned: { type: 'boolean' },
    sortOrder: { type: 'integer' },
  },
  additionalProperties: false,
} as const;

const batchTaskPatchSchema = {
  $id: 'BatchTaskPatchDto',
  type: 'object',
  minProperties: 1,
  properties: {
    status: {
      type: 'string',
      enum: ['inbox', 'today', 'upcoming', 'done', 'archived'],
    },
    priority: {
      type: 'string',
      enum: ['low', 'medium', 'high'],
    },
    dueDate: {
      anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }],
    },
    dueTime: {
      anyOf: [timeOfDaySchema, { type: 'null' }],
    },
    projectId: {
      anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }],
    },
    sectionId: {
      anyOf: [{ type: 'string', format: 'uuid' }, { type: 'null' }],
    },
    labels: {
      type: 'array',
      maxItems: 50,
      items: { type: 'string' },
    },
    completed: { type: 'boolean' },
  },
  additionalProperties: false,
} as const;

const batchUpdateTasksSchema = {
  $id: 'BatchUpdateTasksDto',
  type: 'object',
  required: ['taskIds', 'patch'],
  properties: {
    taskIds: {
      type: 'array',
      items: { type: 'string', format: 'uuid' },
      minItems: 1,
      maxItems: 100,
      uniqueItems: true,
    },
    patch: { $ref: 'BatchTaskPatchDto#' },
  },
  additionalProperties: false,
} as const;

const reorderProjectsSchema = {
  $id: 'ReorderProjectsDto',
  type: 'object',
  required: ['ids'],
  properties: {
    ids: {
      type: 'array',
      items: { type: 'string' },
      minItems: 1,
      uniqueItems: true,
    },
  },
  additionalProperties: false,
} as const;

const projectsListResponseSchema = {
  $id: 'ProjectsListResponse',
  type: 'array',
  items: { $ref: 'Project#' },
} as const;

const projectSectionSchema = {
  $id: 'ProjectSection',
  type: 'object',
  required: [
    'id',
    'projectId',
    'name',
    'sortOrder',
    'taskCount',
    'completedTaskCount',
    'openTaskCount',
    'createdAt',
    'updatedAt',
  ],
  properties: {
    id: { type: 'string', format: 'uuid' },
    projectId: { type: 'string', format: 'uuid' },
    name: { type: 'string' },
    sortOrder: { type: 'integer' },
    taskCount: { type: 'integer', minimum: 0 },
    completedTaskCount: { type: 'integer', minimum: 0 },
    openTaskCount: { type: 'integer', minimum: 0 },
    createdAt: dateTimeSchema,
    updatedAt: dateTimeSchema,
  },
} as const;

const createProjectSectionSchema = {
  $id: 'CreateProjectSectionDto',
  type: 'object',
  required: ['name'],
  properties: {
    name: nonEmptyTextSchema,
  },
  additionalProperties: false,
} as const;

const updateProjectSectionSchema = {
  $id: 'UpdateProjectSectionDto',
  type: 'object',
  properties: {
    name: nonEmptyTextSchema,
    sortOrder: { type: 'integer' },
  },
  additionalProperties: false,
} as const;

const reorderProjectSectionsSchema = {
  $id: 'ReorderProjectSectionsDto',
  type: 'object',
  required: ['projectId', 'ids'],
  properties: {
    projectId: { type: 'string', format: 'uuid' },
    ids: {
      type: 'array',
      items: { type: 'string', format: 'uuid' },
      minItems: 1,
      uniqueItems: true,
    },
  },
  additionalProperties: false,
} as const;

const projectSectionsListResponseSchema = {
  $id: 'ProjectSectionsListResponse',
  type: 'array',
  items: { $ref: 'ProjectSection#' },
} as const;

const paginationMetaSchema = {
  $id: 'PaginationMeta',
  type: 'object',
  required: ['total', 'page', 'pageSize', 'totalPages', 'hasNextPage', 'hasPreviousPage'],
  properties: {
    total: { type: 'integer', minimum: 0 },
    page: { type: 'integer', minimum: 1 },
    pageSize: { type: 'integer', minimum: 1 },
    totalPages: { type: 'integer', minimum: 0 },
    hasNextPage: { type: 'boolean' },
    hasPreviousPage: { type: 'boolean' },
  },
} as const;

const paginatedTasksResponseSchema = {
  $id: 'PaginatedTasksResponse',
  type: 'object',
  required: ['data', 'meta'],
  properties: {
    data: {
      type: 'array',
      items: { $ref: 'Task#' },
    },
    meta: { $ref: 'PaginationMeta#' },
  },
} as const;

const userSchema = {
  $id: 'User',
  type: 'object',
  required: [
    'id',
    'email',
    'name',
    'image',
    'emailVerified',
    'workspaceMode',
    'onboardingCompleted',
    'archiveAutoDelete',
    'createdAt',
    'updatedAt',
  ],
  properties: {
    id: { type: 'string' },
    email: { type: 'string', format: 'email' },
    name: { type: 'string' },
    image: { anyOf: [{ type: 'string', maxLength: 200000 }, { type: 'null' }] },
    emailVerified: { type: 'boolean' },
    workspaceMode: {
      anyOf: [{ type: 'string', enum: ['personal', 'team'] }, { type: 'null' }],
    },
    onboardingCompleted: { type: 'boolean' },
    archiveAutoDelete: { type: 'boolean' },
    captureBehavior: { type: 'string', enum: ['quick', 'capture'] },
    createdAt: {
      anyOf: [{ type: 'string', format: 'date-time' }, { type: 'integer' }],
    },
    updatedAt: {
      anyOf: [{ type: 'string', format: 'date-time' }, { type: 'integer' }],
    },
  },
} as const;

const apiErrorSchema = {
  $id: 'ApiError',
  type: 'object',
  required: ['message'],
  properties: {
    message: { type: 'string' },
    // Present on duplicate-label 409s: points the caller at the conflicting
    // label so the UI can offer a path to it instead of a dead-end error.
    existingLabel: {
      type: 'object',
      nullable: true,
      required: ['id', 'name'],
      properties: {
        id: { type: 'string', format: 'uuid' },
        name: { type: 'string' },
      },
    },
  },
} as const;

const sessionSchema = {
  $id: 'Session',
  type: 'object',
  required: ['id', 'userId', 'expiresAt', 'createdAt', 'updatedAt'],
  properties: {
    id: { type: 'string' },
    userId: { type: 'string' },
    expiresAt: authTimestampSchema,
    createdAt: authTimestampSchema,
    updatedAt: authTimestampSchema,
    token: { type: 'string' },
    ipAddress: { type: 'string' },
    userAgent: { type: 'string' },
  },
} as const;

const meResponseSchema = {
  $id: 'MeResponse',
  type: 'object',
  required: ['user'],
  properties: {
    user: { $ref: 'AppUser#' },
  },
} as const;

const starterContentSchema = {
  $id: 'StarterContent',
  type: 'object',
  required: ['projects', 'labels'],
  properties: {
    projects: {
      type: 'array',
      maxItems: 50,
      items: {
        type: 'object',
        required: ['name'],
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 80 },
          description: { type: 'string', maxLength: 200 },
          color: { $ref: 'ProjectColor#' },
        },
        additionalProperties: false,
      },
    },
    labels: {
      type: 'array',
      maxItems: 50,
      items: {
        type: 'object',
        required: ['name'],
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 80 },
          color: { type: 'string', pattern: '^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$' },
          icon: { type: 'string', enum: [...LABEL_ICON_KEYS] },
        },
        additionalProperties: false,
      },
    },
  },
  additionalProperties: false,
} as const;

const updateProfileSchema = {
  $id: 'UpdateProfile',
  type: 'object',
  properties: {
    workspaceMode: {
      type: 'string',
      enum: ['personal', 'team'],
    },
    onboardingCompleted: { type: 'boolean' },
    archiveAutoDelete: { type: 'boolean' },
    captureBehavior: { type: 'string', enum: ['quick', 'capture'] },
    starterContent: { $ref: 'StarterContent#' },
    image: { type: ['string', 'null'], maxLength: 200000 },
  },
  additionalProperties: false,
} as const;

const deleteAccountSchema = {
  $id: 'DeleteAccount',
  type: 'object',
  required: ['password'],
  properties: {
    password: { type: 'string', minLength: 1, maxLength: 1024 },
  },
  additionalProperties: false,
} as const;

const authSessionResponseSchema = {
  $id: 'AuthSessionResponse',
  type: 'object',
  required: ['session', 'user'],
  properties: {
    session: {
      anyOf: [{ $ref: 'Session#' }, { type: 'null' }],
    },
    user: {
      anyOf: [{ $ref: 'User#' }, { type: 'null' }],
    },
  },
} as const;

const authCredentialsSchema = {
  $id: 'AuthCredentials',
  type: 'object',
  required: ['email', 'password'],
  properties: {
    email: { type: 'string', format: 'email' },
    password: { type: 'string' },
  },
  additionalProperties: false,
} as const;

const authSignUpSchema = {
  $id: 'AuthSignUp',
  type: 'object',
  required: ['email', 'password', 'name'],
  properties: {
    email: { type: 'string', format: 'email' },
    password: { type: 'string' },
    name: { type: 'string' },
  },
  additionalProperties: false,
} as const;

const authUserResponseSchema = {
  $id: 'AuthUserResponse',
  type: 'object',
  required: ['user'],
  properties: {
    user: { $ref: 'User#' },
  },
} as const;

const authSignOutResponseSchema = {
  $id: 'AuthSignOutResponse',
  type: 'object',
  properties: {
    success: { type: 'boolean' },
  },
  additionalProperties: true,
} as const;

const authChangePasswordSchema = {
  $id: 'AuthChangePassword',
  type: 'object',
  required: ['currentPassword', 'newPassword'],
  properties: {
    currentPassword: { type: 'string' },
    newPassword: { type: 'string' },
    revokeOtherSessions: { type: 'boolean' },
  },
  additionalProperties: false,
} as const;

const authErrorSchema = {
  $id: 'AuthError',
  type: 'object',
  required: ['message'],
  properties: {
    message: { type: 'string' },
    code: { type: 'string' },
    status: { type: 'integer' },
  },
  additionalProperties: true,
} as const;

const recurrenceFrequencySchema = {
  $id: 'RecurrenceFrequency',
  type: 'string',
  enum: ['daily', 'weekdays', 'weekly', 'monthly', 'yearly'],
} as const;

const recurrenceRuleSchema = {
  $id: 'RecurrenceRule',
  type: 'object',
  required: ['frequency', 'interval'],
  properties: {
    frequency: { $ref: 'RecurrenceFrequency#' },
    interval: { type: 'integer', minimum: 1 },
    endDate: { type: 'string', format: 'date' },
    daysOfWeek: {
      type: 'array',
      items: { type: 'integer', minimum: 0, maximum: 6 },
    },
  },
} as const;

const notificationSchema = {
  $id: 'Notification',
  type: 'object',
  required: ['id', 'type', 'title', 'read', 'createdAt'],
  properties: {
    id: { type: 'string' },
    taskId: { type: 'string' },
    type: { type: 'string', enum: ['due_today', 'overdue', 'due_time'] },
    title: { type: 'string' },
    body: { type: 'string' },
    read: { type: 'boolean' },
    readAt: { type: 'string', format: 'date-time' },
    createdAt: { type: 'string', format: 'date-time' },
  },
} as const;

const importProjectInputSchema = {
  $id: 'ImportProjectInput',
  type: 'object',
  required: ['sourceId', 'name', 'kind', 'completed', 'pinned', 'sortOrder'],
  properties: {
    sourceId: nonEmptyTextSchema,
    name: nonEmptyTextSchema,
    description: { type: 'string' },
    color: { $ref: 'ProjectColor#' },
    kind: { $ref: 'ProjectKind#' },
    targetDate: { anyOf: [{ type: 'string', format: 'date' }, { type: 'null' }] },
    completed: { type: 'boolean' },
    completedAt: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
    archivedAt: { anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }] },
    pinned: { type: 'boolean' },
    sortOrder: { type: 'integer' },
  },
  additionalProperties: false,
} as const;

const importSectionInputSchema = {
  $id: 'ImportSectionInput',
  type: 'object',
  required: ['sourceId', 'projectName', 'name', 'sortOrder'],
  properties: {
    sourceId: nonEmptyTextSchema,
    projectSourceId: { type: 'string' },
    projectName: nonEmptyTextSchema,
    name: nonEmptyTextSchema,
    sortOrder: { type: 'integer' },
  },
  additionalProperties: false,
} as const;

const importLabelInputSchema = {
  $id: 'ImportLabelInput',
  type: 'object',
  required: ['name', 'color', 'icon', 'pinned'],
  properties: {
    name: nonEmptyTextSchema,
    color: { type: 'string' },
    icon: { type: 'string' },
    pinned: { type: 'boolean' },
  },
  additionalProperties: false,
} as const;

const importTaskInputSchema = {
  $id: 'ImportTaskInput',
  type: 'object',
  required: [
    'sourceId',
    'title',
    'status',
    'priority',
    'completed',
    'labels',
    'simpleMode',
    'order',
  ],
  properties: {
    sourceId: nonEmptyTextSchema,
    title: nonEmptyTextSchema,
    description: { type: 'string' },
    status: {
      type: 'string',
      enum: ['inbox', 'today', 'upcoming', 'done', 'archived'],
    },
    priority: {
      type: 'string',
      enum: ['low', 'medium', 'high'],
    },
    completed: { type: 'boolean' },
    dueDate: { type: 'string', format: 'date' },
    dueTime: timeOfDaySchema,
    projectName: nonEmptyTextSchema,
    sectionName: nonEmptyTextSchema,
    labels: {
      type: 'array',
      maxItems: YOTARA_IMPORT_MAX_TASK_LABELS,
      items: nonEmptyTextSchema,
    },
    parentSourceId: nonEmptyTextSchema,
    recurrenceRule: { $ref: 'RecurrenceRule#' },
    simpleMode: { type: 'boolean' },
    order: { type: 'integer' },
    archivedAt: dateTimeSchema,
  },
  additionalProperties: false,
} as const;

const yotaraImportPayloadSchema = {
  $id: 'YotaraImportPayload',
  type: 'object',
  required: ['idempotencyKey', 'projects', 'sections', 'labels', 'tasks'],
  properties: {
    idempotencyKey: { type: 'string', format: 'uuid' },
    projects: {
      type: 'array',
      maxItems: YOTARA_IMPORT_MAX_PROJECTS,
      items: { $ref: 'ImportProjectInput#' },
    },
    sections: {
      type: 'array',
      maxItems: YOTARA_IMPORT_MAX_SECTIONS,
      items: { $ref: 'ImportSectionInput#' },
    },
    labels: {
      type: 'array',
      maxItems: YOTARA_IMPORT_MAX_LABELS,
      items: { $ref: 'ImportLabelInput#' },
    },
    tasks: {
      type: 'array',
      maxItems: YOTARA_IMPORT_MAX_TASKS,
      items: { $ref: 'ImportTaskInput#' },
    },
  },
  additionalProperties: false,
} as const;

const yotaraImportResultSchema = {
  $id: 'YotaraImportResult',
  type: 'object',
  required: ['created', 'matched', 'warnings'],
  properties: {
    created: {
      type: 'object',
      required: ['projects', 'sections', 'labels', 'tasks'],
      properties: {
        projects: { type: 'integer', minimum: 0 },
        sections: { type: 'integer', minimum: 0 },
        labels: { type: 'integer', minimum: 0 },
        tasks: { type: 'integer', minimum: 0 },
      },
      additionalProperties: false,
    },
    matched: {
      type: 'object',
      required: ['projects', 'sections', 'labels'],
      properties: {
        projects: { type: 'integer', minimum: 0 },
        sections: { type: 'integer', minimum: 0 },
        labels: { type: 'integer', minimum: 0 },
      },
      additionalProperties: false,
    },
    warnings: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  additionalProperties: false,
} as const;

const sharedSchemas = [
  taskSchema,
  createTaskSchema,
  updateTaskSchema,
  batchTaskPatchSchema,
  batchUpdateTasksSchema,
  recurrenceFrequencySchema,
  recurrenceRuleSchema,
  notificationSchema,
  labelSchema,
  createLabelSchema,
  updateLabelSchema,
  mergeLabelSchema,
  labelMergeResultSchema,
  projectColorSchema,
  projectKindSchema,
  projectSchema,
  appUserSchema,
  createProjectSchema,
  updateProjectSchema,
  reorderProjectsSchema,
  projectsListResponseSchema,
  projectSectionSchema,
  createProjectSectionSchema,
  updateProjectSectionSchema,
  reorderProjectSectionsSchema,
  projectSectionsListResponseSchema,
  calendarSourceSchema,
  createCalendarSourceSchema,
  updateCalendarSourceSchema,
  calendarEventSchema,
  calendarSyncStatusSchema,
  paginationMetaSchema,
  paginatedTasksResponseSchema,
  userSchema,
  apiErrorSchema,
  sessionSchema,
  meResponseSchema,
  starterContentSchema,
  updateProfileSchema,
  deleteAccountSchema,
  authSessionResponseSchema,
  authCredentialsSchema,
  authSignUpSchema,
  authUserResponseSchema,
  authSignOutResponseSchema,
  authChangePasswordSchema,
  authErrorSchema,
  importProjectInputSchema,
  importSectionInputSchema,
  importLabelInputSchema,
  importTaskInputSchema,
  yotaraImportPayloadSchema,
  yotaraImportResultSchema,
] as const;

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
      workspaceMode: null,
      onboardingCompleted: false,
      archiveAutoDelete: true,
      captureBehavior: 'quick',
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
          id: 'label_456',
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

export const authCookieSecurity = [{ cookieAuth: [] }] as const;

export function errorResponseSchema(
  description: string,
  message: string,
): {
  description: string;
  content: { 'application/json': { schema: { $ref: string }; example: { message: string } } };
} {
  return {
    description,
    content: {
      'application/json': {
        schema: { $ref: 'ApiError#' },
        example: examples.apiError(message),
      },
    },
  };
}

export function idParamSchema(description = 'Task identifier'): FastifySchema['params'] {
  return {
    type: 'object',
    required: ['id'],
    properties: {
      id: { type: 'string', description },
    },
  };
}

function ensureJsonContent(operation: OpenApiOperation, statusCode: string) {
  const response = (operation.responses ?? {})[statusCode] ?? {};
  response.content ??= {};
  response.content['application/json'] ??= {};
  operation.responses ??= {};
  operation.responses[statusCode] = response;
  return response.content['application/json'];
}

function addOpenApiExamples(paths: OpenApiPathRecord) {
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

function authPaths() {
  return {
    '/auth/sign-up/email': {
      post: {
        tags: ['auth'],
        summary: 'Register a user with email and password',
        description: 'Creates a new user account and starts an authenticated session.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: 'AuthSignUp#' },
              example: examples.authSignUp,
            },
          },
        },
        responses: {
          200: {
            description: 'User registered',
            content: {
              'application/json': {
                schema: { $ref: 'AuthUserResponse#' },
                example: examples.authUser,
              },
            },
          },
          400: {
            description: 'Invalid registration payload',
            content: {
              'application/json': {
                schema: { $ref: 'AuthError#' },
                example: {
                  message: 'User already exists',
                  code: 'USER_ALREADY_EXISTS',
                  status: 400,
                },
              },
            },
          },
        },
      },
    },
    '/auth/sign-in/email': {
      post: {
        tags: ['auth'],
        summary: 'Sign in with email and password',
        description:
          'Authenticates a user and returns the user profile while setting the session cookie.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: 'AuthCredentials#' },
              example: examples.authSignIn,
            },
          },
        },
        responses: {
          200: {
            description: 'User authenticated',
            content: {
              'application/json': {
                schema: { $ref: 'AuthUserResponse#' },
                example: examples.authUser,
              },
            },
          },
          401: {
            description: 'Invalid credentials',
            content: {
              'application/json': {
                schema: { $ref: 'AuthError#' },
                example: examples.authError,
              },
            },
          },
        },
      },
    },
    '/auth/sign-out': {
      post: {
        tags: ['auth'],
        summary: 'Sign out the current session',
        description: 'Clears the session cookie for the authenticated user.',
        security: authCookieSecurity,
        responses: {
          200: {
            description: 'Session cleared',
            content: {
              'application/json': {
                schema: { $ref: 'AuthSignOutResponse#' },
                example: examples.authSignOut,
              },
            },
          },
          401: {
            description: 'No active session',
            content: {
              'application/json': {
                schema: { $ref: 'AuthError#' },
                example: {
                  message: 'Unauthorized',
                  code: 'UNAUTHORIZED',
                  status: 401,
                },
              },
            },
          },
        },
      },
    },
    '/auth/session': {
      get: {
        tags: ['auth'],
        summary: 'Fetch the current auth session',
        description:
          'Returns the Better Auth session and user. This endpoint is cookie-based; send the session cookie to retrieve an authenticated session.',
        security: authCookieSecurity,
        responses: {
          200: {
            description: 'Authenticated session data',
            content: {
              'application/json': {
                schema: { $ref: 'AuthSessionResponse#' },
                example: examples.authSession,
              },
            },
          },
        },
      },
    },
    '/auth/change-password': {
      post: {
        tags: ['auth'],
        summary: 'Change the authenticated user password',
        description:
          'Updates the password for the current user. Requires the current password for verification.',
        security: authCookieSecurity,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: 'AuthChangePassword#' },
              example: examples.authChangePassword,
            },
          },
        },
        responses: {
          200: {
            description: 'Password updated',
            content: {
              'application/json': {
                schema: { type: 'object', properties: { success: { type: 'boolean' } } },
                example: { success: true },
              },
            },
          },
          401: {
            description: 'Unauthorized or invalid current password',
            content: {
              'application/json': {
                schema: { $ref: 'AuthError#' },
                example: {
                  message: 'Invalid password',
                  code: 'INVALID_PASSWORD',
                  status: 401,
                },
              },
            },
          },
          403: {
            description: 'Session is not fresh — recent sign-in required',
            content: {
              'application/json': {
                schema: { $ref: 'ErrorResponse#' },
                example: { message: 'Please sign in again to continue.' },
              },
            },
          },
        },
      },
    },
  };
}

export async function registerOpenApi(app: FastifyInstance) {
  for (const schema of sharedSchemas) {
    app.addSchema(schema);
  }

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Yotara API',
        version: '0.1.0',
        description:
          'Machine-readable API documentation for Yotara. Session-based endpoints use the Better Auth cookie.',
      },
      servers: [
        {
          url: 'http://localhost:3000',
          description: 'Local development server',
        },
      ],
      tags: [
        { name: 'meta', description: 'Service metadata and health endpoints' },
        { name: 'projects', description: 'Authenticated personal project endpoints' },
        { name: 'tasks', description: 'Authenticated task CRUD endpoints' },
        {
          name: 'calendar',
          description: 'Authenticated read-only calendar source and event endpoints',
        },
        { name: 'auth', description: 'Better Auth session and credential flows' },
      ],
      components: {
        securitySchemes: {
          cookieAuth: {
            type: 'apiKey',
            in: 'cookie',
            name: 'better-auth.session_token',
            description: 'Better Auth session cookie',
          },
        },
      },
    },
    transformObject(documentObject) {
      if (!('openapiObject' in documentObject)) {
        return documentObject.swaggerObject;
      }

      const openapiObject = {
        ...documentObject.openapiObject,
        paths: {
          ...(documentObject.openapiObject.paths ?? {}),
          ...authPaths(),
        },
      };

      addOpenApiExamples(openapiObject.paths as OpenApiPathRecord);

      return openapiObject as never;
    },
  });

  await app.register(swaggerUi, {
    routePrefix: '/docs',
    uiConfig: {
      docExpansion: 'list',
      deepLinking: false,
    },
    staticCSP: true,
  });

  app.get(
    '/docs/openapi.json',
    {
      schema: {
        hide: true,
      } satisfies FastifySchema,
    },
    async () => app.swagger(),
  );
}

export function withJsonResponse(schema: RouteOptions['schema']): RouteOptions['schema'] {
  return {
    ...schema,
    consumes: ['application/json'],
    produces: ['application/json'],
  };
}
