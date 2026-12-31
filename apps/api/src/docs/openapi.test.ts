import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import test, { after, before, describe } from 'node:test';
import type { FastifyInstance, RouteOptions } from 'fastify';
import { Ajv2020 } from 'ajv/dist/2020.js';
import * as addFormatsModule from 'ajv-formats';
import {
  CAPTURE_BEHAVIORS,
  LABEL_ICON_KEYS,
  NOTIFICATION_TYPES,
  PRIORITIES,
  PROJECT_COLORS,
  PROJECT_KINDS,
  PROJECT_LIST_STATUSES,
  RECURRENCE_FREQUENCIES,
  TASK_STATUSES,
  WORKSPACE_MODES,
} from '@yotara/shared';

// db/client.ts binds its client at import time, so every app built in this
// process shares the first DATABASE_URL's file. Use one file for the whole
// file and delete it from the root after() hook once every test has
// finished; deleting it between tests breaks WAL writes on the still-open
// singleton connection.
const OPENAPI_TEST_DB_FILE = join(tmpdir(), `yotara-openapi-test-${randomUUID()}.db`);

// Root-level cleanup so subset runs (--test-name-pattern) that never enter
// the contract suite still remove the shared DB file (and its WAL sidecars).
after(() => {
  rmSync(OPENAPI_TEST_DB_FILE, { force: true });
  rmSync(`${OPENAPI_TEST_DB_FILE}-wal`, { force: true });
  rmSync(`${OPENAPI_TEST_DB_FILE}-shm`, { force: true });
});

async function createTestApp() {
  const previousNodeEnv = process.env['NODE_ENV'];
  const dbFile = OPENAPI_TEST_DB_FILE;
  process.env['DATABASE_URL'] = dbFile;
  process.env['BETTER_AUTH_SECRET'] = 'test-secret-with-enough-entropy-1234567890';
  process.env['APP_BASE_URL'] = 'http://localhost:3000';
  // Fail-closed runtime guards treat an unset NODE_ENV as production-like; set
  // explicit test mode so OpenAPI inspection does not require RESEND_API_KEY.
  process.env['NODE_ENV'] = 'test';

  const { buildApp } = await import('../server.js');
  const app = await buildApp();

  return {
    app,
    async cleanup() {
      await app.close();
      // Intentionally no rmSync(dbFile): see OPENAPI_TEST_DB_FILE above.
      if (previousNodeEnv === undefined) {
        delete process.env['NODE_ENV'];
      } else {
        process.env['NODE_ENV'] = previousNodeEnv;
      }
      delete process.env['DATABASE_URL'];
      delete process.env['BETTER_AUTH_SECRET'];
      delete process.env['APP_BASE_URL'];
    },
  };
}

test('openapi endpoint exposes documented app and auth routes', async () => {
  const ctx = await createTestApp();

  try {
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/docs/openapi.json',
    });

    assert.equal(response.statusCode, 200);
    const spec = response.json();

    assert.equal(spec.info.title, 'Yotara API');
    assert.equal(spec.openapi, '3.1.0');

    assert.ok(spec.paths['/']);
    assert.ok(spec.paths['/health']);
    assert.ok(spec.paths['/me']);
    assert.ok(spec.paths['/projects']);
    assert.ok(spec.paths['/labels']);
    assert.ok(spec.paths['/projects/{id}']);
    assert.ok(spec.paths['/projects/{id}/tasks']);
    assert.ok(spec.paths['/tasks']);
    assert.ok(spec.paths['/tasks/{id}']);
    assert.ok(spec.paths['/auth/sign-up/email']);
    assert.ok(spec.paths['/auth/sign-in/email']);
    assert.ok(spec.paths['/auth/sign-out']);
    assert.ok(spec.paths['/auth/get-session']);

    assert.ok(spec.paths['/me/tokens']);
    assert.ok(spec.paths['/me/tokens/{id}']);
    assert.deepEqual(spec.paths['/tasks'].get.security, [{ cookieAuth: [] }, { bearerAuth: [] }]);
    assert.ok(spec.components.securitySchemes.cookieAuth);
    assert.ok(spec.components.securitySchemes.bearerAuth);
  } finally {
    await ctx.cleanup();
  }
});

