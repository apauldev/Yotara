import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { FastifyInstance, FastifySchema, RouteOptions } from 'fastify';
import {
  CAPTURE_BEHAVIORS,
  LABEL_ICON_KEYS,
  NOTIFICATION_TYPES,
  PRIORITIES,
  PROJECT_COLORS,
  PROJECT_KINDS,
  RECURRENCE_FREQUENCIES,
  TASK_STATUSES,
  WORKSPACE_MODES,
  YOTARA_IMPORT_MAX_LABELS,
  YOTARA_IMPORT_MAX_PROJECTS,
  YOTARA_IMPORT_MAX_SECTIONS,
  YOTARA_IMPORT_MAX_TASK_LABELS,
  YOTARA_IMPORT_MAX_TASKS,
} from '@yotara/shared';
import { addOpenApiExamples, examples, type OpenApiPathRecord } from './examples.js';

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
      enum: [...TASK_STATUSES],
    },
    priority: {
      type: 'string',
      enum: [...PRIORITIES],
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
      enum: [...TASK_STATUSES],
    },
    priority: {
      type: 'string',
      enum: [...PRIORITIES],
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
      enum: [...TASK_STATUSES],
    },
    priority: {
      type: 'string',
      enum: [...PRIORITIES],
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
  enum: [...PROJECT_COLORS],
} as const;

const projectKindSchema = {
  $id: 'ProjectKind',
  type: 'string',
  enum: [...PROJECT_KINDS],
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
      anyOf: [{ type: 'string', enum: [...WORKSPACE_MODES] }, { type: 'null' }],
    },
    onboardingCompleted: { type: 'boolean' },
    archiveAutoDelete: { type: 'boolean' },
    captureBehavior: { type: 'string', enum: [...CAPTURE_BEHAVIORS] },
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
      enum: [...TASK_STATUSES],
    },
    priority: {
      type: 'string',
      enum: [...PRIORITIES],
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
      anyOf: [{ type: 'string', enum: [...WORKSPACE_MODES] }, { type: 'null' }],
    },
    onboardingCompleted: { type: 'boolean' },
    archiveAutoDelete: { type: 'boolean' },
    captureBehavior: { type: 'string', enum: [...CAPTURE_BEHAVIORS] },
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
      enum: [...WORKSPACE_MODES],
    },
    onboardingCompleted: { type: 'boolean' },
    archiveAutoDelete: { type: 'boolean' },
    captureBehavior: { type: 'string', enum: [...CAPTURE_BEHAVIORS] },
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
  enum: [...RECURRENCE_FREQUENCIES],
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
    type: { type: 'string', enum: [...NOTIFICATION_TYPES] },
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
      enum: [...TASK_STATUSES],
    },
    priority: {
      type: 'string',
      enum: [...PRIORITIES],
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
