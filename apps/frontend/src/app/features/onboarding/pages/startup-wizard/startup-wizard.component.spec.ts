import { signal, type WritableSignal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, type ParamMap } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { RequestError } from '@yotara/shared';
import type { Theme } from '../../../../core/constants/themes';
import { AuthStateService } from '../../../../core/services/auth-state.service';
import { LogService } from '../../../../core/services/log.service';
import { NotificationService } from '../../../../core/services/notification.service';
import { PreferencesStore } from '../../../../core/services/preferences-store.service';
import { StatusService } from '../../../../core/services/status.service';
import { TaskService } from '../../../../core/services/task.service';
import { ThemeService } from '../../../../core/services/theme.service';
import { CalendarService } from '../../../../core/services/calendar.service';
import { StartupWizardComponent } from './startup-wizard.component';

interface MockUser {
  id: string;
  name: string;
  email: string;
  image?: string | null;
  workspaceMode?: 'personal' | 'team' | null;
  onboardingCompleted?: boolean;
  archiveAutoDelete?: boolean;
  captureBehavior?: 'quick' | 'capture' | null;
}

interface MockDraft {
  step?: string;
  theme?: string;
  showLabelNames?: boolean;
  colorFirstLabels?: boolean;
  captureBehavior?: 'quick' | 'capture';
  archiveAutoDelete?: boolean;
  askBeforeComplete?: boolean;
  actionNotifications?: boolean;
  desktopNotifications?: boolean;
  dailyInsights?: boolean;
  showLoginTips?: boolean;
  starterProjects?: unknown[];
  starterLabels?: unknown[];
}

const DRAFT_KEY = 'yotara_wizard_draft:user-1';

