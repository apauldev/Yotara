import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { FastifyInstance, FastifySchema, RouteOptions } from 'fastify';
import {
  CAPTURE_BEHAVIORS,
  LABEL_ICON_KEYS,
  NOTIFICATION_TYPES,
  PRIORITIES,
  TASK_STATUSES,
  WORKSPACE_MODES,
  YOTARA_IMPORT_MAX_LABELS,
  YOTARA_IMPORT_MAX_PROJECTS,
  YOTARA_IMPORT_MAX_SECTIONS,
  YOTARA_IMPORT_MAX_TASK_LABELS,
  YOTARA_IMPORT_MAX_TASKS,
} from '@yotara/shared';
import { addOpenApiExamples, type OpenApiPathRecord } from './examples.js';

export { examples } from './examples.js';
import { authPaths } from './auth-paths.js';
import {
  apiErrorSchema,
  authTimestampSchema,
  dateTimeSchema,
  nonEmptyTextSchema,
  paginationMetaSchema,
  timeOfDaySchema,
} from './schemas/common.js';
import {
  taskSchema,
  createTaskSchema,
  updateTaskSchema,
  batchTaskPatchSchema,
  batchUpdateTasksSchema,
  recurrenceFrequencySchema,
  recurrenceRuleSchema,
  paginatedTasksResponseSchema,
} from './schemas/tasks.js';
import {
  projectColorSchema,
  projectKindSchema,
  projectSchema,
  createProjectSchema,
  updateProjectSchema,
  reorderProjectsSchema,
  projectsListResponseSchema,
  projectSectionSchema,
  createProjectSectionSchema,
  updateProjectSectionSchema,
  reorderProjectSectionsSchema,
  projectSectionsListResponseSchema,
} from './schemas/projects.js';

export { authCookieSecurity, errorResponseSchema, idParamSchema } from './schemas/common.js';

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
