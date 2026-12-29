import {
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { isValidEmail } from '@yotara/shared';

import { PasswordTrialComponent } from './password-trial.component';
import { StrengthMeterComponent } from '../../shared/ui/strength-meter/strength-meter.component';
import { isLocalhostHostname } from '../../shared/utils/hostname';
import { passwordPolicyMessage } from './password-policy';
import { AuthStateService } from '../../core/services/auth-state.service';
import { LegalContentService } from '../../core/services/legal-content.service';
import { BetaTermsNoticeComponent } from './beta-terms-notice.component';

const DISALLOWED_RETURN_PREFIXES = ['/login', '/signup', '/forgot-password', '/reset-password'];

function sanitizeReturnUrl(raw: string | null | undefined): string | null {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(raw, 'https://yotara.local');
  } catch {
    return null;
  }
  if (parsed.origin !== 'https://yotara.local') {
    return null;
  }
  const path = parsed.pathname;
  if (
    DISALLOWED_RETURN_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))
  ) {
    return null;
  }
  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule, PasswordTrialComponent, StrengthMeterComponent, BetaTermsNoticeComponent],
  templateUrl: './login.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./login.component.scss'],
})
export class LoginComponent implements OnInit, OnDestroy {
  isLogin = signal(true);
  email = signal('');
  password = signal('');
  name = signal('');
  nameTouched = signal(false);
  emailTouched = signal(false);
  passwordTouched = signal(false);
  loading = signal(false);
  error = signal('');
  remainingAttempts = signal<number | null>(null);
  retryAfterSeconds = signal<number | null>(null);
  /** Email-first signup state: email submitted → check-your-inbox screen. */
  emailSubmitted = signal(false);
  alreadySignedIn = signal(false);
  /** Same-page notice shown when clicking "Forgot password?" in local accounts mode. */
  localResetNotice = signal(false);
  /** Beta ToS agreement — required on signup only when legal content is configured. */
  termsAccepted = signal(false);
  termsTouched = signal(false);
  /** Hidden honeypot field — bots fill it, humans never see it. */
  website = signal('');
  /** The placeholder password used for the unverified signup, kept so the user
   *  can set a real password after verification (changePassword needs it). */
  placeholderPassword = signal('');
  protected locked = computed(() => (this.retryAfterSeconds() ?? 0) > 0);
  private countdownInterval: ReturnType<typeof setInterval> | null = null;
  private redirectTimeout: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;
  protected readonly legalContent = inject(LegalContentService);
  private authState = inject(AuthStateService);
  private router = inject(Router);
  private route = inject(ActivatedRoute, { optional: true });

  private getPostAuthRedirect(): string {
    const defaultUrl = this.authState.getPostAuthRedirectUrl();
    if (defaultUrl === '/onboarding') {
      return defaultUrl;
    }
    const rawReturnUrl = this.route?.snapshot.queryParamMap?.get('returnUrl');
    return sanitizeReturnUrl(rawReturnUrl) ?? defaultUrl;
  }

  ngOnInit() {
    void this.legalContent.load();

    const handleAuthState = () => {
      if (this.destroyed || !this.authState.isAuthenticated()) {
        return;
      }

      this.alreadySignedIn.set(true);
      this.redirectTimeout = setTimeout(() => {
        void this.router.navigateByUrl(this.getPostAuthRedirect());
      }, 3000);
    };

    if (this.authState.initialized()) {
      handleAuthState();
      return;
    }

    void this.authState.initialize().then(handleAuthState);
  }

  /** Whether the signup form should collect a password (false when email
   *  verification is required — email-first flow). */
  protected get emailFirstSignup(): boolean {
    return !this.loginActive() && this.authState.requireEmailVerification();
  }

  protected readonly isLocalAccountsMode = computed(
    () => this.authState.isLocalAccountsMode?.() ?? false,
  );

  protected readonly signupsDisabled = computed(
    () => this.authState.signupsDisabled?.() ?? this.isLocalAccountsMode(),
  );