test('docs ui is served from the api and export helper returns valid json', async () => {
  const ctx = await createTestApp();

  try {
    const docsResponse = await ctx.app.inject({
      method: 'GET',
      url: '/docs',
    });

    assert.equal(docsResponse.statusCode, 200);
    assert.match(String(docsResponse.headers['content-type']), /text\/html/);
    assert.match(docsResponse.body, /Swagger UI/i);

    const { getOpenApiJson } = await import('../scripts/export-openapi.js');
    const exported = await getOpenApiJson();
    const spec = JSON.parse(exported);

    assert.equal(spec.info.title, 'Yotara API');
    assert.ok(spec.paths['/docs/openapi.json'] === undefined);
  } finally {
    await ctx.cleanup();
  }
});

test('openapi spec includes representative response contracts and examples', async () => {
  const ctx = await createTestApp();

  try {
    const response = await ctx.app.inject({
      method: 'GET',
      url: '/docs/openapi.json',
    });

    assert.equal(response.statusCode, 200);
    const spec = response.json();

    assert.ok(spec.paths['/tasks'].get.responses['200']);
    assert.ok(spec.paths['/projects'].get.responses['200']);
    assert.ok(spec.paths['/projects'].post.responses['201']);
    assert.ok(spec.paths['/projects/{id}'].patch.responses['200']);
    assert.ok(spec.paths['/projects/{id}/tasks'].get.responses['200']);
    assert.ok(spec.paths['/tasks'].get.responses['401']);
    assert.ok(spec.paths['/tasks'].get.parameters);
    assert.equal(spec.paths['/tasks'].get.parameters[0].name, 'page');
    assert.equal(spec.paths['/tasks'].get.parameters[1].name, 'pageSize');
    assert.ok(spec.paths['/tasks'].post.responses['201']);
    assert.ok(spec.paths['/tasks'].post.responses['400']);
    assert.ok(spec.paths['/tasks'].post.responses['500']);
    assert.ok(spec.paths['/tasks/{id}'].patch.responses['404']);
    assert.ok(spec.paths['/tasks/{id}'].delete.responses['404']);
    assert.ok(spec.paths['/auth/sign-in/email'].post.responses['401']);
    assert.ok(spec.paths['/auth/get-session'].get.responses['200']);

    assert.equal(
      spec.paths['/projects'].post.responses['400'].content['application/json'].example.message,
      'Project name is required',
    );
    assert.equal(
      spec.paths['/projects'].get.responses['200'].content['application/json'].example[0].color,
      'sage',
    );
    assert.equal(
      spec.paths['/tasks'].post.responses['400'].content['application/json'].example.message,
      'Task title is required',
    );
    assert.equal(
      spec.paths['/tasks'].get.responses['200'].content['application/json'].example.meta.page,
      1,
    );
    assert.equal(
      spec.paths['/me'].get.responses['200'].content['application/json'].example.user.workspaceMode,
      null,
    );
    assert.equal(
      spec.paths['/me'].get.responses['200'].content['application/json'].example.user
        .onboardingCompleted,
      false,
    );
    assert.match(
      spec.paths['/me'].get.responses['200'].content['application/json'].example.user.createdAt,
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    );
    assert.ok(spec.paths['/tasks'].get.responses['200'].content['application/json'].schema);
    assert.equal(
      spec.paths['/auth/sign-in/email'].post.responses['401'].content['application/json'].example
        .code,
      'INVALID_CREDENTIALS',
    );
  } finally {
    await ctx.cleanup();
  }
});

