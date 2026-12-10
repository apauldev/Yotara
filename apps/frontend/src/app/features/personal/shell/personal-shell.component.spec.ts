import { Component, ChangeDetectionStrategy } from '@angular/core';
import { signal } from '@angular/core';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideMarkdown } from 'ngx-markdown';
import { PersonalShellComponent } from './personal-shell.component';
import { AuthStateService } from '../../../core/services/auth-state.service';
import { ProjectService } from '../../../core/services/project.service';
import { LabelService } from '../../../core/services/label.service';
import { NotificationService } from '../../../core/services/notification.service';
import { DueTimeSchedulerService } from '../../../core/services/due-time-scheduler.service';
import { PreferencesStore } from '../../../core/services/preferences-store.service';
import { APP_VERSION } from '../../../core/constants/version';

@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  template: '<p>Inbox</p>',
})
class InboxStubComponent {}

@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  template: '<p>Search</p>',
})
class SearchStubComponent {}

@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  template: '<p>Login</p>',
})
class LoginStubComponent {}

describe('PersonalShellComponent', () => {
  let preferences: PreferencesStore;
  const pinnedProjects = signal<import('@yotara/shared').Project[]>([]);

  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    pinnedProjects.set([]);

    await TestBed.configureTestingModule({
      imports: [PersonalShellComponent, InboxStubComponent, SearchStubComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideMarkdown(),
        provideRouter([
          { path: 'tasks', component: InboxStubComponent },
          { path: 'search', component: SearchStubComponent },
          { path: 'login', component: LoginStubComponent },
          { path: 'calendar', component: InboxStubComponent },
          { path: 'projects', component: InboxStubComponent },
          { path: 'labels', component: InboxStubComponent },
          { path: 'archive', component: InboxStubComponent },
          { path: 'settings', component: InboxStubComponent },
        ]),
        {
          provide: AuthStateService,
          useValue: {
            user: signal({
              id: 'user-1',
              email: 'jordan@example.com',
              name: 'Jordan Doe',
              onboardingCompleted: true,
              workspaceMode: 'personal',
              createdAt: '2026-03-19T00:00:00.000Z',
            }),
            initialized: signal(true),
            currentUserId: signal('user-1'),
            onboardingCompleted: signal(true),
            isAuthenticated: jasmine.createSpy('isAuthenticated').and.returnValue(true),
            signOut: jasmine.createSpy('signOut').and.resolveTo(),
          },
        },
        PreferencesStore,
        {
          provide: ProjectService,
          useValue: { projects: pinnedProjects },
        },
        {
          provide: LabelService,
          useValue: { labels: signal([]), refresh: jasmine.createSpy('refresh') },
        },
        {
          provide: NotificationService,
          useValue: {
            unreadCount: signal(0),
            notifications: signal([]),
            timezoneUnavailable: signal(false),
            fetchUnreadCount: jasmine.createSpy('fetchUnreadCount').and.resolveTo(),
            fetchNotifications: jasmine.createSpy('fetchNotifications').and.resolveTo(),
            markAsRead: jasmine.createSpy('markAsRead').and.resolveTo(),
          },
        },
        {
          provide: DueTimeSchedulerService,
          useValue: {
            start: jasmine.createSpy('start'),
            stop: jasmine.createSpy('stop'),
          },
        },
      ],
    }).compileComponents();

    preferences = TestBed.inject(PreferencesStore);
  });

  it('starts the due-time scheduler while authenticated and stops it on destroy', () => {
    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();

    const scheduler = TestBed.inject(DueTimeSchedulerService) as unknown as {
      start: jasmine.Spy;
      stop: jasmine.Spy;
    };
    expect(scheduler.start).toHaveBeenCalled();

    fixture.destroy();
    expect(scheduler.stop).toHaveBeenCalled();
  });

  it('renders the personal navigation in the planned order', () => {
    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();

    const labels = fixture.debugElement
      .queryAll(By.css('.nav-item'))
      .map((element) => element.nativeElement.textContent.replace(/\s+/g, ' ').trim());

    expect(labels).toEqual([
      'Inbox',
      'Today',
      'Upcoming',
      'Calendar',
      'Projects',
      'Labels',
      'Completed',
    ]);
  });

  it('shows a collapsible pinned projects group when projects are pinned', () => {
    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.css('.pinned-group'))).toBeNull();

    pinnedProjects.set([
      {
        id: 'project-1',
        name: 'Launch Yotara',
        description: '',
        color: 'teal',
        kind: 'project',
        sortOrder: 0,
        pinned: true,
        ownerId: 'user-1',
        taskCount: 4,
        completedTaskCount: 1,
        openTaskCount: 3,
        createdAt: '2026-04-01T00:00:00Z',
        updatedAt: '2026-04-01T00:00:00Z',
      },
    ]);
    fixture.detectChanges();

    expect(fixture.debugElement.query(By.css('.pinned-group'))).toBeTruthy();
    expect(fixture.debugElement.query(By.css('.pinned-item')).nativeElement.textContent).toContain(
      'Launch Yotara',
    );

    fixture.componentInstance['togglePinnedGroup']();
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.css('.pinned-item'))).toBeNull();
  });

  it('renders the top bar branding and user avatar', () => {
    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();

    expect(
      fixture.debugElement.query(By.css('.topbar-brand')).nativeElement.textContent.trim(),
    ).toBe('Yotara');
    expect(fixture.debugElement.query(By.css('.avatar')).nativeElement.textContent.trim()).toBe(
      'JD',
    );
  });

  it('shows only the semantic version in the sidebar', () => {
    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();

    expect(
      fixture.debugElement.query(By.css('.version-tag')).nativeElement.textContent.trim(),
    ).toBe(APP_VERSION.version);
    expect(fixture.debugElement.query(By.css('.version-hash'))).toBeNull();
  });

  it('opens and closes the mobile navigation drawer', fakeAsync(() => {
    const fixture = TestBed.createComponent(PersonalShellComponent);
    const router = TestBed.inject(Router);
    fixture.detectChanges();

    const toggleButton = fixture.debugElement.query(By.css('.menu-toggle')).nativeElement;
    toggleButton.click();
    fixture.detectChanges();

    expect(
      fixture.debugElement
        .query(By.css('.sidebar'))
        .nativeElement.classList.contains('sidebar-open'),
    ).toBeTrue();
    expect(fixture.debugElement.query(By.css('.mobile-backdrop'))).toBeTruthy();

    void router.navigateByUrl('/tasks');
    tick();
    fixture.detectChanges();

    expect(
      fixture.debugElement
        .query(By.css('.sidebar'))
        .nativeElement.classList.contains('sidebar-open'),
    ).toBeFalse();
  }));

  it('navigates to the search results page when the search form is submitted', fakeAsync(() => {
    const fixture = TestBed.createComponent(PersonalShellComponent);
    const router = TestBed.inject(Router);
    fixture.detectChanges();

    fixture.componentInstance['searchQuery'].set('Launch Yotara');
    fixture.detectChanges();

    fixture.debugElement.query(By.css('.search-shell')).triggerEventHandler('ngSubmit', {});
    tick();
    fixture.detectChanges();

    expect(router.url).toContain('/search?q=Launch%20Yotara');
  }));

  describe('Login tip popup', () => {
    it('shows a random tip when not previously dismissed', () => {
      const fixture = TestBed.createComponent(PersonalShellComponent);
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('.tip-popup'))).toBeTruthy();
      expect(
        fixture.debugElement.query(By.css('.tip-text')).nativeElement.textContent.trim(),
      ).toBeTruthy();
    });

    it('does not show tip when previously dismissed', () => {
      preferences.setLoginTipDismissed(true);

      const fixture = TestBed.createComponent(PersonalShellComponent);
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('.tip-popup'))).toBeNull();
    });

    it('dismisses the tip when Got it is clicked', () => {
      const fixture = TestBed.createComponent(PersonalShellComponent);
      fixture.detectChanges();

      fixture.debugElement.query(By.css('.tip-gotit')).nativeElement.click();
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('.tip-popup'))).toBeNull();
      expect(preferences.loginTipDismissed()).toBeTrue();
    });

    it("persists dismissal when Don't show again is checked before clicking Got it", () => {
      const fixture = TestBed.createComponent(PersonalShellComponent);
      fixture.detectChanges();

      const checkbox = fixture.debugElement.query(By.css('.tip-checkbox')).nativeElement;
      checkbox.click();
      fixture.detectChanges();

      fixture.debugElement.query(By.css('.tip-gotit')).nativeElement.click();
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('.tip-popup'))).toBeNull();
      expect(preferences.loginTipDismissed()).toBeTrue();
    });

    it('dismisses the tip when backdrop is clicked', () => {
      const fixture = TestBed.createComponent(PersonalShellComponent);
      fixture.detectChanges();

      fixture.debugElement.query(By.css('.tip-backdrop')).nativeElement.click();
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('.tip-popup'))).toBeNull();
    });

    it('dismisses the tip when X button is clicked', () => {
      const fixture = TestBed.createComponent(PersonalShellComponent);
      fixture.detectChanges();

      fixture.debugElement.query(By.css('.tip-close')).nativeElement.click();
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('.tip-popup'))).toBeNull();
    });
  });

  it('renders the bell icon with notification badge when unread count > 0', () => {
    const notifService = TestBed.inject(NotificationService) as any;
    notifService.unreadCount.set(3);

    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();

    const badge = fixture.debugElement.query(By.css('.notification-badge'));
    expect(badge).toBeTruthy();
    expect(badge.nativeElement.textContent.trim()).toBe('3');
  });

  it('shows notification dropdown when bell is clicked and fetches notifications', () => {
    const notifService = TestBed.inject(NotificationService) as any;
    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();

    const bellButton = fixture.debugElement.queryAll(By.css('.icon-button'))[0];
    bellButton.nativeElement.click();
    fixture.detectChanges();

    expect(fixture.debugElement.query(By.css('.notifications-dropdown'))).toBeTruthy();
    expect(notifService.fetchNotifications).toHaveBeenCalled();
    expect(notifService.fetchUnreadCount).toHaveBeenCalled();
  });

  it('explains the missing timezone in the notification dropdown', () => {
    const notifService = TestBed.inject(NotificationService) as any;
    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();

    fixture.debugElement.queryAll(By.css('.icon-button'))[0].nativeElement.click();
    fixture.detectChanges();

    expect(fixture.debugElement.query(By.css('.notifications-timezone-note'))).toBeNull();

    notifService.timezoneUnavailable.set(true);
    fixture.detectChanges();

    const note = fixture.debugElement.query(By.css('.notifications-timezone-note'));
    expect(note).toBeTruthy();
    expect(note.nativeElement.getAttribute('role')).toBe('status');
    expect(note.nativeElement.textContent).toContain('Timezone not detected');
  });

  it('keeps the notification list scrollable when there are many notifications', () => {
    const notifService = TestBed.inject(NotificationService) as any;
    notifService.notifications.set(
      Array.from({ length: 25 }, (_, i) => ({
        id: `n${i}`,
        type: 'due_today' as const,
        title: `Task ${i}`,
        body: `Body ${i}`,
        read: false,
        readAt: null,
        createdAt: '2026-07-17T10:00:00.000Z',
      })),
    );

    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();

    const bellButton = fixture.debugElement.queryAll(By.css('.icon-button'))[0];
    bellButton.nativeElement.click();
    fixture.detectChanges();

    const dropdown = fixture.debugElement.query(By.css('.notifications-dropdown'));
    const list = fixture.debugElement.query(By.css('.notifications-dropdown-list'));

    expect(dropdown).toBeTruthy();
    expect(list).toBeTruthy();
    expect(list.nativeElement.querySelectorAll('.notification-dropdown-item').length).toBe(25);

    const dropdownStyle = getComputedStyle(dropdown.nativeElement);
    const listStyle = getComputedStyle(list.nativeElement);
    expect(dropdownStyle.maxHeight).not.toBe('none');
    expect(listStyle.overflowY).toBe('auto');

    // The header stays fixed while only the list scrolls.
    const header = fixture.debugElement.query(By.css('.notifications-dropdown-header'));
    expect(header.nativeElement.parentElement).toBe(dropdown.nativeElement);
    expect(list.nativeElement.parentElement).toBe(dropdown.nativeElement);
  });

  it('labels timed reminders correctly and shows the notification title', () => {
    const notifService = TestBed.inject(NotificationService) as any;
    notifService.notifications.set([
      {
        id: 'n-time',
        type: 'due_time',
        title: 'Pay the invoice',
        body: 'Task due now',
        read: false,
        readAt: null,
        createdAt: '2026-07-17T10:00:00.000Z',
      },
    ]);

    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();
    const bellButton = fixture.debugElement.queryAll(By.css('.icon-button'))[0];
    bellButton.nativeElement.click();
    fixture.detectChanges();

    const item = fixture.debugElement.query(By.css('.notification-dropdown-item'));
    expect(item.nativeElement.textContent).toContain('Due now');
    expect(item.nativeElement.textContent).toContain('Pay the invoice');
  });

  it('calls markAsRead when clicking an unread notification in the dropdown', async () => {
    const notifService = TestBed.inject(NotificationService) as any;
    notifService.notifications.set([
      {
        id: 'n1',
        type: 'due_today',
        title: 'Task due today',
        body: 'My task',
        read: false,
        readAt: null,
        createdAt: '2026-07-17T10:00:00.000Z',
      },
    ]);

    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();

    const bellButton = fixture.debugElement.queryAll(By.css('.icon-button'))[0];
    bellButton.nativeElement.click();
    fixture.detectChanges();

    const dropdownItem = fixture.debugElement.query(By.css('.notification-dropdown-item'));
    expect(dropdownItem).toBeTruthy();
    dropdownItem.nativeElement.click();
    fixture.detectChanges();

    expect(notifService.markAsRead).toHaveBeenCalledWith('n1');
  });

  it('does not call markAsRead for already-read notification in dropdown', async () => {
    const notifService = TestBed.inject(NotificationService) as any;
    notifService.notifications.set([
      {
        id: 'n2',
        type: 'overdue',
        title: 'Task overdue',
        body: 'Old task',
        read: true,
        readAt: '2026-07-17T11:00:00.000Z',
        createdAt: '2026-07-16T10:00:00.000Z',
      },
    ]);

    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();

    const bellButton = fixture.debugElement.queryAll(By.css('.icon-button'))[0];
    bellButton.nativeElement.click();
    fixture.detectChanges();

    const dropdownItem = fixture.debugElement.query(By.css('.notification-dropdown-item'));
    dropdownItem.nativeElement.click();
    fixture.detectChanges();

    expect(notifService.markAsRead).not.toHaveBeenCalled();
  });

  it('toggles sidebar collapsed state', () => {
    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();

    expect(fixture.componentInstance['sidebarCollapsed']()).toBeFalse();
    fixture.componentInstance['toggleSidebar']();
    expect(fixture.componentInstance['sidebarCollapsed']()).toBeTrue();
    fixture.componentInstance['toggleSidebar']();
    expect(fixture.componentInstance['sidebarCollapsed']()).toBeFalse();
  });

  it('toggles and closes mobile menu', () => {
    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();

    expect(fixture.componentInstance['mobileMenuOpen']()).toBeFalse();
    fixture.componentInstance['toggleMobileMenu']();
    expect(fixture.componentInstance['mobileMenuOpen']()).toBeTrue();

    const closeBtn = fixture.debugElement.query(By.css('.mobile-close-button'));
    expect(closeBtn).toBeTruthy();
    closeBtn.nativeElement.click();
    expect(fixture.componentInstance['mobileMenuOpen']()).toBeFalse();
  });

  it('toggles profile menu', () => {
    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();

    expect(fixture.componentInstance['profileMenuOpen']()).toBeFalse();
    fixture.componentInstance['toggleProfileMenu']();
    expect(fixture.componentInstance['profileMenuOpen']()).toBeTrue();
    fixture.componentInstance['closeProfileMenu']();
    expect(fixture.componentInstance['profileMenuOpen']()).toBeFalse();
  });

  it('toggles preferences menu and closes profile menu', () => {
    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();

    fixture.componentInstance['profileMenuOpen'].set(true);
    fixture.componentInstance['togglePreferencesMenu']();
    expect(fixture.componentInstance['profileMenuOpen']()).toBeFalse();
    expect(fixture.componentInstance['preferencesMenuOpen']()).toBeTrue();
    fixture.componentInstance['closePreferencesMenu']();
    expect(fixture.componentInstance['preferencesMenuOpen']()).toBeFalse();
  });

  it('closes notifications', () => {
    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();

    fixture.componentInstance['notificationsOpen'].set(true);
    fixture.componentInstance['closeNotifications']();
    expect(fixture.componentInstance['notificationsOpen']()).toBeFalse();
  });

  it('handleStayFocused closes profile and logout dialog', () => {
    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();

    fixture.componentInstance['profileMenuOpen'].set(true);
    fixture.componentInstance['logoutDialogOpen'].set(true);
    fixture.componentInstance['handleStayFocused']();
    expect(fixture.componentInstance['profileMenuOpen']()).toBeFalse();
    expect(fixture.componentInstance['logoutDialogOpen']()).toBeFalse();
  });

  it('openLogoutDialog opens the dialog and closes profile menu', () => {
    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();

    fixture.componentInstance['profileMenuOpen'].set(true);
    fixture.componentInstance['openLogoutDialog']();
    expect(fixture.componentInstance['profileMenuOpen']()).toBeFalse();
    expect(fixture.componentInstance['logoutDialogOpen']()).toBeTrue();
  });

  it('closeLogoutDialog closes the dialog', () => {
    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();

    fixture.componentInstance['logoutDialogOpen'].set(true);
    fixture.componentInstance['closeLogoutDialog']();
    expect(fixture.componentInstance['logoutDialogOpen']()).toBeFalse();
  });

  it('confirmLogout calls signOut and navigates to login', fakeAsync(() => {
    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();

    fixture.componentInstance['logoutDialogOpen'].set(true);
    void fixture.componentInstance['confirmLogout']();
    tick();
    fixture.detectChanges();

    const authState = TestBed.inject(AuthStateService) as any;
    expect(authState.signOut).toHaveBeenCalled();
  }));

  it('confirmLogout is a no-op when already signing out', () => {
    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();

    fixture.componentInstance['signingOut'].set(true);
    void fixture.componentInstance['confirmLogout']();

    const authState = TestBed.inject(AuthStateService) as any;
    expect(authState.signOut).not.toHaveBeenCalled();
  });

  it('toggleProfileMenu closes preferences menu', () => {
    const fixture = TestBed.createComponent(PersonalShellComponent);
    fixture.detectChanges();

    fixture.componentInstance['preferencesMenuOpen'].set(true);
    fixture.componentInstance['toggleProfileMenu']();
    expect(fixture.componentInstance['preferencesMenuOpen']()).toBeFalse();
    expect(fixture.componentInstance['profileMenuOpen']()).toBeTrue();
  });

  describe('keyboard shortcuts', () => {
    it('opens and closes the keyboard shortcuts modal via ? and Done', () => {
      preferences.setLoginTipDismissed(true);
      const fixture = TestBed.createComponent(PersonalShellComponent);
      fixture.detectChanges();

      document.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: true }));
      fixture.detectChanges();
      expect(fixture.componentInstance['shortcutsModalOpen']()).toBeTrue();
      expect(fixture.debugElement.query(By.css('app-keyboard-shortcuts-modal'))).toBeTruthy();

      const doneBtn = fixture.debugElement.query(
        By.css('app-keyboard-shortcuts-modal .primary-button'),
      );
      doneBtn.nativeElement.click();
      fixture.detectChanges();
      expect(fixture.componentInstance['shortcutsModalOpen']()).toBeFalse();
    });

    it('focuses search on / and blurs on Escape', () => {
      preferences.setLoginTipDismissed(true);
      const fixture = TestBed.createComponent(PersonalShellComponent);
      fixture.detectChanges();

      const searchEl = fixture.debugElement.query(By.css('.search-shell input')).nativeElement;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: '/' }));
      fixture.detectChanges();
      expect(document.activeElement).toBe(searchEl);

      searchEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      expect(document.activeElement).not.toBe(searchEl);
    });

    it('toggles sidebar with M and opens quick capture modal with Q fallback', () => {
      preferences.setLoginTipDismissed(true);
      const fixture = TestBed.createComponent(PersonalShellComponent);
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('app-personal-task-modal'))).toBeNull();
      expect(fixture.componentInstance['sidebarCollapsed']()).toBeFalse();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'm' }));
      expect(fixture.componentInstance['sidebarCollapsed']()).toBeTrue();

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'q' }));
      fixture.detectChanges();
      expect(fixture.debugElement.query(By.css('app-personal-task-modal'))).toBeTruthy();
      expect(fixture.componentInstance['shellWorkspace']()?.['modalOpen']()).toBeTrue();

      fixture.componentInstance['shellWorkspace']()?.closeTaskModal();
      fixture.detectChanges();
      expect(fixture.debugElement.query(By.css('app-personal-task-modal'))).toBeNull();
    });

    it('navigates via G-chords and shows the chord HUD', fakeAsync(() => {
      preferences.setLoginTipDismissed(true);
      const fixture = TestBed.createComponent(PersonalShellComponent);
      fixture.detectChanges();
      const router = TestBed.inject(Router);
      const navSpy = spyOn(router, 'navigate').and.resolveTo(true);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'g' }));
      fixture.detectChanges();
      expect(fixture.debugElement.query(By.css('.chord-hud'))).toBeTruthy();

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 't' }));
      tick();
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('.chord-hud'))).toBeNull();
      expect(navSpy).toHaveBeenCalledWith(['/tasks'], { queryParams: { view: 'today' } });
    }));

    it('traverses task title buttons inside .page-surface with J and K', () => {
      preferences.setLoginTipDismissed(true);
      const fixture = TestBed.createComponent(PersonalShellComponent);
      fixture.detectChanges();

      const surface = fixture.debugElement.query(By.css('.page-surface')).nativeElement;
      if (!(surface instanceof HTMLElement)) {
        fail('Expected .page-surface HTMLElement');
        return;
      }
      const btn1 = document.createElement('button');
      btn1.className = 'task-title-button';
      btn1.textContent = 'First';
      const btn2 = document.createElement('button');
      btn2.className = 'task-title-button';
      btn2.textContent = 'Second';
      surface.append(btn1, btn2);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'j' }));
      expect(document.activeElement).toBe(btn1);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'j' }));
      expect(document.activeElement).toBe(btn2);

      // Clamps at last item
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'j' }));
      expect(document.activeElement).toBe(btn2);

      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }));
      expect(document.activeElement).toBe(btn1);

      // Clamps at first item
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k' }));
      expect(document.activeElement).toBe(btn1);
    });
  });
});
