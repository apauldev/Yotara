import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ApiTokenSummary, CreateApiTokenResponse } from '@yotara/shared';
import { environment } from '../../../environments/environment';
import {
  ApiTokenService,
  isInsecureRemoteMcpUrl,
  resolveMcpEndpointUrl,
} from './api-token.service';
import { AuthStateService } from './auth-state.service';

describe('ApiTokenService helpers', () => {
  it('derives the canonical /mcp URL from apiBaseUrl in dev and behind nginx', () => {
    expect(resolveMcpEndpointUrl('http://localhost:3000', 'http://localhost:4200')).toBe(
      'http://localhost:3000/mcp',
    );
    expect(resolveMcpEndpointUrl('/api', 'https://tasks.example.com')).toBe(
      'https://tasks.example.com/mcp',
    );
    expect(resolveMcpEndpointUrl('/api/', 'https://tasks.example.com/')).toBe(
      'https://tasks.example.com/mcp',
    );
    expect(resolveMcpEndpointUrl('https://api.example.com/v1', 'https://app.example.com')).toBe(
      'https://api.example.com/mcp',
    );
  });

  it('flags plain http URLs only on non-loopback hosts', () => {
    expect(isInsecureRemoteMcpUrl('https://tasks.example.com/mcp')).toBe(false);
    expect(isInsecureRemoteMcpUrl('http://localhost:3000/mcp')).toBe(false);
    expect(isInsecureRemoteMcpUrl('http://127.0.0.1:3000/mcp')).toBe(false);
    expect(isInsecureRemoteMcpUrl('http://[::1]:3000/mcp')).toBe(false);
    expect(isInsecureRemoteMcpUrl('http://192.168.1.10:3000/mcp')).toBe(true);
    expect(isInsecureRemoteMcpUrl('http://yotara.lan/mcp')).toBe(true);
  });
});

describe('ApiTokenService', () => {
  let service: ApiTokenService;
  let httpMock: HttpTestingController;
  let userIdSignal: ReturnType<typeof signal<string | null>>;

  const sampleToken: ApiTokenSummary = {
    id: 'tok-1',
    name: 'CLI',
    tokenPrefix: 'yt_pat_123456789',
    scopes: ['tasks:read'],
    lastUsedAt: null,
    expiresAt: '2027-01-01T00:00:00.000Z',
    revokedAt: null,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  };

  beforeEach(() => {
    userIdSignal = signal<string | null>('user-1');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthStateService, useValue: { currentUserId: userIdSignal } },
      ],
    });
    service = TestBed.inject(ApiTokenService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    TestBed.resetTestingModule();
  });

  it('loads, creates (with X-Skip-Error), and revokes tokens', async () => {
    const loadPromise = service.loadTokens();
    const loadReq = httpMock.expectOne(`${environment.apiBaseUrl}/me/tokens`);
    expect(loadReq.request.method).toBe('GET');
    expect(loadReq.request.withCredentials).toBe(true);
    expect(loadReq.request.headers.get('X-Skip-Error')).toBe('true');
    loadReq.flush([sampleToken]);
    expect(await loadPromise).toEqual([sampleToken]);

    const createdResponse: CreateApiTokenResponse = {
      token: { ...sampleToken, id: 'tok-2', name: 'Claude' },
      secret: 'yt_pat_secret',
    };
    const createPromise = service.createToken({
      name: 'Claude',
      scopes: ['tasks:read'],
      expiresInDays: null,
    });
    const createReq = httpMock.expectOne(`${environment.apiBaseUrl}/me/tokens`);
    expect(createReq.request.method).toBe('POST');
    expect(createReq.request.headers.get('X-Skip-Error')).toBe('true');
    expect(createReq.request.body).toEqual({
      name: 'Claude',
      scopes: ['tasks:read'],
      expiresInDays: null,
    });
    createReq.flush(createdResponse);
    expect(await createPromise).toEqual(createdResponse);
    expect(service.tokens().map((t) => t.id)).toEqual(['tok-2', 'tok-1']);

    const revokePromise = service.revokeToken('tok-2');
    const revokeReq = httpMock.expectOne(`${environment.apiBaseUrl}/me/tokens/tok-2`);
    expect(revokeReq.request.method).toBe('DELETE');
    expect(revokeReq.request.headers.get('X-Skip-Error')).toBe('true');
    revokeReq.flush({ ok: true });
    expect(await revokePromise).toEqual({ ok: true });
    expect(service.tokens().find((t) => t.id === 'tok-2')?.revokedAt).not.toBeNull();
  });

  it('clears cached tokens when the authenticated user changes', async () => {
    const loadPromise = service.loadTokens();
    httpMock.expectOne(`${environment.apiBaseUrl}/me/tokens`).flush([sampleToken]);
    await loadPromise;
    expect(service.tokens().length).toBe(1);

    userIdSignal.set('user-2');
    TestBed.flushEffects();
    expect(service.tokens().length).toBe(0);
  });

  it('ignores stale loadTokens responses after an account switch or mutation', async () => {
    const staleLoad = service.loadTokens();
    const staleReq = httpMock.expectOne(`${environment.apiBaseUrl}/me/tokens`);

    const createdResponse: CreateApiTokenResponse = {
      token: { ...sampleToken, id: 'tok-fresh', name: 'Fresh' },
      secret: 'yt_pat_fresh',
    };
    const createPromise = service.createToken({
      name: 'Fresh',
      scopes: ['tasks:read'],
      expiresInDays: 90,
    });
    httpMock.expectOne(`${environment.apiBaseUrl}/me/tokens`).flush(createdResponse);
    await createPromise;

    staleReq.flush([sampleToken]);
    await staleLoad;
    expect(service.tokens().map((t) => t.id)).toEqual(['tok-fresh']);

    const switchLoad = service.loadTokens();
    const switchReq = httpMock.expectOne(`${environment.apiBaseUrl}/me/tokens`);
    userIdSignal.set('user-2');
    TestBed.flushEffects();
    switchReq.flush([sampleToken]);
    expect(await switchLoad).toEqual([]);
    expect(service.tokens()).toEqual([]);
  });
});