test('protected endpoints use the normalized unauthorized error shape', async () => {
  const ctx = await createTestApp();

  try {
    const meResponse = await ctx.app.inject({
      method: 'GET',
      url: '/me',
    });

    assert.equal(meResponse.statusCode, 401);
    assert.deepEqual(meResponse.json(), { message: 'Unauthorized' });

    const tasksResponse = await ctx.app.inject({
      method: 'GET',
      url: '/tasks',
    });

    assert.equal(tasksResponse.statusCode, 401);
    assert.deepEqual(tasksResponse.json(), { message: 'Unauthorized' });
  } finally {
    await ctx.cleanup();
  }
});

// --- Contract tests on a shared app instance ---------------------------------
// One buildApp() serves every spec-shape assertion below; registered routes are
// captured through the test-only BuildAppOptions.onRoute hook.

type AnyObject = Record<string, any>;

function collectRefs(node: unknown, refs: string[]): void {
  if (Array.isArray(node)) {
    for (const item of node) collectRefs(item, refs);
    return;
  }
  if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === '$ref' && typeof value === 'string') refs.push(value);
      else collectRefs(value, refs);
    }
  }
}

function resolvePointer(root: unknown, pointer: string): unknown {
  let current: unknown = root;
  for (const segment of pointer
    .slice(2)
    .split('/')
    .map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'))) {
    if (!current || typeof current !== 'object') return undefined;
    current = (current as AnyObject)[segment];
  }
  return current;
}

/** Every enum array emitted for a named property anywhere under `node`. */
function collectPropertyEnums(node: unknown, property: string, out: string[][]): void {
  if (Array.isArray(node)) {
    for (const item of node) collectPropertyEnums(item, property, out);
    return;
  }
  if (!node || typeof node !== 'object') return;
  const obj = node as AnyObject;
  const target = obj[property];
  if (target && typeof target === 'object') {
    if (Array.isArray(target.enum)) out.push(target.enum);
    if (Array.isArray(target.anyOf)) {
      for (const branch of target.anyOf) {
        if (branch && Array.isArray(branch.enum)) out.push(branch.enum);
      }
    }
  }
  for (const value of Object.values(obj)) collectPropertyEnums(value, property, out);
}

type CompiledValidator = ReturnType<InstanceType<typeof Ajv2020>['compile']>;

// ajv-formats is CJS: under NodeNext, TypeScript types the default export as
// the module namespace, so reach the runtime default explicitly.
const addFormats = (
  addFormatsModule as unknown as { default: (ajv: InstanceType<typeof Ajv2020>) => void }
).default;

/**
 * Rewrite emitted-spec $refs to a local $defs registry so Ajv can resolve
 * them: `#/components/schemas/def-N` (generated paths) and bare `Name#`
 * (hand-merged auth paths, resolved via the component `title`).
 */
function rewriteSpecRefs(node: unknown, titleToDef: Map<string, string>): unknown {
  if (Array.isArray(node)) return node.map((item) => rewriteSpecRefs(item, titleToDef));
  if (node && typeof node === 'object') {
    const out: AnyObject = {};
    for (const [key, value] of Object.entries(node)) {
      if (key === '$ref' && typeof value === 'string') {
        if (value.startsWith('#/components/schemas/')) {
          out[key] = `#/$defs/${value.slice('#/components/schemas/'.length)}`;
        } else if (value.endsWith('#') && titleToDef.has(value.slice(0, -1))) {
          out[key] = `#/$defs/${titleToDef.get(value.slice(0, -1))}`;
        } else {
          out[key] = value;
        }
      } else {
        out[key] = rewriteSpecRefs(value, titleToDef);
      }
    }
    return out;
  }
  return node;
}

