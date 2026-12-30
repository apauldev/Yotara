import { Injectable, computed, inject, signal } from '@angular/core';
import {
  AuthService,
  type AccountMode,
  type DataCounts,
  type OnboardingPreferences,
  type StarterContent,
} from '@yotara/shared';
import { LogService } from './log.service';
import { tryGetUserTimezone } from '../../shared/utils/timezone';

type SessionResponse = Awaited<ReturnType<typeof AuthService.getSession>>;
type SessionData = NonNullable<SessionResponse['data']>;
type ProfileUser = Awaited<ReturnType<typeof AuthService.getProfile>>['user'];

@Injectable({ providedIn: 'root' })
export class AuthStateService {
  private sessionState = signal<SessionData['session'] | null>(null);
  private userState = signal<ProfileUser | null>(null);
  private initializedState = signal(false);
  private loadingState = signal(false);
  private requireEmailVerificationState = signal(false);
  private devModeState = signal(false);
  private accountModeState = signal<AccountMode>('email');
  private localAccountDomainState = signal<string | null>(null);
  private signupsDisabledState = signal(false);
  private passwordResetAvailableState = signal(true);
  private mcpAvailableState = signal(false);
  private configLoadedState = signal(false);
  private configLoadFailedState = signal(false);
  private configLoadFailedInternal = false;
  private logService = inject(LogService);
  private initPromise: Promise<SessionResponse | null> | null = null;
  private seededTimezoneUserIds = new Set<string>();
  private inFlightTimezoneSeedUserIds = new Set<string>();

  readonly session = this.sessionState.asReadonly();
  readonly user = this.userState.asReadonly();
  readonly initialized = this.initializedState.asReadonly();
  readonly loading = this.loadingState.asReadonly();
  readonly requireEmailVerification = this.requireEmailVerificationState.asReadonly();
  readonly devMode = this.devModeState.asReadonly();
  readonly accountMode = this.accountModeState.asReadonly();
  readonly localAccountDomain = this.localAccountDomainState.asReadonly();
  readonly signupsDisabled = this.signupsDisabledState.asReadonly();
  readonly passwordResetAvailable = this.passwordResetAvailableState.asReadonly();
  readonly mcpAvailable = this.mcpAvailableState.asReadonly();
  readonly isLocalAccountsMode = computed(() => this.accountModeState() === 'local');
  /** Whether the runtime config has been successfully loaded from the server. */
  readonly configLoaded = this.configLoadedState.asReadonly();
  readonly configLoadFailed = this.configLoadFailedState.asReadonly();
  readonly isAuthenticated = computed(() => !!this.sessionState());
  readonly currentUserId = computed(
    () => this.userState()?.id ?? this.sessionState()?.userId ?? null,
  );
  readonly needsOnboarding = computed(
    () => this.isAuthenticated() && !this.userState()?.onboardingCompleted,
  );
  readonly onboardingCompleted = computed(() => this.userState()?.onboardingCompleted ?? false);

  /**
   * @param options.retryConfig Re-fetch config after a previous failure. Guards
   *   call `initialize()` during navigation and must not re-hit a down config
   *   endpoint on every route; a user action (submitting signup) opts in.
   */
  async initialize(options: { retryConfig?: boolean } = {}) {
    if (this.initializedState() && this.configLoadedState()) {
      return;
    }

    if (this.initPromise) {
      return this.initPromise;
    }

    const skipConfig = !options.retryConfig && this.configLoadFailedInternal;

    this.initPromise = (async () => {
      // Config and session are independent — run them concurrently so one
      // slow request does not delay the other. A failed config load is not
      // latched as loaded, but is also not retried until explicitly requested.
      const configPromise =
        this.configLoadedState() || skipConfig ? Promise.resolve() : this.loadConfig();
      const sessionResult = this.initializedState() ? null : await this.refreshSession();
      await configPromise;
      this.initializedState.set(true);
      return sessionResult;
    })().finally(() => {
      this.initPromise = null;
    });

    try {
      return await this.initPromise;
    } catch (error) {
      this.logService.error('Initial session refresh failed', error, 'AuthStateService');
      this.initializedState.set(true);
      this.sessionState.set(null);
      this.userState.set(null);
      return null;
    }
  }

  async refreshSession() {
    this.loadingState.set(true);

    try {
      const result = await AuthService.getSession();
      await this.applySessionResult(result);
      return result;
    } finally {
      this.loadingState.set(false);
    }
  }

