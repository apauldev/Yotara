import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { FastifyInstance, FastifySchema, RouteOptions } from 'fastify';
import { addOpenApiExamples, type OpenApiPathRecord } from './examples.js';

export { examples } from './examples.js';
import { authPaths } from './auth-paths.js';
import { apiErrorSchema, paginationMetaSchema } from './schemas/common.js';
import {
  appUserSchema,
  userSchema,
  sessionSchema,
  meResponseSchema,
  starterContentSchema,
  updateProfileSchema,
  deleteAccountSchema,
  notificationSchema,
} from './schemas/user.js';
import {
  authSessionResponseSchema,
  authCredentialsSchema,
  authSignUpSchema,
  authUserResponseSchema,
  authSignOutResponseSchema,
  authChangePasswordSchema,
  authErrorSchema,
} from './schemas/auth.js';
import {
  importProjectInputSchema,
  importSectionInputSchema,
  importLabelInputSchema,
  importTaskInputSchema,
  yotaraImportPayloadSchema,
  yotaraImportResultSchema,
} from './schemas/import.js';
import {
  labelSchema,
  createLabelSchema,
  updateLabelSchema,
  mergeLabelSchema,
  labelMergeResultSchema,
} from './schemas/labels.js';
import {
  calendarSourceSchema,
  createCalendarSourceSchema,
  updateCalendarSourceSchema,
  calendarEventSchema,
  calendarSyncStatusSchema,
} from './schemas/calendar.js';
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
