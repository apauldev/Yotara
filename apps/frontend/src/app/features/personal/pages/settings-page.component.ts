import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { faTriangleExclamation } from '@fortawesome/free-solid-svg-icons';
import { APP_VERSION } from '../../../core/constants/version';
import { THEMES } from '../../../core/constants/themes';
import { PreferencesStore } from '../../../core/services/preferences-store.service';
import { ThemeService, Theme } from '../../../core/services/theme.service';
import { PageHeaderComponent } from '../../../shared/components/page-header/page-header.component';
import { ChangePasswordModalComponent } from '../components/change-password-modal.component';
import { DeleteAccountModalComponent } from '../components/delete-account-modal.component';
import { LogoutConfirmModalComponent } from '../../../shared/ui/logout-confirm-modal/logout-confirm-modal.component';
import { AuthStateService } from '../../../core/services/auth-state.service';
import { LogService } from '../../../core/services/log.service';
import { NotificationService } from '../../../core/services/notification.service';
import { ActivatedRoute, Router } from '@angular/router';
import { TaskService } from '../../../core/services/task.service';
import { ProjectService } from '../../../core/services/project.service';
import { LabelService } from '../../../core/services/label.service';
import { AvatarComponent } from '../../../shared/components/avatar/avatar.component';
import { AvatarEditorComponent } from '../../../shared/components/avatar/avatar-editor.component';
import { downloadCsv, downloadJson, CsvColumn } from '../../../shared/utils/export';
import { Task, Project, Label, type DataCounts } from '@yotara/shared';
import { CalendarService } from '../../../core/services/calendar.service';
import { CalendarSourceFormComponent } from '../components/calendar-source-form/calendar-source-form.component';
import type { CalendarSource } from '@yotara/shared';

