import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { API_TOKEN_SCOPES, type ApiTokenSummary } from '@yotara/shared';
import { ApiTokenService } from '../../../../core/services/api-token.service';
import { AuthStateService } from '../../../../core/services/auth-state.service';
import { LogService } from '../../../../core/services/log.service';
import { SettingsIntegrationsSectionComponent } from './settings-integrations-section.component';

function makeToken(overrides: Partial<ApiTokenSummary> = {}): ApiTokenSummary {
  return {
    id: 'tok-active',
    name: 'Desktop Agent',
    tokenPrefix: 'yt_pat_123456789',
    scopes: [...API_TOKEN_SCOPES],
    lastUsedAt: null,
    expiresAt: '2029-01-01T00:00:00.000Z',
    revokedAt: null,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('SettingsIntegrationsSectionComponent', () => {
  let fixture: ComponentFixture<SettingsIntegrationsSectionComponent>;
  let tokensSignal: ReturnType<typeof signal<ApiTokenSummary[]>>;
  let loadingSignal: ReturnType<typeof signal<boolean>>;
  let configLoadedSignal: ReturnType<typeof signal<boolean>>;
  let configLoadFailedSignal: ReturnType<typeof signal<boolean>>;
  let mcpAvailableSignal: ReturnType<typeof signal<boolean>>;
  let userSignal: ReturnType<
    typeof signal<{ id: string; timezone: string | null; mcpEnabled: boolean }>
  >;
  let sessionSignal: ReturnType<typeof signal<{ createdAt: Date | string } | null>>;
  let routeQueryParamMap: ReturnType<typeof convertToParamMap>;
  let updateProfileSpy: jasmine.Spy;
  let signOutSpy: jasmine.Spy;
  let loadTokensSpy: jasmine.Spy;
  let createTokenSpy: jasmine.Spy;
  let revokeTokenSpy: jasmine.Spy;
  let navigateSpy: jasmine.Spy;

  async function render() {
    fixture = TestBed.createComponent(SettingsIntegrationsSectionComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    tokensSignal = signal<ApiTokenSummary[]>([]);
    loadingSignal = signal(false);
    configLoadedSignal = signal(true);
    configLoadFailedSignal = signal(false);
    mcpAvailableSignal = signal(true);
    userSignal = signal({
      id: 'user-1',
      timezone: 'Asia/Kolkata' as string | null,
      mcpEnabled: false,
    });
    sessionSignal = signal<{ createdAt: Date | string } | null>({
      createdAt: new Date().toISOString(),
    });
    routeQueryParamMap = convertToParamMap({});

    updateProfileSpy = jasmine.createSpy('updateProfile').and.callFake(async (payload) => {
      if (typeof payload.mcpEnabled === 'boolean') {
        userSignal.update((current) => ({ ...current, mcpEnabled: payload.mcpEnabled }));
      }
      return { user: userSignal() };
    });
    signOutSpy = jasmine.createSpy('signOut').and.resolveTo();
    loadTokensSpy = jasmine.createSpy('loadTokens').and.resolveTo([]);
    createTokenSpy = jasmine.createSpy('createToken').and.resolveTo({
      token: makeToken({ id: 'tok-new', name: 'Claude Desktop' }),
      secret: 'yt_pat_once_only_secret',
    });
    revokeTokenSpy = jasmine.createSpy('revokeToken').and.callFake(async (id: string) => {
      tokensSignal.update((list) =>
        list.map((t) => (t.id === id ? { ...t, revokedAt: '2026-12-01T00:00:00.000Z' } : t)),
      );
      return { ok: true as const };
    });
    navigateSpy = jasmine.createSpy('navigate').and.resolveTo(true);

    await TestBed.configureTestingModule({
      imports: [SettingsIntegrationsSectionComponent],
      providers: [
        {
          provide: ApiTokenService,
          useValue: {
            tokens: tokensSignal,
            loading: loadingSignal,
            loadTokens: loadTokensSpy,
            createToken: createTokenSpy,
            revokeToken: revokeTokenSpy,
          },
        },
        {
          provide: AuthStateService,
          useValue: {
            user: userSignal,
            session: sessionSignal,
            configLoaded: configLoadedSignal,
            configLoadFailed: configLoadFailedSignal,
            mcpAvailable: mcpAvailableSignal,
            updateProfile: updateProfileSpy,
            signOut: signOutSpy,
          },
        },
        { provide: Router, useValue: { navigate: navigateSpy } },
        {
          provide: ActivatedRoute,
          useValue: {
            get snapshot() {
              return { queryParamMap: routeQueryParamMap };
            },
          },
        },
        { provide: LogService, useValue: { error: jasmine.createSpy('error') } },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('shows admin disabled notice when mcpAvailable is false and keeps REST tokens visible', async () => {
    mcpAvailableSignal.set(false);
    tokensSignal.set([makeToken()]);
    await render();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Disabled by admin');
    expect(text).toContain('disabled by your instance administrator');
    expect(text).toContain('Desktop Agent');
    expect(text).not.toContain('Enable MCP');
    const badge: unknown = fixture.nativeElement.querySelector('.experimental-badge');
    expect(badge instanceof HTMLElement ? badge.textContent?.trim() : null).toBe('Experimental');
  });

  it('walks through the 3-step enable wizard, sends explicit null expiry, reveals secret once, and clears on Done', async () => {
    await render();

    const enableBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => (b as HTMLButtonElement).textContent?.trim() === 'Enable MCP',
    ) as HTMLButtonElement;
    enableBtn.click();
    fixture.detectChanges();

    const continueBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => (b as HTMLButtonElement).textContent?.trim() === 'Enable MCP & continue',
    ) as HTMLButtonElement;
    continueBtn.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(updateProfileSpy).toHaveBeenCalledWith({ mcpEnabled: true });

    const nameInput = fixture.nativeElement.querySelector(
      'input[aria-label="Token name"]',
    ) as HTMLInputElement;
    nameInput.value = 'Claude Desktop';
    nameInput.dispatchEvent(new Event('input'));

    const expirySelect = fixture.nativeElement.querySelector(
      'select[aria-label="Token expiration"]',
    ) as HTMLSelectElement;
    expirySelect.value = 'never';
    expirySelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    const form = fixture.nativeElement.querySelector('form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(createTokenSpy).toHaveBeenCalledWith({
      name: 'Claude Desktop',
      scopes: [...API_TOKEN_SCOPES],
      expiresInDays: null,
    });
    expect(fixture.nativeElement.textContent).toContain('yt_pat_once_only_secret');
    expect(fixture.nativeElement.textContent).toContain('http://localhost:3000/mcp');

    const doneBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => (b as HTMLButtonElement).textContent?.trim() === 'Done',
    ) as HTMLButtonElement;
    doneBtn.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('have not copied this token yet');
    const discardBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => (b as HTMLButtonElement).textContent?.includes('Discard & close'),
    ) as HTMLButtonElement;
    discardBtn.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).not.toContain('yt_pat_once_only_secret');
    expect(fixture.nativeElement.textContent).toContain('<YOUR_TOKEN>');
  });

  it('shows inline fresh-session 403 prompt on create and navigates to login when clicked', async () => {
    userSignal.set({ id: 'user-1', timezone: 'UTC', mcpEnabled: true });
    createTokenSpy.and.rejectWith(new HttpErrorResponse({ status: 403 }));
    await render();

    const addBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => (b as HTMLButtonElement).textContent?.trim() === 'Add token',
    ) as HTMLButtonElement;
    addBtn.click();
    fixture.detectChanges();

    const nameInput = fixture.nativeElement.querySelector(
      'input[aria-label="Token name"]',
    ) as HTMLInputElement;
    nameInput.value = 'Test';
    nameInput.dispatchEvent(new Event('input'));

    const form = fixture.nativeElement.querySelector('form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('please sign in again');
    const signInBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => (b as HTMLButtonElement).textContent?.trim() === 'Sign in again',
    ) as HTMLButtonElement;
    signInBtn.click();
    await fixture.whenStable();

    expect(signOutSpy).toHaveBeenCalled();
    expect(navigateSpy).toHaveBeenCalledWith(['/login'], {
      queryParams: { returnUrl: '/settings?mcpSetup=1#integrations' },
    });
  });

  it('renders Active/Expired/Revoked badges, confirms revoke, and links to #workflow timezone', async () => {
    tokensSignal.set([
      makeToken({ id: 't1', name: 'Active one' }),
      makeToken({ id: 't2', name: 'Expired one', expiresAt: '2020-01-01T00:00:00.000Z' }),
      makeToken({ id: 't3', name: 'Revoked one', revokedAt: '2026-11-01T00:00:00.000Z' }),
    ]);
    await render();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Active');
    expect(text).toContain('Expired');
    expect(text).toContain('Revoked');
    expect(text).toContain('Asia/Kolkata');

    const tzBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => (b as HTMLButtonElement).textContent?.trim() === 'Change in Workflow',
    ) as HTMLButtonElement;
    tzBtn.click();
    expect(navigateSpy).toHaveBeenCalledWith(['/settings'], { fragment: 'workflow' });

    const revokeBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => (b as HTMLButtonElement).textContent?.trim() === 'Revoke',
    ) as HTMLButtonElement;
    revokeBtn.click();
    fixture.detectChanges();

    const confirmBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => (b as HTMLButtonElement).textContent?.trim() === 'Confirm revoke',
    ) as HTMLButtonElement;
    confirmBtn.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(revokeTokenSpy).toHaveBeenCalledWith('t1');
  });

  it('disables MCP and revokes active tokens when requested', async () => {
    userSignal.set({ id: 'user-1', timezone: 'UTC', mcpEnabled: true });
    tokensSignal.set([makeToken({ id: 't1', name: 'One' }), makeToken({ id: 't2', name: 'Two' })]);
    await render();

    const disableBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => (b as HTMLButtonElement).textContent?.trim() === 'Disable MCP',
    ) as HTMLButtonElement;
    disableBtn.click();
    fixture.detectChanges();

    const disableAndRevokeBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => (b as HTMLButtonElement).textContent?.includes('Disable & revoke 2 active'),
    ) as HTMLButtonElement;
    disableAndRevokeBtn.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(updateProfileSpy).toHaveBeenCalledWith({ mcpEnabled: false });
    expect(revokeTokenSpy).toHaveBeenCalledWith('t1');
    expect(revokeTokenSpy).toHaveBeenCalledWith('t2');
  });

  it('distinguishes loading and config-load failure from admin-disabled MCP', async () => {
    configLoadedSignal.set(false);
    mcpAvailableSignal.set(false);
    await render();
    expect(fixture.nativeElement.textContent).toContain('Checking…');
    expect(fixture.nativeElement.textContent).not.toContain('Disabled by admin');
    expect(fixture.nativeElement.textContent).not.toContain('Enable MCP');

    configLoadFailedSignal.set(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Unavailable');
    expect(fixture.nativeElement.textContent).toContain('Could not verify whether MCP is enabled');
    expect(fixture.nativeElement.textContent).not.toContain('Disabled by admin');
  });

  it('shows clipboard errors inline on the enabled-state config snippet', async () => {
    userSignal.set({ id: 'user-1', timezone: 'UTC', mcpEnabled: true });
    spyOn(navigator.clipboard, 'writeText').and.rejectWith(new Error('denied'));
    await render();

    const copyBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => (b as HTMLButtonElement).textContent?.trim() === 'Copy config',
    ) as HTMLButtonElement;
    copyBtn.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Could not copy automatically');
  });

  it('reports partial progress when disable-and-revoke fails mid-way', async () => {
    userSignal.set({ id: 'user-1', timezone: 'UTC', mcpEnabled: true });
    tokensSignal.set([makeToken({ id: 't1', name: 'One' }), makeToken({ id: 't2', name: 'Two' })]);
    let calls = 0;
    revokeTokenSpy.and.callFake(async () => {
      calls += 1;
      if (calls === 2) {
        throw new HttpErrorResponse({ status: 500 });
      }
      return { ok: true as const };
    });
    await render();

    const disableBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => (b as HTMLButtonElement).textContent?.trim() === 'Disable MCP',
    ) as HTMLButtonElement;
    disableBtn.click();
    fixture.detectChanges();

    const disableAndRevokeBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => (b as HTMLButtonElement).textContent?.includes('Disable & revoke 2 active'),
    ) as HTMLButtonElement;
    disableAndRevokeBtn.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain(
      'MCP was disabled and 1 of 2 tokens were revoked',
    );
  });

  it('routes 401 session expiry to Sign in again and stays on page when signOut fails', async () => {
    userSignal.set({ id: 'user-1', timezone: 'UTC', mcpEnabled: true });
    createTokenSpy.and.rejectWith(new HttpErrorResponse({ status: 401 }));
    signOutSpy.and.rejectWith(new Error('network'));
    await render();

    const addBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => b instanceof HTMLButtonElement && b.textContent?.trim() === 'Add token',
    );
    if (addBtn instanceof HTMLButtonElement) {
      addBtn.click();
    }
    fixture.detectChanges();

    const nameInput = fixture.nativeElement.querySelector('input[aria-label="Token name"]');
    if (nameInput instanceof HTMLInputElement) {
      nameInput.value = 'Expired Session';
      nameInput.dispatchEvent(new Event('input'));
    }
    const form = fixture.nativeElement.querySelector('form');
    if (form instanceof HTMLFormElement) {
      form.dispatchEvent(new Event('submit'));
    }
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('please sign in again');
    const signInBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => b instanceof HTMLButtonElement && b.textContent?.trim() === 'Sign in again',
    );
    if (signInBtn instanceof HTMLButtonElement) {
      signInBtn.click();
    }
    await fixture.whenStable();
    fixture.detectChanges();

    expect(signOutSpy).toHaveBeenCalled();
    expect(navigateSpy).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Could not sign out cleanly');
  });

  it('keeps tokens visible and supports Retry when initial load fails', async () => {
    loadTokensSpy.and.rejectWith(new Error('boom'));
    tokensSignal.set([makeToken({ id: 't-new', name: 'Newly created' })]);
    await render();

    expect(fixture.nativeElement.textContent).toContain('Could not load API tokens');
    expect(fixture.nativeElement.textContent).toContain('Newly created');

    loadTokensSpy.and.resolveTo([makeToken({ id: 't-new', name: 'Newly created' })]);
    const retryBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => b instanceof HTMLButtonElement && b.textContent?.trim() === 'Retry',
    );
    if (retryBtn instanceof HTMLButtonElement) {
      retryBtn.click();
    }
    await fixture.whenStable();
    fixture.detectChanges();

    expect(loadTokensSpy).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.textContent).not.toContain('Could not load API tokens');
  });

  it('offers Revoke & close on an uncopied secret and revokes the new token before closing', async () => {
    userSignal.set({ id: 'user-1', timezone: 'UTC', mcpEnabled: true });
    await render();

    const addBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => b instanceof HTMLButtonElement && b.textContent?.trim() === 'Add token',
    );
    if (addBtn instanceof HTMLButtonElement) {
      addBtn.click();
    }
    fixture.detectChanges();

    const nameInput = fixture.nativeElement.querySelector('input[aria-label="Token name"]');
    if (nameInput instanceof HTMLInputElement) {
      nameInput.value = 'Mistake';
      nameInput.dispatchEvent(new Event('input'));
    }
    const form = fixture.nativeElement.querySelector('form');
    if (form instanceof HTMLFormElement) {
      form.dispatchEvent(new Event('submit'));
    }
    await fixture.whenStable();
    fixture.detectChanges();

    const doneBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => b instanceof HTMLButtonElement && b.textContent?.trim() === 'Done',
    );
    if (doneBtn instanceof HTMLButtonElement) {
      doneBtn.click();
    }
    fixture.detectChanges();

    const revokeCloseBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => b instanceof HTMLButtonElement && b.textContent?.includes('Revoke & close'),
    );
    if (revokeCloseBtn instanceof HTMLButtonElement) {
      revokeCloseBtn.click();
    }
    await fixture.whenStable();
    fixture.detectChanges();

    expect(revokeTokenSpy).toHaveBeenCalledOnceWith('tok-new');
    expect(fixture.nativeElement.textContent).not.toContain('yt_pat_once_only_secret');
  });

  it('shows MCP client compatibility limits and links to the in-app setup guide', async () => {
    await render();

    const text = fixture.nativeElement.textContent ?? '';
    expect(text).toContain('Codex CLI / ChatGPT desktop');
    expect(text).toContain('OAuth planned');

    const guideBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => b instanceof HTMLButtonElement && b.textContent?.trim() === 'Setup guide',
    );
    if (guideBtn instanceof HTMLButtonElement) {
      guideBtn.click();
    }
    expect(navigateSpy).toHaveBeenCalledWith(['/help', 'integrations-and-mcp']);
  });

  it('prompts for re-auth upfront on a stale session before enabling MCP', async () => {
    sessionSignal.set({
      createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(),
    });
    await render();

    const enableBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => b instanceof HTMLButtonElement && b.textContent?.trim() === 'Enable MCP',
    );
    if (enableBtn instanceof HTMLButtonElement) {
      enableBtn.click();
    }
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('No token has been created yet');
    const continueBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) =>
        b instanceof HTMLButtonElement && b.textContent?.trim() === 'Enable MCP & continue',
    ) as HTMLButtonElement | undefined;
    expect(continueBtn?.disabled).toBeTrue();
    expect(updateProfileSpy).not.toHaveBeenCalled();

    const signInBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => b instanceof HTMLButtonElement && b.textContent?.trim() === 'Sign in again',
    );
    if (signInBtn instanceof HTMLButtonElement) {
      signInBtn.click();
    }
    await fixture.whenStable();

    expect(signOutSpy).toHaveBeenCalled();
    expect(navigateSpy).toHaveBeenCalledWith(['/login'], {
      queryParams: { returnUrl: '/settings?mcpSetup=1#integrations' },
    });
  });

  it('prompts for re-auth upfront on Step 2 and disables token inputs on a stale session', async () => {
    userSignal.set({ id: 'user-1', timezone: 'UTC', mcpEnabled: true });
    sessionSignal.set({
      createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(),
    });
    await render();

    const addBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => b instanceof HTMLButtonElement && b.textContent?.trim() === 'Add token',
    );
    if (addBtn instanceof HTMLButtonElement) {
      addBtn.click();
    }
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('No token has been created yet');
    const nameInput = fixture.nativeElement.querySelector(
      'input[aria-label="Token name"]',
    ) as HTMLInputElement | null;
    const submitBtn = fixture.nativeElement.querySelector(
      'button[type="submit"]',
    ) as HTMLButtonElement | null;
    expect(nameInput?.disabled).toBeTrue();
    expect(submitBtn?.disabled).toBeTrue();
    expect(createTokenSpy).not.toHaveBeenCalled();
  });

  it('auto-reopens the wizard at Step 2 after re-auth when mcpSetup=1 and mcpEnabled is true', async () => {
    userSignal.set({ id: 'user-1', timezone: 'UTC', mcpEnabled: true });
    routeQueryParamMap = convertToParamMap({ mcpSetup: '1' });
    await render();

    expect(fixture.nativeElement.textContent).toContain('Create a personal access token');
    expect(navigateSpy).toHaveBeenCalledWith(
      [],
      jasmine.objectContaining({
        queryParams: { mcpSetup: null },
        queryParamsHandling: 'merge',
        fragment: 'integrations',
        replaceUrl: true,
      }),
    );
  });

  it('auto-reopens the wizard at Step 1 after re-auth when mcpSetup=1 and mcpEnabled is false', async () => {
    userSignal.set({ id: 'user-1', timezone: 'UTC', mcpEnabled: false });
    routeQueryParamMap = convertToParamMap({ mcpSetup: '1' });
    await render();

    expect(fixture.nativeElement.textContent).toContain('Enable MCP access for your account');
    expect(navigateSpy).toHaveBeenCalledWith(
      [],
      jasmine.objectContaining({
        queryParams: { mcpSetup: null },
        replaceUrl: true,
      }),
    );
  });

  it('refreshes the clock before enabling MCP when the 24h boundary passes between ticks', async () => {
    const startMs = Date.parse('2026-12-31T12:00:00.000Z');
    const createdAt = new Date(startMs - (24 * 60 * 60 * 1000 - 10_000)).toISOString();
    const dateNowSpy = spyOn(Date, 'now').and.returnValue(startMs);
    sessionSignal.set({ createdAt });
    await render();

    const enableBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => b instanceof HTMLButtonElement && b.textContent?.trim() === 'Enable MCP',
    );
    if (enableBtn instanceof HTMLButtonElement) {
      enableBtn.click();
    }
    fixture.detectChanges();

    // Advance 20s past the 24h mark without waiting for the 60s interval tick.
    dateNowSpy.and.returnValue(startMs + 20_000);
    const continueBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) =>
        b instanceof HTMLButtonElement && b.textContent?.trim() === 'Enable MCP & continue',
    );
    if (continueBtn instanceof HTMLButtonElement) {
      continueBtn.click();
    }
    await fixture.whenStable();
    fixture.detectChanges();

    expect(updateProfileSpy).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('No token has been created yet');
  });

  it('refreshes the clock before creating a token when the 24h boundary passes between ticks', async () => {
    const startMs = Date.parse('2026-12-31T12:00:00.000Z');
    const createdAt = new Date(startMs - (24 * 60 * 60 * 1000 - 10_000));
    const dateNowSpy = spyOn(Date, 'now').and.returnValue(startMs);
    userSignal.set({ id: 'user-1', timezone: 'UTC', mcpEnabled: true });
    sessionSignal.set({ createdAt });
    await render();

    const addBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => b instanceof HTMLButtonElement && b.textContent?.trim() === 'Add token',
    );
    if (addBtn instanceof HTMLButtonElement) {
      addBtn.click();
    }
    fixture.detectChanges();

    dateNowSpy.and.returnValue(startMs + 20_000);
    const form = fixture.nativeElement.querySelector('form');
    if (form instanceof HTMLFormElement) {
      form.dispatchEvent(new Event('submit'));
    }
    await fixture.whenStable();
    fixture.detectChanges();

    expect(createTokenSpy).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('No token has been created yet');
  });

  it('waits for config to load before reopening mcpSetup=rest and preserves rest mode on re-auth', async () => {
    configLoadedSignal.set(false);
    mcpAvailableSignal.set(false);
    sessionSignal.set({ createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) });
    routeQueryParamMap = convertToParamMap({ mcpSetup: 'rest' });
    await render();

    expect(fixture.nativeElement.textContent).not.toContain('Create a personal access token');

    configLoadedSignal.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Create a personal access token');
    expect(fixture.nativeElement.textContent).toContain('No token has been created yet');

    const signInBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => b instanceof HTMLButtonElement && b.textContent?.trim() === 'Sign in again',
    );
    if (signInBtn instanceof HTMLButtonElement) {
      signInBtn.click();
    }
    await fixture.whenStable();

    expect(navigateSpy).toHaveBeenCalledWith(['/login'], {
      queryParams: { returnUrl: '/settings?mcpSetup=rest#integrations' },
    });
  });

  it('treats missing or unparseable session timestamps as non-stale on the client', async () => {
    sessionSignal.set(null);
    await render();
    const enableBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) => b instanceof HTMLButtonElement && b.textContent?.trim() === 'Enable MCP',
    );
    if (enableBtn instanceof HTMLButtonElement) {
      enableBtn.click();
    }
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('No token has been created yet');

    sessionSignal.set({ createdAt: 'not-a-date' });
    fixture.detectChanges();
    const continueBtn = Array.from(fixture.nativeElement.querySelectorAll('button')).find(
      (b: unknown) =>
        b instanceof HTMLButtonElement && b.textContent?.trim() === 'Enable MCP & continue',
    ) as HTMLButtonElement | undefined;
    expect(continueBtn?.disabled).toBeFalse();
  });
});