  /** Load the runtime client config (email-first signup, dev mode, local accounts). */
  private async loadConfig(): Promise<void> {
    try {
      const config = await AuthService.getConfig();
      const accountMode: AccountMode = config.accountMode === 'local' ? 'local' : 'email';
      this.requireEmailVerificationState.set(config.requireEmailVerification);
      this.devModeState.set(config.devMode);
      this.accountModeState.set(accountMode);
      this.localAccountDomainState.set(
        accountMode === 'local' ? (config.localAccountDomain ?? 'yotara.local') : null,
      );
      this.signupsDisabledState.set(config.signupsDisabled ?? accountMode === 'local');
      this.passwordResetAvailableState.set(
        config.passwordResetAvailable ?? accountMode !== 'local',
      );
      this.mcpAvailableState.set(config.mcpAvailable ?? false);
      this.configLoadFailedInternal = false;
      this.configLoadFailedState.set(false);
      this.configLoadedState.set(true);
    } catch (error) {
      this.logService.error('Failed to load client config', error, 'AuthStateService');
      this.requireEmailVerificationState.set(true);
      this.accountModeState.set('email');
      this.localAccountDomainState.set(null);
      this.signupsDisabledState.set(false);
      this.passwordResetAvailableState.set(true);
      this.mcpAvailableState.set(false);
      this.configLoadFailedInternal = true;
      this.configLoadFailedState.set(true);
    }
  }

  /**
   * Append `@<localAccountDomain>` to bare usernames in local accounts mode
   * while passing full email addresses (containing `@`) through unchanged.
   */
  resolveLoginIdentifier(input: string): string {
    const trimmed = input.trim();
    if (!trimmed || !this.isLocalAccountsMode() || trimmed.includes('@')) {
      return trimmed;
    }
    const domain = this.localAccountDomainState() ?? 'yotara.local';
    return `${trimmed.toLowerCase()}@${domain}`;
  }

  /**
   * Strip the internal `@<localAccountDomain>` suffix for UI display in local
   * accounts mode, keeping external email addresses intact.
   */
  formatAccountIdentifier(email: string | null | undefined): string {
    if (!email) {
      return '';
    }
    if (!this.isLocalAccountsMode()) {
      return email;
    }
    const domain = this.localAccountDomainState() ?? 'yotara.local';
    const suffix = `@${domain.toLowerCase()}`;
    if (email.toLowerCase().endsWith(suffix)) {
      return email.slice(0, email.length - suffix.length);
    }
    return email;
  }

  async signIn(email: string, password: string) {
    this.loadingState.set(true);

    try {
      const result = await AuthService.signIn(email, password);
      if (!result.error) {
        await this.refreshSession();
      }
      return result;
    } finally {
      this.loadingState.set(false);
    }
  }

  async signUp(email: string, password: string, name: string, website = '') {
    this.loadingState.set(true);

    try {
      // When email verification is required, the "password" is a cryptographically
      // random throwaway value — the user sets a real one after clicking the
      // verification link. Never auto-login for an unverified account.
      const result = await AuthService.signUp(email, password, name, website);
      if (!result.error && !this.requireEmailVerificationState()) {
        await this.refreshSession();
      }
      return result;
    } finally {
      this.loadingState.set(false);
    }
  }

  /** Verify the email token from the emailed link (auto-signs-in if enabled). */
  async verifyEmail(token: string) {
    this.loadingState.set(true);
    try {
      const result = await AuthService.verifyEmail(token);
      if (!result.error) {
        await this.refreshSession();
      }
      return result;
    } finally {
      this.loadingState.set(false);
    }
  }

  /** Resend the verification email (rate-limited server-side). */
  async sendVerificationEmail(email: string) {
    return await AuthService.sendVerificationEmail(email);
  }

  /** Set the real password after email verification (no current password needed). */
  async setPassword(newPassword: string) {
    this.loadingState.set(true);
    try {
      await AuthService.setPassword(newPassword);
      try {
        await this.refreshSession();
      } catch (error) {
        // Password setup already succeeded on the server; clear the local flag
        // so transient session/profile fetch failures do not strand setup.
        this.logService.warn('Session refresh failed after setPassword', error, 'AuthStateService');
        this.userState.update((user) => (user ? { ...user, passwordSetupRequired: false } : user));
      }
    } finally {
      this.loadingState.set(false);
    }
  }

