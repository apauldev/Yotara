import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { Task, Project, Label } from '@yotara/shared';
import { SettingsPageComponent } from './settings-page.component';
import { TaskService } from '../../../core/services/task.service';
import { ProjectService } from '../../../core/services/project.service';
import { LabelService } from '../../../core/services/label.service';
import { AuthStateService } from '../../../core/services/auth-state.service';
import { ThemeService } from '../../../core/services/theme.service';
import { PreferencesStore } from '../../../core/services/preferences-store.service';
import { NotificationService } from '../../../core/services/notification.service';
import { APP_VERSION } from '../../../core/constants/version';
import { CalendarService } from '../../../core/services/calendar.service';
import { ApiTokenService } from '../../../core/services/api-token.service';

const mockProjects: Project[] = [
  {
    id: 'proj-1',
    name: 'Work',
    kind: 'ongoing',
    sortOrder: 1,
    pinned: false,
    ownerId: 'user-1',
    createdAt: '',
    updatedAt: '',
    taskCount: 2,
    completedTaskCount: 1,
    openTaskCount: 1,
  },
  {
    id: 'proj-2',
    name: 'Personal',
    kind: 'ongoing',
    sortOrder: 2,
    pinned: false,
    ownerId: 'user-1',
    createdAt: '',
    updatedAt: '',
    taskCount: 1,
    completedTaskCount: 0,
    openTaskCount: 1,
  },
];

const mockLabels: Label[] = [
  {
    id: 'lbl-1',
    name: 'urgent',
    color: '#ff0000',
    icon: 'flame',
    pinned: false,
    userId: 'user-1',
    openTaskCount: 2,
    completedTaskCount: 1,
    totalTaskCount: 3,
    taskCount: 3,
  },
  {
    id: 'lbl-2',
    name: 'design',
    color: '#00ff00',
    icon: 'pen',
    pinned: false,
    userId: 'user-1',
    openTaskCount: 1,
    completedTaskCount: 0,
    totalTaskCount: 1,
    taskCount: 1,
  },
];

const mockTasks: Task[] = [];

function findButtonByText(
  fixture: ComponentFixture<SettingsPageComponent>,
  text: string,
): HTMLButtonElement | null {
  const buttons = fixture.debugElement.queryAll(By.css('.settings-link'));
  for (const btn of buttons) {
    if (btn.nativeElement.textContent.includes(text)) {
      return btn.nativeElement;
    }
  }
  return null;
}

