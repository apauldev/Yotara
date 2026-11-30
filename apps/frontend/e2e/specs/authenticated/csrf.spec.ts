import { createServer, type Server } from 'node:http';
import { request, type APIRequestContext, type Request, type Response } from '@playwright/test';
import { test, expect } from '../../fixtures/auth';

const API_URL = (process.env['E2E_API_URL'] ?? 'http://localhost:3000').replace(/\/$/, '');
const ATTACKER_ORIGIN = 'http://localhost:4300';
const TRUSTED_ORIGIN = 'http://localhost:4200';

/**
 * A malicious page hosted on a sibling origin. It is same-site with the API
 * (both are `localhost`), so the browser DOES attach the victim's SameSite=Lax
 * session cookie to the POST — unlike a truly cross-site page. This is the
 * case where the server-side origin check is the defense, not cookie policy.
 */
let attackerServer: Server;
let attackTarget = '';
let api: APIRequestContext;

test.beforeAll(async () => {
  api = await request.newContext({
    baseURL: API_URL,
    storageState: './e2e/.auth/user.json',
    // Node-side setup calls are not browser navigation; declare the trusted
    // origin explicitly so they exercise the legitimate path, not the gate.
    extraHTTPHeaders: { origin: TRUSTED_ORIGIN },
  });

  attackerServer = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html>
<html><body>
  <form id="attack" method="POST" enctype="text/plain" action="${attackTarget}"></form>
  <script>document.getElementById('attack').submit();</script>
</body></html>`);
  });
  await new Promise<void>((resolve) => attackerServer.listen(4300, resolve));
});

test.afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    attackerServer.close((error) => (error ? reject(error) : resolve())),
  );
  await api.dispose();
});

test('a same-site cross-origin form post cannot archive the victim project', async ({ page }) => {
  const created = await api.post('/projects', {
    data: { name: `CSRF target ${Date.now()}` },
  });
  expect(created.ok()).toBeTruthy();
  const target = await created.json();
  const targetId = String(target.id);
  attackTarget = `${API_URL}/projects/${targetId}/archive`;

  let requestHeaders: Record<string, string> | undefined;
  let responseStatus: number | undefined;

  const onRequest = (sent: Request) => {
    if (sent.url() === attackTarget) requestHeaders = sent.headers();
  };
  const onResponse = (received: Response) => {
    if (received.url() === attackTarget) responseStatus = received.status();
  };
  page.on('request', onRequest);
  page.on('response', onResponse);

  try {
    await page.goto(ATTACKER_ORIGIN, { waitUntil: 'domcontentloaded' });
    await expect.poll(() => responseStatus).toBe(403);
  } finally {
    page.off('request', onRequest);
    page.off('response', onResponse);
  }

  // A real browser sent this form post: cross-origin (different port) but
  // same-site (both localhost), so the victim's Lax cookie WOULD be attached.
  // Playwright exposes Origin but hides Cookie/Sec-Fetch-* as forbidden headers.
  expect(requestHeaders?.['content-type']).toBe('text/plain');
  expect(requestHeaders?.['origin']).toBe(ATTACKER_ORIGIN);

  // The protected state change did not happen.
  const afterAttack = await api.get(`/projects/${targetId}`);
  expect(afterAttack.ok()).toBeTruthy();
  expect((await afterAttack.json()).archivedAt).toBeFalsy();

  // Control: the same mutation from the trusted frontend origin still works.
  const control = await api.post('/projects', {
    data: { name: `CSRF control ${Date.now()}` },
  });
  expect(control.ok()).toBeTruthy();
  const controlId = String((await control.json()).id);
  const legitimate = await api.post(`/projects/${controlId}/archive`, {
    headers: { origin: TRUSTED_ORIGIN },
  });
  expect(legitimate.ok()).toBeTruthy();
});
