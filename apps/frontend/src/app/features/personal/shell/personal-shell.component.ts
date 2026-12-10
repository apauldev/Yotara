import { CommonModule, DOCUMENT } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
  ElementRef,
  afterNextRender,
  ChangeDetectionStrategy,
  OnDestroy,
} from '@angular/core';
import {
  ActivatedRoute,
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { FormsModule } from '@angular/forms';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import {
  faBars,
  faEnvelope,
  faCalendarDays,
  faCalendarWeek,
  faBoxArchive,
  faInbox,
  faArrowRightLong,
  faRocket,
  faThumbtack,
  faSliders,
  faTag,
  faChevronDown,
  faChevronLeft,
  faChevronRight,
  faLightbulb,
  faXmark,
} from '@fortawesome/free-solid-svg-icons';
import { filter } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { APP_VERSION } from '../../../core/constants/version';
import { TIPS, type Tip } from '../../../core/constants/tips';
import { AuthStateService } from '../../../core/services/auth-state.service';
import { ProjectService } from '../../../core/services/project.service';
import { TaskService } from '../../../core/services/task.service';
import { ThemeService } from '../../../core/services/theme.service';
import { PreferencesStore } from '../../../core/services/preferences-store.service';
import { NotificationService } from '../../../core/services/notification.service';
import { DueTimeSchedulerService } from '../../../core/services/due-time-scheduler.service';
import { KeyboardShortcutService } from '../../../core/services/keyboard-shortcut.service';
import { QuickCaptureCoordinatorService } from '../../../core/services/quick-capture-coordinator.service';
import { projectPaletteFor } from '../project-presentation';
import { TIMED_REMINDERS_UNAVAILABLE } from '../utils/timezone-notices';
import { LogoutConfirmModalComponent } from '../../../shared/ui/logout-confirm-modal/logout-confirm-modal.component';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import type { Notification, NotificationType, Project } from '@yotara/shared';
import { AppStatusComponent } from '../../../shared/ui/app-status/app-status.component';
import { PersonalTaskWorkspaceComponent } from '../components/personal-task-workspace.component';
import { KeyboardShortcutsModalComponent } from '../components/keyboard-shortcuts-modal/keyboard-shortcuts-modal.component';

type PersonalIcon = 'inbox' | 'today' | 'upcoming' | 'calendar' | 'projects' | 'labels' | 'archive';

interface PersonalNavItem {
  label: string;
  route: string;
  icon: PersonalIcon;
  queryParams?: Record<string, string>;
}

@Component({
  selector: 'app-personal-shell',
  standalone: true,
  styleUrl: './personal-shell.component.css',
  imports: [
    CommonModule,
    FormsModule,
    FontAwesomeModule,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    LogoutConfirmModalComponent,
    AppStatusComponent,
    AvatarComponent,
    PersonalTaskWorkspaceComponent,
    KeyboardShortcutsModalComponent,
  ],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './personal-shell.component.html',
})
export class PersonalShellComponent implements OnDestroy {
  protected readonly appVersion = APP_VERSION;
  protected readonly faBars = faBars;
  protected readonly faEnvelope = faEnvelope;
  protected readonly faArrowRightLong = faArrowRightLong;
  protected readonly faCalendarDays = faCalendarDays;
  protected readonly faCalendarWeek = faCalendarWeek;
  protected readonly faBoxArchive = faBoxArchive;
  protected readonly faInbox = faInbox;
  protected readonly faRocket = faRocket;
  protected readonly faThumbtack = faThumbtack;
  protected readonly faSliders = faSliders;
  protected readonly faTag = faTag;
  protected readonly faChevronDown = faChevronDown;
  protected readonly faChevronLeft = faChevronLeft;
  protected readonly faChevronRight = faChevronRight;
  protected readonly projectPaletteFor = projectPaletteFor;
  protected readonly faLightbulb = faLightbulb;
  protected readonly faXmark = faXmark;
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  protected readonly authState = inject(AuthStateService);
  protected readonly projectService = inject(ProjectService);
  protected readonly taskService = inject(TaskService);
  protected readonly themeService = inject(ThemeService);
  protected readonly notificationService = inject(NotificationService);
  protected readonly timedRemindersUnavailable = TIMED_REMINDERS_UNAVAILABLE;
  private readonly dueTimeScheduler = inject(DueTimeSchedulerService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  private readonly cdr = inject(ChangeDetectorRef);
  protected readonly keyboardShortcuts = inject(KeyboardShortcutService);
  private readonly quickCapture = inject(QuickCaptureCoordinatorService);
  protected readonly searchQuery = signal(this.route.snapshot.queryParamMap.get('q') ?? '');
  protected readonly showTip = signal<Tip | null>(null);
  protected readonly tipDontShowAgain = signal(false);
  private preferences = inject(PreferencesStore);

  protected readonly navItems: PersonalNavItem[] = [
    { label: 'Inbox', route: '/tasks', icon: 'inbox', queryParams: { view: 'inbox' } },
    { label: 'Today', route: '/tasks', icon: 'today', queryParams: { view: 'today' } },
    { label: 'Upcoming', route: '/tasks', icon: 'upcoming', queryParams: { view: 'upcoming' } },
    { label: 'Calendar', route: '/calendar', icon: 'calendar' },
    { label: 'Projects', route: '/projects', icon: 'projects' },
    { label: 'Labels', route: '/labels', icon: 'labels' },
    { label: 'Completed', route: '/archive', icon: 'archive' },
  ];

  protected readonly pinnedProjects = computed(() =>
    this.projectService.projects().filter((project) => project.pinned),
  );
  protected readonly pinnedGroupExpanded = signal(true);

  protected readonly mobileMenuOpen = signal(false);
  protected readonly sidebarCollapsed = signal(false);
  protected readonly now = signal(new Date());
  protected readonly topbarOffset = signal(0);
  private readonly topbar = viewChild<ElementRef<HTMLElement>>('topbar');
  private readonly searchInput = viewChild<ElementRef<HTMLInputElement>>('searchInput');
  private readonly shellWorkspace = viewChild<PersonalTaskWorkspaceComponent>('shellWorkspace');
  private topbarObserver?: ResizeObserver;
  protected readonly profileMenuOpen = signal(false);
  protected readonly preferencesMenuOpen = signal(false);
  protected readonly notificationsOpen = signal(false);
  protected readonly logoutDialogOpen = signal(false);
  protected readonly shortcutsModalOpen = signal(false);
  protected readonly shellCaptureMounted = signal(false);
  protected readonly signingOut = signal(false);

  constructor() {
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.mobileMenuOpen.set(false);
        this.profileMenuOpen.set(false);
        this.preferencesMenuOpen.set(false);
        this.notificationsOpen.set(false);
      });

    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      this.searchQuery.set(params.get('q') ?? '');
    });

    if (!this.preferences.loginTipDismissed()) {
      this.showTip.set(TIPS[Math.floor(Math.random() * TIPS.length)]);
    }

    effect(() => {
      if (this.authState.initialized() && this.authState.isAuthenticated()) {
        this.dueTimeScheduler.start();
      } else if (this.authState.initialized()) {
        this.dueTimeScheduler.stop();
      }
    });

    afterNextRender(() => {
      const element = this.topbar()?.nativeElement;
      if (!element || typeof ResizeObserver === 'undefined') return;

      this.topbarOffset.set(element.offsetHeight);
      this.topbarObserver = new ResizeObserver(() => this.topbarOffset.set(element.offsetHeight));
      this.topbarObserver.observe(element);
    });

    this.registerKeyboardShortcuts();
  }

  ngOnDestroy() {
    this.topbarObserver?.disconnect();
    this.dueTimeScheduler.stop();
  }

  protected onTipCheckboxChange(event: Event) {
    const target = event.target;
    if (target instanceof HTMLInputElement) {
      this.tipDontShowAgain.set(target.checked);
    }
  }

  protected dismissTip() {
    this.preferences.setLoginTipDismissed(true, this.tipDontShowAgain());
    this.showTip.set(null);
  }

  protected async submitSearch() {
    const query = this.searchQuery().trim();

    await this.router.navigate(['/search'], {
      queryParams: query ? { q: query } : {},
    });
  }

  protected toggleMobileMenu() {
    this.mobileMenuOpen.update((open) => !open);
  }

  protected closeMobileMenu() {
    this.mobileMenuOpen.set(false);
  }

  protected toggleSidebar() {
    this.sidebarCollapsed.update((collapsed) => !collapsed);
  }

  protected togglePinnedGroup() {
    this.pinnedGroupExpanded.update((expanded) => !expanded);
  }

  protected async unpinProject(project: Project, event: MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    await this.projectService.updateProject(project.id, { pinned: false });
  }

  protected toggleProfileMenu() {
    this.preferencesMenuOpen.set(false);
    this.profileMenuOpen.update((open) => !open);
  }

  protected closeProfileMenu() {
    this.profileMenuOpen.set(false);
  }

  protected togglePreferencesMenu() {
    this.profileMenuOpen.set(false);
    this.notificationsOpen.set(false);
    this.preferencesMenuOpen.update((open) => !open);
  }

  protected closePreferencesMenu() {
    this.preferencesMenuOpen.set(false);
  }

  protected toggleNotifications() {
    this.preferencesMenuOpen.set(false);
    this.profileMenuOpen.set(false);
    this.notificationsOpen.update((open) => !open);
    if (this.notificationsOpen()) {
      this.notificationService.fetchNotifications();
      this.notificationService.fetchUnreadCount();
    }
  }

  protected closeNotifications() {
    this.notificationsOpen.set(false);
  }

  /** Timed reminders are neither "today" nor "overdue" — label them as due now. */
  protected notificationTypeLabel(type: NotificationType): string {
    switch (type) {
      case 'due_today':
        return 'Today';
      case 'due_time':
        return 'Due now';
      case 'overdue':
        return 'Overdue';
    }
  }

  protected async onNotificationClick(notif: Notification) {
    if (!notif.read) {
      await this.notificationService.markAsRead(notif.id);
    }
    this.closeNotifications();
  }

  protected handleStayFocused() {
    this.profileMenuOpen.set(false);
    this.logoutDialogOpen.set(false);
  }

  protected openLogoutDialog() {
    this.profileMenuOpen.set(false);
    this.logoutDialogOpen.set(true);
  }

  protected closeLogoutDialog() {
    this.logoutDialogOpen.set(false);
  }

  protected openShellCapture() {
    this.shellCaptureMounted.set(true);
    this.cdr.detectChanges();
    this.shellWorkspace()?.openCreateTaskModal();
  }

  protected closeShellCapture() {
    this.shellCaptureMounted.set(false);
  }

  protected openShortcutsModal() {
    this.preferencesMenuOpen.set(false);
    this.profileMenuOpen.set(false);
    this.notificationsOpen.set(false);
    this.shortcutsModalOpen.set(true);
  }

  protected closeShortcutsModal() {
    this.shortcutsModalOpen.set(false);
  }

  protected onSearchEscape(event: Event) {
    event.stopPropagation();
    const input = this.searchInput()?.nativeElement;
    input?.blur();
  }

  private registerKeyboardShortcuts() {
    this.keyboardShortcuts.attach(this.destroyRef);

    const navChords: ReadonlyArray<{
      key: string;
      commands: string[];
      queryParams?: Record<string, string>;
    }> = [
      { key: 'i', commands: ['/tasks'], queryParams: { view: 'inbox' } },
      { key: 't', commands: ['/tasks'], queryParams: { view: 'today' } },
      { key: 'u', commands: ['/tasks'], queryParams: { view: 'upcoming' } },
      { key: 'c', commands: ['/calendar'] },
      { key: 'p', commands: ['/projects'] },
      { key: 'l', commands: ['/labels'] },
      { key: 'a', commands: ['/archive'] },
      { key: 's', commands: ['/settings'] },
    ];

    for (const nav of navChords) {
      this.keyboardShortcuts.register(
        {
          id: `nav:${nav.key}`,
          key: nav.key,
          prefix: 'g',
          handler: () => {
            void this.router.navigate(
              nav.commands,
              nav.queryParams ? { queryParams: nav.queryParams } : undefined,
            );
          },
        },
        this.destroyRef,
      );
    }

    this.keyboardShortcuts.register(
      {
        id: 'global:search',
        key: '/',
        handler: () => {
          const input = this.searchInput()?.nativeElement;
          if (!input) return;
          input.focus();
          input.select();
        },
      },
      this.destroyRef,
    );

    this.keyboardShortcuts.register(
      {
        id: 'global:quick-capture',
        key: 'q',
        handler: () => {
          this.quickCapture.trigger(() => {
            this.openShellCapture();
          });
        },
      },
      this.destroyRef,
    );

    this.keyboardShortcuts.register(
      {
        id: 'global:toggle-sidebar',
        key: 'm',
        handler: () => {
          this.toggleSidebar();
        },
      },
      this.destroyRef,
    );

    this.keyboardShortcuts.register(
      {
        id: 'global:shortcuts-help',
        key: '?',
        shift: 'optional',
        handler: () => {
          this.openShortcutsModal();
        },
      },
      this.destroyRef,
    );

    this.keyboardShortcuts.register(
      {
        id: 'list:next-task',
        key: 'j',
        handler: () => this.moveTaskFocus(1),
      },
      this.destroyRef,
    );

    this.keyboardShortcuts.register(
      {
        id: 'list:prev-task',
        key: 'k',
        handler: () => this.moveTaskFocus(-1),
      },
      this.destroyRef,
    );
  }

  private moveTaskFocus(delta: 1 | -1) {
    const buttons = Array.from(
      this.document.querySelectorAll<HTMLButtonElement>('.page-surface .task-title-button'),
    ).filter(
      (el) =>
        !el.disabled &&
        (typeof el.checkVisibility === 'function'
          ? el.checkVisibility()
          : el.getClientRects().length > 0),
    );

    if (buttons.length === 0) {
      return;
    }

    const active = this.document.activeElement;
    const currentIndex = active instanceof HTMLButtonElement ? buttons.indexOf(active) : -1;

    let nextIndex: number;
    if (currentIndex === -1) {
      nextIndex = delta > 0 ? 0 : buttons.length - 1;
    } else {
      nextIndex = Math.max(0, Math.min(buttons.length - 1, currentIndex + delta));
    }

    const target = buttons[nextIndex];
    target.focus();
    target.scrollIntoView({ block: 'nearest' });
  }

  protected async confirmLogout() {
    if (this.signingOut()) {
      return;
    }

    this.signingOut.set(true);
    try {
      await this.authState.signOut();
      this.logoutDialogOpen.set(false);
      await this.router.navigateByUrl('/login');
    } finally {
      this.signingOut.set(false);
    }
  }
}