describe('SettingsPageComponent', () => {
  let fixture: ComponentFixture<SettingsPageComponent>;
  let comp: any;
  let preferences: PreferencesStore;

  beforeEach(() => {
    localStorage.clear();
  });
  let tasksSignal: ReturnType<typeof signal<Task[]>>;
  let projectsSignal: ReturnType<typeof signal<Project[]>>;
  let labelsSignal: ReturnType<typeof signal<Label[]>>;
  let themeSignal: ReturnType<typeof signal<string>>;
  let fragment: BehaviorSubject<string | null>;

  beforeEach(async () => {
    tasksSignal = signal([...mockTasks]);
    projectsSignal = signal([...mockProjects]);
    labelsSignal = signal([...mockLabels]);
    themeSignal = signal('dark-forest');
    fragment = new BehaviorSubject<string | null>(null);

    const mockAuthState = {
      currentUserId: signal('user-1'),
      user: signal({
        id: 'user-1',
        email: 'test@example.com',
        archiveAutoDelete: true,
        captureBehavior: 'quick',
      }),
      loading: signal(false),
      updateProfile: jasmine.createSpy('updateProfile').and.resolveTo({}),
      signOut: jasmine.createSpy('signOut').and.resolveTo(),
      getCounts: jasmine.createSpy('getCounts').and.resolveTo({ tasks: 5, projects: 3, labels: 2 }),
      isLocalAccountsMode: signal(false),
      configLoaded: signal(true),
      configLoadFailed: signal(false),
      mcpAvailable: signal(true),
      formatAccountIdentifier: (email: string | null | undefined) => email ?? '',
    };

    await TestBed.configureTestingModule({
      imports: [SettingsPageComponent],
      providers: [
        {
          provide: TaskService,
          useValue: {
            tasks: tasksSignal,
            allActiveTasks: tasksSignal,
            fetchAllTasks: () => Promise.resolve([...mockTasks]),
          },
        },
        {
          provide: ProjectService,
          useValue: {
            projects: projectsSignal,
            getProjectsByStatus: () => Promise.resolve([...projectsSignal()]),
            getSections: () => Promise.resolve([]),
          },
        },
        { provide: LabelService, useValue: { labels: labelsSignal } },
        {
          provide: CalendarService,
          useValue: {
            sources: signal([]),
            events: signal([]),
            loadSources: jasmine.createSpy().and.resolveTo([]),
            loadEvents: jasmine.createSpy().and.resolveTo([]),
          },
        },
        {
          provide: ApiTokenService,
          useValue: {
            tokens: signal([]),
            loading: signal(false),
            loadTokens: jasmine.createSpy('loadTokens').and.resolveTo([]),
            createToken: jasmine.createSpy('createToken'),
            revokeToken: jasmine.createSpy('revokeToken'),
          },
        },
        { provide: AuthStateService, useValue: mockAuthState },
        { provide: ActivatedRoute, useValue: { fragment } },
        {
          provide: ThemeService,
          useValue: { theme: themeSignal, setTheme: jasmine.createSpy() },
        },
        { provide: Router, useValue: { navigate: jasmine.createSpy().and.resolveTo(true) } },
        {
          provide: NotificationService,
          useValue: {
            isSupported: true,
            permission: signal('default' as NotificationPermission),
            requestPermission: jasmine.createSpy('requestPermission').and.resolveTo('default'),
            showBrowserNotification: jasmine.createSpy('showBrowserNotification'),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SettingsPageComponent);
    comp = fixture.componentInstance as any;
    preferences = TestBed.inject(PreferencesStore);
    fixture.detectChanges();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('shows the full build identifier in the About section', () => {
    const aboutSection = fixture.debugElement
      .queryAll(By.css('.settings-section'))
      .find((section) => section.nativeElement.textContent.includes('Version'));

    expect(aboutSection?.nativeElement.textContent).toContain(APP_VERSION.full);
  });

  it('provides an Integrations section for MCP and API tokens', () => {
    const section = fixture.nativeElement.querySelector('#integrations') as HTMLElement;
    expect(section).toBeTruthy();
    expect(section.textContent).toContain('Integrations & AI (MCP)');
  });

  it('provides a Calendars section that explains read-only events', () => {
    const section = fixture.nativeElement.querySelector('#calendars') as HTMLElement;
    expect(section).toBeTruthy();
    expect(section.textContent).toContain('Events come from your calendar and are read-only.');
    expect(section.querySelector('app-calendar-source-form')).toBeTruthy();
  });

  it('scrolls to the section named by the URL fragment', async () => {
    const scrollIntoView = spyOn(Element.prototype, 'scrollIntoView');
    const section = fixture.nativeElement.querySelector('#calendars') as HTMLElement;

    fragment.next('calendars');
    await fixture.whenStable();

    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    expect(scrollIntoView.calls.mostRecent().object).toBe(section);
  });

  it('renders the Data section component with a single Export button', () => {
    const dataSection = fixture.debugElement.query(By.css('app-settings-data-section'));
    expect(dataSection).toBeTruthy();
    const exportBtn = dataSection.query(By.css('button.export-button'));
    expect(exportBtn).toBeTruthy();
    expect(exportBtn.nativeElement.textContent.trim()).toBe('Export');
    expect(findButtonByText(fixture, 'Export tasks')).toBeNull();
    expect(findButtonByText(fixture, 'Export projects')).toBeNull();
    expect(findButtonByText(fixture, 'Export labels')).toBeNull();
  });

  function getCompleteConfirmToggle(): HTMLInputElement | null {
    const toggles = fixture.debugElement.queryAll(By.css('.settings-toggle'));
    for (const toggle of toggles) {
      const strong = toggle.query(By.css('.settings-item-copy strong'));
      if (strong?.nativeElement.textContent.includes('Ask before completing tasks')) {
        return toggle.query(By.css('input[type="checkbox"]'))?.nativeElement ?? null;
      }
    }
    return null;
  }

  describe('Label display toggles', () => {
    function labelToggle(name: string): HTMLInputElement | null {
      const toggles = fixture.debugElement.queryAll(By.css('.settings-toggle'));
      for (const toggle of toggles) {
        const strong = toggle.query(By.css('.settings-item-copy strong'));
        if (strong?.nativeElement.textContent.includes(name)) {
          return toggle.query(By.css('input[type="checkbox"]'))?.nativeElement ?? null;
        }
      }
      return null;
    }

    beforeEach(() => {
      localStorage.clear();
    });

    it('defaults to label names on and color-first off', () => {
      expect(labelToggle('Show label names')?.checked).toBeTrue();
      expect(labelToggle('Color-first labels')?.checked).toBeFalse();
    });

    it('persists both label preferences', () => {
      labelToggle('Show label names')?.click();
      labelToggle('Color-first labels')?.click();
      fixture.detectChanges();

      expect(preferences.showLabelNames()).toBeFalse();
      expect(preferences.colorFirstLabels()).toBeTrue();
      expect(localStorage.getItem('yotara_showLabelNames')).toBe('false');
      expect(localStorage.getItem('yotara_colorFirstLabels')).toBe('true');
    });
  });

  describe('Ask before completing tasks toggle', () => {
    beforeEach(() => {
      localStorage.clear();
    });

    it('renders the ask before completing tasks toggle', () => {
      expect(getCompleteConfirmToggle()).toBeTruthy();
    });

    it('defaults to showing confirmation when no localStorage key is set', () => {
      expect(getCompleteConfirmToggle()?.checked).toBeTrue();
    });

    it('reflects localStorage key when already set before component creation', () => {
      preferences.setSkipCompleteConfirm(true);
      fixture = TestBed.createComponent(SettingsPageComponent);
      comp = fixture.componentInstance as any;
      fixture.detectChanges();

      expect(getCompleteConfirmToggle()?.checked).toBeFalse();
    });

    it('disables confirmation when toggled off', () => {
      getCompleteConfirmToggle()?.click();
      fixture.detectChanges();

      expect(preferences.skipCompleteConfirm()).toBeTrue();
      expect(getCompleteConfirmToggle()?.checked).toBeFalse();
    });

    it('re-enables confirmation when toggled on', () => {
      preferences.setSkipCompleteConfirm(true);
      fixture = TestBed.createComponent(SettingsPageComponent);
      comp = fixture.componentInstance as any;
      fixture.detectChanges();

      getCompleteConfirmToggle()?.click();
      fixture.detectChanges();

      expect(preferences.skipCompleteConfirm()).toBeFalse();
      expect(getCompleteConfirmToggle()?.checked).toBeTrue();
    });
  });

  function getLoginTipsToggle(): HTMLInputElement | null {
    const toggles = fixture.debugElement.queryAll(By.css('.settings-toggle'));
    for (const toggle of toggles) {
      const strong = toggle.query(By.css('.settings-item-copy strong'));
      if (strong?.nativeElement.textContent.includes('Show login tips')) {
        return toggle.query(By.css('input[type="checkbox"]'))?.nativeElement ?? null;
      }
    }
    return null;
  }

  function getActionNotificationsToggle(): HTMLInputElement | null {
    const toggles = fixture.debugElement.queryAll(By.css('.settings-toggle'));
    for (const toggle of toggles) {
      const strong = toggle.query(By.css('.settings-item-copy strong'));
      if (strong?.nativeElement.textContent.includes('Task completion notifications')) {
        return toggle.query(By.css('input[type="checkbox"]'))?.nativeElement ?? null;
      }
    }
    return null;
  }

  describe('Task completion notifications toggle', () => {
    beforeEach(() => {
      localStorage.clear();
    });

    it('renders the notifications toggle', () => {
      expect(getActionNotificationsToggle()).toBeTruthy();
    });

    it('defaults to on when no localStorage key is set', () => {
      expect(getActionNotificationsToggle()?.checked).toBeTrue();
    });

    it('reflects localStorage key when already set before component creation', () => {
      preferences.setActionNotifications(false);
      fixture = TestBed.createComponent(SettingsPageComponent);
      comp = fixture.componentInstance as any;
      fixture.detectChanges();

      expect(getActionNotificationsToggle()?.checked).toBeFalse();
    });

    it('saves to localStorage when toggled off', () => {
      getActionNotificationsToggle()?.click();
      fixture.detectChanges();

      expect(preferences.actionNotifications()).toBeFalse();
      expect(getActionNotificationsToggle()?.checked).toBeFalse();
    });

    it('saves to localStorage when toggled back on', () => {
      preferences.setActionNotifications(false);
      fixture = TestBed.createComponent(SettingsPageComponent);
      comp = fixture.componentInstance as any;
      fixture.detectChanges();

      getActionNotificationsToggle()?.click();
      fixture.detectChanges();

      expect(preferences.actionNotifications()).toBeTrue();
      expect(getActionNotificationsToggle()?.checked).toBeTrue();
    });
  });

  describe('Show login tips toggle', () => {
    beforeEach(() => {
      localStorage.clear();
      sessionStorage.clear();
    });

    it('renders the login tips toggle', () => {
      expect(getLoginTipsToggle()).toBeTruthy();
    });

    it('defaults to on when no localStorage key is set', () => {
      expect(comp.showLoginTips()).toBeTrue();
      expect(getLoginTipsToggle()?.checked).toBeTrue();
    });

    it('reflects localStorage key when already set before component creation', () => {
      localStorage.setItem('yotara_loginTipDismissed', 'true');
      fixture = TestBed.createComponent(SettingsPageComponent);
      comp = fixture.componentInstance as any;
      fixture.detectChanges();

      expect(getLoginTipsToggle()?.checked).toBeFalse();
    });

    it('persists to localStorage when toggled off', () => {
      getLoginTipsToggle()?.click();
      fixture.detectChanges();

      expect(localStorage.getItem('yotara_loginTipDismissed')).toBe('true');
      expect(getLoginTipsToggle()?.checked).toBeFalse();
    });

    it('persists to localStorage when toggled back on', () => {
      localStorage.setItem('yotara_loginTipDismissed', 'true');
      fixture = TestBed.createComponent(SettingsPageComponent);
      comp = fixture.componentInstance as any;
      fixture.detectChanges();

      getLoginTipsToggle()?.click();
      fixture.detectChanges();

      expect(localStorage.getItem('yotara_loginTipDismissed')).toBe('false');
      expect(getLoginTipsToggle()?.checked).toBeTrue();
    });

    it('is not affected by session-only dismissal', () => {
      preferences.setLoginTipDismissed(true, false);
      fixture.detectChanges();

      expect(getLoginTipsToggle()?.checked).toBeTrue();
    });
  });

  describe('delete account modal', () => {
    it('fetches counts and opens modal when openDeleteAccountModal is called', async () => {
      await comp.openDeleteAccountModal();
      fixture.detectChanges();

      expect(comp.isDeleteAccountOpen()).toBeTrue();
      expect(comp.dataCounts()).toEqual({ tasks: 5, projects: 3, labels: 2 });
    });

    it('sets zero counts on error and still opens modal', async () => {
      const mockAuthState = TestBed.inject(AuthStateService) as any;
      mockAuthState.getCounts.and.rejectWith(new Error('network error'));

      await comp.openDeleteAccountModal();
      fixture.detectChanges();

      expect(comp.isDeleteAccountOpen()).toBeTrue();
      expect(comp.dataCounts()).toEqual({ tasks: 0, projects: 0, labels: 0 });
    });

    it('closes modal when onDeleteAccount is called', async () => {
      await comp.openDeleteAccountModal();
      fixture.detectChanges();

      expect(comp.isDeleteAccountOpen()).toBeTrue();

      await comp.onDeleteAccount();
      fixture.detectChanges();

      expect(comp.isDeleteAccountOpen()).toBeFalse();
    });
  });

  it('desktop notifications toggle is rendered', () => {
    fixture.detectChanges();

    const items = fixture.debugElement.queryAll(By.css('.settings-toggle'));
    const desktopItem = items.find((el) =>
      el.nativeElement.textContent.includes('Desktop notifications'),
    );
    expect(desktopItem).toBeTruthy();
  });

  it('desktop notifications toggle requests permission when turned on from default', async () => {
    const notifService = TestBed.inject(NotificationService) as any;
    fixture.detectChanges();

    const items = fixture.debugElement.queryAll(By.css('.settings-toggle'));
    const desktopItem = items.find((el) =>
      el.nativeElement.textContent.includes('Desktop notifications'),
    );
    const checkbox = desktopItem?.query(By.css('input[type="checkbox"]'));
    expect(checkbox).toBeTruthy();

    // Simulate checking the box
    checkbox!.nativeElement.checked = true;
    checkbox!.nativeElement.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    // Wait for async requestPermission call
    await fixture.whenStable();
    expect(notifService.requestPermission).toHaveBeenCalled();
    expect(preferences.desktopNotifications()).toBeTrue();
  });

  describe('onThemeChange', () => {
    it('reflects the active theme in the picker on first render', () => {
      const select = fixture.nativeElement.querySelector(
        'select.settings-select',
      ) as HTMLSelectElement;

      expect(select.value).toBe('dark-forest');
    });

    it('delegates to themeService.setTheme', () => {
      const themeService = TestBed.inject(ThemeService) as any;
      const event = { target: { value: 'dark-ocean' } } as unknown as Event;

      comp.onThemeChange(event);

      expect(themeService.setTheme).toHaveBeenCalledWith('dark-ocean');
    });
  });

  describe('onArchiveCleanupChange', () => {
    it('saves checkbox state via authState.updateProfile', async () => {
      const authState = TestBed.inject(AuthStateService) as any;
      const event = { target: { checked: false } } as unknown as Event;

      await comp.onArchiveCleanupChange(event);

      expect(authState.updateProfile).toHaveBeenCalledWith({ archiveAutoDelete: false });
    });
  });

  describe('onCaptureBehaviorChange', () => {
    it('saves select value via authState.updateProfile', async () => {
      const authState = TestBed.inject(AuthStateService) as any;
      const event = { target: { value: 'capture' } } as unknown as Event;

      await comp.onCaptureBehaviorChange(event);

      expect(authState.updateProfile).toHaveBeenCalledWith({ captureBehavior: 'capture' });
    });
  });

  describe('onShowInsightsChange', () => {
    it('persists the insights preference', () => {
      const event = { target: { checked: false } } as unknown as Event;

      comp.onShowInsightsChange(event);

      expect(preferences.insightDismissed()).toBeTrue();
      expect(localStorage.getItem('yotara_insightDismissed')).toBe('true');
    });

    it('re-enables insights', () => {
      preferences.setInsightDismissed(true);

      const event = { target: { checked: true } } as unknown as Event;
      comp.onShowInsightsChange(event);

      expect(preferences.insightDismissed()).toBeFalse();
      expect(localStorage.getItem('yotara_insightDismissed')).toBe('false');
    });
  });

  describe('onLogout', () => {
    it('calls signOut and navigates to login', async () => {
      const authState = TestBed.inject(AuthStateService) as any;
      const router = TestBed.inject(Router);

      await comp.onLogout();

      expect(authState.signOut).toHaveBeenCalled();
      expect(comp.isLoggingOut()).toBeFalse();
      expect(router.navigate).toHaveBeenCalledWith(['/login']);
    });
  });

  describe('profile photo methods', () => {
    it('opens and closes the avatar editor', () => {
      comp.openAvatarEditor();
      expect(comp.isAvatarEditorOpen()).toBeTrue();
      expect(comp.photoError()).toBe('');

      comp.closeAvatarEditor();
      expect(comp.isAvatarEditorOpen()).toBeFalse();
    });

    it('does not close avatar editor when saving is in progress', () => {
      comp.openAvatarEditor();
      comp.isSavingPhoto.set(true);

      comp.closeAvatarEditor();
      expect(comp.isAvatarEditorOpen()).toBeTrue();
    });

    it('saves photo and updates profile', async () => {
      const authState = TestBed.inject(AuthStateService) as any;
      comp.openAvatarEditor();

      await comp.onPhotoSave('data:image/png;base64,abc');

      expect(authState.updateProfile).toHaveBeenCalledWith({ image: 'data:image/png;base64,abc' });
      expect(comp.isAvatarEditorOpen()).toBeFalse();
      expect(comp.isSavingPhoto()).toBeFalse();
      expect(comp.photoError()).toBe('');
    });

    it('removes photo and updates profile', async () => {
      const authState = TestBed.inject(AuthStateService) as any;
      comp.openAvatarEditor();

      await comp.onPhotoRemove();

      expect(authState.updateProfile).toHaveBeenCalledWith({ image: null });
      expect(comp.isAvatarEditorOpen()).toBeFalse();
      expect(comp.isSavingPhoto()).toBeFalse();
    });

    it('handles photo save error', async () => {
      const authState = TestBed.inject(AuthStateService) as any;
      authState.updateProfile.and.rejectWith(new Error('Network error'));
      comp.openAvatarEditor();

      await comp.onPhotoSave('data:image/png;base64,abc');

      expect(comp.photoError()).toBe('Could not save your photo. Please try again.');
      expect(comp.isSavingPhoto()).toBeFalse();
      expect(comp.isAvatarEditorOpen()).toBeTrue();
    });

    it('displays Username and Server account badge in local accounts mode', () => {
      const authState = TestBed.inject(AuthStateService) as any;
      authState.isLocalAccountsMode.set(true);
      authState.formatAccountIdentifier = (email: string) => email.replace(/@yotara\.local$/, '');
      authState.user.set({
        id: 'user-1',
        email: 'admin@yotara.local',
        archiveAutoDelete: true,
        captureBehavior: 'quick',
      });
      fixture.detectChanges();

      const text = fixture.nativeElement.textContent as string;
      expect(text).toContain('Username');
      expect(text).toContain('admin');
      expect(text).toContain('Server account');
      expect(text).not.toContain('admin@yotara.local');
    });

    it('toggles keyboard shortcuts preference from Workflow settings', () => {
      const prefs = TestBed.inject(PreferencesStore);
      const toggle = fixture.debugElement.query(
        By.css('input[aria-label="Toggle keyboard shortcuts"]'),
      ).nativeElement;

      expect(toggle instanceof HTMLInputElement).toBeTrue();
      if (!(toggle instanceof HTMLInputElement)) return;

      expect(toggle.checked).toBeTrue();
      toggle.checked = false;
      toggle.dispatchEvent(new Event('change'));
      fixture.detectChanges();

      expect(prefs.keyboardShortcutsEnabled()).toBeFalse();
    });

    it('shows Not set yet and keeps Use browser timezone enabled when user timezone is null', () => {
      const authState = TestBed.inject(AuthStateService) as unknown as {
        user: ReturnType<typeof signal<Record<string, unknown>>>;
      };
      authState.user.set({
        id: 'user-1',
        email: 'test@example.com',
        archiveAutoDelete: true,
        captureBehavior: 'quick',
        timezone: null,
      });
      fixture.detectChanges();

      const select = fixture.debugElement.query(By.css('select[aria-label="Select time zone"]'))
        .nativeElement as HTMLSelectElement;
      expect(select.value).toBe('');
      expect(select.options[0]?.textContent?.trim()).toBe('Not set yet');

      const browserBtn = fixture.debugElement.queryAll(By.css('.timezone-controls .photo-link'))[0]
        ?.nativeElement as HTMLButtonElement | undefined;
      if (comp.browserTimezone()) {
        expect(browserBtn).toBeDefined();
        expect(browserBtn?.disabled).toBeFalse();
      }
    });

    it('disables Use browser timezone when persisted user timezone already matches the browser', () => {
      const detected = comp.browserTimezone() as string | null;
      if (!detected) {
        return;
      }
      const authState = TestBed.inject(AuthStateService) as unknown as {
        user: ReturnType<typeof signal<Record<string, unknown>>>;
      };
      authState.user.set({
        id: 'user-1',
        email: 'test@example.com',
        archiveAutoDelete: true,
        captureBehavior: 'quick',
        timezone: detected,
      });
      fixture.detectChanges();

      const select = fixture.debugElement.query(By.css('select[aria-label="Select time zone"]'))
        .nativeElement as HTMLSelectElement;
      expect(select.value).toBe(detected);

      const browserBtn = fixture.debugElement.queryAll(By.css('.timezone-controls .photo-link'))[0]
        ?.nativeElement as HTMLButtonElement;
      expect(browserBtn.disabled).toBeTrue();
    });

    it('updates user timezone from the Workflow selector', async () => {
      const authState = TestBed.inject(AuthStateService) as unknown as {
        updateProfile: jasmine.Spy;
      };
      const select = fixture.debugElement.query(
        By.css('select[aria-label="Select time zone"]'),
      ).nativeElement;

      expect(select instanceof HTMLSelectElement).toBeTrue();
      if (!(select instanceof HTMLSelectElement)) return;

      select.value = 'UTC';
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      await fixture.whenStable();

      expect(authState.updateProfile).toHaveBeenCalledWith({ timezone: 'UTC' });
    });
  });

  describe('support section', () => {
    it('navigates to the in-app help center and shortcuts guide', () => {
      const router = TestBed.inject(Router);
      const helpButton = findButtonByText(fixture, 'Help center');
      const shortcutsButton = findButtonByText(fixture, 'Keyboard shortcuts');
      expect(helpButton).not.toBeNull();
      expect(shortcutsButton).not.toBeNull();
      helpButton?.click();
      shortcutsButton?.click();
      expect(router.navigate).toHaveBeenCalledWith(['/help']);
      expect(router.navigate).toHaveBeenCalledWith(['/help/keyboard-shortcuts']);
    });
  });
});