describe('openapi contract', () => {
  let app: FastifyInstance;
  let spec: AnyObject;
  let routes: RouteOptions[] = [];
  let dbFile = '';
  let previousNodeEnv: string | undefined;
  let ajv: InstanceType<typeof Ajv2020>;
  let compileSpecSchema: (schema: unknown) => CompiledValidator;

  before(async () => {
    previousNodeEnv = process.env['NODE_ENV'];
    dbFile = OPENAPI_TEST_DB_FILE;
    process.env['DATABASE_URL'] = dbFile;
    process.env['BETTER_AUTH_SECRET'] = 'test-secret-with-enough-entropy-1234567890';
    process.env['APP_BASE_URL'] = 'http://localhost:3000';
    process.env['NODE_ENV'] = 'test';

    const { buildApp } = await import('../server.js');
    routes = [];
    app = await buildApp({ onRoute: (routeOptions) => routes.push(routeOptions) });

    const response = await app.inject({ method: 'GET', url: '/docs/openapi.json' });
    assert.equal(response.statusCode, 200);
    spec = response.json();

    ajv = new Ajv2020({ strict: false, allErrors: true });
    addFormats(ajv);
    const componentSchemas = (spec.components?.schemas ?? {}) as AnyObject;
    const titleToDef = new Map<string, string>();
    for (const [name, schema] of Object.entries(componentSchemas)) {
      if (
        schema &&
        typeof schema === 'object' &&
        typeof (schema as AnyObject)['title'] === 'string'
      ) {
        titleToDef.set((schema as AnyObject)['title'], name);
      }
    }
    const defs = rewriteSpecRefs(componentSchemas, titleToDef) as AnyObject;
    const compiled = new Map<string, CompiledValidator>();
    compileSpecSchema = (schema: unknown) => {
      const key = JSON.stringify(schema);
      const cached = compiled.get(key);
      if (cached) return cached;
      const rewritten = rewriteSpecRefs(schema, titleToDef) as AnyObject;
      const validator = ajv.compile({ ...rewritten, $defs: defs });
      compiled.set(key, validator);
      return validator;
    };
  });

  after(async () => {
    await app.close();
    if (previousNodeEnv === undefined) delete process.env['NODE_ENV'];
    else process.env['NODE_ENV'] = previousNodeEnv;
    delete process.env['DATABASE_URL'];
    delete process.env['BETTER_AUTH_SECRET'];
    delete process.env['APP_BASE_URL'];
  });

  test('every non-hidden Fastify route appears in spec.paths', () => {
    const normalize = (url: string) => url.replace(/:([^/]+)/g, '{$1}');
    const isAllowlisted = (url: string, schema: unknown) => {
      if (url.startsWith('/auth/') || url === '/auth/*') return true; // Better Auth bridge; covered by authPaths()
      if (url === '/docs' || url.startsWith('/docs/')) return true; // Swagger UI + hidden spec endpoint
      if (url.startsWith('/dev/')) return true; // registered only in local dev mode
      if (schema && typeof schema === 'object' && (schema as AnyObject)['hide'] === true)
        return true;
      return false;
    };

    const seen = new Set<string>();
    for (const route of routes) {
      const methods = (Array.isArray(route.method) ? route.method : [route.method]).filter(
        (method) => method !== 'HEAD',
      );
      if (methods.length === 0 || isAllowlisted(route.url, route.schema)) continue;

      const path = normalize(route.url);
      for (const method of methods) {
        const key = `${method} ${path}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const operation = spec.paths?.[path]?.[method.toLowerCase()];
        assert.ok(operation, `route ${key} is missing from spec.paths`);
        assert.ok(operation.summary, `route ${key} has no summary in the spec`);
        const responses = Object.values(operation.responses ?? {}) as AnyObject[];
        const hasSchema = responses.some((response) =>
          Boolean(response?.content?.['application/json']?.schema),
        );
        assert.ok(hasSchema, `route ${key} has no response schema in the spec`);
      }
    }
    assert.ok(seen.size > 0, 'expected at least one captured route');
  });

  test('every local $ref in the spec resolves', () => {
    const refs: string[] = [];
    collectRefs(spec, refs);
    assert.ok(refs.length > 0, 'expected the spec to contain $refs');

    // @fastify/swagger emits registered schemas as #/components/schemas/def-N
    // (original $id preserved as `title`), while the hand-merged auth paths
    // keep bare `Name#` refs. Resolve both styles.
    const titles = new Set(
      Object.values((spec.components?.schemas ?? {}) as AnyObject).map(
        (schema: AnyObject) => schema?.title,
      ),
    );
    for (const ref of refs) {
      if (ref.startsWith('#/')) {
        assert.notEqual(resolvePointer(spec, ref), undefined, `unresolved $ref: ${ref}`);
      } else {
        const name = ref.replace(/#$/, '');
        assert.ok(titles.has(name), `unresolved $ref: ${ref} (no component schema titled ${name})`);
      }
    }
  });

  test('emitted enums match the @yotara/shared arrays', () => {
    const schemas = spec.components?.schemas ?? {};

    const expectPropertyEnums = (property: string, expected: readonly string[]) => {
      const found: string[][] = [];
      collectPropertyEnums(schemas, property, found);
      assert.ok(found.length > 0, `no emitted enum found for property ${property}`);
      for (const enumValues of found) {
        assert.deepEqual(enumValues, [...expected], `enum drift for property ${property}`);
      }
    };

    expectPropertyEnums('status', TASK_STATUSES);
    expectPropertyEnums('priority', PRIORITIES);
    expectPropertyEnums('workspaceMode', WORKSPACE_MODES);
    expectPropertyEnums('captureBehavior', CAPTURE_BEHAVIORS);
    expectPropertyEnums('icon', LABEL_ICON_KEYS);

    // Route-inline query parameters land in spec.paths parameters, not in
    // components — guard those by path + parameter name (the same parameter
    // name can carry a different enum on a different route, e.g. the
    // project-list lifecycle filter vs. task status).
    const parameterExpectations = new Map<string, readonly string[]>([
      ['/tasks:status', TASK_STATUSES],
      ['/tasks:priority', PRIORITIES],
      ['/projects:status', PROJECT_LIST_STATUSES],
    ]);
    const foundParameters = new Set<string>();
    for (const [path, pathItem] of Object.entries(spec.paths ?? {})) {
      const pathObject = pathItem as AnyObject;
      for (const operation of Object.values(pathObject)) {
        if (!operation || typeof operation !== 'object') continue;
        const parameters = [
          ...((pathObject['parameters'] as unknown[]) ?? []),
          ...(((operation as AnyObject)['parameters'] as unknown[]) ?? []),
        ] as AnyObject[];
        for (const parameter of parameters) {
          const key = `${path}:${String(parameter['name'])}`;
          const expected = parameterExpectations.get(key);
          if (!expected) continue;
          foundParameters.add(key);
          const schema = parameter['schema'] as AnyObject | undefined;
          assert.deepEqual(schema?.['enum'], [...expected], `enum drift for parameter ${key}`);
        }
      }
    }
    for (const key of parameterExpectations.keys()) {
      assert.ok(foundParameters.has(key), `no emitted parameter enum found for ${key}`);
    }

    // @fastify/swagger emits $id schemas under generated def-N names but
    // preserves the original $id as the component `title` — match by title
    // so the assertion stays exact even if two enum schemas share values.
    const byTitle = new Map<string, AnyObject>();
    for (const schema of Object.values(schemas as AnyObject)) {
      if (schema && typeof schema === 'object' && typeof schema.title === 'string') {
        byTitle.set(schema.title, schema);
      }
    }
    assert.deepEqual(byTitle.get('ProjectColor')?.enum, [...PROJECT_COLORS]);
    assert.deepEqual(byTitle.get('ProjectKind')?.enum, [...PROJECT_KINDS]);
    assert.deepEqual(byTitle.get('RecurrenceFrequency')?.enum, [...RECURRENCE_FREQUENCIES]);
    expectPropertyEnums('type', NOTIFICATION_TYPES);
  });

  test('operation examples validate against their schemas', () => {
    const failures: string[] = [];
    let validated = 0;

    const check = (id: string, content: AnyObject) => {
      if (!('example' in content)) return;
      if (!content['schema']) return; // example-only content; nothing to validate against
      try {
        const validate = compileSpecSchema(content['schema']);
        validated += 1;
        if (validate(content['example'])) return;
        failures.push(`${id}: ${ajv.errorsText(validate.errors)}`);
      } catch (error) {
        failures.push(`${id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    };

    for (const [path, methods] of Object.entries(spec.paths ?? {})) {
      for (const [method, operation] of Object.entries(methods as AnyObject)) {
        const op = operation as AnyObject;
        const upper = method.toUpperCase();
        const requestContent = op['requestBody']?.['content']?.['application/json'];
        if (requestContent) check(`${upper} ${path} requestBody`, requestContent);
        for (const [status, response] of Object.entries(op['responses'] ?? {})) {
          const content = (response as AnyObject)?.['content']?.['application/json'];
          if (content) check(`${upper} ${path} response ${status}`, content);
        }
      }
    }

    assert.ok(validated > 0, 'expected at least one validated example');
    assert.deepEqual(failures, []);
  });

  test('live responses validate against their operation schemas', async () => {
    const expectValid = (label: string, schema: unknown, value: unknown) => {
      assert.ok(schema, `${label}: no response schema in spec`);
      const validate = compileSpecSchema(schema);
      assert.ok(
        validate(value),
        `${label} violates its OpenAPI schema: ${ajv.errorsText(validate.errors)}`,
      );
    };

    const callAndValidate = async (
      method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
      specPath: string,
      url: string,
      status: number,
      options: {
        cookie?: string;
        payload?: AnyObject;
        headers?: Record<string, string>;
      } = {},
    ) => {
      const response = await app.inject({
        method,
        url,
        headers: {
          ...options.headers,
          ...(options.cookie ? { cookie: options.cookie } : {}),
        },
        ...(options.payload !== undefined ? { payload: options.payload } : {}),
      });
      assert.equal(response.statusCode, status, `${method} ${url} status`);
      const body = response.json();
      const schema =
        spec.paths?.[specPath]?.[method.toLowerCase()]?.responses?.[String(status)]?.content?.[
          'application/json'
        ]?.schema;
      expectValid(`${method} ${url} ${status}`, schema, body);
      return body as AnyObject;
    };

    const { auth } = await import('../lib/auth.js');
    const contractEmail = `contract-${randomUUID()}@example.com`;
    const signUp = await auth.api.signUpEmail({
      body: {
        email: contractEmail,
        password: 'Password123!',
        name: 'Contract',
      },
      asResponse: true,
    });
    assert.equal(signUp.status, 200);
    const cookie = signUp.headers.get('set-cookie');
    assert.ok(cookie);

    await callAndValidate('GET', '/health', '/health', 200);
    await callAndValidate('GET', '/me', '/me', 200, { cookie });

    const project = await callAndValidate('POST', '/projects', '/projects', 201, {
      cookie,
      payload: { name: 'Contract Project', color: 'teal' },
    });
    assert.equal(typeof project['id'], 'string');
    await callAndValidate('GET', '/projects', '/projects', 200, { cookie });
    await callAndValidate('PATCH', '/projects/{id}', `/projects/${project['id']}`, 200, {
      cookie,
      payload: { name: 'Contract Project Renamed' },
    });

    const task = await callAndValidate('POST', '/tasks', '/tasks', 201, {
      cookie,
      payload: { title: 'Contract task', priority: 'high', status: 'today' },
    });
    assert.equal(typeof task['id'], 'string');
    await callAndValidate('GET', '/tasks', '/tasks', 200, { cookie });
    await callAndValidate('PATCH', '/tasks/{id}', `/tasks/${task['id']}`, 200, {
      cookie,
      payload: { completed: true },
    });

    await callAndValidate('GET', '/tasks/search', '/tasks/search?q=Contract', 200, { cookie });
    await callAndValidate('GET', '/labels', '/labels', 200, { cookie });
    const label = await callAndValidate('POST', '/labels', '/labels', 201, {
      cookie,
      payload: { name: 'Contract Label', color: '#3b82f6', icon: 'tag' },
    });
    assert.equal(typeof label['id'], 'string');
    await callAndValidate('PATCH', '/labels/{id}', `/labels/${label['id']}`, 200, {
      cookie,
      payload: { name: 'Contract Label Renamed' },
    });
    await callAndValidate('DELETE', '/labels/{id}', `/labels/${label['id']}`, 200, { cookie });

    await callAndValidate('GET', '/notifications', '/notifications', 200, { cookie });
    await callAndValidate(
      'GET',
      '/notifications/unread-count',
      '/notifications/unread-count',
      200,
      { cookie },
    );
    await callAndValidate('POST', '/notifications/scan', '/notifications/scan?tz=UTC', 200, {
      cookie,
    });
    await callAndValidate('PATCH', '/notifications/read-all', '/notifications/read-all', 200, {
      cookie,
    });
    await callAndValidate('DELETE', '/notifications/read', '/notifications/read', 200, { cookie });

    // Sections, calendar, and settings/profile surfaces.
    await callAndValidate(
      'POST',
      '/projects/{projectId}/sections',
      `/projects/${project['id']}/sections`,
      201,
      { cookie, payload: { name: 'Contract Section' } },
    );
    await callAndValidate(
      'GET',
      '/projects/{projectId}/sections',
      `/projects/${project['id']}/sections`,
      200,
      { cookie },
    );
    await callAndValidate('GET', '/calendar/sources', '/calendar/sources', 200, { cookie });
    await callAndValidate(
      'GET',
      '/calendar/events',
      '/calendar/events?from=2026-12-01&to=2026-12-31&tz=UTC',
      200,
      { cookie },
    );
    await callAndValidate('PATCH', '/me', '/me', 200, {
      cookie,
      payload: { captureBehavior: 'capture' },
    });

    // Batch patch, archive/trash listings, and clearing completed tasks.
    await callAndValidate('PATCH', '/tasks', '/tasks', 200, {
      cookie,
      payload: { taskIds: [task['id']], patch: { priority: 'low' } },
    });
    await callAndValidate('GET', '/tasks', '/tasks?status=archived', 200, { cookie });
    await callAndValidate('GET', '/tasks', '/tasks?deleted=true', 200, { cookie });
    await callAndValidate('DELETE', '/tasks/completed', '/tasks/completed', 200, { cookie });

    // Auth over HTTP (the session cookie above was minted out-of-band).
    await callAndValidate('POST', '/auth/sign-up/email', '/auth/sign-up/email', 200, {
      headers: { origin: 'http://localhost:4200' },
      payload: {
        email: `contract-signup-${randomUUID()}@example.com`,
        password: 'Password123!',
        name: 'Contract Signup',
      },
    });
    await callAndValidate('POST', '/auth/sign-in/email', '/auth/sign-in/email', 200, {
      headers: { origin: 'http://localhost:4200' },
      payload: { email: contractEmail, password: 'Password123!' },
    });
    await callAndValidate('GET', '/auth/get-session', '/auth/get-session', 200, { cookie });
    await callAndValidate('GET', '/auth/get-session', '/auth/get-session', 200);
    await callAndValidate('POST', '/auth/change-password', '/auth/change-password', 200, {
      cookie,
      headers: { origin: 'http://localhost:4200' },
      payload: { currentPassword: 'Password123!', newPassword: 'NewPassword123!' },
    });
    await callAndValidate('POST', '/auth/sign-out', '/auth/sign-out', 200, {
      cookie,
      headers: { origin: 'http://localhost:4200' },
    });
  });
});
