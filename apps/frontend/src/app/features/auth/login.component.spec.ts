import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideMarkdown } from 'ngx-markdown';
import { LoginComponent } from './login.component';
import { isLocalhostHostname } from '../../shared/utils/hostname';
import { AuthStateService } from '../../core/services/auth-state.service';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { LegalContentService, type LegalDocument } from '../../core/services/legal-content.service';

const legalDocument: LegalDocument = {
  type: 'terms-of-service',
  version: '1.0',
  effectiveDate: '2026-09-02',
  title: 'Yotara Beta Terms of Service',
  content: '# Terms',
};

describe('LoginComponent', () => {
  let fixture: ComponentFixture<LoginComponent>;
  let component: LoginComponent;
  let router: { navigate: jasmine.Spy; navigateByUrl: jasmine.Spy };
  let legalContent: {
    configured: ReturnType<typeof signal<boolean>>;
    document: ReturnType<typeof signal<LegalDocument | null>>;
    load: jasmine.Spy;
  };
  let authState: {
    signIn: jasmine.Spy;
    signUp: jasmine.Spy;
    getPostAuthRedirectUrl: jasmine.Spy;
    requireEmailVerification: () => boolean;
    devMode: () => boolean;
    isLocalAccountsMode: () => boolean;
    signupsDisabled: () => boolean;
    passwordResetAvailable: () => boolean;
    resolveLoginIdentifier: (input: string) => string;
    sendVerificationEmail: jasmine.Spy;
    initialized: ReturnType<typeof signal<boolean>>;
    isAuthenticated: () => boolean;
    configLoaded: () => boolean;
    initialize: jasmine.Spy;
  };

  beforeEach(async () => {
    router = {
      navigate: jasmine.createSpy('navigate').and.resolveTo(true),
      navigateByUrl: jasmine.createSpy('navigateByUrl').and.resolveTo(true),
    };

    legalContent = {
      configured: signal(false),
      document: signal<LegalDocument | null>(null),
      load: jasmine.createSpy('load').and.resolveTo(),
    };

    authState = {
      signIn: jasmine.createSpy('signIn').and.resolveTo({ error: null }),
      signUp: jasmine.createSpy('signUp').and.resolveTo({ error: null }),
      getPostAuthRedirectUrl: jasmine.createSpy('getPostAuthRedirectUrl').and.returnValue('/inbox'),
      requireEmailVerification: () => false,
      devMode: () => false,
      isLocalAccountsMode: () => false,
      signupsDisabled: () => false,
      passwordResetAvailable: () => true,
      resolveLoginIdentifier: (input: string) => input.trim(),
      sendVerificationEmail: jasmine.createSpy('sendVerificationEmail').and.resolveTo(undefined),
      initialized: signal(true),
      isAuthenticated: () => false,
      configLoaded: () => true,
      initialize: jasmine.createSpy('initialize').and.resolveTo(null),
    };

    await TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [
        provideMarkdown(),
        { provide: Router, useValue: router },
        { provide: AuthStateService, useValue: authState },
        { provide: LegalContentService, useValue: legalContent },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;
  });

  it('renders the sign in form by default', () => {
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Welcome to Yotara');
    expect(fixture.nativeElement.textContent).toContain('Sign In');
    expect(fixture.nativeElement.textContent).not.toContain('Name');
  });

  it('switches to sign up mode and shows the name field', () => {
    fixture.detectChanges();

    component.toggleMode();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Create your Yotara account');
    expect(fixture.nativeElement.textContent).toContain('Name');
    expect(fixture.nativeElement.textContent).toContain('Create account');
  });

  it('shows the beta terms notice only in sign-up mode when configured', () => {
    legalContent.configured.set(true);
    legalContent.document.set(legalDocument);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-beta-terms-notice')).toBeNull();

    component.toggleMode();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-beta-terms-notice')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Beta Terms of Service');
  });

  it('does not show the beta terms notice when legal content is unavailable', () => {
    fixture.detectChanges();
    component.toggleMode();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-beta-terms-notice')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Beta Terms of Service');
  });

  it('blocks signup until the beta terms are accepted when configured', async () => {
    legalContent.configured.set(true);
    legalContent.document.set(legalDocument);
    fixture.detectChanges();
    component.toggleMode();
    fixture.detectChanges();

    component.name.set('Alex Rivers');
    component.email.set('alex@example.com');
    component.password.set('LongEn0ugh!Pass');

    await component.onSubmit();
    fixture.detectChanges();

    expect(authState.signUp).not.toHaveBeenCalled();
    expect(component.getFieldError('terms')).toBe('Please accept the Beta Terms of Service');
    expect(fixture.nativeElement.textContent).toContain('Please accept the Beta Terms of Service');

    component.termsAccepted.set(true);
    await component.onSubmit();

    expect(authState.signUp).toHaveBeenCalled();
  });

  it('blocks email-first signup until the beta terms are accepted when configured', async () => {
    authState.requireEmailVerification = () => true;
    legalContent.configured.set(true);
    legalContent.document.set(legalDocument);
    fixture.detectChanges();
    component.toggleMode();
    fixture.detectChanges();

    component.name.set('Alex Rivers');
    component.email.set('alex@example.com');

    await component.onSubmit();

    expect(authState.signUp).not.toHaveBeenCalled();

    component.termsAccepted.set(true);
    await component.onSubmit();

    expect(authState.signUp).toHaveBeenCalled();
  });

  it('does not require terms acceptance in login mode', () => {
    legalContent.configured.set(true);
    legalContent.document.set(legalDocument);
    fixture.detectChanges();

    expect(component.getFieldError('terms')).toBeNull();
  });

  it('waits for the legal content decision before validating signup', async () => {
    let resolveLoad!: () => void;
    legalContent.load.and.callFake(() => new Promise<void>((resolve) => (resolveLoad = resolve)));
    fixture.detectChanges();
    component.toggleMode();
    fixture.detectChanges();

    component.name.set('Alex Rivers');
    component.email.set('alex@example.com');
    component.password.set('LongEn0ugh!Pass');

    const submitPromise = component.onSubmit();
    // Legal decision still pending: validation must not have run yet.
    expect(authState.signUp).not.toHaveBeenCalled();
    expect(component.getFieldError('terms')).toBeNull();

    // Legal load resolves with terms configured: agreement is now required.
    legalContent.configured.set(true);
    legalContent.document.set(legalDocument);
    resolveLoad();
    await submitPromise;

    expect(authState.signUp).not.toHaveBeenCalled();
    expect(component.getFieldError('terms')).toBe('Please accept the Beta Terms of Service');
  });

  it('blocks submission when validation fails', async () => {
    fixture.detectChanges();

    component.email.set('invalid-email');
    component.password.set('');

    await component.onSubmit();
    fixture.detectChanges();

    expect(authState.signIn).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Enter a valid email address');
    expect(fixture.nativeElement.textContent).toContain('Password is required');
  });

  it('signs in and navigates to the post-auth redirect', async () => {
    fixture.detectChanges();

    component.email.set('  alex@example.com ');
    component.password.set('secret-password');

    await component.onSubmit();

    expect(authState.signIn).toHaveBeenCalledWith('alex@example.com', 'secret-password');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/inbox');
  });

  it('signs up and sends onboarding users through the created redirect', async () => {
    fixture.detectChanges();
    component.toggleMode();
    authState.getPostAuthRedirectUrl.and.returnValue('/onboarding');

    component.name.set('Alex Rivers');
    component.email.set('alex@example.com');
    component.password.set('LongEn0ugh!Pass');

    await component.onSubmit();

    expect(authState.signUp).toHaveBeenCalledWith(
      'alex@example.com',
      'LongEn0ugh!Pass',
      'Alex Rivers',
      '',
    );
    expect(router.navigate).toHaveBeenCalledWith(['/onboarding'], {
      queryParams: { created: '1' },
    });
  });

  it('email-first signup shows no password field and a check-email screen', async () => {
    authState.requireEmailVerification = () => true;
    fixture.detectChanges();
    component.toggleMode();
    fixture.detectChanges();

    // No password field when verification is required.
    expect(fixture.nativeElement.querySelector('input[name="password"]')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('verification link');

    component.name.set('Alex Rivers');
    component.email.set('alex@example.com');

    await component.onSubmit();
    fixture.detectChanges();

    // Signup receives a cryptographically random placeholder and the empty
    // honeypot website value; no auto-login redirect.
    expect(authState.signUp).toHaveBeenCalledWith(
      'alex@example.com',
      jasmine.stringMatching(/^[0-9a-f]{64}$/),
      'Alex Rivers',
      '',
    );
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Check your email');
  });

  it('email-first signup shows the error instead of check-email on failure', async () => {
    authState.requireEmailVerification = () => true;
    authState.signUp.and.resolveTo({ error: { message: 'Email already in use' } });
    fixture.detectChanges();
    component.toggleMode();

    component.name.set('Alex Rivers');
    component.email.set('alex@example.com');

    await component.onSubmit();
    fixture.detectChanges();

    expect(component.error()).toBe('Email already in use');
    expect(component.emailSubmitted()).toBeFalse();
    expect(fixture.nativeElement.textContent).toContain('Email already in use');
    expect(fixture.nativeElement.textContent).not.toContain('Check your email');
  });

  it('email-first signup sends the honeypot website value when a bot fills it', async () => {
    authState.requireEmailVerification = () => true;
    fixture.detectChanges();
    component.toggleMode();

    component.name.set('Bot');
    component.email.set('bot@example.com');
    component.website.set('http://spam.example.com');

    await component.onSubmit();

    expect(authState.signUp).toHaveBeenCalledWith(
      'bot@example.com',
      jasmine.stringMatching(/^[0-9a-f]{64}$/),
      'Bot',
      'http://spam.example.com',
    );
  });

  it('email-first signup clears error and remainingAttempts when toggling mode', () => {
    fixture.detectChanges();
    component.error.set('previous error');
    component.remainingAttempts.set(2);

    component.toggleMode();

    expect(component.error()).toBe('');
    expect(component.remainingAttempts()).toBeNull();
  });

  it('email-first signup shows resend error on check-email screen', async () => {
    authState.requireEmailVerification = () => true;
    authState.sendVerificationEmail.and.rejectWith(new Error('Rate limited'));
    fixture.detectChanges();
    component.toggleMode();

    component.name.set('Alex Rivers');
    component.email.set('alex@example.com');
    await component.onSubmit();
    fixture.detectChanges();

    expect(component.emailSubmitted()).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain('Check your email');

    // Resend fails; the error must be visible on the check-email screen.
    const resendBtn: HTMLButtonElement = fixture.nativeElement.querySelector(
      '.check-email .link-button',
    );
    resendBtn.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(component.error()).toContain('Rate limited');
    expect(fixture.nativeElement.querySelector('.error-msg')).not.toBeNull();
  });

  it('email-first signup shows resend success message on check-email screen', async () => {
    authState.requireEmailVerification = () => true;
    fixture.detectChanges();
    component.toggleMode();

    component.name.set('Alex Rivers');
    component.email.set('alex@example.com');
    await component.onSubmit();
    fixture.detectChanges();

    expect(component.emailSubmitted()).toBeTrue();

    // Resend succeeds; the success message must be visible.
    const resendBtn: HTMLButtonElement = fixture.nativeElement.querySelector(
      '.check-email .link-button',
    );
    resendBtn.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(component.error()).toContain('Verification email resent');
    expect(fixture.nativeElement.querySelector('.error-msg')).not.toBeNull();
  });

  it('shows field error for empty name in sign-up mode', () => {
    fixture.detectChanges();
    component.toggleMode();
    component.markTouched('name');

    const error = component.getFieldError('name');
    expect(error).toBe('Name is required');
    expect(component.shouldShowFieldError('name')).toBeTrue();
  });

  it('shows field error for empty email', () => {
    fixture.detectChanges();
    component.email.set('');
    component.emailTouched.set(true);

    expect(component.getFieldError('email')).toBe('Email is required');
    expect(component.shouldShowFieldError('email')).toBeTrue();
  });

  it('shows field error for short password in sign-up mode', () => {
    fixture.detectChanges();
    component.toggleMode();
    component.password.set('short');
    component.passwordTouched.set(true);

    expect(component.getFieldError('password')).toContain('Password must include:');
    expect(component.shouldShowFieldError('password')).toBeTrue();
  });

  it('does not show field error when field is not touched', () => {
    fixture.detectChanges();

    expect(component.shouldShowFieldError('email')).toBeFalse();
    expect(component.shouldShowFieldError('password')).toBeFalse();
  });

  it('returns null for name field in login mode', () => {
    fixture.detectChanges();

    expect(component.getFieldError('name')).toBeNull();
  });

  it('shows authentication error message and clears password', async () => {
    fixture.detectChanges();
    const errorMsg = 'Invalid credentials';
    authState.signIn.and.resolveTo({ error: { message: errorMsg } });

    component.email.set('alex@example.com');
    component.password.set('wrong');

    await component.onSubmit();
    fixture.detectChanges();

    expect(component.error()).toBe(errorMsg);
    expect(component.password()).toBe('');
    expect(fixture.nativeElement.textContent).toContain(errorMsg);
  });

  it('handles login lockout with remaining attempts and retry after', async () => {
    fixture.detectChanges();
    authState.signIn.and.resolveTo({
      error: { message: 'Too many attempts', remainingAttempts: 2, retryAfterSeconds: 30 },
    });

    component.email.set('alex@example.com');
    component.password.set('wrong');

    await component.onSubmit();
    fixture.detectChanges();

    expect(component.remainingAttempts()).toBe(2);
    expect(component.retryAfterSeconds()).toBe(30);
    expect((component as any).locked()).toBeTrue();
  });

  it('handles unexpected error in onSubmit catch block', async () => {
    fixture.detectChanges();
    authState.signIn.and.rejectWith(new Error('Network failure'));

    component.email.set('alex@example.com');
    component.password.set('secret');

    await component.onSubmit();
    fixture.detectChanges();

    expect(component.error()).toBe('Network failure');
    expect(component.loading()).toBeFalse();
  });

  it('clears countdown interval on destroy', () => {
    fixture.detectChanges();
    component.retryAfterSeconds.set(10);
    component['startCountdown']();

    const interval = component['countdownInterval'];
    expect(interval).not.toBeNull();

    component.ngOnDestroy();

    expect(component['countdownInterval']).toBeNull();
  });

  it('resets touched fields when toggling mode', () => {
    fixture.detectChanges();
    component.nameTouched.set(true);
    component.emailTouched.set(true);
    component.passwordTouched.set(true);

    component.toggleMode();

    expect(component.nameTouched()).toBeFalse();
    expect(component.emailTouched()).toBeFalse();
    expect(component.passwordTouched()).toBeFalse();
  });

  it('marks individual fields as touched', () => {
    component.markTouched('name');
    expect(component.nameTouched()).toBeTrue();

    component.markTouched('email');
    expect(component.emailTouched()).toBeTrue();

    component.markTouched('password');
    expect(component.passwordTouched()).toBeTrue();

    component.markTouched('terms');
    expect(component.termsTouched()).toBeTrue();
  });

  it('does not submit when already signed in', async () => {
    fixture.detectChanges();

    component.email.set('alex@example.com');
    component.password.set('secret-password');
    component.alreadySignedIn.set(true);

    await component.onSubmit();

    expect(authState.signIn).not.toHaveBeenCalled();
    expect(authState.signUp).not.toHaveBeenCalled();
  });

  it('disables submit button when loading', () => {
    fixture.detectChanges();
    component.loading.set(true);
    fixture.detectChanges();

    const btn: HTMLButtonElement = fixture.nativeElement.querySelector('.submit-button');
    expect(btn.disabled).toBeTrue();
    expect(btn.textContent).toContain('Loading...');
  });

  it('disables submit button when locked', () => {
    fixture.detectChanges();
    component.retryAfterSeconds.set(60);
    fixture.detectChanges();

    const btn: HTMLButtonElement = fixture.nativeElement.querySelector('.submit-button');
    expect(btn.disabled).toBeTrue();
  });

  it('counts down retryAfterSeconds', () => {
    jasmine.clock().install();
    fixture.detectChanges();
    component.retryAfterSeconds.set(5);
    component['startCountdown']();

    jasmine.clock().tick(2000);

    expect(component.retryAfterSeconds()).toBe(3);

    jasmine.clock().tick(3000);

    expect(component.retryAfterSeconds()).toBeNull();
    jasmine.clock().uninstall();
  });

  it('navigates to forgot-password on clicking Forgot password?', () => {
    fixture.detectChanges();

    const forgotBtn: HTMLButtonElement = fixture.nativeElement.querySelector('.link-button');
    forgotBtn.click();

    expect(router.navigate).toHaveBeenCalledWith(['/forgot-password']);
  });

  it('shows a notification and redirects after three seconds when already authenticated', async () => {
    jasmine.clock().install();
    authState.initialized.set(false);
    let resolveInit: (value: unknown) => void = () => {};
    authState.initialize = jasmine
      .createSpy('initialize')
      .and.callFake(() => new Promise((resolve) => (resolveInit = resolve)));
    authState.isAuthenticated = () => false;

    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Welcome to Yotara');

    authState.isAuthenticated = () => true;
    resolveInit(null);
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(component.alreadySignedIn()).toBeTrue();
    expect(fixture.nativeElement.textContent).toContain("You're already signed in");
    expect(router.navigateByUrl).not.toHaveBeenCalled();

    jasmine.clock().tick(2999);
    expect(router.navigateByUrl).not.toHaveBeenCalled();

    jasmine.clock().tick(1);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/inbox');
    jasmine.clock().uninstall();
  });

  it('does not redirect when authentication resolves after destroy', async () => {
    jasmine.clock().install();
    authState.initialized.set(false);
    let resolveInit: (value: unknown) => void = () => {};
    authState.initialize = jasmine
      .createSpy('initialize')
      .and.callFake(() => new Promise((resolve) => (resolveInit = resolve)));
    authState.isAuthenticated = () => false;

    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    component.ngOnDestroy();

    authState.isAuthenticated = () => true;
    resolveInit(null);
    await Promise.resolve();
    jasmine.clock().tick(3000);

    expect(router.navigateByUrl).not.toHaveBeenCalled();
    jasmine.clock().uninstall();
  });

  it('cancels the delayed authenticated redirect when destroyed', () => {
    jasmine.clock().install();
    authState.initialized.set(true);
    authState.isAuthenticated = () => true;

    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    component.ngOnDestroy();
    jasmine.clock().tick(3000);

    expect(router.navigateByUrl).not.toHaveBeenCalled();
    jasmine.clock().uninstall();
  });

  it('waits for config readiness before submitting', async () => {
    fixture.detectChanges();

    authState.configLoaded = () => false;
    authState.initialize.and.callFake(async () => {
      authState.configLoaded = () => true;
    });

    component.email.set('alex@example.com');
    component.password.set('secret-password');

    await component.onSubmit();

    expect(authState.initialize).toHaveBeenCalled();
    expect(authState.signIn).toHaveBeenCalledWith('alex@example.com', 'secret-password');
  });

  it('signup is blocked with an error when config fails to load', async () => {
    authState.configLoaded = () => false;
    authState.requireEmailVerification = () => true;
    authState.initialize.calls.reset();
    fixture.detectChanges();
    component.toggleMode();

    component.name.set('Alex Rivers');
    component.email.set('alex@example.com');

    await component.onSubmit();

    expect(authState.initialize).toHaveBeenCalledWith({ retryConfig: true });
    expect(authState.signUp).not.toHaveBeenCalled();
    expect(component.error()).toContain('Could not load server settings');
  });

  it('normal login still works even when config fails to load', async () => {
    authState.configLoaded = () => false;
    authState.initialize.calls.reset();
    fixture.detectChanges();

    component.email.set('alex@example.com');
    component.password.set('secret-password');

    await component.onSubmit();

    expect(authState.initialize).toHaveBeenCalled();
    expect(authState.signIn).toHaveBeenCalledWith('alex@example.com', 'secret-password');
  });

  it('selects the email-first signup path when config requires verification', async () => {
    authState.requireEmailVerification = () => true;
    authState.configLoaded = () => true;
    fixture.detectChanges();
    component.toggleMode();

    component.name.set('Alex Rivers');
    component.email.set('alex@example.com');

    await component.onSubmit();

    expect(authState.signUp).toHaveBeenCalledWith(
      'alex@example.com',
      jasmine.stringMatching(/^[0-9a-f]{64}$/),
      'Alex Rivers',
      '',
    );
  });

  it('normal login is available when config has loaded', async () => {
    authState.configLoaded = () => true;
    fixture.detectChanges();

    component.email.set('alex@example.com');
    component.password.set('secret-password');

    await component.onSubmit();

    expect(authState.signIn).toHaveBeenCalledWith('alex@example.com', 'secret-password');
  });

  it('shows the DEV MODE badge on localhost when dev mode is on', () => {
    authState.devMode = () => true;
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('DEV MODE');
  });

  it('hides the DEV MODE badge when dev mode is off', () => {
    authState.devMode = () => false;
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).not.toContain('DEV MODE');
  });

  it('hides the DEV MODE badge on non-localhost hosts even when dev mode is on', () => {
    // The test URL must not advertise dev mode on screen — the hostname gate
    // is a pure function so it can be tested without touching window.location.
    expect(isLocalhostHostname('localhost')).toBeTrue();
    expect(isLocalhostHostname('127.0.0.1')).toBeTrue();
    expect(isLocalhostHostname('::1')).toBeTrue();
    expect(isLocalhostHostname('test.yotara.website')).toBeFalse();
    expect(isLocalhostHostname('yotara.website')).toBeFalse();
  });

  it('renders username-only login, hides signup, maps username, and shows admin notice on Forgot password in local mode', async () => {
    authState.isLocalAccountsMode = () => true;
    authState.signupsDisabled = () => true;
    authState.passwordResetAvailable = () => false;
    authState.resolveLoginIdentifier = (input: string) => {
      const trimmed = input.trim();
      return trimmed.includes('@') ? trimmed : `${trimmed.toLowerCase()}@yotara.local`;
    };
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Private instance');
    expect(text).toContain('Username');
    expect(text).not.toContain('No email is sent');
    expect(text).not.toContain('Create an account');
    expect(text).not.toContain('@yotara.local');

    const usernameInput = fixture.nativeElement.querySelector('#email') as HTMLInputElement;
    expect(usernameInput.type).toBe('text');
    expect(usernameInput.getAttribute('autocomplete')).toBe('username');

    // Clicking Forgot password? stays on the login page and shows the admin notice
    component.goToForgotPassword();
    fixture.detectChanges();
    expect(router.navigate).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain(
      'Contact the local administrator of this instance and ask them to reset the password for you.',
    );

    // Bare username is mapped transparently on submit
    component.email.set('  Admin  ');
    component.password.set('Secret123!');
    await component.onSubmit();
    expect(authState.signIn).toHaveBeenCalledWith('admin@yotara.local', 'Secret123!');

    // Full email passes through verbatim
    authState.signIn.calls.reset();
    component.email.set('alice@example.com');
    component.password.set('Secret123!');
    await component.onSubmit();
    expect(authState.signIn).toHaveBeenCalledWith('alice@example.com', 'Secret123!');
  });

  it('validates usernames and blocks toggleMode in local accounts mode', async () => {
    authState.isLocalAccountsMode = () => true;
    authState.signupsDisabled = () => true;
    authState.passwordResetAvailable = () => false;
    fixture.detectChanges();

    // toggleMode refuses to enter signup when signupsDisabled is true
    component.isLogin.set(false);
    component.toggleMode();
    expect(component.isLogin()).toBeTrue();

    // Empty username
    component.email.set('   ');
    component.password.set('Secret123!');
    await component.onSubmit();
    fixture.detectChanges();
    expect(authState.signIn).not.toHaveBeenCalled();
    expect(component.getFieldError('email')).toBe('Username is required');
    expect(fixture.nativeElement.textContent).toContain('Username is required');

    // Invalid bare username
    component.email.set('bad user!');
    expect(component.getFieldError('email')).toBe('Enter a valid username');

    // Invalid full email vs valid full email
    component.email.set('bad@notadomain');
    expect(component.getFieldError('email')).toBe('Enter a valid email address');
    component.email.set('alice@example.com');
    expect(component.getFieldError('email')).toBeNull();
  });

  it('honors a sanitized internal returnUrl after sign-in and rejects unsafe targets', async () => {
    const queryParamMap = convertToParamMap({ returnUrl: '/settings#integrations' });
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [
        provideMarkdown(),
        { provide: Router, useValue: router },
        { provide: AuthStateService, useValue: authState },
        { provide: LegalContentService, useValue: legalContent },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap } } },
      ],
    }).compileComponents();

    const localFixture = TestBed.createComponent(LoginComponent);
    const localComp = localFixture.componentInstance;
    localFixture.detectChanges();
    localComp.email.set('alice@example.com');
    localComp.password.set('Secret123!');
    await localComp.onSubmit();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/settings#integrations');

    // Query params on an internal settings returnUrl stay intact.
    const setupRoute = TestBed.inject(ActivatedRoute);
    Object.defineProperty(setupRoute, 'snapshot', {
      value: {
        queryParamMap: convertToParamMap({ returnUrl: '/settings?mcpSetup=1#integrations' }),
      },
      configurable: true,
    });
    router.navigateByUrl.calls.reset();
    await localComp.onSubmit();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/settings?mcpSetup=1#integrations');

    // Onboarding always takes precedence over returnUrl.
    router.navigateByUrl.calls.reset();
    authState.getPostAuthRedirectUrl.and.returnValue('/onboarding');
    await localComp.onSubmit();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/onboarding');

    // External, protocol-relative, backslash, and auth-loop targets fall back to default.
    authState.getPostAuthRedirectUrl.and.returnValue('/inbox');
    for (const unsafe of [
      'https://evil.example/settings',
      '//evil.example/settings',
      '/\\evil.example/settings',
      '/login',
      '/reset-password?token=1',
    ]) {
      router.navigateByUrl.calls.reset();
      TestBed.resetTestingModule();
      await TestBed.configureTestingModule({
        imports: [LoginComponent],
        providers: [
          provideMarkdown(),
          { provide: Router, useValue: router },
          { provide: AuthStateService, useValue: authState },
          { provide: LegalContentService, useValue: legalContent },
          {
            provide: ActivatedRoute,
            useValue: { snapshot: { queryParamMap: convertToParamMap({ returnUrl: unsafe }) } },
          },
        ],
      }).compileComponents();

      const unsafeFixture = TestBed.createComponent(LoginComponent);
      const unsafeComp = unsafeFixture.componentInstance;
      unsafeFixture.detectChanges();
      unsafeComp.email.set('alice@example.com');
      unsafeComp.password.set('Secret123!');
      await unsafeComp.onSubmit();
      expect(router.navigateByUrl).toHaveBeenCalledWith('/inbox');
    }
  });
});