@Component({
  selector: 'app-settings-page',
  standalone: true,
  imports: [
    CommonModule,
    FontAwesomeModule,
    PageHeaderComponent,
    ChangePasswordModalComponent,
    DeleteAccountModalComponent,
    LogoutConfirmModalComponent,
    AvatarComponent,
    AvatarEditorComponent,
    CalendarSourceFormComponent,
  ],
  template: `
    <section class="page">
      <app-page-header title="Settings" />

      <div class="settings-card">
        <div class="settings-section">
          <h3 class="section-title">Appearance</h3>
          <div class="settings-item">
            <div class="settings-item-copy">
              <strong>Application theme</strong>
              <span>Choose your preferred visual style.</span>
            </div>
            <select
              class="settings-select"
              (change)="onThemeChange($event)"
              aria-label="Select theme"
            >
              @for (option of themes; track option.id) {
                <option [value]="option.id" [selected]="option.id === themeService.theme()">
                  {{ option.label }}
                </option>
              }
            </select>
          </div>

          <label class="settings-item settings-toggle">
            <div class="settings-item-copy">
              <strong>Show label names in task lists</strong>
              <span>
                On, task cards show each label's name beside its icon. Off, labels appear as icons
                only; use the ⋯ button to see the names.
              </span>
            </div>
            <input
              type="checkbox"
              class="toggle-input"
              [checked]="showLabelNames()"
              (change)="onShowLabelNamesChange($event)"
              aria-label="Toggle label names in task lists"
            />
          </label>

          <label class="settings-item settings-toggle">
            <div class="settings-item-copy">
              <strong>Color-first labels</strong>
              <span>Fill full label chips with their label color instead of a soft tint.</span>
            </div>
            <input
              type="checkbox"
              class="toggle-input"
              [checked]="colorFirstLabels()"
              (change)="onColorFirstLabelsChange($event)"
              aria-label="Toggle color-first labels"
            />
          </label>
        </div>

        <div class="settings-section">
          <h3 class="section-title">Behavior</h3>
          <label class="settings-item settings-toggle">
            <div class="settings-item-copy">
              <strong>Auto-clear completed tasks</strong>
              <span>Turn this off to keep completed tasks indefinitely.</span>
            </div>
            <input
              type="checkbox"
              class="toggle-input"
              [checked]="archiveAutoDelete()"
              (change)="onArchiveCleanupChange($event)"
              [disabled]="isSavingArchiveCleanup()"
              aria-label="Toggle auto-clear for completed tasks"
            />
          </label>

          <div class="settings-item">
            <div class="settings-item-copy">
              <strong>Capture behavior</strong>
              <span>Choose how the task capture bar behaves by default.</span>
            </div>
            <select
              class="settings-select"
              [value]="captureBehavior()"
              (change)="onCaptureBehaviorChange($event)"
              [disabled]="isSavingCaptureBehavior()"
              aria-label="Select capture behavior"
            >
              <option value="quick">Quick Capture (Default)</option>
              <option value="capture">Full Capture (Open Modal)</option>
            </select>
          </div>

          <label class="settings-item settings-toggle">
            <div class="settings-item-copy">
              <strong>Complete task confirmation</strong>
              <span>When disabled, tasks complete immediately without a confirmation dialog.</span>
            </div>
            <input
              type="checkbox"
              class="toggle-input"
              [checked]="skipCompleteConfirm()"
              (change)="onSkipCompleteConfirmChange($event)"
              aria-label="Toggle complete confirmation dialog"
            />
          </label>

          <label class="settings-item settings-toggle">
            <div class="settings-item-copy">
              <strong>Task completion notifications</strong>
              <span>Show a confirmation toast when you check a task as done.</span>
            </div>
            <input
              type="checkbox"
              class="toggle-input"
              [checked]="actionNotifications()"
              (change)="onActionNotificationsChange($event)"
              aria-label="Toggle task completion notifications"
            />
          </label>

          <label class="settings-item settings-toggle">
            <div class="settings-item-copy">
              <strong>Daily insights</strong>
              <span>Show Daily Clarity and Yotara Journal prompts in the page header.</span>
            </div>
            <input
              type="checkbox"
              class="toggle-input"
              [checked]="showInsights()"
              (change)="onShowInsightsChange($event)"
              aria-label="Toggle daily insights"
            />
          </label>

          <label class="settings-item settings-toggle">
            <div class="settings-item-copy">
              <strong>Keyboard shortcuts</strong>
              <span>
                Use keyboard shortcuts and G-chords to navigate, capture, and save tasks. Press ? to
                view all shortcuts.
              </span>
            </div>
            <input
              type="checkbox"
              class="toggle-input"
              [checked]="keyboardShortcutsEnabled()"
              (change)="onKeyboardShortcutsChange($event)"
              aria-label="Toggle keyboard shortcuts"
            />
          </label>

          <label class="settings-item settings-toggle">
            <div class="settings-item-copy">
              <strong>Show login tips</strong>
              <span>Display productivity tips after signing in.</span>
            </div>
            <input
              type="checkbox"
              class="toggle-input"
              [checked]="showLoginTips()"
              (change)="onShowLoginTipsChange($event)"
              aria-label="Toggle login tips"
            />
          </label>

          <label class="settings-item settings-toggle">
            <div class="settings-item-copy">
              <strong>Desktop notifications</strong>
              <span>
                @if (!notificationService.isSupported) {
                  Not supported in this browser
                } @else if (notificationService.permission() === 'denied') {
                  Blocked — enable in browser settings
                } @else {
                  Show browser notifications when tasks are due. Only works while Yotara is open in
                  this browser — it is not a push notification, so it cannot reach you when Yotara
                  is closed.
                }
              </span>
            </div>
            @if (notificationService.isSupported && notificationService.permission() !== 'denied') {
              <input
                type="checkbox"
                class="toggle-input"
                [checked]="desktopNotifications()"
                (change)="onDesktopNotificationsChange($event)"
                aria-label="Toggle desktop notifications"
              />
            } @else {
              <span class="coming-soon">Off</span>
            }
          </label>
          <!-- <div class="settings-item settings-item-disabled">
            <div class="settings-item-copy">
              <strong>Email digests</strong>
              <span>Weekly summary of your tasks.</span>
            </div>
            <span class="coming-soon">Coming soon</span>
          </div> -->
        </div>

        <!-- <div class="settings-section">
          <h3 class="section-title">Preferences</h3>
          <div class="settings-item settings-item-disabled">
            <div class="settings-item-copy">
              <strong>Default view</strong>
              <span>Set your preferred task view.</span>
            </div>
            <span class="coming-soon">Coming soon</span>
          </div>
          <div class="settings-item settings-item-disabled">
            <div class="settings-item-copy">
              <strong>Sort order</strong>
              <span>Arrange tasks by priority, date, or custom.</span>
            </div>
            <span class="coming-soon">Coming soon</span>
          </div>
        </div> -->

        <div class="settings-section">
          <h3 class="section-title">Account</h3>
          <div class="settings-item">
            <div class="settings-item-copy">
              <strong>Profile photo</strong>
              <span>Processed in your browser. Initials show when no photo is set.</span>
            </div>
            <div class="profile-photo-control">
              <app-avatar
                [image]="userImage()"
                [name]="userName()"
                [email]="userEmail()"
                size="sm"
              />
              <button type="button" class="photo-link" (click)="openAvatarEditor()">
                {{ userImage() ? 'Change' : 'Add photo' }}
              </button>
              @if (userImage()) {
                <button
                  type="button"
                  class="photo-link photo-link-danger"
                  [disabled]="isSavingPhoto()"
                  (click)="onPhotoRemove()"
                >
                  {{ isSavingPhoto() ? 'Removing…' : 'Remove' }}
                </button>
              }
            </div>
          </div>
          @if (photoError() && !isAvatarEditorOpen()) {
            <p class="photo-inline-error" role="alert">{{ photoError() }}</p>
          }
          <div class="settings-item">
            <div class="settings-item-copy">
              <strong>{{ isLocalAccountsMode() ? 'Username' : 'Email' }}</strong>
              <span>{{ accountIdentifier() || '—' }}</span>
            </div>
            @if (isLocalAccountsMode()) {
              <span class="verified-badge">Server account</span>
            } @else {
              <span class="verified-badge" [class.unverified]="!emailVerified()">
                @if (emailVerified()) {
                  ✓ Verified
                } @else {
                  Unverified
                }
              </span>
            }
          </div>
          <button
            type="button"
            class="settings-item settings-link"
            (click)="isChangePasswordOpen.set(true)"
          >
            <div class="settings-item-copy">
              <strong>Change password</strong>
              <span>Update your account password.</span>
            </div>
          </button>
          <!-- <button type="button" class="settings-item settings-link" disabled>
            <div class="settings-item-copy">
              <strong>Profile settings</strong>
              <span>Edit your name, email, and avatar.</span>
            </div>
            <span class="coming-soon">Coming soon</span>
          </button> -->
          <!-- <button type="button" class="settings-item settings-link" disabled>
            <div class="settings-item-copy">
              <strong>Two-factor authentication</strong>
              <span>Add extra security to your account.</span>
            </div>
            <span class="coming-soon">Coming soon</span>
          </button> -->
          <button
            type="button"
            class="settings-item settings-link settings-link-danger"
            (click)="isLogoutConfirmOpen.set(true)"
          >
            <div class="settings-item-copy">
              <strong>Logout</strong>
              <span>Sign out of your account.</span>
            </div>
          </button>
          <button
            type="button"
            class="settings-item settings-link settings-link-danger settings-link-delete"
            (click)="openDeleteAccountModal()"
          >
            <div class="settings-item-copy">
              <strong>Delete account</strong>
              <span>Permanently remove your account and all data. This cannot be undone.</span>
            </div>
            <div class="settings-item-icon">
              <fa-icon [icon]="faTriangleExclamation"></fa-icon>
            </div>
          </button>
        </div>

        <div class="settings-section">
          <h3 class="section-title">Data</h3>

          <button type="button" class="settings-item settings-link" (click)="exportTasks()">
            <div class="settings-item-copy">
              <strong>Export tasks</strong>
              <span>Download your tasks as {{ exportFormat() | uppercase }}.</span>
            </div>
          </button>

          <button type="button" class="settings-item settings-link" (click)="exportProjects()">
            <div class="settings-item-copy">
              <strong>Export projects</strong>
              <span>Download your projects as {{ exportFormat() | uppercase }}.</span>
            </div>
          </button>

          <button type="button" class="settings-item settings-link" (click)="exportLabels()">
            <div class="settings-item-copy">
              <strong>Export labels</strong>
              <span>Download your labels as {{ exportFormat() | uppercase }}.</span>
            </div>
          </button>

          <details class="export-options">
            <summary class="export-options-summary">Export options</summary>
            <div class="export-options-grid">
              <label class="export-checkbox">
                <input
                  type="checkbox"
                  [checked]="includeCompleted()"
                  (change)="includeCompleted.set($any($event.target).checked)"
                />
                <span>Completed tasks</span>
              </label>
              <label class="export-checkbox">
                <input
                  type="checkbox"
                  [checked]="includeSubtasks()"
                  (change)="includeSubtasks.set($any($event.target).checked)"
                />
                <span>Subtasks</span>
              </label>
              <label class="export-checkbox">
                <input
                  type="checkbox"
                  [checked]="includeDescriptions()"
                  (change)="includeDescriptions.set($any($event.target).checked)"
                />
                <span>Descriptions</span>
              </label>
              <label class="export-checkbox">
                <input
                  type="checkbox"
                  [checked]="includeArchived()"
                  (change)="includeArchived.set($any($event.target).checked)"
                />
                <span>Archived items</span>
              </label>
              <label class="export-checkbox">
                <input
                  type="checkbox"
                  [checked]="includeRecurrence()"
                  (change)="includeRecurrence.set($any($event.target).checked)"
                />
                <span>Recurrence rules</span>
              </label>
            </div>
            <div class="export-format-row">
              <span class="export-format-label">Format</span>
              <button
                type="button"
                class="export-format-btn"
                [class.active]="exportFormat() === 'csv'"
                (click)="exportFormat.set('csv')"
              >
                CSV
              </button>
              <button
                type="button"
                class="export-format-btn"
                [class.active]="exportFormat() === 'json'"
                (click)="exportFormat.set('json')"
              >
                JSON
              </button>
            </div>
            <p class="export-note">
              Exports all tasks (limit: 10,000). For larger datasets, use a database-level export.
            </p>
          </details>

          <!-- <button type="button" class="settings-item settings-link" disabled>
            <div class="settings-item-copy">
              <strong>Import data</strong>
              <span>Upload tasks from other apps.</span>
            </div>
            <span class="coming-soon">Coming soon</span>
          </button> -->
        </div>

        <div class="settings-section" id="calendars">
          <h3 class="section-title">Calendars</h3>
          <p class="calendar-explainer">
            Events come from your calendar and are read-only. Tasks are yours to complete. No
            calendars connected? Tasks and events will appear together here.
          </p>
          @if (calendarLoadError()) {
            <p class="photo-inline-error" role="alert">{{ calendarLoadError() }}</p>
          }
          @for (source of calendarService.sources(); track source.id) {
            <article class="calendar-source-row">
              <div class="calendar-source-main">
                <span
                  class="calendar-source-dot"
                  [class]="'calendar-source-dot source-' + source.color"
                  aria-hidden="true"
                ></span>
                <div class="calendar-source-copy">
                  <strong>{{ source.name }}</strong>
                  <span
                    >{{ source.host }} · {{ source.eventCount }}
                    {{ source.eventCount === 1 ? 'event' : 'events' }} ·
                    {{
                      source.lastFetchedAt
                        ? 'Last synced ' + (source.lastFetchedAt | date: 'short')
                        : 'Not synced yet'
                    }}</span
                  >
                  @if (source.lastError) {
                    <span class="calendar-source-error" role="status">{{ source.lastError }}</span>
                  }
                </div>
              </div>
              <div class="calendar-source-actions">
                <label class="calendar-enabled"
                  ><input
                    type="checkbox"
                    [checked]="source.enabled"
                    [disabled]="calendarBusy().has(source.id)"
                    (change)="toggleCalendar(source, $event)"
                  />
                  Enabled</label
                >
                <button
                  type="button"
                  class="photo-link"
                  [disabled]="calendarBusy().has(source.id)"
                  (click)="refreshCalendar(source)"
                >
                  {{ calendarBusy().has(source.id) ? 'Refreshing…' : 'Refresh now' }}
                </button>
                <button
                  type="button"
                  class="photo-link photo-link-danger"
                  [disabled]="calendarBusy().has(source.id)"
                  (click)="removeCalendar(source)"
                >
                  Remove
                </button>
              </div>
            </article>
          }
          @if (calendarNotice()) {
            <p class="calendar-notice" role="status">{{ calendarNotice() }}</p>
          }
          <div class="calendar-add-wrap">
            <h4>Add a calendar</h4>
            <app-calendar-source-form (connected)="onCalendarConnected($event)" />
          </div>
        </div>

        <!-- <div class="settings-section">
          <h3 class="section-title">Support</h3>
          <button type="button" class="settings-item settings-link" disabled>
            <div class="settings-item-copy">
              <strong>Help center</strong>
              <span>Browse guides and documentation.</span>
            </div>
            <span class="coming-soon">Coming soon</span>
          </button>
          <button type="button" class="settings-item settings-link" disabled>
            <div class="settings-item-copy">
              <strong>Keyboard shortcuts</strong>
              <span>Learn productivity hotkeys.</span>
            </div>
            <span class="coming-soon">Coming soon</span>
          </button>
        </div> -->

        <div class="settings-section">
          <h3 class="section-title">About</h3>
          <div class="settings-item">
            <div class="settings-item-copy">
              <strong>Version</strong>
              <span>{{ appVersion.full }}</span>
            </div>
          </div>
          <div class="settings-item">
            <div class="settings-item-copy">
              <strong>Build date</strong>
              <span>{{ appVersion.buildDate | date: 'longDate' }}</span>
            </div>
          </div>
          <div class="settings-item">
            <div class="settings-item-copy">
              <strong>Status</strong>
              <span>Public Beta</span>
            </div>
          </div>
        </div>
      </div>
    </section>

    <app-change-password-modal
      [open]="isChangePasswordOpen()"
      (close)="isChangePasswordOpen.set(false)"
    />

    <app-logout-confirm-modal
      [open]="isLogoutConfirmOpen()"
      [loading]="isLoggingOut()"
      (close)="isLogoutConfirmOpen.set(false)"
      (stay)="isLogoutConfirmOpen.set(false)"
      (confirm)="onLogout()"
    />

    <app-delete-account-modal
      [open]="isDeleteAccountOpen()"
      [taskCount]="taskCount()"
      [projectCount]="projectCount()"
      [labelCount]="labelCount()"
      [userEmail]="userEmail()"
      [displayIdentifier]="accountIdentifier()"
      [localAccountsMode]="isLocalAccountsMode()"
      (close)="isDeleteAccountOpen.set(false)"
      (deleted)="onDeleteAccount()"
    />

    <app-avatar-editor
      [open]="isAvatarEditorOpen()"
      [currentImage]="userImage()"
      [userName]="userName()"
      [error]="photoError()"
      [saving]="isSavingPhoto()"
      (save)="onPhotoSave($event)"
      (remove)="onPhotoRemove()"
      (close)="closeAvatarEditor()"
    />
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [
    `
      :host {
        display: block;
      }

      .page {
        padding: 1rem 0 2rem;
      }

      .settings-card {
        margin-top: 1.5rem;
        border-radius: 1.5rem;
        background: var(--surface-card);
        box-shadow: inset 0 0 0 1px var(--outline-variant);
        padding: 1.5rem;
        display: flex;
        flex-direction: column;
        gap: 2.25rem;
        max-width: 42rem;
      }

      .settings-section {
        display: flex;
        flex-direction: column;
        gap: 1rem;
      }

      .calendar-explainer,
      .calendar-notice {
        margin: 0;
        color: var(--on-surface-muted);
        font-size: 0.86rem;
        line-height: 1.5;
      }
      .calendar-source-row {
        display: grid;
        gap: 0.7rem;
        padding: 0.85rem;
        border-radius: 0.85rem;
        background: var(--surface-container-low);
      }
      .calendar-source-main {
        display: flex;
        gap: 0.65rem;
        min-width: 0;
        align-items: flex-start;
      }
      .calendar-source-dot {
        flex: 0 0 0.7rem;
        width: 0.7rem;
        height: 0.7rem;
        margin-top: 0.35rem;
        border-radius: 50%;
        background: var(--primary-solid);
      }
      .source-sage {
        background: var(--success-strong);
      }
      .source-teal {
        background: var(--primary-solid);
      }
      .source-olive {
        background: var(--priority-low);
      }
      .source-clay {
        background: var(--status-pending);
      }
      .source-forest {
        background: var(--accent-strong);
      }
      .source-deep-ocean {
        background: var(--priority-high);
      }
      .calendar-source-copy {
        display: grid;
        gap: 0.2rem;
        min-width: 0;
      }
      .calendar-source-copy span {
        color: var(--on-surface-subtle);
        font-size: 0.78rem;
        overflow-wrap: anywhere;
      }
      .calendar-source-error {
        color: var(--status-overdue) !important;
      }
      .calendar-source-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.7rem;
      }
      @media (pointer: coarse) {
        .calendar-source-actions .photo-link,
        .calendar-source-actions .calendar-enabled {
          min-height: 2.75rem;
        }
        .calendar-source-actions .photo-link {
          padding: 0.35rem;
        }
      }
      .calendar-enabled {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        color: var(--on-surface-muted);
        font-size: 0.82rem;
      }
      .calendar-add-wrap {
        display: grid;
        gap: 0.6rem;
        padding-top: 0.4rem;
      }
      .calendar-add-wrap h4 {
        margin: 0;
        font-size: 0.95rem;
      }

      .section-title {
        margin: 0;
        font-size: 0.8rem;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.12em;
        color: var(--on-surface-subtle);
        padding-left: 0.5rem;
      }

      .settings-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1.5rem;
        padding: 0.75rem 0.5rem;
        border-radius: 1rem;
        transition: background-color 0.2s ease;
      }

      .settings-toggle {
        cursor: pointer;
      }

      .settings-item-copy {
        display: flex;
        flex-direction: column;
        gap: 0.2rem;
      }

      .settings-item-copy strong {
        font-size: 1.05rem;
        letter-spacing: -0.01em;
        color: var(--on-surface);
      }

      .settings-item-copy span {
        color: var(--on-surface-muted);
        font-size: 0.9rem;
        line-height: 1.4;
      }

      .settings-select {
        appearance: none;
        background: var(--surface-container-high);
        border: 1px solid var(--outline-variant);
        border-radius: 0.75rem;
        color: var(--on-surface);
        font-family: inherit;
        font-size: 0.9rem;
        font-weight: 600;
        padding: 0.6rem 2.25rem 0.6rem 1rem;
        cursor: pointer;
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='currentColor'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' stroke-width='2' d='M19 9l-7 7-7-7'%3E%3C/path%3E%3C/svg%3E");
        background-repeat: no-repeat;
        background-position: right 0.75rem center;
        background-size: 1rem;
        transition: all 0.2s ease;
        min-width: 10rem;
      }

      .settings-select:hover {
        background-color: var(--surface-container-highest);
        border-color: var(--on-surface-subtle);
      }

      .settings-select:focus {
        outline: none;
        border-color: var(--primary-solid);
        box-shadow: 0 0 0 2px var(--primary-soft);
      }

      .toggle-input {
        appearance: none;
        width: 3rem;
        height: 1.7rem;
        border-radius: 999px;
        background: var(--surface-container-high);
        box-shadow: inset 0 0 0 1px var(--outline-variant);
        position: relative;
        flex: 0 0 auto;
        cursor: pointer;
        transition:
          background-color 0.2s ease,
          box-shadow 0.2s ease;
      }

      .toggle-input::after {
        content: '';
        position: absolute;
        top: 0.18rem;
        left: 0.18rem;
        width: 1.34rem;
        height: 1.34rem;
        border-radius: 50%;
        background: var(--on-surface-subtle);
        transition:
          transform 0.2s ease,
          background-color 0.2s ease;
      }

      .toggle-input:checked {
        background: var(--primary-soft);
        box-shadow: inset 0 0 0 1px var(--primary-soft-strong);
      }

      .toggle-input:checked::after {
        transform: translateX(1.3rem);
        background: var(--primary-solid);
      }

      .toggle-input:focus-visible {
        outline: 2px solid var(--primary-solid);
        outline-offset: 2px;
      }

      .coming-soon {
        font-size: 0.7rem;
        font-weight: 700;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--on-surface-subtle);
        padding: 0.3rem 0.6rem;
        background: var(--surface-container-high);
        border-radius: 0.5rem;
        flex: 0 0 auto;
      }

      .verified-badge {
        font-size: 0.72rem;
        font-weight: 700;
        letter-spacing: 0.04em;
        text-transform: uppercase;
        color: var(--primary-solid);
        background: var(--primary-soft);
        padding: 0.3rem 0.6rem;
        border-radius: 0.5rem;
        flex: 0 0 auto;
      }

      .verified-badge.unverified {
        color: var(--on-surface-subtle);
        background: var(--surface-container-high);
      }

      .profile-photo-control {
        display: flex;
        align-items: center;
        gap: 0.55rem;
        flex-wrap: wrap;
      }

      .photo-link {
        border: 0;
        background: transparent;
        color: var(--primary-solid);
        font: inherit;
        font-size: 0.88rem;
        font-weight: 700;
        text-decoration: underline;
        padding: 0.15rem;
        cursor: pointer;
      }

      .photo-link-danger {
        color: var(--status-overdue);
      }

      .photo-link:disabled {
        opacity: 0.6;
        cursor: default;
      }

      .photo-inline-error {
        margin: 0.35rem 0 0.25rem;
        color: var(--status-overdue);
        font-size: 0.88rem;
        font-weight: 600;
      }

      .settings-link {
        width: 100%;
        border: 0;
        background: transparent;
        color: var(--on-surface);
        text-align: left;
        cursor: pointer;
        font: inherit;
        text-decoration: none;
      }

      .settings-link:hover:not(:disabled) {
        background: var(--surface-container-high);
      }

      .settings-link:disabled {
        cursor: not-allowed;
      }

      .settings-item-disabled {
        opacity: 0.5;
      }

      .settings-link-danger:hover:not(:disabled) {
        background: var(--error-soft);
      }

      .settings-link-danger:hover:not(:disabled) strong {
        color: var(--error-solid);
      }

      .settings-link-danger:hover:not(:disabled) span {
        color: var(--error-solid);
        opacity: 0.7;
      }

      .settings-link-delete {
        display: flex;
        align-items: center;
        gap: 0.75rem;
      }

      .settings-item-icon {
        width: 2.2rem;
        height: 2.2rem;
        border-radius: 0.6rem;
        background: var(--error-soft);
        display: grid;
        place-items: center;
        flex: 0 0 auto;
        margin-left: auto;
        color: var(--error-solid);
      }

      .export-options {
        margin-top: 0;
        border-radius: 0.75rem;
        background: var(--surface-container-low);
        padding: 0 0.5rem;
      }

      .export-options-summary {
        cursor: pointer;
        font-size: 0.85rem;
        font-weight: 600;
        color: var(--on-surface-subtle);
        padding: 0.75rem 0.5rem;
        border-radius: 0.5rem;
        user-select: none;
      }

      .export-options-summary:hover {
        color: var(--on-surface);
        background: var(--surface-container-high);
      }

      .export-options-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0.25rem;
        padding: 0 0.5rem 0.75rem;
      }

      .export-checkbox {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.4rem 0.5rem;
        border-radius: 0.5rem;
        cursor: pointer;
        font-size: 0.9rem;
        color: var(--on-surface);
        transition: background-color 0.15s ease;
      }

      .export-checkbox:hover {
        background: var(--surface-container-high);
      }

      .export-checkbox input[type='checkbox'] {
        appearance: none;
        width: 1.1rem;
        height: 1.1rem;
        border-radius: 0.3rem;
        background: var(--surface-container-high);
        box-shadow: inset 0 0 0 1px var(--outline-variant);
        cursor: pointer;
        flex: 0 0 auto;
        transition: all 0.15s ease;
        position: relative;
      }

      .export-checkbox input[type='checkbox']::after {
        content: '';
        position: absolute;
        top: 50%;
        left: 50%;
        width: 0.5rem;
        height: 0.5rem;
        transform: translate(-50%, -50%) scale(0);
        border-radius: 0.1rem;
        background: var(--primary-solid);
        transition: transform 0.15s ease;
      }

      .export-checkbox input[type='checkbox']:checked {
        background: var(--primary-soft);
        box-shadow: inset 0 0 0 1px var(--primary-soft-strong);
      }

      .export-checkbox input[type='checkbox']:checked::after {
        transform: translate(-50%, -50%) scale(1);
      }

      .export-checkbox input[type='checkbox']:focus-visible {
        outline: 2px solid var(--primary-solid);
        outline-offset: 2px;
      }

      .export-note {
        margin: 0.5rem 0.5rem 0;
        font-size: 0.78rem;
        color: var(--on-surface-subtle);
      }

      .export-format-row {
        display: flex;
        align-items: center;
        gap: 0.4rem;
        padding: 0.5rem 0.5rem 0;
      }

      .export-format-label {
        font-size: 0.85rem;
        color: var(--on-surface-muted);
        font-weight: 600;
      }

      .export-format-btn {
        appearance: none;
        border: 0;
        padding: 0.25rem 0.6rem;
        border-radius: 0.35rem;
        font-size: 0.8rem;
        font-weight: 600;
        background: var(--surface-container-high);
        color: var(--on-surface-muted);
        cursor: pointer;
        transition: all 120ms ease;
      }

      .export-format-btn.active {
        background: var(--primary-solid);
        color: hsl(var(--primary-foreground));
      }

      .export-format-btn:hover:not(.active) {
        background: var(--surface-container-highest);
        color: var(--on-surface);
      }

      @media (max-width: 640px) {
        .settings-card {
          padding: 1rem;
          gap: 2rem;
          border-radius: 1.25rem;
        }

        .settings-item {
          flex-direction: column;
          align-items: stretch;
          gap: 1rem;
          padding: 0.5rem;
        }

        .settings-select {
          width: 100%;
          min-width: 0;
        }

        .coming-soon {
          align-self: flex-start;
        }
      }
    `,
  ],
})
export class SettingsPageComponent implements AfterViewInit {
  protected readonly faTriangleExclamation = faTriangleExclamation;
  protected readonly appVersion = APP_VERSION;
  protected readonly themes = THEMES;
  protected readonly themeService = inject(ThemeService);
  private readonly authState = inject(AuthStateService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly destroyRef = inject(DestroyRef);
  private readonly taskService = inject(TaskService);
  private readonly projectService = inject(ProjectService);
  private readonly labelService = inject(LabelService);
  protected readonly calendarService = inject(CalendarService);
  private readonly logService = inject(LogService);

  protected readonly isChangePasswordOpen = signal(false);
  protected readonly isLogoutConfirmOpen = signal(false);
  protected readonly isDeleteAccountOpen = signal(false);
  protected readonly isAvatarEditorOpen = signal(false);
  protected readonly isSavingPhoto = signal(false);
  protected readonly photoError = signal('');
  protected readonly isLoggingOut = signal(false);
  protected readonly isSavingArchiveCleanup = signal(false);
  protected readonly isSavingCaptureBehavior = signal(false);
  private readonly preferences = inject(PreferencesStore);
  protected readonly notificationService = inject(NotificationService);

  protected readonly dataCounts = signal<DataCounts>({ tasks: 0, projects: 0, labels: 0 });
  protected readonly taskCount = computed(() => this.dataCounts().tasks);
  protected readonly projectCount = computed(() => this.dataCounts().projects);
  protected readonly labelCount = computed(() => this.dataCounts().labels);
  protected readonly userEmail = computed(() => this.authState.user()?.email ?? '');
  protected readonly isLocalAccountsMode = computed(
    () => this.authState.isLocalAccountsMode?.() ?? false,
  );
  protected readonly accountIdentifier = computed(
    () => this.authState.formatAccountIdentifier?.(this.userEmail()) ?? this.userEmail(),
  );
  protected readonly userName = computed(() => this.authState.user()?.name ?? '');
  protected readonly userImage = computed(() => this.authState.user()?.image ?? null);
  protected readonly emailVerified = computed(() => this.authState.user()?.emailVerified ?? false);

  protected readonly skipCompleteConfirm = this.preferences.skipCompleteConfirm;
  protected readonly actionNotifications = this.preferences.actionNotifications;
  protected readonly desktopNotifications = this.preferences.desktopNotifications;
  protected readonly showLabelNames = this.preferences.showLabelNames;
  protected readonly colorFirstLabels = this.preferences.colorFirstLabels;
  protected readonly keyboardShortcutsEnabled = this.preferences.keyboardShortcutsEnabled;

  protected readonly showInsights = computed(() => !this.preferences.insightDismissed());

  protected readonly showLoginTips = computed(
    () => localStorage.getItem('yotara_loginTipDismissed') !== 'true',
  );

  protected readonly exportFormat = signal<'csv' | 'json'>('csv');

  protected readonly isExporting = signal(false);
  protected readonly calendarBusy = signal<ReadonlySet<string>>(new Set());
  protected readonly calendarLoadError = signal('');
  protected readonly calendarNotice = signal('');

  constructor() {
    void this.calendarService.loadSources().catch(() => {
      this.calendarLoadError.set('Could not load connected calendars. Please try again.');
    });
  }

  ngAfterViewInit(): void {
    // Router anchor scrolling is disabled app-wide, so a deep link such as
    // /settings#calendars (from the startup wizard) needs local handling once
    // the view DOM has been rendered.
    this.route.fragment.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((fragment) => {
      if (!fragment || !/^[A-Za-z][\w-]*$/.test(fragment)) {
        return;
      }
      this.host.nativeElement
        .querySelector(`#${fragment}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  protected async onCalendarConnected(source: CalendarSource): Promise<void> {
    this.calendarNotice.set(
      `Events from ${source.name} are read-only. Tasks remain yours to complete.`,
    );
    this.calendarLoadError.set('');
    try {
      await this.calendarService.loadSources();
    } catch {
      /* the newly created source is already shown optimistically */
    }
  }

  protected async toggleCalendar(source: CalendarSource, event: Event): Promise<void> {
    const enabled = (event.target as HTMLInputElement).checked;
    await this.withCalendarBusy(source.id, async () => {
      try {
        await this.calendarService.updateSource(source.id, { enabled });
      } catch {
        this.calendarLoadError.set('Could not update this calendar.');
      }
    });
  }

  protected async refreshCalendar(source: CalendarSource): Promise<void> {
    await this.withCalendarBusy(source.id, async () => {
      try {
        const status = await this.calendarService.refreshSource(source.id);
        this.calendarNotice.set(
          status.lastError ?? `Refreshed ${source.name} · ${status.eventCount} events found.`,
        );
      } catch {
        this.calendarLoadError.set('Could not refresh this calendar.');
      }
    });
  }

  protected async removeCalendar(source: CalendarSource): Promise<void> {
    await this.withCalendarBusy(source.id, async () => {
      try {
        await this.calendarService.deleteSource(source.id);
        this.calendarNotice.set(`${source.name} calendar removed.`);
      } catch {
        this.calendarLoadError.set('Could not remove this calendar.');
      }
    });
  }

  private async withCalendarBusy(id: string, action: () => Promise<void>): Promise<void> {
    if (this.calendarBusy().has(id)) return;
    this.calendarBusy.update((ids) => new Set(ids).add(id));
    try {
      await action();
    } finally {
      this.calendarBusy.update((ids) => {
        const next = new Set(ids);
        next.delete(id);
        return next;
      });
    }
  }

  protected readonly includeCompleted = signal(true);
  protected readonly includeSubtasks = signal(true);
  protected readonly includeDescriptions = signal(true);
  protected readonly includeArchived = signal(true);
  protected readonly includeRecurrence = signal(true);

  protected readonly projectMap = computed(() => {
    const map = new Map<string, string>();
    for (const p of this.projectService.projects()) {
      map.set(p.id, p.name);
    }
    return map;
  });

  protected readonly labelMap = computed(() => {
    const map = new Map<string, string>();
    for (const l of this.labelService.labels()) {
      map.set(l.id, l.name);
    }
    return map;
  });

  protected async exportTasks() {
    this.isExporting.set(true);
    try {
      const labels = this.labelMap();
      const all = await this.taskService.fetchAllTasks();

      const exportable = all.filter((task) => {
        if (!this.includeCompleted() && task.completed) return false;
        if (!this.includeSubtasks() && task.parentId) return false;
        if (!this.includeArchived() && task.archivedAt) return false;
        return true;
      });

      if (this.exportFormat() === 'csv') {
        const columns: CsvColumn<Task>[] = [
          { key: 'id', label: 'ID' },
          { key: 'title', label: 'Title' },
          ...(this.includeDescriptions()
            ? [{ key: 'description' as const, label: 'Description' } as CsvColumn<Task>]
            : []),
          { key: 'status', label: 'Status' },
          { key: 'priority', label: 'Priority' },
          {
            key: 'completed',
            label: 'Completed',
            format: (row: Task) => (row.completed ? 'Yes' : 'No'),
          },
          { key: 'dueDate', label: 'Due Date' },
          {
            key: 'projectId',
            label: 'Project',
            format: (row: Task) => this.projectMap().get(row.projectId ?? '') ?? '',
          },
          {
            key: 'labels',
            label: 'Labels',
            format: (row: Task) => (row.labels ?? []).map((id) => labels.get(id) ?? id).join('; '),
          },
          { key: 'parentId', label: 'Parent Task ID' },
          { key: 'subtaskCount', label: 'Subtasks' },
          { key: 'subtaskCompletedCount', label: 'Subtasks Done' },
          ...(this.includeRecurrence()
            ? [
                {
                  key: 'recurrenceRule' as const,
                  label: 'Recurrence',
                  format: (row: Task) =>
                    row.recurrenceRule
                      ? `${row.recurrenceRule.frequency} every ${row.recurrenceRule.interval}`
                      : '',
                } as CsvColumn<Task>,
              ]
            : []),
          { key: 'archivedAt', label: 'Archived At' },
          { key: 'createdAt', label: 'Created At' },
          { key: 'updatedAt', label: 'Updated At' },
        ];
        downloadCsv(exportable, columns, 'yotara-tasks.csv');
      } else {
        const projectMap = this.projectMap();
        const data = exportable.map((task) => ({
          id: task.id,
          title: task.title,
          ...(this.includeDescriptions() ? { description: task.description } : {}),
          status: task.status,
          priority: task.priority,
          completed: task.completed,
          dueDate: task.dueDate ?? null,
          project: projectMap.get(task.projectId ?? '') ?? null,
          labels: (task.labels ?? []).map((id) => labels.get(id) ?? id),
          parentId: task.parentId ?? null,
          subtaskCount: task.subtaskCount ?? 0,
          subtaskCompletedCount: task.subtaskCompletedCount ?? 0,
          ...(this.includeRecurrence()
            ? {
                recurrence: task.recurrenceRule
                  ? `${task.recurrenceRule.frequency} every ${task.recurrenceRule.interval}`
                  : null,
              }
            : {}),
          archivedAt: task.archivedAt ?? null,
          createdAt: task.createdAt,
          updatedAt: task.updatedAt,
        }));
        downloadJson(data, 'yotara-tasks.json');
      }
    } finally {
      this.isExporting.set(false);
    }
  }

  protected exportProjects() {
    const data = this.projectService.projects();

    if (this.exportFormat() === 'csv') {
      const columns: CsvColumn<Project>[] = [
        { key: 'id', label: 'ID' },
        { key: 'name', label: 'Name' },
        { key: 'description', label: 'Description' },
        { key: 'color', label: 'Color' },
        { key: 'taskCount', label: 'Total Tasks' },
        { key: 'completedTaskCount', label: 'Completed Tasks' },
        { key: 'openTaskCount', label: 'Open Tasks' },
        { key: 'createdAt', label: 'Created At' },
        { key: 'updatedAt', label: 'Updated At' },
      ];
      downloadCsv(data, columns, 'yotara-projects.csv');
    } else {
      const json = data.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description ?? null,
        color: p.color ?? null,
        taskCount: p.taskCount ?? 0,
        completedTaskCount: p.completedTaskCount ?? 0,
        openTaskCount: p.openTaskCount ?? 0,
        createdAt: p.createdAt,
        updatedAt: p.updatedAt,
      }));
      downloadJson(json, 'yotara-projects.json');
    }
  }

  protected exportLabels() {
    const data = this.labelService.labels();

    if (this.exportFormat() === 'csv') {
      const columns: CsvColumn<Label>[] = [
        { key: 'id', label: 'ID' },
        { key: 'name', label: 'Name' },
        { key: 'color', label: 'Color' },
        { key: 'icon', label: 'Icon' },
        { key: 'pinned', label: 'Pinned' },
        { key: 'openTaskCount', label: 'Open Tasks' },
        { key: 'completedTaskCount', label: 'Completed Tasks' },
        { key: 'totalTaskCount', label: 'Total Tasks' },
        { key: 'createdAt', label: 'Created At' },
        { key: 'updatedAt', label: 'Updated At' },
      ];
      downloadCsv(data, columns, 'yotara-labels.csv');
    } else {
      const json = data.map((l) => ({
        id: l.id,
        name: l.name,
        color: l.color ?? null,
        icon: l.icon,
        pinned: l.pinned,
        openTaskCount: l.openTaskCount ?? 0,
        completedTaskCount: l.completedTaskCount ?? 0,
        totalTaskCount: l.totalTaskCount ?? 0,
        createdAt: l.createdAt,
        updatedAt: l.updatedAt,
      }));
      downloadJson(json, 'yotara-labels.json');
    }
  }

  protected onThemeChange(event: Event) {
    const select = event.target as HTMLSelectElement;
    this.themeService.setTheme(select.value as Theme);
  }

  protected archiveAutoDelete() {
    return this.authState.user()?.archiveAutoDelete ?? true;
  }

  protected captureBehavior() {
    return this.authState.user()?.captureBehavior ?? 'quick';
  }

  protected async onArchiveCleanupChange(event: Event) {
    const checkbox = event.target as HTMLInputElement;
    this.isSavingArchiveCleanup.set(true);

    try {
      await this.authState.updateProfile({
        archiveAutoDelete: checkbox.checked,
      });
    } finally {
      this.isSavingArchiveCleanup.set(false);
    }
  }

  protected async onCaptureBehaviorChange(event: Event) {
    const select = event.target as HTMLSelectElement;
    this.isSavingCaptureBehavior.set(true);

    try {
      await this.authState.updateProfile({
        captureBehavior: select.value as 'quick' | 'capture',
      });
    } finally {
      this.isSavingCaptureBehavior.set(false);
    }
  }

  protected onSkipCompleteConfirmChange(event: Event) {
    this.preferences.setSkipCompleteConfirm((event.target as HTMLInputElement).checked);
  }

  protected onShowLabelNamesChange(event: Event) {
    this.preferences.setShowLabelNames((event.target as HTMLInputElement).checked);
  }

  protected onColorFirstLabelsChange(event: Event) {
    this.preferences.setColorFirstLabels((event.target as HTMLInputElement).checked);
  }

  protected onActionNotificationsChange(event: Event) {
    this.preferences.setActionNotifications((event.target as HTMLInputElement).checked);
  }

  protected async onDesktopNotificationsChange(event: Event) {
    const enabled = (event.target as HTMLInputElement).checked;
    if (enabled && this.notificationService.permission() === 'default') {
      await this.notificationService.requestPermission();
    }
    this.preferences.setDesktopNotifications(enabled);
  }

  protected onShowInsightsChange(event: Event) {
    this.preferences.setInsightDismissed(!(event.target as HTMLInputElement).checked);
  }

  protected onShowLoginTipsChange(event: Event) {
    this.preferences.setLoginTipDismissed(!(event.target as HTMLInputElement).checked, true);
  }

  protected onKeyboardShortcutsChange(event: Event) {
    this.preferences.setKeyboardShortcutsEnabled((event.target as HTMLInputElement).checked);
  }

  protected openAvatarEditor() {
    this.photoError.set('');
    this.isAvatarEditorOpen.set(true);
  }

  protected closeAvatarEditor() {
    if (this.isSavingPhoto()) {
      return;
    }
    this.isAvatarEditorOpen.set(false);
    this.photoError.set('');
  }

  protected async onPhotoSave(image: string) {
    await this.saveProfilePhoto(image);
  }

  protected async onPhotoRemove() {
    await this.saveProfilePhoto(null);
  }

  private async saveProfilePhoto(image: string | null) {
    this.photoError.set('');
    this.isSavingPhoto.set(true);

    try {
      await this.authState.updateProfile({ image });
      this.isAvatarEditorOpen.set(false);
    } catch (error) {
      this.logService.error('Failed to save profile photo', error, 'Settings');
      this.photoError.set('Could not save your photo. Please try again.');
    } finally {
      this.isSavingPhoto.set(false);
    }
  }

  protected async onLogout() {
    this.isLoggingOut.set(true);
    try {
      await this.authState.signOut();
      this.isLogoutConfirmOpen.set(false);
      await this.router.navigate(['/login']);
    } finally {
      this.isLoggingOut.set(false);
    }
  }

  protected async openDeleteAccountModal() {
    try {
      const counts = await this.authState.getCounts();
      this.dataCounts.set(counts);
    } catch {
      this.dataCounts.set({ tasks: 0, projects: 0, labels: 0 });
    }
    this.isDeleteAccountOpen.set(true);
  }

  protected async onDeleteAccount() {
    this.isDeleteAccountOpen.set(false);
    await this.router.navigate(['/login']);
  }
}