  protected readonly passwordResetAvailable = computed(
    () => this.authState.passwordResetAvailable?.() ?? !this.isLocalAccountsMode(),
  );

  /** Always true when server disables signups (e.g. local accounts mode). */
  protected readonly loginActive = computed(() => this.isLogin() || this.signupsDisabled());

  /**
   * Dev-mode badge: only when the server reports dev mode AND the app is
   * served from localhost — a test deployment running dev mode must not
   * advertise it on screen.
   */
  protected readonly showDevBadge = computed(() => {
    return this.authState.devMode() && isLocalhostHostname(window.location.hostname);
  });

  goToForgotPassword() {
    if (!this.passwordResetAvailable() || this.isLocalAccountsMode()) {
      this.localResetNotice.set(true);
      return;
    }
    this.router.navigate(['/forgot-password']);
  }

  /** Resend the verification email from the check-your-inbox screen. */
  async resendVerification() {
    this.error.set('');
    try {
      await this.authState.sendVerificationEmail(this.email().trim());
      this.error.set('Verification email resent. Check your inbox.');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not resend the email.';
      this.error.set(message);
    }
  }

  ngOnDestroy() {
    this.destroyed = true;
    this.clearCountdown();
    if (this.redirectTimeout !== null) {
      clearTimeout(this.redirectTimeout);
      this.redirectTimeout = null;
    }
  }

  toggleMode() {
    if (this.signupsDisabled()) {
      this.isLogin.set(true);
      return;
    }
    this.isLogin.set(!this.isLogin());
    this.error.set('');
    this.localResetNotice.set(false);
    this.termsAccepted.set(false);
    this.termsTouched.set(false);
    this.resetTrialState();
    this.resetTouched();
  }

  private resetTrialState() {
    this.remainingAttempts.set(null);
    this.retryAfterSeconds.set(null);
    this.clearCountdown();
  }

  private clearCountdown() {
    if (this.countdownInterval !== null) {
      clearInterval(this.countdownInterval);
      this.countdownInterval = null;
    }
  }

  private startCountdown() {
    this.clearCountdown();
    this.countdownInterval = setInterval(() => {
      const current = this.retryAfterSeconds();
      if (current === null || current <= 1) {
        this.resetTrialState();
        return;
      }
      this.retryAfterSeconds.set(current - 1);
    }, 1000);
  }

  markTouched(field: 'name' | 'email' | 'password' | 'terms') {
    if (field === 'name') {
      this.nameTouched.set(true);
      return;
    }
    if (field === 'email') {
      this.emailTouched.set(true);
      return;
    }
    if (field === 'terms') {
      this.termsTouched.set(true);
      return;
    }
    this.passwordTouched.set(true);
  }

  private markAllTouched() {
    this.nameTouched.set(true);
    this.emailTouched.set(true);
    this.passwordTouched.set(true);
    this.termsTouched.set(true);
  }

  private resetTouched() {
    this.nameTouched.set(false);
    this.emailTouched.set(false);
    this.passwordTouched.set(false);
    this.termsTouched.set(false);
  }

  /** Whether the signup form must collect Beta ToS agreement. */
  protected get termsRequired(): boolean {
    return !this.loginActive() && this.legalContent.configured();
  }

  getFieldError(field: 'name' | 'email' | 'password' | 'terms'): string | null {
    const email = this.email().trim();
    const password = this.password();
    const name = this.name().trim();

    if (field === 'terms') {
      if (this.termsRequired && !this.termsAccepted()) {
        return 'Please accept the Beta Terms of Service';
      }
      return null;
    }

    if (field === 'name') {
      if (!this.loginActive() && !name) {
        return 'Name is required';
      }
      return null;
    }

    if (field === 'email') {
      if (!email) {
        return this.isLocalAccountsMode() ? 'Username is required' : 'Email is required';
      }
      if (this.isLocalAccountsMode()) {
        if (email.includes('@')) {
          return isValidEmail(email) ? null : 'Enter a valid email address';
        }
        return /^[a-zA-Z0-9._-]{1,32}$/.test(email) ? null : 'Enter a valid username';
      }
      if (!isValidEmail(email)) {
        return 'Enter a valid email address';
      }
      return null;
    }

    // Email-first signup collects no password.
    if (this.emailFirstSignup) {
      return null;
    }

    if (!password) {
      return 'Password is required';
    }
    if (!this.loginActive()) {
      return passwordPolicyMessage(password);
    }
    return null;
  }

