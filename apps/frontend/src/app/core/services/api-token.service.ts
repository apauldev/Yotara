import { Injectable, effect, inject, signal } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import type { ApiTokenSummary, CreateApiTokenDto, CreateApiTokenResponse } from '@yotara/shared';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthStateService } from './auth-state.service';

const SKIP_GLOBAL_ERROR_HEADERS = new HttpHeaders({ 'X-Skip-Error': 'true' });

/**
 * Derive the canonical `/mcp` endpoint URL from the configured API base URL.
 *
 * - Behind Docker nginx (`apiBaseUrl: '/api'`), `/mcp` sits at the site origin
 *   (never `/api/mcp`).
 * - In local dev/test (`apiBaseUrl: 'http://localhost:3000'`), `/mcp` sits on
 *   the API origin (`:3000`), not `window.location.origin` (`:4200`).
 */
export function resolveMcpEndpointUrl(apiBaseUrl: string, windowOrigin: string): string {
  const trimmedBase = apiBaseUrl.trim();
  const trimmedOrigin = windowOrigin.replace(/\/+$/, '');
  if (trimmedBase.startsWith('/')) {
    return `${trimmedOrigin}/mcp`;
  }
  try {
    return `${new URL(trimmedBase).origin}/mcp`;
  } catch {
    return `${trimmedBase.replace(/\/+$/, '')}/mcp`;
  }
}

/**
 * True when `url` uses plain `http://` on a non-loopback host, where Bearer
 * personal access tokens would travel unencrypted across the network.
 */
export function isInsecureRemoteMcpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    return host !== 'localhost' && host !== '127.0.0.1' && host !== '::1' && host !== '[::1]';
  } catch {
    return false;
  }
}

@Injectable({ providedIn: 'root' })
export class ApiTokenService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.apiBaseUrl;
  private readonly authState = inject(AuthStateService);
  private ownerId: string | null = null;

  readonly tokens = signal<ApiTokenSummary[]>([]);
  readonly loading = signal(false);

  constructor() {
    effect(() => {
      const userId = this.authState.currentUserId();
      if (userId !== this.ownerId) {
        this.ownerId = userId;
        this.tokens.set([]);
        this.loading.set(false);
      }
    });
  }

  async loadTokens(): Promise<ApiTokenSummary[]> {
    this.loading.set(true);
    try {
      const tokens = await firstValueFrom(
        this.http.get<ApiTokenSummary[]>(`${this.baseUrl}/me/tokens`, {
          withCredentials: true,
          headers: SKIP_GLOBAL_ERROR_HEADERS,
        }),
      );
      this.tokens.set(tokens);
      return tokens;
    } finally {
      this.loading.set(false);
    }
  }

  async createToken(body: CreateApiTokenDto): Promise<CreateApiTokenResponse> {
    const created = await firstValueFrom(
      this.http.post<CreateApiTokenResponse>(`${this.baseUrl}/me/tokens`, body, {
        withCredentials: true,
        headers: SKIP_GLOBAL_ERROR_HEADERS,
      }),
    );
    this.tokens.update((current) => [created.token, ...current]);
    return created;
  }

  async revokeToken(id: string): Promise<{ ok: true }> {
    const result = await firstValueFrom(
      this.http.delete<{ ok: true }>(`${this.baseUrl}/me/tokens/${encodeURIComponent(id)}`, {
        withCredentials: true,
        headers: SKIP_GLOBAL_ERROR_HEADERS,
      }),
    );
    const nowIso = new Date().toISOString();
    this.tokens.update((current) =>
      current.map((entry) =>
        entry.id === id && entry.revokedAt === null
          ? { ...entry, revokedAt: nowIso, updatedAt: nowIso }
          : entry,
      ),
    );
    return result;
  }
}
