import { ComponentFixture, TestBed } from '@angular/core/testing';
import { VerifyEmailComponent } from './verify-email.component';
import { AuthStateService } from '../../core/services/auth-state.service';
import { StatusService } from '../../core/services/status.service';
import { AuthService } from '@yotara/shared';
import { ActivatedRoute, Router } from '@angular/router';

describe('VerifyEmailComponent', () => {
  let fixture: ComponentFixture<VerifyEmailComponent>;
  let component: VerifyEmailComponent;
  let router: { navigate: jasmine.Spy };
  let status: { success: jasmine.Spy };
  let authState: {
    verifyEmail: jasmine.Spy;
    setPassword: jasmine.Spy;
    user: () => Record<string, unknown> | null;
  };

  beforeEach(async () => {
    router = { navigate: jasmine.createSpy('navigate').and.resolveTo(true) };
    status = { success: jasmine.createSpy('success') };
    authState = {
      verifyEmail: jasmine.createSpy('verifyEmail').and.resolveTo({ error: null }),
      setPassword: jasmine.createSpy('setPassword').and.resolveTo(undefined),
      user: () => null,
    };

    await TestBed.configureTestingModule({
      imports: [VerifyEmailComponent],
      providers: [
        { provide: Router, useValue: router },
        { provide: StatusService, useValue: status },
        { provide: AuthStateService, useValue: authState },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: new Map([['token', 'abc123']]) } },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(VerifyEmailComponent);
    component = fixture.componentInstance;
  });

  it('verifies the token and shows the set-password step', async () => {
    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();

    expect(authState.verifyEmail).toHaveBeenCalledWith('abc123');
    expect(component.state()).toBe('set-password');
  });

  it('shows invalid state when the token is missing', async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [VerifyEmailComponent],
      providers: [
        { provide: Router, useValue: router },
        { provide: StatusService, useValue: status },
        { provide: AuthStateService, useValue: authState },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: new Map() } } },
      ],
    }).compileComponents();

    const f = TestBed.createComponent(VerifyEmailComponent);
    f.detectChanges();
    await Promise.resolve();
    f.detectChanges();

    expect(f.componentInstance.state()).toBe('invalid');
    expect(authState.verifyEmail).not.toHaveBeenCalled();
  });

  function encodePayload(payload: unknown): string {
    const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const body = btoa(JSON.stringify(payload))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    return `${header}.${body}.signature`;
  }

  async function runWithToken(token: string) {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [VerifyEmailComponent],
      providers: [
        { provide: Router, useValue: router },
        { provide: StatusService, useValue: status },
        { provide: AuthStateService, useValue: authState },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: new Map([['token', token]]) } },
        },
      ],
    }).compileComponents();

    const f = TestBed.createComponent(VerifyEmailComponent);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    return f.componentInstance;
  }

  it('shows invalid state when verification fails and profile lookup rejects', async () => {
    const getProfileSpy = spyOn(AuthService, 'getProfile');
    getProfileSpy.and.rejectWith(new Error('no session'));
    authState.verifyEmail.and.resolveTo({ error: { message: 'expired' } });

    const instance = await runWithToken(encodePayload({ email: 'x@example.com' }));

    expect(getProfileSpy).toHaveBeenCalled();
    expect(instance.state()).toBe('invalid');
    expect(instance.error()).toBe('expired');
  });

  it('shows an error state when verifyEmail throws instead of getting stuck', async () => {
    authState.verifyEmail.and.rejectWith(new Error('network down'));
    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();

    // The UI must not remain on "Verifying your email…" — it shows the error.
    expect(component.state()).toBe('invalid');
    expect(component.error()).toContain('network down');
    expect(fixture.nativeElement.textContent).toContain('Back to login');
  });

  it('falls back to a generic message when the thrown error has no message', async () => {
    authState.verifyEmail.and.rejectWith(new Error());
    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();

    expect(component.state()).toBe('invalid');
    expect(component.error()).toContain('Something went wrong verifying your email');
  });

  it('skips password setup and goes to the workspace for an already set-up account', async () => {
    authState.user = () => ({ emailVerified: true, passwordSetupRequired: false });
    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();

    expect(component.state()).toBe('done');
    expect(component.doneMessage()).toContain('already have an account');
    expect(router.navigate).toHaveBeenCalledWith(['/']);
  });

  it('treats a consumed link as success when the matching profile is already verified and set up', async () => {
    spyOn(AuthService, 'getProfile').and.resolveTo({
      user: {
        id: 'u1',
        email: 'x@example.com',
        name: 'X',
        createdAt: 0,
        emailVerified: true,
        passwordSetupRequired: false,
      },
    });
    authState.verifyEmail.and.resolveTo({ error: { message: 'Token already used' } });

    const instance = await runWithToken(encodePayload({ email: 'x@example.com' }));

    expect(instance.state()).toBe('done');
    expect(instance.doneMessage()).toContain('already have an account');
    expect(router.navigate).toHaveBeenCalledWith(['/']);
  });

  it('shows invalid when a verified user opens non-matching, malformed, or non-email tokens', async () => {
    const getProfileSpy = spyOn(AuthService, 'getProfile').and.resolveTo({
      user: {
        id: 'u1',
        email: 'x@example.com',
        name: 'X',
        createdAt: 0,
        emailVerified: true,
        passwordSetupRequired: false,
      },
    });
    authState.verifyEmail.and.resolveTo({ error: { message: 'Invalid token' } });

    const nonJwt = await runWithToken('abc123');
    const emptyPayload = await runWithToken('a..b');
    const badJson = await runWithToken('header.bm90LWpzb24.signature');
    const nonObject = await runWithToken(encodePayload('not-an-object'));
    const changeEmail = await runWithToken(
      encodePayload({ email: 'x@example.com', updateTo: 'new@example.com' }),
    );
    const blankEmail = await runWithToken(encodePayload({ email: '   ' }));
    const missingEmail = await runWithToken(encodePayload({ sub: 'u1' }));

    for (const instance of [
      nonJwt,
      emptyPayload,
      badJson,
      nonObject,
      changeEmail,
      blankEmail,
      missingEmail,
    ]) {
      expect(instance.state()).toBe('invalid');
      expect(instance.error()).toBe('Invalid token');
    }
    expect(getProfileSpy).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('shows invalid when an active verified user opens another user’s expired link', async () => {
    spyOn(AuthService, 'getProfile').and.resolveTo({
      user: {
        id: 'u1',
        email: 'x@example.com',
        name: 'X',
        createdAt: 0,
        emailVerified: true,
        passwordSetupRequired: false,
      },
    });
    authState.verifyEmail.and.resolveTo({ error: { message: 'Token expired' } });

    const instance = await runWithToken(encodePayload({ email: 'other@example.com' }));

    expect(instance.state()).toBe('invalid');
    expect(instance.error()).toBe('Token expired');
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('shows invalid when the matching verified user still has passwordSetupRequired', async () => {
    spyOn(AuthService, 'getProfile').and.resolveTo({
      user: {
        id: 'u1',
        email: 'x@example.com',
        name: 'X',
        createdAt: 0,
        emailVerified: true,
        passwordSetupRequired: true,
      },
    });
    authState.verifyEmail.and.resolveTo({ error: { message: 'Token expired' } });

    const instance = await runWithToken(encodePayload({ email: 'x@example.com' }));

    expect(instance.state()).toBe('invalid');
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('sets the password and navigates to onboarding with a toast', async () => {
    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();

    component.newPassword = 'NewPassword123!';
    await component.setPassword();

    expect(authState.setPassword).toHaveBeenCalledWith('NewPassword123!');
    expect(status.success).toHaveBeenCalledWith('Your email is verified.');
    expect(router.navigate).toHaveBeenCalledWith(['/onboarding']);
  });

  it('does not call setPassword when the password is invalid', async () => {
    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();

    component.newPassword = 'short';
    await component.setPassword();

    expect(authState.setPassword).not.toHaveBeenCalled();
  });
});
