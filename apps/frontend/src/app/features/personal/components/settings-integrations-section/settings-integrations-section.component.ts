import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  NgZone,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import {
  API_TOKEN_NAME_MAX_LENGTH,
  API_TOKEN_SCOPES,
  type ApiTokenExpiryDays,
  type ApiTokenScope,
  type ApiTokenSummary,
} from '@yotara/shared';
import { environment } from '../../../../../environments/environment';
import {
  ApiTokenService,
  isInsecureRemoteMcpUrl,
  resolveMcpEndpointUrl,
} from '../../../../core/services/api-token.service';
import { AuthStateService } from '../../../../core/services/auth-state.service';
import { LogService } from '../../../../core/services/log.service';

type ScopePreset = 'read_write' | 'read_only' | 'custom';
type WizardStep = 1 | 2 | 3;

const READ_ONLY_SCOPES: readonly ApiTokenScope[] = [
  'tasks:read',
  'projects:read',
  'labels:read',
  'calendar:read',
];

const SCOPE_LABELS: Record<ApiTokenScope, string> = {
  'tasks:read': 'Read tasks',
  'tasks:write': 'Create, update, trash & restore tasks',
  'projects:read': 'Read projects & sections',
  'projects:write': 'Create, update & reorder projects and sections',
  'labels:read': 'Read labels',
  'labels:write': 'Create & update labels',
  'calendar:read': 'Read calendar events (no feed URLs)',
};

// Must stay aligned with SESSION_FRESH_AGE_SECONDS in apps/api/src/lib/session-policy.ts.
const SESSION_FRESH_AGE_MS = 60 * 60 * 24 * 1000;
const STALE_SESSION_MESSAGE =
  'For your security, please sign in again before continuing. Your session must be less than 24 hours old. No token has been created yet.';

const EXPIRY_OPTIONS: ReadonlyArray<{ value: ApiTokenExpiryDays; label: string }> = [
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days (recommended)' },
  { value: 365, label: '1 year' },
  { value: null, label: 'Never expires' },
];

function extractHttpStatus(error: unknown): number | null {
  if (error instanceof HttpErrorResponse) {
    return error.status;
  }
  if (error && typeof error === 'object' && 'status' in error && typeof error.status === 'number') {
    return error.status;
  }
  return null;
}

function extractErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof HttpErrorResponse && typeof error.error?.message === 'string') {
    return error.error.message;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

function formatScopeBadge(scopes: readonly ApiTokenScope[]): string {
  if (scopes.length === API_TOKEN_SCOPES.length) {
    return 'Read & write';
  }
  const set = new Set(scopes);
  if (
    scopes.length === READ_ONLY_SCOPES.length &&
    READ_ONLY_SCOPES.every((scope) => set.has(scope))
  ) {
    return 'Read only';
  }
  return scopes.length === 1 ? '1 scope' : `${scopes.length} scopes`;
}

function isTokenExpired(token: ApiTokenSummary, nowMs: number): boolean {
  return token.expiresAt !== null && Date.parse(token.expiresAt) <= nowMs;
}

@Component({
  selector: 'app-settings-integrations-section',
  standalone: true,
  imports: [DatePipe],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="settings-section">
      <h2 class="section-title">
        Integrations &amp; AI (MCP)
        <span class="experimental-badge">Experimental</span>
      </h2>

      <div class="settings-item">
        <div class="settings-item-copy">
          <strong>Time zone for API tokens</strong>
          <span>
            @if (userTimezone()) {
              Default zone: {{ userTimezone() }}. Used when API tokens omit <code>?tz=</code>.
            } @else {
              Not set yet. Date-sensitive API token requests will require <code>?tz=</code> until a
              zone is chosen.
            }
          </span>
        </div>
        <button type="button" class="secondary-button" (click)="goToTimezoneSetting()">
          Change in Workflow
        </button>
      </div>

      <div class="settings-item">
        <div class="settings-item-copy">
          <div class="settings-item-heading">
            <strong>MCP Server</strong>
            <span
              class="status-pill"
              [class.status-pill-active]="configLoaded() && mcpAvailable() && mcpEnabled()"
            >
              @if (configLoadFailed()) {
                Unavailable
              } @else if (!configLoaded()) {
                Checking…
              } @else if (!mcpAvailable()) {
                Disabled by admin
              } @else if (mcpEnabled()) {
                Enabled
              } @else {
                Off
              }
            </span>
          </div>
          <span>
            Let MCP-compatible AI assistants work with your tasks using a scoped personal access
            token. Tokens cannot delete data permanently or access account settings.
          </span>
        </div>

        @if (configLoaded() && mcpAvailable()) {
          @if (!mcpEnabled() && !wizardOpen()) {
            <button
              type="button"
              class="primary-button"
              data-focus-target="trigger-enable"
              (click)="startEnableWizard()"
            >
              Enable MCP
            </button>
          } @else if (mcpEnabled() && !wizardOpen()) {
            <div class="inline-actions">
              <button
                type="button"
                class="secondary-button"
                data-focus-target="trigger-add"
                (click)="startAddTokenWizard()"
              >
                Add token
              </button>
              <button
                type="button"
                class="secondary-button secondary-danger"
                (click)="toggleDisableConfirm()"
              >
                Disable MCP
              </button>
            </div>
          }
        }
      </div>

      @if (configLoadFailed()) {
        <p class="notice-banner" role="alert">
          Could not verify whether MCP is enabled on this server. Refresh the page to try again.
          Existing REST API tokens are shown below.
        </p>
      } @else if (configLoaded() && !mcpAvailable()) {
        <p class="notice-banner" role="status">
          MCP access is currently disabled by your instance administrator. Existing REST API tokens
          are shown below.
        </p>
      } @else if (configLoaded() && mcpAvailable()) {
        <div class="notice-banner compatibility-banner" role="note">
          <span>
            Works with MCP clients that accept custom <code>Authorization</code> headers — Codex CLI
            / ChatGPT desktop, Antigravity, MCP Inspector, and scripts. ChatGPT web/mobile and
            Gemini app connectors aren&rsquo;t supported yet (OAuth planned).
          </span>
          <button type="button" class="text-button" (click)="openSetupGuide()">Setup guide</button>
        </div>
      }

      @if (disableConfirmOpen() && mcpEnabled()) {
        <div class="wizard-card" role="region" aria-label="Disable MCP confirmation">
          <p class="wizard-copy" tabindex="-1" data-focus-target="disable-confirm">
            Disabling MCP immediately blocks <code>/mcp</code> access for your account. Your REST
            API tokens stay active unless you revoke them too.
          </p>
          <div class="inline-actions">
            <button
              type="button"
              class="secondary-button"
              [disabled]="isSavingMcp()"
              (click)="disableMcp(false)"
            >
              Disable MCP only
            </button>
            @if (activeTokens().length > 0) {
              <button
                type="button"
                class="danger-button"
                [disabled]="isSavingMcp()"
                (click)="disableMcp(true)"
              >
                Disable &amp; revoke {{ activeTokens().length }} active
                {{ activeTokens().length === 1 ? 'token' : 'tokens' }}
              </button>
            }
            <button
              type="button"
              class="text-button"
              [disabled]="isSavingMcp()"
              (click)="disableConfirmOpen.set(false)"
            >
              Cancel
            </button>
          </div>
        </div>
      }

      @if (wizardOpen()) {
        <div class="wizard-card" role="region" aria-label="Integration setup wizard">
          <div class="wizard-header">
            <div class="wizard-steps" aria-label="Setup steps">
              @if (wizardIncludesEnableStep()) {
                <span
                  class="step-chip"
                  [class.step-chip-active]="wizardStep() === 1"
                  [attr.aria-current]="wizardStep() === 1 ? 'step' : null"
                  >1. Enable</span
                >
                <span
                  class="step-chip"
                  [class.step-chip-active]="wizardStep() === 2"
                  [attr.aria-current]="wizardStep() === 2 ? 'step' : null"
                  >2. Create token</span
                >
                <span
                  class="step-chip"
                  [class.step-chip-active]="wizardStep() === 3"
                  [attr.aria-current]="wizardStep() === 3 ? 'step' : null"
                  >3. Connect</span
                >
              } @else if (wizardForMcp()) {
                <span
                  class="step-chip"
                  [class.step-chip-active]="wizardStep() === 2"
                  [attr.aria-current]="wizardStep() === 2 ? 'step' : null"
                  >1. Create token</span
                >
                <span
                  class="step-chip"
                  [class.step-chip-active]="wizardStep() === 3"
                  [attr.aria-current]="wizardStep() === 3 ? 'step' : null"
                  >2. Connect</span
                >
              } @else {
                <span
                  class="step-chip"
                  [class.step-chip-active]="wizardStep() === 2"
                  [attr.aria-current]="wizardStep() === 2 ? 'step' : null"
                  >1. Create token</span
                >
                <span
                  class="step-chip"
                  [class.step-chip-active]="wizardStep() === 3"
                  [attr.aria-current]="wizardStep() === 3 ? 'step' : null"
                  >2. Copy token</span
                >
              }
            </div>
            <button
              type="button"
              class="text-button"
              [disabled]="isSavingMcp() || isCreatingToken() || isRevokingNewToken()"
              (click)="requestCloseWizard()"
            >
              Close
            </button>
          </div>

          @if (wizardStep() === 1) {
            <div class="wizard-body">
              <h3 class="wizard-title" tabindex="-1" data-focus-target="wizard-step-1">
                Enable MCP access for your account
              </h3>
              <p class="wizard-copy">Connected AI clients using your personal access token can:</p>
              <ul class="capability-list">
                <li>
                  Read and manage only the scopes you grant (tasks, projects, sections, labels)
                </li>
                <li>View calendar events as read-only (feed URLs and hosts stay hidden)</li>
                <li>Never permanently delete data, export bulk CSVs, or change account settings</li>
                <li>Be disconnected anytime by disabling MCP or revoking the token</li>
              </ul>
              @if (freshSessionRequired() || sessionStale()) {
                <div class="reauth-banner" role="alert">
                  <p>{{ wizardError() || staleSessionMessage }}</p>
                  <button type="button" class="primary-button" (click)="signInAgain()">
                    Sign in again
                  </button>
                </div>
              } @else if (wizardError()) {
                <p class="inline-error" role="alert">{{ wizardError() }}</p>
              }
              <div class="inline-actions">
                <button
                  type="button"
                  class="primary-button"
                  [disabled]="isSavingMcp() || freshSessionRequired() || sessionStale()"
                  (click)="confirmEnableMcp()"
                >
                  {{ isSavingMcp() ? 'Enabling…' : 'Enable MCP & continue' }}
                </button>
                <button
                  type="button"
                  class="text-button"
                  [disabled]="isSavingMcp()"
                  (click)="requestCloseWizard()"
                >
                  Cancel
                </button>
              </div>
            </div>
          }

          @if (wizardStep() === 2) {
            <form class="wizard-body" (submit)="submitCreateToken($event)">
              <h3 class="wizard-title" tabindex="-1" data-focus-target="wizard-step-2">
                Create a personal access token
              </h3>

              @if (freshSessionRequired() || sessionStale()) {
                <div class="reauth-banner" role="alert">
                  <p>{{ wizardError() || staleSessionMessage }}</p>
                  <button type="button" class="primary-button" (click)="signInAgain()">
                    Sign in again
                  </button>
                </div>
              }

              <label class="field-group">
                <span class="field-label">Token name</span>
                <input
                  type="text"
                  class="field-input"
                  [value]="tokenName()"
                  [maxLength]="maxTokenNameLength"
                  [disabled]="isCreatingToken() || freshSessionRequired() || sessionStale()"
                  placeholder="e.g. Claude Desktop, Local CLI"
                  (input)="tokenName.set($any($event.target).value)"
                  aria-label="Token name"
                />
              </label>

              <fieldset
                class="field-group scope-fieldset"
                [disabled]="isCreatingToken() || freshSessionRequired() || sessionStale()"
              >
                <legend class="field-label">Permissions</legend>
                <div class="preset-row">
                  <button
                    type="button"
                    class="preset-chip"
                    [class.preset-chip-active]="scopePreset() === 'read_write'"
                    [attr.aria-pressed]="scopePreset() === 'read_write'"
                    (click)="selectPreset('read_write')"
                  >
                    Read &amp; write
                  </button>
                  <button
                    type="button"
                    class="preset-chip"
                    [class.preset-chip-active]="scopePreset() === 'read_only'"
                    [attr.aria-pressed]="scopePreset() === 'read_only'"
                    (click)="selectPreset('read_only')"
                  >
                    Read only
                  </button>
                  <button
                    type="button"
                    class="preset-chip"
                    [class.preset-chip-active]="scopePreset() === 'custom'"
                    [attr.aria-pressed]="scopePreset() === 'custom'"
                    (click)="selectPreset('custom')"
                  >
                    Custom
                  </button>
                </div>

                @if (scopePreset() === 'custom') {
                  <div class="scope-grid">
                    @for (scope of allScopes; track scope) {
                      <label class="scope-checkbox">
                        <input
                          type="checkbox"
                          [checked]="selectedScopes().has(scope)"
                          (change)="toggleScope(scope, $any($event.target).checked)"
                        />
                        <span>
                          <strong>{{ scope }}</strong>
                          <small>{{ scopeLabel(scope) }}</small>
                        </span>
                      </label>
                    }
                  </div>
                }
              </fieldset>

              <label class="field-group">
                <span class="field-label">Expiration</span>
                <select
                  class="settings-select field-select"
                  [value]="expirySelectValue()"
                  [disabled]="isCreatingToken() || freshSessionRequired() || sessionStale()"
                  (change)="onExpiryChange($any($event.target).value)"
                  aria-label="Token expiration"
                >
                  @for (opt of expiryOptions; track opt.label) {
                    <option
                      [value]="opt.value === null ? 'never' : opt.value.toString()"
                      [selected]="expiresInDays() === opt.value"
                    >
                      {{ opt.label }}
                    </option>
                  }
                </select>
              </label>

              @if (!freshSessionRequired() && !sessionStale() && wizardError()) {
                <p class="inline-error" role="alert">{{ wizardError() }}</p>
              }

              <div class="inline-actions">
                <button
                  type="submit"
                  class="primary-button"
                  [disabled]="isCreatingToken() || freshSessionRequired() || sessionStale()"
                >
                  {{ isCreatingToken() ? 'Creating…' : 'Create token' }}
                </button>
                <button
                  type="button"
                  class="text-button"
                  [disabled]="isCreatingToken()"
                  (click)="requestCloseWizard()"
                >
                  Cancel
                </button>
              </div>
            </form>
          }

          @if (wizardStep() === 3) {
            <div class="wizard-body">
              <h3 class="wizard-title" tabindex="-1" data-focus-target="wizard-step-3">
                {{ wizardForMcp() ? 'Connect your AI client' : 'Save your new token' }}
              </h3>

              @if (revealedSecret()) {
                <div class="secret-card" role="group" aria-label="New API token secret">
                  <p class="secret-warning">
                    Copy this token now — it will not be shown again. Never paste it into a chat
                    prompt.
                  </p>
                  <div class="secret-row">
                    <code class="secret-value">{{ revealedSecret() }}</code>
                    <button
                      type="button"
                      class="secondary-button"
                      (click)="copyText(revealedSecret(), 'token')"
                    >
                      {{ copiedKind() === 'token' ? 'Copied' : 'Copy token' }}
                    </button>
                  </div>
                </div>
              }

              @if (wizardForMcp()) {
                @if (isInsecureRemoteUrl()) {
                  <p class="warning-banner" role="alert">
                    This MCP URL uses plain HTTP on a non-localhost host. Put Yotara behind HTTPS
                    before sending Bearer tokens over a network.
                  </p>
                }

                <div class="snippet-block">
                  <div class="snippet-header">
                    <span
                      >MCP endpoint: <code>{{ mcpUrl }}</code></span
                    >
                    <button
                      type="button"
                      class="secondary-button"
                      (click)="copyText(mcpConfigSnippet(), 'config')"
                    >
                      {{ copiedKind() === 'config' ? 'Copied' : 'Copy config' }}
                    </button>
                  </div>
                  <pre class="snippet-pre" tabindex="0"><code>{{ mcpConfigSnippet() }}</code></pre>
                  <p class="snippet-note">
                    Paste into a header-capable desktop/local MCP client (see the Setup guide for
                    Codex and Antigravity examples). Never paste tokens into chat prompts.
                  </p>
                </div>
              }

              @if (copyError()) {
                <p class="inline-error" role="alert">{{ copyError() }}</p>
              }

              @if (freshSessionRequired()) {
                <div class="reauth-banner" role="alert">
                  <p>
                    {{
                      wizardError() ||
                        'For your security, please sign in again to revoke this token.'
                    }}
                  </p>
                  <button type="button" class="primary-button" (click)="signInAgain()">
                    Sign in again
                  </button>
                </div>
              } @else if (wizardError()) {
                <p class="inline-error" role="alert">{{ wizardError() }}</p>
              }

              @if (confirmDiscardSecret()) {
                <div
                  class="warning-banner"
                  role="alert"
                  tabindex="-1"
                  data-focus-target="discard-secret"
                >
                  <p class="discard-warning-copy">
                    You have not copied this token yet. Once closed, it cannot be shown again.
                  </p>
                  <div class="inline-actions">
                    <button
                      type="button"
                      class="secondary-button"
                      [disabled]="isRevokingNewToken()"
                      (click)="confirmDiscardSecret.set(false)"
                    >
                      Keep open
                    </button>
                    @if (createdTokenId()) {
                      <button
                        type="button"
                        class="danger-button"
                        [disabled]="isRevokingNewToken()"
                        (click)="revokeAndCloseWizard()"
                      >
                        {{ isRevokingNewToken() ? 'Revoking…' : 'Revoke & close' }}
                      </button>
                    }
                    <button
                      type="button"
                      class="text-button"
                      [disabled]="isRevokingNewToken()"
                      (click)="closeWizard()"
                    >
                      Discard &amp; close
                    </button>
                  </div>
                </div>
              } @else {
                <div class="inline-actions">
                  <button type="button" class="primary-button" (click)="requestCloseWizard()">
                    Done
                  </button>
                </div>
              }
            </div>
          }
        </div>
      }

      @if (configLoaded() && mcpEnabled() && mcpAvailable() && !wizardOpen()) {
        @if (isInsecureRemoteUrl()) {
          <p class="warning-banner" role="alert">
            This MCP URL uses plain HTTP on a non-localhost host. Put Yotara behind HTTPS before
            sending Bearer tokens over a network.
          </p>
        }

        <div class="snippet-block">
          <div class="snippet-header">
            <span
              >MCP endpoint: <code>{{ mcpUrl }}</code></span
            >
            <button
              type="button"
              class="secondary-button"
              (click)="copyText(mcpConfigSnippet(), 'config')"
            >
              {{ copiedKind() === 'config' ? 'Copied' : 'Copy config' }}
            </button>
          </div>
          <pre class="snippet-pre" tabindex="0"><code>{{ mcpConfigSnippet() }}</code></pre>
          <p class="snippet-note">
            Replace <code>&lt;YOUR_TOKEN&gt;</code> with a token created below and paste into a
            header-capable desktop/local MCP client (see the Setup guide). Never paste tokens into
            chat prompts.
          </p>
          @if (copyError()) {
            <p class="inline-error" role="alert">{{ copyError() }}</p>
          }
        </div>
      }

      <div class="tokens-header">
        <div>
          <h3 class="subsection-title">API tokens</h3>
          <p class="subsection-copy">Scoped Bearer tokens for MCP clients and REST scripts.</p>
        </div>
        @if (!wizardOpen()) {
          <button
            type="button"
            class="secondary-button"
            data-focus-target="trigger-rest"
            (click)="startRestTokenWizard()"
          >
            New API token
          </button>
        }
      </div>

      @if (tokenActionError()) {
        @if (freshSessionRequired() && !wizardOpen()) {
          <div class="reauth-banner" role="alert">
            <p>{{ tokenActionError() }}</p>
            <button type="button" class="primary-button" (click)="signInAgain()">
              Sign in again
            </button>
          </div>
        } @else {
          <p class="inline-error" role="alert">{{ tokenActionError() }}</p>
        }
      }

      @if (loadError()) {
        <div class="reauth-banner" role="alert">
          <p>{{ loadError() }}</p>
          <button type="button" class="secondary-button" (click)="loadTokens()">Retry</button>
        </div>
      }

      @if (apiTokenService.loading() && apiTokenService.tokens().length === 0) {
        <p class="subsection-copy">Loading tokens…</p>
      } @else if (!loadError() && apiTokenService.tokens().length === 0) {
        <p class="subsection-copy">No API tokens yet.</p>
      } @else if (apiTokenService.tokens().length > 0) {
        <div class="token-list">
          @for (token of apiTokenService.tokens(); track token.id) {
            <article class="token-row">
              <div class="token-main">
                <div class="token-title-row">
                  <strong>{{ token.name }}</strong>
                  <code class="token-prefix">{{ token.tokenPrefix }}…</code>
                  <span class="scope-badge">{{ formatScopeBadge(token.scopes) }}</span>
                  <span
                    class="status-pill"
                    [class.status-pill-active]="tokenStatus(token) === 'Active'"
                    [class.status-pill-muted]="tokenStatus(token) !== 'Active'"
                  >
                    {{ tokenStatus(token) }}
                  </span>
                </div>
                <span class="token-meta">
                  Created {{ token.createdAt | date: 'mediumDate' }} ·
                  @if (token.expiresAt) {
                    Expires {{ token.expiresAt | date: 'mediumDate' }}
                  } @else {
                    Never expires
                  }
                  ·
                  @if (token.lastUsedAt) {
                    Last used {{ token.lastUsedAt | date: 'short' }}
                  } @else {
                    Never used
                  }
                </span>
              </div>

              @if (tokenStatus(token) === 'Active') {
                <div class="token-actions">
                  @if (confirmRevokeId() === token.id) {
                    <button
                      type="button"
                      class="danger-button"
                      [attr.aria-label]="'Confirm revoke token ' + token.name"
                      [disabled]="revokingId() === token.id"
                      (click)="revokeToken(token.id)"
                    >
                      {{ revokingId() === token.id ? 'Revoking…' : 'Confirm revoke' }}
                    </button>
                    <button
                      type="button"
                      class="text-button"
                      [attr.aria-label]="'Cancel revoking token ' + token.name"
                      [disabled]="revokingId() === token.id"
                      (click)="confirmRevokeId.set(null)"
                    >
                      Cancel
                    </button>
                  } @else {
                    <button
                      type="button"
                      class="secondary-button secondary-danger"
                      [attr.aria-label]="'Revoke token ' + token.name"
                      (click)="confirmRevokeId.set(token.id)"
                    >
                      Revoke
                    </button>
                  }
                </div>
              }
            </article>
          }
        </div>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        scroll-margin-top: 1rem;
      }

      .settings-section {
        display: flex;
        flex-direction: column;
        gap: 1rem;
      }

      .section-title {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        flex-wrap: wrap;
        margin: 0;
        padding: 0 0.5rem 0.65rem;
        border-bottom: 1px solid var(--outline-variant);
        color: var(--on-surface);
        font-size: 1rem;
        font-weight: 800;
        line-height: 1.3;
        letter-spacing: -0.01em;
      }

      .experimental-badge {
        display: inline-flex;
        align-items: center;
        padding: 0.12rem 0.5rem;
        border-radius: 999px;
        background: var(--warning-soft);
        color: var(--status-pending);
        font-size: 0.72rem;
        font-weight: 700;
        letter-spacing: 0.02em;
      }

      .settings-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1.5rem;
        padding: 0.75rem 0.5rem;
        border-radius: 1rem;
      }

      .settings-item-copy {
        display: flex;
        flex-direction: column;
        gap: 0.25rem;
      }

      .settings-item-heading {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        flex-wrap: wrap;
      }

      .settings-item-copy strong {
        font-size: 1.05rem;
        letter-spacing: -0.01em;
        color: var(--on-surface);
      }

      .settings-item-copy span {
        color: var(--on-surface-muted);
        font-size: 0.9rem;
        line-height: 1.45;
      }

      .status-pill {
        display: inline-flex;
        align-items: center;
        padding: 0.14rem 0.55rem;
        border-radius: 999px;
        background: var(--surface-container-high);
        color: var(--on-surface-muted);
        font-size: 0.72rem;
        font-weight: 700;
        letter-spacing: 0.02em;
      }

      .status-pill-active {
        background: var(--primary-soft);
        color: var(--primary-solid);
      }

      .status-pill-muted {
        background: var(--surface-container-high);
        color: var(--on-surface-subtle);
      }

      .scope-badge {
        display: inline-flex;
        align-items: center;
        padding: 0.14rem 0.5rem;
        border-radius: 999px;
        background: var(--surface-container-low);
        border: 1px solid var(--outline-variant);
        color: var(--on-surface-muted);
        font-size: 0.72rem;
        font-weight: 600;
      }

      .inline-actions {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        flex-wrap: wrap;
      }

      .primary-button,
      .secondary-button,
      .danger-button,
      .text-button {
        flex: 0 0 auto;
        min-height: 2.35rem;
        padding: 0 1rem;
        border-radius: 0.7rem;
        font: inherit;
        font-size: 0.88rem;
        font-weight: 700;
        cursor: pointer;
        transition: opacity 0.15s ease;
      }

      .primary-button {
        border: 0;
        background: var(--primary-gradient);
        color: hsl(var(--primary-foreground));
      }

      .secondary-button {
        border: 1px solid var(--outline-variant);
        background: var(--surface-card);
        color: var(--on-surface);
      }

      .secondary-danger {
        color: var(--error-solid);
      }

      .danger-button {
        border: 0;
        background: var(--error-solid);
        color: hsl(var(--destructive-foreground));
      }

      .text-button {
        border: 0;
        background: transparent;
        color: var(--on-surface-muted);
        padding: 0 0.5rem;
      }

      .primary-button:disabled,
      .secondary-button:disabled,
      .danger-button:disabled,
      .text-button:disabled {
        opacity: 0.6;
        cursor: wait;
      }

      .primary-button:focus-visible,
      .secondary-button:focus-visible,
      .danger-button:focus-visible,
      .text-button:focus-visible,
      .preset-chip:focus-visible {
        outline: 2px solid var(--primary-solid);
        outline-offset: 2px;
      }

      .wizard-card {
        display: flex;
        flex-direction: column;
        gap: 1rem;
        padding: 1.1rem;
        border-radius: 1rem;
        border: 1px solid var(--outline-variant);
        background: var(--surface-container-low);
      }

      .wizard-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
      }

      .wizard-steps {
        display: flex;
        align-items: center;
        gap: 0.4rem;
        flex-wrap: wrap;
      }

      .step-chip {
        padding: 0.2rem 0.6rem;
        border-radius: 999px;
        font-size: 0.75rem;
        font-weight: 700;
        color: var(--on-surface-muted);
        background: var(--surface-container-high);
      }

      .step-chip-active {
        background: var(--primary-soft);
        color: var(--primary-solid);
      }

      .wizard-body {
        display: flex;
        flex-direction: column;
        gap: 0.9rem;
      }

      .wizard-title {
        margin: 0;
        font-size: 1rem;
        font-weight: 800;
        color: var(--on-surface);
      }

      .wizard-copy {
        margin: 0;
        font-size: 0.9rem;
        color: var(--on-surface-muted);
        line-height: 1.45;
      }

      .capability-list {
        margin: 0;
        padding-left: 1.25rem;
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
        font-size: 0.88rem;
        color: var(--on-surface);
      }

      .field-group {
        display: flex;
        flex-direction: column;
        gap: 0.4rem;
      }

      .scope-fieldset {
        margin: 0;
        padding: 0;
        border: 0;
      }

      .field-label {
        font-size: 0.85rem;
        font-weight: 700;
        color: var(--on-surface);
      }

      .field-input,
      .field-select {
        width: 100%;
        max-width: 24rem;
        min-height: 2.4rem;
        padding: 0.45rem 0.75rem;
        border-radius: 0.65rem;
        border: 1px solid var(--outline-variant);
        background: var(--surface-card);
        color: var(--on-surface);
        font: inherit;
        font-size: 0.9rem;
      }

      .preset-row {
        display: flex;
        gap: 0.45rem;
        flex-wrap: wrap;
      }

      .preset-chip {
        min-height: 2.1rem;
        padding: 0 0.8rem;
        border-radius: 999px;
        border: 1px solid var(--outline-variant);
        background: var(--surface-card);
        color: var(--on-surface);
        font: inherit;
        font-size: 0.82rem;
        font-weight: 700;
        cursor: pointer;
      }

      .preset-chip-active {
        border-color: var(--primary-soft-strong);
        background: var(--primary-soft);
        color: var(--primary-solid);
      }

      .scope-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr));
        gap: 0.45rem;
        margin-top: 0.35rem;
      }

      .scope-checkbox {
        display: flex;
        align-items: flex-start;
        gap: 0.5rem;
        padding: 0.5rem;
        border-radius: 0.6rem;
        background: var(--surface-card);
        border: 1px solid var(--outline-variant);
        cursor: pointer;
      }

      .scope-checkbox span {
        display: flex;
        flex-direction: column;
        gap: 0.1rem;
        font-size: 0.84rem;
        color: var(--on-surface);
      }

      .scope-checkbox small {
        font-size: 0.76rem;
        color: var(--on-surface-muted);
      }

      .secret-card {
        display: flex;
        flex-direction: column;
        gap: 0.6rem;
        padding: 0.85rem;
        border-radius: 0.75rem;
        border: 1px solid var(--primary-soft-strong);
        background: var(--primary-soft);
      }

      .secret-warning {
        margin: 0;
        font-size: 0.84rem;
        font-weight: 700;
        color: var(--on-surface);
      }

      .secret-row {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        flex-wrap: wrap;
      }

      .secret-value {
        flex: 1 1 14rem;
        padding: 0.45rem 0.65rem;
        border-radius: 0.5rem;
        background: var(--surface-card);
        color: var(--on-surface);
        font-size: 0.8rem;
        word-break: break-all;
      }

      .snippet-block {
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
        padding: 0.85rem;
        border-radius: 0.75rem;
        border: 1px solid var(--outline-variant);
        background: var(--surface-container-low);
      }

      .snippet-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
        flex-wrap: wrap;
        font-size: 0.84rem;
        color: var(--on-surface);
      }

      .snippet-pre {
        margin: 0;
        padding: 0.75rem;
        border-radius: 0.6rem;
        background: var(--surface-card);
        color: var(--on-surface);
        font-size: 0.78rem;
        overflow-x: auto;
      }

      .snippet-note {
        margin: 0;
        font-size: 0.78rem;
        color: var(--on-surface-subtle);
      }

      .notice-banner,
      .warning-banner,
      .reauth-banner {
        margin: 0;
        padding: 0.75rem 0.9rem;
        border-radius: 0.75rem;
        font-size: 0.86rem;
        line-height: 1.45;
      }

      .notice-banner {
        background: var(--surface-container-low);
        color: var(--on-surface-muted);
      }

      .compatibility-banner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
        flex-wrap: wrap;
      }

      .warning-banner {
        background: var(--warning-soft);
        color: var(--status-pending);
        font-weight: 600;
      }

      .discard-warning-copy {
        margin: 0 0 0.65rem;
      }

      .reauth-banner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
        flex-wrap: wrap;
        background: var(--error-soft);
        color: var(--error-solid);
        font-weight: 600;
      }

      .reauth-banner p {
        margin: 0;
        flex: 1 1 14rem;
      }

      .inline-error {
        margin: 0;
        color: var(--status-overdue);
        font-size: 0.86rem;
        font-weight: 600;
      }

      .tokens-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        padding: 0.35rem 0.5rem 0;
        flex-wrap: wrap;
      }

      .subsection-title {
        margin: 0;
        font-size: 0.95rem;
        font-weight: 800;
        color: var(--on-surface);
      }

      .subsection-copy {
        margin: 0.15rem 0 0;
        padding: 0 0.5rem;
        font-size: 0.85rem;
        color: var(--on-surface-muted);
      }

      .tokens-header .subsection-copy {
        padding: 0;
      }

      .token-list {
        display: flex;
        flex-direction: column;
        gap: 0.6rem;
      }

      .token-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        padding: 0.8rem 0.9rem;
        border-radius: 0.85rem;
        border: 1px solid var(--outline-variant);
        background: var(--surface-card);
        flex-wrap: wrap;
      }

      .token-main {
        display: flex;
        flex-direction: column;
        gap: 0.25rem;
        min-width: 0;
      }

      .token-title-row {
        display: flex;
        align-items: center;
        gap: 0.45rem;
        flex-wrap: wrap;
      }

      .token-title-row strong {
        color: var(--on-surface);
        font-size: 0.95rem;
      }

      .token-prefix {
        font-size: 0.78rem;
        color: var(--on-surface-subtle);
      }

      .token-meta {
        font-size: 0.8rem;
        color: var(--on-surface-muted);
      }

      .token-actions {
        display: flex;
        align-items: center;
        gap: 0.4rem;
      }

      @media (max-width: 640px) {
        .settings-item {
          flex-direction: column;
          align-items: stretch;
          gap: 0.85rem;
        }
      }
    `,
  ],
})
export class SettingsIntegrationsSectionComponent {
  protected readonly apiTokenService = inject(ApiTokenService);
  private readonly authState = inject(AuthStateService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly logService = inject(LogService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly hostRef = inject(ElementRef<HTMLElement>);
  private readonly ngZone = inject(NgZone);

  protected readonly allScopes = API_TOKEN_SCOPES;
  protected readonly expiryOptions = EXPIRY_OPTIONS;
  protected readonly maxTokenNameLength = API_TOKEN_NAME_MAX_LENGTH;
  protected readonly formatScopeBadge = formatScopeBadge;
  protected readonly staleSessionMessage = STALE_SESSION_MESSAGE;

  protected readonly configLoaded = computed(() => this.authState.configLoaded?.() ?? true);
  protected readonly configLoadFailed = computed(
    () => this.authState.configLoadFailed?.() ?? false,
  );
  protected readonly mcpAvailable = computed(() => this.authState.mcpAvailable?.() ?? false);
  protected readonly mcpEnabled = computed(() => this.authState.user()?.mcpEnabled === true);
  protected readonly userTimezone = computed(() => this.authState.user()?.timezone ?? null);

  protected readonly mcpUrl = resolveMcpEndpointUrl(
    environment.apiBaseUrl,
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000',
  );
  protected readonly isInsecureRemoteUrl = computed(() => isInsecureRemoteMcpUrl(this.mcpUrl));

  protected readonly activeTokens = computed(() =>
    this.apiTokenService.tokens().filter((token) => this.tokenStatus(token) === 'Active'),
  );

  protected readonly wizardOpen = signal(false);
  protected readonly wizardStep = signal<WizardStep>(1);
  protected readonly wizardIncludesEnableStep = signal(false);
  protected readonly wizardForMcp = signal(true);
  protected readonly disableConfirmOpen = signal(false);

  protected readonly tokenName = signal('');
  protected readonly scopePreset = signal<ScopePreset>('read_write');
  protected readonly selectedScopes = signal<ReadonlySet<ApiTokenScope>>(new Set(API_TOKEN_SCOPES));
  protected readonly expiresInDays = signal<ApiTokenExpiryDays>(90);
  protected readonly expirySelectValue = computed(() => {
    const value = this.expiresInDays();
    return value === null ? 'never' : String(value);
  });

  protected readonly revealedSecret = signal('');
  protected readonly mcpConfigSnippet = computed(() => {
    const tokenPlaceholder = this.revealedSecret() || '<YOUR_TOKEN>';
    return JSON.stringify(
      {
        mcpServers: {
          yotara: {
            url: this.mcpUrl,
            headers: {
              Authorization: `Bearer ${tokenPlaceholder}`,
            },
          },
        },
      },
      null,
      2,
    );
  });

  protected readonly isSavingMcp = signal(false);
  protected readonly isCreatingToken = signal(false);
  protected readonly revokingId = signal<string | null>(null);
  protected readonly confirmRevokeId = signal<string | null>(null);

  protected readonly loadError = signal('');
  protected readonly wizardError = signal('');
  protected readonly tokenActionError = signal('');
  protected readonly copyError = signal('');
  protected readonly freshSessionRequired = signal(false);
  protected readonly hasCopiedToken = signal(false);
  protected readonly confirmDiscardSecret = signal(false);
  protected readonly createdTokenId = signal<string | null>(null);
  protected readonly isRevokingNewToken = signal(false);
  protected readonly copiedKind = signal<'token' | 'config' | null>(null);

  private readonly nowMs = signal(Date.now());
  protected readonly sessionStale = computed(() => {
    const rawCreatedAt = this.authState.session?.()?.createdAt;
    if (!rawCreatedAt) {
      return false;
    }
    const createdMs =
      rawCreatedAt instanceof Date
        ? rawCreatedAt.getTime()
        : typeof rawCreatedAt === 'number'
          ? rawCreatedAt < 1e12
            ? rawCreatedAt * 1000
            : rawCreatedAt
          : Date.parse(String(rawCreatedAt));
    if (!Number.isFinite(createdMs)) {
      return false;
    }
    return this.nowMs() - createdMs > SESSION_FRESH_AGE_MS;
  });
  private pendingMcpSetup: '1' | 'rest' | null = null;
  private wizardGeneration = 0;
  private lastWizardTrigger: 'trigger-enable' | 'trigger-add' | 'trigger-rest' | null = null;
  private destroyed = false;
  private copyResetTimer: ReturnType<typeof setTimeout> | null = null;
  private expiryTickTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    const initialMcpSetup = this.route?.snapshot.queryParamMap?.get('mcpSetup');
    if (initialMcpSetup === '1' || initialMcpSetup === 'rest') {
      this.pendingMcpSetup = initialMcpSetup;
    }

    effect(() => {
      if (!this.pendingMcpSetup || !this.configLoaded() || !this.authState.user()) {
        return;
      }
      const mode = this.pendingMcpSetup;
      this.pendingMcpSetup = null;
      untracked(() => {
        if (this.route) {
          void this.router.navigate([], {
            relativeTo: this.route,
            queryParams: { mcpSetup: null },
            queryParamsHandling: 'merge',
            fragment: 'integrations',
            replaceUrl: true,
          });
        }
        if (mode === 'rest') {
          this.startRestTokenWizard();
        } else if (this.mcpAvailable()) {
          if (this.mcpEnabled()) {
            this.startAddTokenWizard();
          } else {
            this.startEnableWizard();
          }
        }
      });
    });

    this.ngZone.runOutsideAngular(() => {
      this.expiryTickTimer = setInterval(() => {
        this.ngZone.run(() => {
          this.nowMs.set(Date.now());
        });
      }, 60_000);
    });

    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      this.wizardGeneration += 1;
      if (this.copyResetTimer !== null) {
        clearTimeout(this.copyResetTimer);
      }
      if (this.expiryTickTimer !== null) {
        clearInterval(this.expiryTickTimer);
      }
      this.revealedSecret.set('');
    });

    void this.loadTokens();
  }

  protected async loadTokens(): Promise<void> {
    this.loadError.set('');
    try {
      await this.apiTokenService.loadTokens();
    } catch (error) {
      if (this.destroyed) {
        return;
      }
      this.logService.error('Failed to load API tokens', error, 'SettingsIntegrationsSection');
      this.loadError.set('Could not load API tokens right now. Please try again.');
    }
  }

  protected scopeLabel(scope: ApiTokenScope): string {
    return SCOPE_LABELS[scope];
  }

  protected tokenStatus(token: ApiTokenSummary): 'Active' | 'Expired' | 'Revoked' {
    if (token.revokedAt !== null) {
      return 'Revoked';
    }
    if (isTokenExpired(token, this.nowMs())) {
      return 'Expired';
    }
    return 'Active';
  }

  protected toggleDisableConfirm(): void {
    const next = !this.disableConfirmOpen();
    this.disableConfirmOpen.set(next);
    if (next) {
      this.focusTarget('disable-confirm');
    }
  }

  protected goToTimezoneSetting(): void {
    void this.router.navigate(['/settings'], { fragment: 'workflow' });
  }

  protected openSetupGuide(): void {
    void this.router.navigate(['/help', 'integrations-and-mcp']);
  }

  protected startEnableWizard(): void {
    this.wizardGeneration += 1;
    this.lastWizardTrigger = 'trigger-enable';
    this.resetWizardForm();
    this.applyInitialFreshnessPrompt();
    this.wizardIncludesEnableStep.set(true);
    this.wizardForMcp.set(true);
    this.wizardStep.set(1);
    this.wizardOpen.set(true);
    this.focusTarget('wizard-step-1');
  }

  protected startAddTokenWizard(): void {
    this.wizardGeneration += 1;
    this.lastWizardTrigger = 'trigger-add';
    this.resetWizardForm();
    this.applyInitialFreshnessPrompt();
    this.wizardIncludesEnableStep.set(false);
    this.wizardForMcp.set(true);
    this.wizardStep.set(2);
    this.wizardOpen.set(true);
    this.focusTarget('wizard-step-2');
  }

  protected startRestTokenWizard(): void {
    this.wizardGeneration += 1;
    this.lastWizardTrigger = 'trigger-rest';
    this.resetWizardForm();
    this.applyInitialFreshnessPrompt();
    this.wizardIncludesEnableStep.set(false);
    this.wizardForMcp.set(this.mcpEnabled() && this.mcpAvailable());
    this.wizardStep.set(2);
    this.wizardOpen.set(true);
    this.focusTarget('wizard-step-2');
  }

  protected requestCloseWizard(): void {
    if (this.isSavingMcp() || this.isCreatingToken() || this.isRevokingNewToken()) {
      return;
    }
    if (this.wizardStep() === 3 && this.revealedSecret() && !this.hasCopiedToken()) {
      this.confirmDiscardSecret.set(true);
      this.focusTarget('discard-secret');
      return;
    }
    this.closeWizard();
  }

  protected async revokeAndCloseWizard(): Promise<void> {
    const tokenId = this.createdTokenId();
    if (!tokenId) {
      this.closeWizard();
      return;
    }
    this.isRevokingNewToken.set(true);
    this.wizardError.set('');
    try {
      await this.apiTokenService.revokeToken(tokenId);
      if (this.destroyed) {
        return;
      }
      this.closeWizard();
    } catch (error) {
      if (this.destroyed) {
        return;
      }
      const status = extractHttpStatus(error);
      if (status === 401 || status === 403) {
        this.freshSessionRequired.set(true);
        this.wizardError.set(
          'For your security, please sign in again to revoke this token. You can still copy it above or discard & close.',
        );
      } else {
        this.wizardError.set(
          extractErrorMessage(error, 'Could not revoke this token right now. Please try again.'),
        );
      }
      this.logService.error(
        'Failed to revoke newly created token',
        error,
        'SettingsIntegrationsSection',
      );
    } finally {
      if (!this.destroyed) {
        this.isRevokingNewToken.set(false);
      }
    }
  }

  protected closeWizard(): void {
    const trigger = this.lastWizardTrigger;
    this.lastWizardTrigger = null;
    this.wizardGeneration += 1;
    this.wizardOpen.set(false);
    this.revealedSecret.set('');
    this.createdTokenId.set(null);
    this.hasCopiedToken.set(false);
    this.confirmDiscardSecret.set(false);
    this.isCreatingToken.set(false);
    this.isRevokingNewToken.set(false);
    this.wizardError.set('');
    this.copyError.set('');
    this.freshSessionRequired.set(false);
    if (trigger) {
      this.focusTarget(trigger);
    }
  }

  protected selectPreset(preset: ScopePreset): void {
    this.scopePreset.set(preset);
    if (preset === 'read_write') {
      this.selectedScopes.set(new Set(API_TOKEN_SCOPES));
    } else if (preset === 'read_only') {
      this.selectedScopes.set(new Set(READ_ONLY_SCOPES));
    }
  }

  protected toggleScope(scope: ApiTokenScope, checked: boolean): void {
    const next = new Set(this.selectedScopes());
    if (checked) {
      next.add(scope);
    } else {
      next.delete(scope);
    }
    this.selectedScopes.set(next);
  }

  protected onExpiryChange(raw: string): void {
    if (raw === 'never') {
      this.expiresInDays.set(null);
      return;
    }
    const parsed = Number(raw);
    if (parsed === 30 || parsed === 90 || parsed === 365) {
      this.expiresInDays.set(parsed);
    }
  }

  protected async confirmEnableMcp(): Promise<void> {
    if (this.sessionStale()) {
      this.freshSessionRequired.set(true);
      this.wizardError.set(STALE_SESSION_MESSAGE);
      return;
    }
    const requestGen = this.wizardGeneration;
    this.isSavingMcp.set(true);
    this.wizardError.set('');
    try {
      await this.authState.updateProfile({ mcpEnabled: true });
      if (this.destroyed || requestGen !== this.wizardGeneration) {
        return;
      }
      this.wizardStep.set(2);
      this.focusTarget('wizard-step-2');
    } catch (error) {
      if (this.destroyed || requestGen !== this.wizardGeneration) {
        return;
      }
      this.logService.error('Failed to enable MCP', error, 'SettingsIntegrationsSection');
      if (extractHttpStatus(error) === 401) {
        this.freshSessionRequired.set(true);
        this.wizardError.set('For your security, please sign in again to enable MCP access.');
      } else {
        this.wizardError.set(
          extractErrorMessage(error, 'Could not enable MCP right now. Please try again.'),
        );
      }
    } finally {
      if (!this.destroyed) {
        this.isSavingMcp.set(false);
      }
    }
  }

  protected async disableMcp(revokeActive: boolean): Promise<void> {
    this.isSavingMcp.set(true);
    this.tokenActionError.set('');
    this.freshSessionRequired.set(false);
    let mcpDisabled = false;
    let revokedCount = 0;
    const toRevoke = revokeActive ? [...this.activeTokens()] : [];
    try {
      await this.authState.updateProfile({ mcpEnabled: false });
      mcpDisabled = true;
      this.disableConfirmOpen.set(false);

      for (const token of toRevoke) {
        await this.apiTokenService.revokeToken(token.id);
        revokedCount += 1;
      }
    } catch (error) {
      const status = extractHttpStatus(error);
      const needsReauth = status === 401 || status === 403;
      if (mcpDisabled && revokeActive) {
        const progress =
          revokedCount > 0 ? ` and ${revokedCount} of ${toRevoke.length} tokens were revoked` : '';
        if (needsReauth) {
          this.freshSessionRequired.set(true);
          this.tokenActionError.set(
            `MCP was disabled${progress}. Please sign in again to revoke the remaining active API tokens.`,
          );
        } else {
          this.tokenActionError.set(
            `MCP was disabled${progress}, but revoking the remaining tokens failed. You can retry revoking them below.`,
          );
        }
      } else if (needsReauth) {
        this.freshSessionRequired.set(true);
        this.tokenActionError.set('Please sign in again to change MCP settings.');
      } else {
        this.tokenActionError.set(
          extractErrorMessage(error, 'Could not complete this action. Please try again.'),
        );
      }
      this.logService.error('Failed while disabling MCP', error, 'SettingsIntegrationsSection');
    } finally {
      if (!this.destroyed) {
        this.isSavingMcp.set(false);
      }
    }
  }

  protected async submitCreateToken(event: Event): Promise<void> {
    event.preventDefault();
    if (this.isCreatingToken()) {
      return;
    }
    if (this.sessionStale()) {
      this.freshSessionRequired.set(true);
      this.wizardError.set(STALE_SESSION_MESSAGE);
      return;
    }
    const name = this.tokenName().trim();
    const scopes = [...this.selectedScopes()];
    if (!name) {
      this.wizardError.set('Enter a name for this token.');
      return;
    }
    if (scopes.length === 0) {
      this.wizardError.set('Select at least one permission scope.');
      return;
    }

    const requestGen = this.wizardGeneration;
    this.isCreatingToken.set(true);
    this.wizardError.set('');
    this.freshSessionRequired.set(false);
    try {
      const created = await this.apiTokenService.createToken({
        name,
        scopes,
        expiresInDays: this.expiresInDays(),
      });
      if (this.destroyed || requestGen !== this.wizardGeneration) {
        return;
      }
      this.revealedSecret.set(created.secret);
      this.createdTokenId.set(created.token.id);
      this.hasCopiedToken.set(false);
      this.confirmDiscardSecret.set(false);
      this.wizardStep.set(3);
      this.focusTarget('wizard-step-3');
    } catch (error) {
      if (this.destroyed || requestGen !== this.wizardGeneration) {
        return;
      }
      const status = extractHttpStatus(error);
      if (status === 401 || status === 403) {
        this.freshSessionRequired.set(true);
        this.wizardError.set(
          'For your security, please sign in again to create API tokens. Your session must be less than 24 hours old.',
        );
      } else {
        this.wizardError.set(
          extractErrorMessage(error, 'Could not create API token. Please try again.'),
        );
      }
      this.logService.error('Failed to create API token', error, 'SettingsIntegrationsSection');
    } finally {
      if (!this.destroyed && requestGen === this.wizardGeneration) {
        this.isCreatingToken.set(false);
      }
    }
  }

  protected async revokeToken(id: string): Promise<void> {
    this.revokingId.set(id);
    this.tokenActionError.set('');
    this.freshSessionRequired.set(false);
    try {
      await this.apiTokenService.revokeToken(id);
      this.confirmRevokeId.set(null);
    } catch (error) {
      const status = extractHttpStatus(error);
      if (status === 401 || status === 403) {
        this.freshSessionRequired.set(true);
        this.tokenActionError.set('For your security, please sign in again to revoke API tokens.');
      } else {
        this.tokenActionError.set(
          extractErrorMessage(error, 'Could not revoke this token. Please try again.'),
        );
      }
      this.logService.error('Failed to revoke API token', error, 'SettingsIntegrationsSection');
    } finally {
      if (!this.destroyed) {
        this.revokingId.set(null);
      }
    }
  }

  protected async signInAgain(): Promise<void> {
    try {
      await this.authState.signOut();
    } catch (error) {
      this.logService.error('Sign out before re-auth failed', error, 'SettingsIntegrationsSection');
      const message =
        'Could not sign out cleanly. Please refresh or sign out manually before signing in again.';
      if (this.wizardOpen()) {
        this.wizardError.set(message);
      } else {
        this.tokenActionError.set(message);
      }
      return;
    }
    let returnUrl = '/settings#integrations';
    if (this.wizardOpen() && this.wizardStep() !== 3) {
      const mode = this.wizardForMcp() ? '1' : 'rest';
      returnUrl = `/settings?mcpSetup=${mode}#integrations`;
    }
    void this.router.navigate(['/login'], { queryParams: { returnUrl } });
  }

  protected async copyText(value: string, kind: 'token' | 'config'): Promise<void> {
    if (!value) {
      return;
    }
    this.copyError.set('');
    try {
      await navigator.clipboard.writeText(value);
      this.copiedKind.set(kind);
      if (kind === 'token') {
        this.hasCopiedToken.set(true);
        this.confirmDiscardSecret.set(false);
      }
      if (this.copyResetTimer !== null) {
        clearTimeout(this.copyResetTimer);
      }
      this.copyResetTimer = setTimeout(() => {
        this.copiedKind.set(null);
      }, 2000);
    } catch (error) {
      this.logService.error('Clipboard copy failed', error, 'SettingsIntegrationsSection');
      this.copyError.set('Could not copy automatically. Please select and copy manually.');
    }
  }

  private focusTarget(name: string): void {
    queueMicrotask(() => {
      if (this.destroyed) {
        return;
      }
      const el = this.hostRef.nativeElement.querySelector(`[data-focus-target="${name}"]`);
      if (el instanceof HTMLElement) {
        el.focus();
      }
    });
  }

  private applyInitialFreshnessPrompt(): void {
    if (this.sessionStale()) {
      this.freshSessionRequired.set(true);
      this.wizardError.set(STALE_SESSION_MESSAGE);
    }
  }

  private resetWizardForm(): void {
    this.tokenName.set('');
    this.scopePreset.set('read_write');
    this.selectedScopes.set(new Set(API_TOKEN_SCOPES));
    this.expiresInDays.set(90);
    this.revealedSecret.set('');
    this.createdTokenId.set(null);
    this.hasCopiedToken.set(false);
    this.confirmDiscardSecret.set(false);
    this.isCreatingToken.set(false);
    this.isRevokingNewToken.set(false);
    this.wizardError.set('');
    this.tokenActionError.set('');
    this.copyError.set('');
    this.freshSessionRequired.set(false);
    this.copiedKind.set(null);
  }
}
