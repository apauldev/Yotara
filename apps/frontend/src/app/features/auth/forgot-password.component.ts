import {
  Component,
  OnInit,
  computed,
  inject,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AuthStateService } from '../../core/services/auth-state.service';
import { isLocalhostHostname } from '../../shared/utils/hostname';
import { AuthService, isValidEmail } from '@yotara/shared';

@Component({
  selector: 'app-forgot-password',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="login-screen">
      <div class="auth-card">
        <div class="hero-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path
              class="hero-leaf"
              d="M20 4C11 4 4 10.3 4 18c0 .9.1 1.8.4 2.6A9.8 9.8 0 0 0 12 24c6.6 0 12-5.4 12-12V4h-4Z"
            />
            <path
              class="hero-vein"
              d="M7.5 16.8a1 1 0 1 0 1.5 1.4c1.6-1.7 4-3.4 7.4-4.5a1 1 0 1 0-.6-1.9c-3.8 1.3-6.6 3.2-8.3 5Z"
            />
          </svg>
        </div>

        @if (localAccountsUnavailable()) {
          <h1>Password reset unavailable</h1>
          <p class="subtitle">
            Contact the local administrator of this instance and ask them to reset the password for
            you.
          </p>
          <button type="button" class="submit-button" (click)="goBack()">Back to sign in</button>
        } @else if (emailSent()) {
          @if (showDevResetLink() && devResetUrl()) {
            <h1>Reset link ready</h1>
            <p class="subtitle">Dev mode — here's your reset link (expires in 15 minutes):</p>
            <a class="dev-reset-link" [href]="devResetUrl()">{{ devResetUrl() }}</a>
            <button type="button" class="submit-button" (click)="goToResetWithLink()">
              Reset password now
            </button>
          } @else {
            <h1>Check your email</h1>
            <p class="subtitle">
              If an account exists for <strong>{{ submittedEmail() }}</strong
              >, we've sent a password reset link. It will expire in 1 hour.
            </p>
          }

          <button type="button" class="submit-button secondary" (click)="backToForm()">
            Send again
          </button>
        } @else {
          <h1>Reset your password</h1>
          <p class="subtitle">
            Enter the email address associated with your account and we'll send you a reset link.
          </p>

          <form (ngSubmit)="onSubmit()">
            <div class="field-group">
              <label for="email">Email</label>
              <div class="input-wrap" [class.input-wrap-invalid]="!!error()">
                <svg class="input-icon" viewBox="0 0 512 512" aria-hidden="true" focusable="false">
                  <path
                    fill="currentColor"
                    d="M48 64c-26.5 0-48 21.5-48 48 0 15.1 7.1 29.3 19.2 38.4l208 156c17.1 12.8 40.5 12.8 57.6 0l208-156c12.1-9.1 19.2-23.3 19.2-38.4 0-26.5-21.5-48-48-48L48 64zM0 196L0 384c0 35.3 28.7 64 64 64l384 0c35.3 0 64-28.7 64-64l0-188-198.4 148.8c-34.1 25.6-81.1 25.6-115.2 0L0 196z"
                  />
                </svg>
                <input
                  id="email"
                  type="email"
                  [ngModel]="email()"
                  (ngModelChange)="email.set($event)"
                  name="email"
                  placeholder="your@email.com"
                  autocomplete="email"
                  required
                />
              </div>
              @if (error()) {
                <div class="field-error">{{ error() }}</div>
              }
            </div>

            <button type="submit" [disabled]="loading()" class="submit-button">
              {{ loading() ? 'Sending...' : 'Send reset link' }}
            </button>
          </form>
        }

        <div class="divider"></div>
        <p class="toggle-mode">
          <button type="button" class="link-button accent-link" (click)="goBack()">
            <svg class="inline-icon" viewBox="0 0 512 512" aria-hidden="true" focusable="false">
              <path
                fill="currentColor"
                d="M9.4 233.4c-12.5 12.5-12.5 32.8 0 45.3l160 160c12.5 12.5 32.8 12.5 45.3 0s12.5-32.8 0-45.3L109.3 288 480 288c17.7 0 32-14.3 32-32s-14.3-32-32-32l-370.7 0 105.4-105.4c12.5-12.5 12.5-32.8 0-45.3s-32.8-12.5-45.3 0l-160 160z"
              />
            </svg>
            Back to sign in
          </button>
        </p>
      </div>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./login.component.scss', './forgot-password.component.scss'],
})
export class ForgotPasswordComponent implements OnInit {
  email = signal('');
  submittedEmail = signal('');
  loading = signal(false);
  error = signal('');
  emailSent = signal(false);
  devResetUrl = signal('');

  private router = inject(Router);
  private authState = inject(AuthStateService);

  ngOnInit() {
    void this.authState.initialize?.();
  }

  protected readonly localAccountsUnavailable = computed(
    () =>
      (this.authState.isLocalAccountsMode?.() ?? false) ||
      !(this.authState.passwordResetAvailable?.() ?? true),
  );

  /** Dev reset links show only when the viewer is on localhost — a remote
   *  test deployment running dev mode must not fetch or display them. */
  protected readonly showDevResetLink = computed(
    () =>
      this.authState.devMode() &&
      typeof window !== 'undefined' &&
      isLocalhostHostname(window.location.hostname),
  );

  backToForm() {
    this.emailSent.set(false);
    this.devResetUrl.set('');
    this.error.set('');
  }

  goBack() {
    this.router.navigate(['/login']);
  }

  goToResetWithLink() {
    const url = this.devResetUrl();
    if (url) {
      const token = new URL(url).searchParams.get('token');
      if (token) {
        this.router.navigate(['/reset-password'], { queryParams: { token } });
      }
    }
  }

  async onSubmit() {
    const email = this.email().trim();
    if (!email) {
      this.error.set('Email is required');
      return;
    }

    if (!isValidEmail(email)) {
      this.error.set('Enter a valid email address');
      return;
    }

    this.loading.set(true);
    this.error.set('');

    try {
      await this.authState.forgotPassword(email);
      this.submittedEmail.set(email);
      this.emailSent.set(true);

      // In dev mode, fetch the reset link so it can be shown directly on
      // screen. Runs inside the try so the spinner stays active until the
      // link is ready (getDevResetLink never throws — it returns null).
      if (this.showDevResetLink() && this.emailSent()) {
        const url = await AuthService.getDevResetLink(email);
        if (url) {
          this.devResetUrl.set(url);
        }
      }
    } catch (_err) {
      // Don't reveal whether the email exists — show generic success even on error
      this.submittedEmail.set(email);
      this.emailSent.set(true);
    } finally {
      this.loading.set(false);
    }
  }
}