  shouldShowFieldError(field: 'name' | 'email' | 'password' | 'terms'): boolean {
    if (field === 'terms') {
      return this.termsTouched() && !!this.getFieldError('terms');
    }
    const isTouched =
      field === 'name'
        ? this.nameTouched()
        : field === 'email'
          ? this.emailTouched()
          : this.passwordTouched();

    return isTouched && !!this.getFieldError(field);
  }

  private validateForm(): string | null {
    return (
      this.getFieldError('name') ||
      this.getFieldError('email') ||
      this.getFieldError('password') ||
      this.getFieldError('terms')
    );
  }

  /** Generate a cryptographically random throwaway password. */
  private generatePlaceholderPassword(): string {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  async onSubmit() {
    // The runtime config decides whether signup is email-first. If it has not
    // landed yet, wait for the in-flight initialization once — the login form
    // renders before it, but a submission must never use a stale form flow.
    if (!this.authState.configLoaded()) {
      // A user retrying an action is an explicit request to try config again;
      // routine navigation must not re-hit a down endpoint (see AuthStateService).
      await this.authState.initialize({ retryConfig: true });
    }

    if (!this.loginActive() && !this.authState.configLoaded()) {
      this.error.set('Could not load server settings. Please try again.');
      return;
    }

    if (this.alreadySignedIn()) {
      return;
    }

    // The Beta ToS gate depends on a separate async load — wait for its
    // decision so a fast submit cannot bypass agreement while it is pending.
    await this.legalContent.load();

    this.markAllTouched();
    this.error.set('');
    this.localResetNotice.set(false);

    const validationError = this.validateForm();
    if (validationError) {
      return;
    }

    this.loading.set(true);

    try {
      let res;
      if (this.loginActive()) {
        const identifier =
          this.authState.resolveLoginIdentifier?.(this.email()) ?? this.email().trim();
        res = await this.authState.signIn(identifier, this.password());
      } else if (this.emailFirstSignup) {
        const placeholder = this.generatePlaceholderPassword();
        this.placeholderPassword.set(placeholder);
        res = await this.authState.signUp(
          this.email().trim(),
          placeholder,
          this.name().trim(),
          this.website(),
        );
        if (res.error) {
          this.error.set(res.error.message || 'Authentication failed');
          return;
        }
        // Email-first: never auto-login; show the check-your-inbox screen only
        // on success (including the honeypot fake-success).
        this.emailSubmitted.set(true);
        return;
      } else {
        res = await this.authState.signUp(
          this.email().trim(),
          this.password(),
          this.name().trim(),
          this.website(),
        );
      }

      if (res.error) {
        this.password.set('');
        this.error.set(res.error.message || 'Authentication failed');
        const errorBody = res.error as Record<string, unknown>;
        if (typeof errorBody['remainingAttempts'] === 'number') {
          this.remainingAttempts.set(errorBody['remainingAttempts']);
        }
        if (
          typeof errorBody['retryAfterSeconds'] === 'number' &&
          (errorBody['retryAfterSeconds'] as number) > 0
        ) {
          this.retryAfterSeconds.set(errorBody['retryAfterSeconds'] as number);
          this.startCountdown();
        }
      } else {
        this.resetTrialState();
        const redirectUrl = this.getPostAuthRedirect();

        if (!this.loginActive() && redirectUrl === '/onboarding') {
          this.router.navigate(['/onboarding'], { queryParams: { created: '1' } });
          return;
        }

        this.router.navigateByUrl(redirectUrl);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'An unexpected error occurred';
      this.error.set(message);
    } finally {
      this.loading.set(false);
    }
  }
}
