import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { FastifyInstance, FastifySchema, RouteOptions } from 'fastify';
import { authPaths } from './auth-paths.js';
import { addOpenApiExamples, type OpenApiPathRecord } from './examples.js';
import { sharedSchemas } from './schemas/index.js';

export { examples } from './examples.js';
export {
  authCookieSecurity,
  authSessionOrBearerSecurity,
  errorResponseSchema,
  idParamSchema,
} from './schemas/common.js';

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
        { name: 'api-tokens', description: 'Personal access token management (session-only)' },
      ],
      components: {
        securitySchemes: {
          cookieAuth: {
            type: 'apiKey',
            in: 'cookie',
            name: 'better-auth.session_token',
            description: 'Better Auth session cookie',
          },
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'yt_pat_...',
            description:
              'Scoped personal access token (created in Settings → Integrations & AI (MCP))',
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