  async changePassword(currentPassword: string, newPassword: string, revokeOtherSessions = true) {
    this.loadingState.set(true);

    try {
      return await AuthService.changePassword(currentPassword, newPassword, revokeOtherSessions);
    } finally {
      this.loadingState.set(false);
    }
  }

  async forgotPassword(email: string) {
    this.loadingState.set(true);

    try {
      return await AuthService.forgotPassword(email);
    } finally {
      this.loadingState.set(false);
    }
  }

  async resetPassword(newPassword: string, token: string) {
    this.loadingState.set(true);

    try {
      return await AuthService.resetPassword(newPassword, token);
    } finally {
      this.loadingState.set(false);
    }
  }

  async signOut() {
    this.loadingState.set(true);

    try {
      const result = await AuthService.signOut();
      this.sessionState.set(null);
      this.userState.set(null);
      this.initializedState.set(false);
      return result;
    } finally {
      this.loadingState.set(false);
    }
  }

  async deleteAccount(password: string) {
    this.loadingState.set(true);
    try {
      await AuthService.deleteAccount(password);
      this.sessionState.set(null);
      this.userState.set(null);
      this.initializedState.set(false);
    } finally {
      this.loadingState.set(false);
    }
  }

  async getCounts(): Promise<DataCounts> {
    return await AuthService.getCounts();
  }

  async completeOnboarding(
    workspaceMode: 'personal' | 'team',
    preferences: OnboardingPreferences = {},
  ) {
    this.loadingState.set(true);

    try {
      const result = await AuthService.completeOnboarding(workspaceMode, preferences);
      this.userState.set(result.user);
      return result;
    } finally {
      this.loadingState.set(false);
    }
  }

  async updateProfile(payload: {
    workspaceMode?: 'personal' | 'team';
    onboardingCompleted?: boolean;
    archiveAutoDelete?: boolean;
    captureBehavior?: 'quick' | 'capture';
    timezone?: string;
    mcpEnabled?: boolean;
    starterContent?: StarterContent;
    image?: string | null;
  }) {
    this.loadingState.set(true);

    try {
      const result = await AuthService.updateProfile(payload);
      this.userState.set(result.user);
      return result;
    } finally {
      this.loadingState.set(false);
    }
  }

  getPostAuthRedirectUrl() {
    if (this.needsOnboarding()) {
      return '/onboarding';
    }

    return this.userState()?.workspaceMode === 'personal' ? '/inbox' : '/dashboard';
  }

  private async applySessionResult(result: SessionResponse | null | undefined) {
    const session = result?.data?.session ?? null;

    if (!session) {
      this.sessionState.set(null);
      this.userState.set(null);
      return;
    }

    // A session for a different account is a sign-out plus a sign-in even when
    // no sign-out happened (e.g. signing in from /login while another account
    // is still resident). Clear the old identity first so user-scoped caches
    // drop the previous user's data before the new profile arrives.
    const switchedAccount =
      this.currentUserId() !== null && this.currentUserId() !== session.userId;

    if (switchedAccount) {
      this.sessionState.set(null);
      this.userState.set(null);
    }

    const profile = await AuthService.getProfile();
    this.sessionState.set(session);
    this.userState.set(profile.user);

    // Opportunistically seed `user.timezone` once for accounts where it has
    // never been set (including existing and CLI-created LOCAL_ACCOUNTS users).
    // `null` unambiguously means unset; Settings offers no clear-to-null action.
    const userId = profile.user.id;
    if (
      profile.user.timezone === null &&
      !this.seededTimezoneUserIds.has(userId) &&
      !this.inFlightTimezoneSeedUserIds.has(userId)
    ) {
      const detectedTimezone = tryGetUserTimezone();
      if (detectedTimezone) {
        this.inFlightTimezoneSeedUserIds.add(userId);
        void AuthService.updateProfile({ timezone: detectedTimezone })
          .then((updated) => {
            this.seededTimezoneUserIds.add(userId);
            this.userState.update((current) => {
              if (!current || current.id !== userId || current.timezone !== null) {
                return current;
              }
              return { ...current, timezone: updated.user.timezone };
            });
          })
          .catch((error) => {
            this.logService.error('Failed to seed user timezone', error, 'Auth');
          })
          .finally(() => {
            this.inFlightTimezoneSeedUserIds.delete(userId);
          });
      }
    }
  }
}
