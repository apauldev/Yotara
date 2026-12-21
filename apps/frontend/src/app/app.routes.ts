import { Routes } from '@angular/router';
import { authGuard } from './core/guards/auth.guard';
import { onboardingGuard } from './core/guards/onboarding.guard';
import { personalModeMatchGuard, teamModeMatchGuard } from './core/guards/workspace-mode.guard';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'login',
  },
  {
    path: 'onboarding',
    canActivate: [authGuard, onboardingGuard],
    loadComponent: () =>
      import('./features/onboarding/pages/startup-wizard/startup-wizard.component').then(
        (m) => m.StartupWizardComponent,
      ),
  },
  {
    path: 'login',
    loadComponent: () => import('./features/auth/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'verify-email',
    // No auth guard: the emailed link is clicked before the user has a session.
    loadComponent: () =>
      import('./features/auth/verify-email.component').then((m) => m.VerifyEmailComponent),
  },
  {
    path: 'forgot-password',
    loadComponent: () =>
      import('./features/auth/forgot-password.component').then((m) => m.ForgotPasswordComponent),
  },
  {
    path: 'reset-password',
    loadComponent: () =>
      import('./features/auth/reset-password.component').then((m) => m.ResetPasswordComponent),
  },
  {
    path: '',
    canMatch: [personalModeMatchGuard],
    canActivateChild: [authGuard, onboardingGuard],
    loadComponent: () =>
      import('./features/personal/shell/personal-shell.component').then(
        (m) => m.PersonalShellComponent,
      ),
    children: [
      {
        path: 'tasks',
        loadComponent: () =>
          import('./features/personal/pages/task-list-page/task-list-page.component').then(
            (m) => m.TaskListPageComponent,
          ),
      },
      {
        path: 'inbox',
        redirectTo: '/tasks?view=inbox',
        pathMatch: 'full',
      },
      {
        path: 'today',
        redirectTo: '/tasks?view=today',
        pathMatch: 'full',
      },
      {
        path: 'upcoming',
        redirectTo: '/tasks?view=upcoming',
        pathMatch: 'full',
      },
      {
        path: 'projects/:id',
        loadComponent: () =>
          import('./features/personal/pages/project-detail-page.component').then(
            (m) => m.ProjectDetailPageComponent,
          ),
      },
      {
        path: 'projects',
        loadComponent: () =>
          import('./features/personal/pages/projects-page.component').then(
            (m) => m.ProjectsPageComponent,
          ),
      },
      {
        path: 'labels',
        loadComponent: () =>
          import('./features/personal/pages/labels-page.component').then(
            (m) => m.LabelsPageComponent,
          ),
      },
      {
        path: 'archive',
        loadComponent: () =>
          import('./features/personal/pages/archive-page.component').then(
            (m) => m.ArchivePageComponent,
          ),
      },
      {
        path: 'settings',
        loadComponent: () =>
          import('./features/personal/pages/settings-page.component').then(
            (m) => m.SettingsPageComponent,
          ),
      },
      {
        path: 'notifications',
        loadComponent: () =>
          import('./features/personal/pages/notifications-page.component').then(
            (m) => m.NotificationsPageComponent,
          ),
      },
      {
        path: 'search',
        loadComponent: () =>
          import('./features/personal/pages/search-page/search-page.component').then(
            (m) => m.SearchPageComponent,
          ),
      },
      {
        path: 'calendar',
        loadComponent: () =>
          import('./features/personal/pages/calendar-page/calendar-page.component').then(
            (m) => m.CalendarPageComponent,
          ),
      },
      {
        path: 'help',
        loadComponent: () =>
          import('./features/help/help-page.component').then((m) => m.HelpPageComponent),
      },
      {
        path: 'help/:slug',
        loadComponent: () =>
          import('./features/help/help-page.component').then((m) => m.HelpPageComponent),
      },
      {
        path: '**',
        loadComponent: () =>
          import('./features/error/not-found.component').then((m) => m.NotFoundComponent),
      },
    ],
  },
  {
    path: '',
    canMatch: [teamModeMatchGuard],
    canActivateChild: [authGuard, onboardingGuard],
    loadComponent: () =>
      import('./features/shell/auth-shell.component').then((m) => m.AuthShellComponent),
    children: [
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./features/tasks/pages/tasks-page/tasks-page.component').then(
            (m) => m.TasksPageComponent,
          ),
      },
      {
        path: '**',
        loadComponent: () =>
          import('./features/error/not-found.component').then((m) => m.NotFoundComponent),
      },
    ],
  },
  {
    path: '**',
    loadComponent: () =>
      import('./features/error/not-found.component').then((m) => m.NotFoundComponent),
  },
];