describe('StartupWizardComponent', () => {
  let fixture: ComponentFixture<StartupWizardComponent>;
  let component: StartupWizardComponent;
  let router: jasmine.SpyObj<Router>;
  let routeParams: BehaviorSubject<ParamMap>;
  let userSignal: WritableSignal<MockUser | null>;
  let userIdSignal: WritableSignal<string | null>;
  let authState: {
    user: WritableSignal<MockUser | null>;
    currentUserId: WritableSignal<string | null>;
    completeOnboarding: jasmine.Spy;
    signOut: jasmine.Spy;
    getPostAuthRedirectUrl: jasmine.Spy;
  };
  let themeSignal: WritableSignal<Theme>;
  let themeService: { theme: WritableSignal<Theme>; setTheme: jasmine.Spy };
  let permissionSignal: WritableSignal<NotificationPermission>;
  let notificationService: {
    isSupported: boolean;
    permission: WritableSignal<NotificationPermission>;
    requestPermission: jasmine.Spy;
  };
  let logService: { error: jasmine.Spy; warn: jasmine.Spy };
  let taskService: { createTask: jasmine.Spy; importData: jasmine.Spy };
  let statusService: { show: jasmine.Spy };
  let preferences: PreferencesStore;

  function checkbox(checked: boolean): Event {
    return { target: { checked } } as unknown as Event;
  }

  function select(value: string): Event {
    return { target: { value } } as unknown as Event;
  }

  function input(value: string): Event {
    return { target: { value } } as unknown as Event;
  }

  async function create(
    options: {
      query?: Record<string, string>;
      storedDraft?: { savedAt: number; draft: MockDraft };
      theme?: Theme;
      user?: Partial<MockUser>;
      skipCompleteConfirm?: boolean;
    } = {},
  ): Promise<void> {
    localStorage.clear();

    if (options.skipCompleteConfirm !== undefined) {
      localStorage.setItem('yotara_skipCompleteConfirm', String(options.skipCompleteConfirm));
    }

    if (options.storedDraft) {
      localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({
          version: 2,
          savedAt: options.storedDraft.savedAt,
          draft: options.storedDraft.draft,
        }),
      );
    }

    router = jasmine.createSpyObj<Router>('Router', ['navigate', 'navigateByUrl']);
    router.navigate.and.resolveTo(true);
    router.navigateByUrl.and.resolveTo(true);

    routeParams = new BehaviorSubject<ParamMap>(convertToParamMap(options.query ?? {}));
    const route = {
      snapshot: { queryParamMap: routeParams.value },
      queryParamMap: routeParams.asObservable(),
    };

    userSignal = signal<MockUser | null>({
      id: 'user-1',
      name: 'Jordan Doe',
      email: 'jordan@example.com',
      image: null,
      archiveAutoDelete: true,
      captureBehavior: 'quick',
      ...options.user,
    });
    userIdSignal = signal<string | null>('user-1');
    authState = {
      user: userSignal,
      currentUserId: userIdSignal,
      completeOnboarding: jasmine.createSpy('completeOnboarding').and.resolveTo(undefined),
      signOut: jasmine.createSpy('signOut').and.resolveTo(undefined),
      getPostAuthRedirectUrl: jasmine.createSpy('getPostAuthRedirectUrl').and.returnValue('/inbox'),
    };

    themeSignal = signal<Theme>(options.theme ?? 'light-forest');
    themeService = {
      theme: themeSignal,
      setTheme: jasmine
        .createSpy('setTheme')
        .and.callFake((theme: Theme) => themeSignal.set(theme)),
    };

    permissionSignal = signal<NotificationPermission>('granted');
    notificationService = {
      isSupported: true,
      permission: permissionSignal,
      requestPermission: jasmine.createSpy('requestPermission').and.resolveTo('granted'),
    };

    logService = {
      error: jasmine.createSpy('error'),
      warn: jasmine.createSpy('warn'),
    };

    taskService = {
      createTask: jasmine.createSpy('createTask').and.resolveTo({}),
      importData: jasmine.createSpy('importData').and.resolveTo({
        created: { projects: 0, sections: 0, labels: 0, tasks: 0 },
        matched: { projects: 0, sections: 0, labels: 0 },
        warnings: [],
      }),
    };

    statusService = { show: jasmine.createSpy('show') };

    await TestBed.configureTestingModule({
      imports: [StartupWizardComponent],
      providers: [
        PreferencesStore,
        { provide: AuthStateService, useValue: authState },
        { provide: Router, useValue: router },
        { provide: ActivatedRoute, useValue: route },
        { provide: ThemeService, useValue: themeService },
        { provide: NotificationService, useValue: notificationService },
        { provide: LogService, useValue: logService },
        { provide: TaskService, useValue: taskService },
        { provide: StatusService, useValue: statusService },
        {
          provide: CalendarService,
          useValue: {
            sources: signal([]),
            events: signal([]),
            loadSources: jasmine.createSpy().and.resolveTo([]),
            loadEvents: jasmine.createSpy().and.resolveTo([]),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(StartupWizardComponent);
    component = fixture.componentInstance;
    preferences = TestBed.inject(PreferencesStore);
    fixture.detectChanges();
  }

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.resetTestingModule();
  });

  it('renders the welcome step and a six-step indicator', async () => {
    await create();

    expect(component.steps.length).toBe(6);
    expect(fixture.nativeElement.textContent).toContain('Welcome, Jordan');
    expect(fixture.nativeElement.textContent).toContain('Signed in as jordan@example.com');

    const dots = fixture.nativeElement.querySelectorAll('.progress-dot-button');
    expect(dots.length).toBe(6);
    expect(dots[0].getAttribute('aria-current')).toBe('step');
    expect(fixture.nativeElement.querySelector('.sr-only[aria-live="polite"]')).not.toBeNull();
  });

  it('offers an optional calendar connect dialog on Ready without persisting its URL', async () => {
    await create({ query: { step: 'ready' } });
    expect(component.steps).toHaveSize(6);
    expect(fixture.nativeElement.textContent).toContain(
      'See your calendar next to your tasks (optional)',
    );

    (
      fixture.nativeElement.querySelector('.calendar-connect-card button') as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeTruthy();

    const url = fixture.nativeElement.querySelector(
      '.calendar-dialog input[type="url"]',
    ) as HTMLInputElement;
    url.value = 'https://example.test/private-secret.ics';
    url.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    expect(localStorage.getItem(DRAFT_KEY)).not.toContain('private-secret.ics');

    (fixture.nativeElement.querySelector('.calendar-skip') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();
    expect(component.step()).toBe('ready');
  });

  it('completes onboarding and navigates to /settings#calendars when opening calendar settings', async () => {
    await create({ query: { step: 'ready' } });

    component.openCalendarSettings();
    await fixture.whenStable();

    expect(authState.completeOnboarding).toHaveBeenCalledTimes(1);
    expect(router.navigateByUrl).toHaveBeenCalledOnceWith('/settings#calendars');
    expect(router.navigate).not.toHaveBeenCalledWith(['/app/settings']);
  });

  it('initializes defaults from PreferencesStore, ThemeService, and the user', async () => {
    await create({
      theme: 'coastal-calm',
      user: { archiveAutoDelete: false, captureBehavior: 'capture' },
    });

    expect(component.draft().theme).toBe('coastal-calm');
    expect(component.draft().captureBehavior).toBe('capture');
    expect(component.draft().archiveAutoDelete).toBeFalse();
    expect(component.draft().showLabelNames).toBeTrue();
    expect(component.draft().colorFirstLabels).toBeFalse();
    expect(component.draft().askBeforeComplete).toBeTrue();
    expect(component.draft().dailyInsights).toBeTrue();
    expect(component.draft().showLoginTips).toBeTrue();
    expect(component.draft().starterProjects.length).toBe(7);
    expect(component.draft().starterLabels.length).toBe(6);
    expect(component.draft().starterProjects.every((project) => project.selected)).toBeTrue();
    expect(component.draft().starterLabels.every((label) => label.selected)).toBeTrue();
  });

  it('initializes askBeforeComplete to false when skipCompleteConfirm is already enabled in preferences', async () => {
    await create({ skipCompleteConfirm: true });

    expect(component.draft().askBeforeComplete).toBeFalse();
  });

  it('advances and retreats without losing choices', async () => {
    await create();

    component.selectTheme('dark-forest');
    component.setShowLabelNames(checkbox(false));
    component.goNext();
    component.goNext();

    expect(component.step()).toBe('defaults');
    expect(component.draft().theme).toBe('dark-forest');
    expect(component.draft().showLabelNames).toBeFalse();

    component.goBack();

    expect(component.step()).toBe('look');
    expect(component.draft().theme).toBe('dark-forest');
  });

  it('applies a theme immediately through ThemeService', async () => {
    await create();

    component.selectTheme('ember-hearth');

    expect(themeService.setTheme).toHaveBeenCalledWith('ember-hearth');
    expect(component.draft().theme).toBe('ember-hearth');
  });

  it('completes with one profile patch, writes local choices, and clears the draft', async () => {
    await create();

    component.selectTheme('dark-forest');
    component.setShowLabelNames(checkbox(false));
    component.setColorFirstLabels(checkbox(true));
    component.setCaptureBehavior(select('capture'));
    component.setArchiveAutoDelete(checkbox(false));
    component.setAskBeforeComplete(checkbox(true));
    component.setActionNotifications(checkbox(false));
    await component.setDesktopNotifications(checkbox(true));
    component.setDailyInsights(checkbox(false));
    component.setShowLoginTips(checkbox(false));

    expect(localStorage.getItem(DRAFT_KEY)).not.toBeNull();

    await component.complete();

    const [mode, payload] = authState.completeOnboarding.calls.mostRecent().args as [
      string,
      {
        archiveAutoDelete?: boolean;
        captureBehavior?: string;
        starterContent: {
          projects: { name: string }[];
          labels: { name: string }[];
        };
        image?: string | null;
      },
    ];
    expect(mode).toBe('personal');
    expect(payload.archiveAutoDelete).toBeFalse();
    expect(payload.captureBehavior).toBe('capture');
    expect(payload.starterContent.projects.length).toBe(7);
    expect(payload.starterContent.labels.length).toBe(6);
    expect(payload.image).toBeUndefined();
    expect(preferences.showLabelNames()).toBeFalse();
    expect(preferences.colorFirstLabels()).toBeTrue();
    expect(preferences.skipCompleteConfirm()).toBeFalse();
    expect(preferences.actionNotifications()).toBeFalse();
    expect(preferences.desktopNotifications()).toBeTrue();
    expect(preferences.insightDismissed()).toBeTrue();
    expect(preferences.loginTipDismissed()).toBeTrue();
    expect(localStorage.getItem('yotara_loginTipDismissed')).toBe('true');
    expect(preferences.workspaceType()).toBe('personal');
    expect(preferences.onboardingCompleted()).toBeTrue();
    expect(themeService.setTheme).toHaveBeenCalledWith('dark-forest');
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(router.navigateByUrl).toHaveBeenCalledOnceWith('/inbox');
  });

  it('skip completes with an empty starter selection', async () => {
    await create();
    const completeSpy = spyOn(component, 'complete').and.resolveTo();

    component.skip();

    expect(completeSpy).toHaveBeenCalled();
    expect(component.draft().starterProjects.every((project) => !project.selected)).toBeTrue();
    expect(component.draft().starterLabels.every((label) => !label.selected)).toBeTrue();
    expect(component.draft().firstTaskTitle).toBe('');
  });

  it('persists the login-tip choice and still suppresses the first-session tip', async () => {
    await create();

    // Default choice: login tips stay on for later sessions.
    await component.complete();

    expect(preferences.loginTipDismissed()).toBeTrue();
    expect(localStorage.getItem('yotara_loginTipDismissed')).toBe('false');
  });

  it('deselecting a default project removes it from the payload', async () => {
    await create();

    component.toggleProject('Work', checkbox(false));
    await component.complete();

    const [, payload] = authState.completeOnboarding.calls.mostRecent().args as [
      string,
      { starterContent: { projects: { name: string }[] } },
    ];
    expect(payload.starterContent.projects.length).toBe(6);
    expect(payload.starterContent.projects.map((project) => project.name)).not.toContain('Work');
  });

  it('adds custom projects and labels to the payload with color and icon metadata', async () => {
    await create();

    component.onProjectInput(input('Garden'));
    expect(component.newProjectColor()).toBeDefined();
    component.newProjectColor.set('teal');
    component.addProject();

    component.onLabelInput(input('Deep Work'));
    expect(component.newLabelColor()).toBeDefined();
    component.newLabelIcon.set('lightbulb');
    component.addLabel();

    expect(component.draft().starterProjects.length).toBe(8);
    expect(component.draft().starterLabels.length).toBe(7);

    const customProject = component.draft().starterProjects.find((p) => p.name === 'Garden');
    expect(customProject?.color).toBe('teal');

    const customLabel = component.draft().starterLabels.find((l) => l.name === 'Deep Work');
    expect(customLabel?.icon).toBe('lightbulb');

    await component.complete();

    const [, payload] = authState.completeOnboarding.calls.mostRecent().args as [
      string,
      {
        starterContent: {
          projects: { name: string; color?: string }[];
          labels: { name: string; color?: string; icon?: string }[];
        };
      },
    ];
    const savedProject = payload.starterContent.projects.find((p) => p.name === 'Garden');
    expect(savedProject?.color).toBe('teal');

    const savedLabel = payload.starterContent.labels.find((l) => l.name === 'Deep Work');
    expect(savedLabel?.icon).toBe('lightbulb');
    expect(savedLabel?.color).toBeDefined();
  });

  it('start empty sends empty starter arrays', async () => {
    await create();

    component.startEmpty();
    await component.complete();

    const [, payload] = authState.completeOnboarding.calls.mostRecent().args as [
      string,
      { starterContent: { projects: unknown[]; labels: unknown[] } },
    ];
    expect(payload.starterContent.projects).toEqual([]);
    expect(payload.starterContent.labels).toEqual([]);
  });

  it('rejects empty and duplicate custom names', async () => {
    await create();

    component.onProjectInput(input('   '));
    component.addProject();
    expect(component.projectAddError()).toBe('Enter a project name.');
    expect(component.draft().starterProjects.length).toBe(7);

    component.onProjectInput(input('work'));
    component.addProject();
    expect(component.projectAddError()).toBe('A project with that name already exists.');
    expect(component.draft().starterProjects.length).toBe(7);

    component.onLabelInput(input('Urgent'));
    component.addLabel();
    expect(component.labelAddError()).toBe('A label with that name already exists.');
    expect(component.draft().starterLabels.length).toBe(6);

    component.removeProject('Work');
    expect(component.draft().starterProjects.length).toBe(7);
  });

  it('use default suite restores defaults and clears custom rows', async () => {
    await create();

    component.toggleProject('Work', checkbox(false));
    component.onProjectInput(input('Garden'));
    component.addProject();
    component.onLabelInput(input('Deep Work'));
    component.addLabel();

    component.useDefaultSuite();

    expect(component.draft().starterProjects.length).toBe(7);
    expect(component.draft().starterProjects.every((project) => project.selected)).toBeTrue();
    expect(component.draft().starterLabels.length).toBe(6);
    expect(component.draft().starterLabels.every((label) => label.selected)).toBeTrue();
  });

  it('sends a touched avatar, clears a removed one, and creates the first task', async () => {
    await create();
    const image = 'data:image/png;base64,iVBORw0KGgo=';

    component.onAvatarSaved(image);
    expect(component.draft().avatarTouched).toBeTrue();
    component.setFirstTaskTitle(input('Write the launch note'));

    await component.complete();

    const [, payload] = authState.completeOnboarding.calls.mostRecent().args as [
      string,
      { image?: string | null },
    ];
    expect(payload.image).toBe(image);
    expect(taskService.createTask).toHaveBeenCalledOnceWith({
      title: 'Write the launch note',
      status: 'inbox',
    });
  });

  it('sends null when a saved avatar is removed', async () => {
    await create();

    component.onAvatarSaved('data:image/png;base64,iVBORw0KGgo=');
    component.onAvatarRemoved();
    await component.complete();

    const [, payload] = authState.completeOnboarding.calls.mostRecent().args as [
      string,
      { image?: string | null },
    ];
    expect(payload.image).toBeNull();
  });

  it('toasts a warning when the first task could not be created', async () => {
    await create();
    taskService.createTask.and.rejectWith(new Error('offline'));
    component.setFirstTaskTitle(input('Write the launch note'));

    await component.complete();

    expect(statusService.show).toHaveBeenCalledOnceWith(
      'We couldn\u2019t save your first task (\u201CWrite the launch note\u201D) \u2014 please add it again.',
      'warning',
      8000,
    );
    expect(preferences.onboardingCompleted()).toBeTrue();
  });

  it('renders the quick-add, NLP, and remaining tips', async () => {
    await create();

    component.goNext();
    component.goNext();
    component.goNext();
    component.goNext();
    fixture.detectChanges();

    expect(component.step()).toBe('tips');
    // One combined quick-add card + capture-date + today-view + calendar-drag.
    expect(fixture.nativeElement.querySelectorAll('.tip-card').length).toBe(4);
    expect(fixture.nativeElement.textContent).toContain('Quick add: file tasks from the keyboard');
    expect(fixture.nativeElement.textContent).toContain('Type dates in plain language');
    expect(fixture.nativeElement.textContent).toContain('Call dentist #health @Personal !high');
  });

  it('keeps the wizard open and writes no completion flag when saving fails', async () => {
    await create();
    component.setActionNotifications(checkbox(true));
    authState.completeOnboarding.and.rejectWith(new Error('save failed'));

    await component.complete();

    expect(component.error()).toBe('Could not finish setting up. save failed');
    expect(component.completing()).toBeFalse();
    expect(preferences.onboardingCompleted()).toBeFalse();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(localStorage.getItem(DRAFT_KEY)).not.toBeNull();
    expect(logService.error).toHaveBeenCalled();
  });

  it('lands on Ready when skipping from an earlier step fails', async () => {
    await create();
    authState.completeOnboarding.and.rejectWith(new Error('save failed'));

    component.skip();
    await fixture.whenStable();

    expect(component.step()).toBe('ready');
    expect(component.error()).toBe('Could not finish setting up. save failed');
    expect(preferences.onboardingCompleted()).toBeFalse();
  });

  it('sends the person to login when the session ended', async () => {
    await create();
    // Real session expiry: AuthService throws a RequestError carrying the
    // status, not an error whose message happens to mention 401.
    authState.completeOnboarding.and.rejectWith(new RequestError(401, 'Unauthorized'));

    await component.complete();

    expect(router.navigateByUrl).toHaveBeenCalledOnceWith('/login');
    expect(component.error()).toBe('');
    expect(preferences.onboardingCompleted()).toBeFalse();
  });

  it('stores desktop notifications as off when permission is denied', async () => {
    await create();
    permissionSignal.set('default');
    notificationService.requestPermission.and.resolveTo('denied');

    await component.setDesktopNotifications(checkbox(true));

    expect(component.draft().desktopNotifications).toBeFalse();
    expect(preferences.desktopNotifications()).toBeFalse();
  });

  it('restores a saved step and choices and reapplies the theme', async () => {
    await create({
      storedDraft: {
        savedAt: Date.now(),
        draft: {
          step: 'defaults',
          theme: 'ember-hearth',
          showLabelNames: false,
          captureBehavior: 'capture',
          archiveAutoDelete: false,
          askBeforeComplete: true,
          actionNotifications: false,
          desktopNotifications: true,
          dailyInsights: false,
          showLoginTips: false,
        },
      },
    });

    expect(component.step()).toBe('defaults');
    expect(component.draft().theme).toBe('ember-hearth');
    expect(component.draft().showLabelNames).toBeFalse();
    expect(component.draft().captureBehavior).toBe('capture');
    expect(component.draft().archiveAutoDelete).toBeFalse();
    expect(component.draft().askBeforeComplete).toBeTrue();
    expect(themeService.setTheme).toHaveBeenCalledWith('ember-hearth');
  });

  it('ignores and deletes a draft older than 24 hours', async () => {
    await create({
      storedDraft: {
        savedAt: Date.now() - 25 * 60 * 60 * 1000,
        draft: { step: 'defaults', theme: 'dark-forest' },
      },
    });

    expect(component.step()).toBe('welcome');
    expect(component.draft().theme).toBe('light-forest');
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
    expect(component.draftExpired()).toBeTrue();
  });

  it('validates the step query parameter and follows later changes', async () => {
    await create({ query: { step: 'nonsense' } });
    expect(component.step()).toBe('welcome');

    routeParams.next(convertToParamMap({ step: 'look' }));
    fixture.detectChanges();

    expect(component.step()).toBe('look');
    expect(
      fixture.nativeElement
        .querySelectorAll('.progress-dot-button')[1]
        .getAttribute('aria-current'),
    ).toBe('step');
  });

  it('signs out, clears the draft, and returns to login', async () => {
    await create();
    component.selectTheme('dark-forest');
    expect(localStorage.getItem(DRAFT_KEY)).not.toBeNull();

    await component.signOut();

    expect(authState.signOut).toHaveBeenCalled();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/login');
    expect(localStorage.getItem(DRAFT_KEY)).toBeNull();
  });

  it('manages avatar modal, saves, removes, and carries image on completion', async () => {
    await create();

    component.openAvatarEditor();
    expect(component.isAvatarEditorOpen()).toBeTrue();

    const dataUrl = 'data:image/png;base64,iVBORw0KGgo=';
    component.onAvatarSaved(dataUrl);
    expect(component.draft().avatarDataUrl).toBe(dataUrl);
    expect(component.draft().avatarTouched).toBeTrue();
    expect(component.isAvatarEditorOpen()).toBeFalse();

    await component.complete();
    expect(authState.completeOnboarding).toHaveBeenCalledWith(
      'personal',
      jasmine.objectContaining({ image: dataUrl }),
    );

    // Now remove avatar
    component.onAvatarRemoved();
    expect(component.draft().avatarDataUrl).toBeNull();
    expect(component.draft().avatarTouched).toBeTrue();

    await component.complete();
    expect(authState.completeOnboarding).toHaveBeenCalledWith(
      'personal',
      jasmine.objectContaining({ image: null }),
    );
  });

  it('manages starter projects: add, toggle, remove, and duplicate validation', async () => {
    await create();

    // Type new project
    component.onProjectInput(input('Client X'));
    expect(component.newProjectName()).toBe('Client X');

    component.addProject();
    expect(component.draft().starterProjects.some((p) => p.name === 'Client X')).toBeTrue();
    expect(component.newProjectName()).toBe('');

    // Try duplicate project
    component.onProjectInput(input('Client X'));
    component.addProject();
    expect(component.projectAddError()).toBe('A project with that name already exists.');

    // Toggle project
    component.toggleProject('Client X', checkbox(false));
    expect(
      component.draft().starterProjects.find((p) => p.name === 'Client X')?.selected,
    ).toBeFalse();

    // Remove project
    component.removeProject('Client X');
    expect(component.draft().starterProjects.some((p) => p.name === 'Client X')).toBeFalse();

    // Removing a default project does nothing
    component.removeProject('Work');
    expect(component.draft().starterProjects.some((p) => p.name === 'Work')).toBeTrue();
  });

  it('manages starter labels: add, toggle, remove, and duplicate validation', async () => {
    await create();

    // Type new label
    component.onLabelInput(input('Design'));
    expect(component.newLabelName()).toBe('Design');

    component.addLabel();
    expect(component.draft().starterLabels.some((l) => l.name === 'Design')).toBeTrue();

    // Try duplicate label
    component.onLabelInput(input('Design'));
    component.addLabel();
    expect(component.labelAddError()).toBe('A label with that name already exists.');

    // Toggle label
    component.toggleLabel('Design', checkbox(false));
    expect(component.draft().starterLabels.find((l) => l.name === 'Design')?.selected).toBeFalse();

    // Remove custom label
    component.removeLabel('Design');
    expect(component.draft().starterLabels.some((l) => l.name === 'Design')).toBeFalse();

    // Suite helpers
    component.startEmpty();
    expect(component.draft().starterProjects.every((p) => !p.selected)).toBeTrue();
    expect(component.draft().starterLabels.every((l) => !l.selected)).toBeTrue();

    component.useDefaultSuite();
    expect(component.draft().starterProjects.every((p) => p.selected)).toBeTrue();
    expect(component.draft().starterLabels.every((l) => l.selected)).toBeTrue();
  });

  it('creates the first task on onboarding complete or warns on error', async () => {
    await create();
    component.setFirstTaskTitle(input('My initial task'));
    expect(component.draft().firstTaskTitle).toBe('My initial task');

    // Success path
    await component.complete();
    expect(taskService.createTask).toHaveBeenCalledWith({
      title: 'My initial task',
      status: 'inbox',
    });

    // Error path toasts a warning
    taskService.createTask.and.rejectWith(new Error('Task service down'));
    await component.complete();
    expect(logService.warn).toHaveBeenCalled();
    expect(statusService.show).toHaveBeenCalledWith(
      jasmine.stringMatching(/couldn’t save your first task/i),
      'warning',
      8000,
    );
  });

  it('resolves tipTitle accurately', async () => {
    await create();
    expect(component.tipTitle('capture-date')).toBe('Type dates in plain language');
    expect(component.tipTitle('unknown-tip-id')).toBe('A useful tip');
  });

  it('computes labels, summaries, and handles empty starter states', async () => {
    await create({ user: { name: '' } });
    expect(component.welcomeHeading()).toBe('Welcome to Yotara');
    expect(component.primaryLabel()).toBe('Continue');

    component.completing.set(true);
    expect(component.primaryLabel()).toBe('Saving...');
    component.completing.set(false);

    routeParams.next(convertToParamMap({ step: 'ready' }));
    fixture.detectChanges();
    expect(component.primaryLabel()).toBe('Enter Yotara');
    expect(component.themeLabel()).toBe('Light Forest');
    expect(component.notificationSummary()).toContain('Completion toasts on');
    expect(component.starterSummary()).toContain('projects');
    expect(component.starterIsEmpty()).toBeFalse();

    component.startEmpty();
    expect(component.starterIsEmpty()).toBeTrue();
  });

  it('restores custom starter projects and labels from draft', async () => {
    await create({
      storedDraft: {
        savedAt: Date.now(),
        draft: {
          step: 'starter',
          starterProjects: [
            { name: 'Work', selected: false, isDefault: true },
            { name: 'Side Project Alpha', color: 'clay', selected: true, isDefault: false },
          ] as any,
          starterLabels: [
            { name: 'Urgent', selected: false, isDefault: true },
            {
              name: 'Custom Label',
              color: '#10b981',
              icon: 'flame',
              selected: true,
              isDefault: false,
            },
          ] as any,
        },
      },
    });

    expect(component.draft().starterProjects.find((p) => p.name === 'Work')?.selected).toBeFalse();
    expect(
      component.draft().starterProjects.find((p) => p.name === 'Side Project Alpha')?.color,
    ).toBe('clay');
    expect(component.draft().starterLabels.find((l) => l.name === 'Urgent')?.selected).toBeFalse();
    expect(component.draft().starterLabels.find((l) => l.name === 'Custom Label')?.icon).toBe(
      'flame',
    );
  });

  it('opens the CSV import modal on starter step and unchecks untouched defaults after import', async () => {
    await create({ query: { step: 'starter' } });

    const importCard = fixture.nativeElement.querySelector('.import-starter-card') as HTMLElement;
    expect(importCard.textContent).toContain('Experimental');
    const importBtn = importCard.querySelector('button') as HTMLButtonElement;
    importBtn.click();
    fixture.detectChanges();
    expect(component.isImportOpen()).toBeTrue();

    component.onCsvImported({
      created: { projects: 2, sections: 1, labels: 3, tasks: 12 },
      matched: { projects: 0, sections: 0, labels: 0 },
      warnings: [],
    });
    fixture.detectChanges();

    expect(component.draft().starterProjects.every((p) => !p.selected)).toBeTrue();
    expect(component.draft().starterLabels.every((l) => !l.selected)).toBeTrue();
    expect(component.importedSummary()).toBe('Imported 12 tasks, 2 new projects, 3 new labels.');

    component.closeImportModal();
    expect(component.isImportOpen()).toBeFalse();

    routeParams.next(convertToParamMap({ step: 'ready' }));
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Imported 12 tasks, 2 new projects, 3 new labels.',
    );
  });

  it('keeps manual starter selections after CSV import when starterTouched is true', async () => {
    await create({ query: { step: 'starter' } });

    component.toggleProject('Work', checkbox(false));
    expect(component.draft().starterTouched).toBeTrue();

    component.onCsvImported({
      created: { projects: 1, sections: 0, labels: 0, tasks: 4 },
      matched: { projects: 0, sections: 0, labels: 0 },
      warnings: [],
    });
    fixture.detectChanges();

    expect(
      component.draft().starterProjects.find((p) => p.name === 'Personal')?.selected,
    ).toBeTrue();
    expect(component.draft().starterLabels.every((l) => l.selected)).toBeTrue();
  });

  it('accumulates importedCounts across multiple imports and preserves pre-upgrade custom entries', async () => {
    await create({
      query: { step: 'starter' },
      storedDraft: {
        savedAt: Date.now(),
        draft: {
          step: 'starter',
          starterProjects: [
            { name: 'Work', selected: true, isDefault: true },
            { name: 'Custom Legacy', color: 'clay', selected: true, isDefault: false },
          ] as any,
        },
      },
    });

    expect(component.draft().starterTouched).toBeFalse();

    component.onCsvImported({
      created: { projects: 1, sections: 0, labels: 2, tasks: 5 },
      matched: { projects: 0, sections: 0, labels: 0 },
      warnings: [],
    });
    component.onCsvImported({
      created: { projects: 1, sections: 1, labels: 1, tasks: 3 },
      matched: { projects: 0, sections: 0, labels: 0 },
      warnings: [],
    });
    fixture.detectChanges();

    expect(component.draft().starterProjects.find((p) => p.name === 'Work')?.selected).toBeFalse();
    expect(
      component.draft().starterProjects.find((p) => p.name === 'Custom Legacy')?.selected,
    ).toBeTrue();
    expect(component.importedSummary()).toBe('Imported 8 tasks, 2 new projects, 3 new labels.');
  });
});
