import { CommonModule, DOCUMENT } from '@angular/common';
import {
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
  ChangeDetectionStrategy,
} from '@angular/core';
import { Priority, Task, UpdateTaskDto } from '@yotara/shared';
import type { Label } from '@yotara/shared';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import {
  faBoxArchive,
  faFlag,
  faRotate,
  faRotateLeft,
  faTrash,
} from '@fortawesome/free-solid-svg-icons';
import { MarkdownComponent } from 'ngx-markdown';
import { MARKDOWN_UI_PROVIDERS } from '../../../shared/ui/markdown/markdown.providers';
import { LabelService } from '../../../core/services/label.service';
import {
  KeyboardShortcutService,
  hasBlockingOverlay,
  isAltGraphEvent,
} from '../../../core/services/keyboard-shortcut.service';
import { PreferencesStore } from '../../../core/services/preferences-store.service';
import { ProjectService } from '../../../core/services/project.service';
import { StatusService } from '../../../core/services/status.service';
import { TaskService } from '../../../core/services/task.service';
import { LabelChipComponent } from '../../../shared/ui/label-chip/label-chip.component';
import { ConfirmDialogComponent } from '../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { formatTimeLabel, parseCalendarDate } from '../../../shared/utils/timestamps';
import { projectPaletteFor } from '../project-presentation';
import { getTaskViewDestination } from '../utils/task-creation-notification';
import { TaskMovementNoticeService } from '../utils/task-movement-notice';
import {
  TaskQuickActionsMenuComponent,
  TaskQuickActionsSaveEvent,
} from './task-quick-actions-menu/task-quick-actions-menu.component';

@Component({
  selector: 'app-personal-task-card',
  standalone: true,
  imports: [
    CommonModule,
    ConfirmDialogComponent,
    FontAwesomeModule,
    LabelChipComponent,
    MarkdownComponent,
    TaskQuickActionsMenuComponent,
  ],
  providers: [...MARKDOWN_UI_PROVIDERS],
  host: {
    // The +N overflow popover listens for outside interactions; the toggle
    // button stops its events so this never closes what it just opened.
    '(document:click)': 'closeLabelOverflow()',
    '(document:keydown.escape)': 'closeLabelOverflow()',
    '(keydown)': 'onCardKeydown($event)',
  },
  template: `
    <article
      class="task-card"
      [class.task-card-overdue]="tone === 'overdue'"
      [class.task-card-complete]="effectiveTask().completed"
      [class.task-card-interactive]="interactive"
      [class.task-card-compact]="mode === 'compact'"
      (click)="select.emit()"
    >
      <button
        type="button"
        class="task-check"
        [class.task-check-complete]="effectiveTask().completed"
        [class.task-check-compact]="mode === 'compact'"
        [attr.aria-label]="effectiveTask().completed ? 'Task completed' : 'Mark task complete'"
        (click)="requestComplete($event)"
        (keydown)="$event.stopPropagation()"
      >
        <span
          class="task-check-box"
          aria-hidden="true"
          [class.task-check-box-compact]="mode === 'compact'"
        >
          @if (effectiveTask().completed) {
            <span
              class="task-check-mark"
              [class.task-check-mark-compact]="mode === 'compact'"
            ></span>
          }
        </span>
      </button>

      <div class="task-copy">
        <div class="task-title-row">
          <h3 [class.h3-compact]="mode === 'compact'">
            @if (interactive) {
              <button
                #titleButton
                type="button"
                class="task-title-button"
                [attr.aria-label]="'Open task details for ' + effectiveTask().title"
                (click)="selectFromTitle($event)"
              >
                {{ effectiveTask().title }}
              </button>
            } @else {
              {{ effectiveTask().title }}
            }
          </h3>

          @if (taskLabelChips().length) {
            <div class="task-badges-labels">
              @for (chip of visibleLabelChips(); track chip.id) {
                <app-label-chip
                  [label]="chip"
                  size="sm"
                  [mode]="showLabelNames() ? 'full' : 'compact'"
                  [colorFirst]="colorFirstLabels()"
                  [interactive]="true"
                  (select)="selectLabel(chip)"
                />
              }
              @if (overflowLabelChips().length || !showLabelNames()) {
                <span class="task-label-overflow-wrap">
                  <button
                    type="button"
                    class="task-label-overflow"
                    [class.task-label-reveal]="!showLabelNames()"
                    [attr.aria-expanded]="overflowOpen()"
                    [attr.aria-label]="
                      showLabelNames()
                        ? '+ ' +
                          overflowLabelChips().length +
                          ' more labels for ' +
                          effectiveTask().title
                        : 'Show all ' +
                          taskLabelChips().length +
                          ' labels for ' +
                          effectiveTask().title
                    "
                    (click)="toggleLabelOverflow($event)"
                    (keydown)="$event.stopPropagation()"
                  >
                    @if (showLabelNames()) {
                      +{{ overflowLabelChips().length }}
                    } @else {
                      <span aria-hidden="true">⋯</span>
                    }
                  </button>
                  @if (overflowOpen()) {
                    <span
                      class="task-label-overflow-menu"
                      role="group"
                      [attr.aria-label]="'Labels for ' + effectiveTask().title"
                      (click)="$event.stopPropagation()"
                      (keydown)="$event.stopPropagation()"
                    >
                      @for (chip of taskLabelChips(); track chip.id) {
                        <app-label-chip
                          [label]="chip"
                          size="sm"
                          [colorFirst]="colorFirstLabels()"
                          [interactive]="true"
                          (select)="selectLabel(chip)"
                        />
                      }
                    </span>
                  }
                </span>
              }
            </div>
          }

          @if (effectiveTask().parentId && mode === 'compact') {
            <span class="meta-pill meta-pill-subtask">Subtask</span>
          }

          @if (mode === 'default') {
            <div class="task-badges">
              @if (effectiveTask().dueDate) {
                <span class="meta-pill meta-pill-date">
                  {{ dateLabel() }}
                </span>
              }

              <!-- Ambient context (status/simple mode) is suppressed on
                   surfaces where label context is the primary story (Labels
                   page), so those pills do not compete with the label chips. -->
              @if (showContextMetadata) {
                <span class="meta-pill meta-pill-muted">{{ statusLabel() }}</span>
              }
              <span
                class="priority-chip priority-chip-{{ effectiveTask().priority }}"
                role="img"
                [attr.aria-label]="priorityLabel()"
                [attr.title]="priorityLabel()"
              >
                <fa-icon [icon]="faFlag" />
              </span>

              @if (visibleProject(); as project) {
                <span class="project-inline" [attr.title]="project.name">
                  <span
                    class="project-dot"
                    [style.background]="projectAccent()"
                    aria-hidden="true"
                  ></span>
                  <span class="project-name">{{ project.name }}</span>
                </span>
              }

              @if (showContextMetadata && effectiveTask().simpleMode) {
                <span class="meta-pill meta-pill-simple">Simple mode</span>
              }

              @if (effectiveTask().parentId) {
                <span class="meta-pill meta-pill-subtask">Subtask</span>
              }

              @if (subtaskCount() > 0) {
                <span
                  class="meta-pill"
                  [class.subtask-pill-done]="subtaskAllDone()"
                  [class.subtask-pill-partial]="!subtaskAllDone() && subtaskDoneCount() > 0"
                >
                  {{ subtaskDoneCount() }} / {{ subtaskCount() }}
                </span>
              }

              @if (effectiveTask().recurrenceRule) {
                <span class="meta-pill meta-pill-recurring" [attr.title]="recurrenceLabel()">
                  <fa-icon [icon]="faRotate" class="recurring-icon" />
                  {{ recurrenceLabel() }}
                </span>
              }

              @if (showCompletionState && effectiveTask().completed) {
                <span class="meta-pill meta-pill-complete">Done</span>
              }
            </div>
          }

          @if (effectiveTask().completed && mode === 'default') {
            <div class="completion-group">
              <span class="completion-chip completion-chip-complete">Completed</span>
              <button
                type="button"
                class="restore-pill"
                (click)="requestComplete($event)"
                (keydown)="$event.stopPropagation()"
                aria-label="Restore task"
              >
                <fa-icon [icon]="faRotateLeft" class="restore-icon"></fa-icon>
                <span>Restore</span>
              </button>

              @if (showArchiveActions) {
                <button
                  type="button"
                  class="restore-pill archive-pill"
                  [class.archive-pill-active]="effectiveTask().permanentArchive"
                  (click)="$event.stopPropagation(); togglePermanentArchive.emit()"
                  (keydown)="$event.stopPropagation()"
                  [attr.aria-label]="
                    effectiveTask().permanentArchive
                      ? 'Stop keeping this task'
                      : 'Keep this task forever'
                  "
                >
                  <fa-icon [icon]="faBoxArchive" class="restore-icon"></fa-icon>
                  <span>{{ effectiveTask().permanentArchive ? 'Kept' : 'Keep forever' }}</span>
                </button>

                <button
                  type="button"
                  class="restore-pill delete-pill"
                  (click)="$event.stopPropagation(); deleteForever.emit()"
                  (keydown)="$event.stopPropagation()"
                  aria-label="Delete task forever"
                >
                  <fa-icon [icon]="faTrash" class="restore-icon"></fa-icon>
                  <span>Delete forever</span>
                </button>
              }
            </div>
          }
        </div>

        @if (mode === 'default' && showDescription && effectiveTask().description) {
          <markdown class="task-description" [data]="truncatedDescription()"></markdown>
        }
      </div>

      <div class="task-trailing-actions" (click)="$event.stopPropagation()">
        <app-task-quick-actions-menu
          [task]="effectiveTask()"
          [disabled]="quickActionSaving()"
          (saveChanges)="onQuickActionSave($event)"
          (openDetails)="select.emit()"
          (deleteTask)="onQuickActionDelete()"
        />
      </div>
    </article>

    <app-confirm-dialog
      [open]="completeConfirmOpen()"
      [title]="effectiveTask().completed ? 'Move task back to doing?' : 'Complete task?'"
      [description]="
        effectiveTask().completed
          ? 'This will return the task to your active work list.'
          : 'This will move the task into your completed history.'
      "
      [confirmLabel]="effectiveTask().completed ? 'Put back into doing' : 'Mark complete'"
      cancelLabel="Keep as is"
      [loading]="completing()"
      [loadingLabel]="effectiveTask().completed ? 'Restoring...' : 'Completing...'"
      (confirm)="completeTask()"
      (cancel)="closeCompleteConfirm()"
      (close)="closeCompleteConfirm()"
    >
      @if (!effectiveTask().completed) {
        <label confirm-extra class="skip-confirm-label">
          <input type="checkbox" #dontShowCheck (change)="dontShowAgain = dontShowCheck.checked" />
          Don&#39;t show this again
        </label>
      }
    </app-confirm-dialog>

    <app-confirm-dialog
      [open]="deleteConfirmOpen()"
      title="Delete task?"
      description="This will permanently delete this task and any subtasks. This action cannot be undone."
      confirmLabel="Delete task"
      [danger]="true"
      cancelLabel="Keep task"
      [loading]="deleting()"
      loadingLabel="Deleting..."
      (confirm)="confirmDeleteTask()"
      (cancel)="closeDeleteConfirm()"
      (close)="closeDeleteConfirm()"
    />
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [
    `
      :host {
        display: block;
      }

      .task-card {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) auto;
        gap: 0.8rem;
        border-radius: 0.8rem;
        background: var(--surface-card);
        box-shadow:
          0 2px 8px var(--surface-dim),
          inset 0 0 0 1px var(--outline-variant);
        padding: 0.6rem 0.85rem;
        min-width: 0;
        max-width: 100%;
      }

      .task-card-overdue {
        box-shadow:
          0 2px 8px var(--surface-dim),
          inset 0 0 0 1px var(--outline-variant),
          inset 4px 0 0 0 var(--status-overdue);
      }

      .task-card-interactive {
        cursor: pointer;
      }

      .task-card-interactive:focus-visible,
      .task-check:focus-visible,
      .restore-pill:focus-visible {
        outline: 2px solid var(--primary-solid);
        outline-offset: 2px;
      }

      .task-card-interactive:has(.task-title-button:focus-visible) {
        background: color-mix(in srgb, var(--primary-solid) 5%, var(--surface-card));
        box-shadow:
          0 4px 12px var(--surface-dim-strong),
          inset 0 0 0 1.5px var(--primary-solid);
      }

      .task-card-overdue:has(.task-title-button:focus-visible) {
        box-shadow:
          0 4px 12px var(--surface-dim-strong),
          inset 0 0 0 1.5px var(--primary-solid),
          inset 4px 0 0 0 var(--status-overdue);
      }

      .task-card-complete {
        background: color-mix(in srgb, var(--surface-card) 84%, var(--surface-container-low));
        box-shadow: none;
        opacity: 0.76;
      }

      .task-card-compact {
        padding: 0.35rem 0.65rem;
        box-shadow: none;
        background: transparent;
        border-radius: 0.6rem;
      }

      .task-check {
        appearance: none;
        padding: 0;
        width: 1.15rem;
        height: 1.15rem;
        border: 0;
        margin-top: 0.05rem;
        background: transparent;
        cursor: pointer;
        display: grid;
        place-items: center;
      }

      .task-check-compact {
        width: 1rem;
        height: 1rem;
      }

      .task-check-box {
        width: 0.95rem;
        height: 0.95rem;
        border-radius: 0.22rem;
        box-shadow: inset 0 0 0 1px var(--outline-variant);
        background: var(--surface-container-lowest);
        display: grid;
        place-items: center;
        transition:
          background-color 120ms ease,
          border-color 120ms ease,
          box-shadow 120ms ease;
      }

      .task-check-box-compact {
        width: 0.85rem;
        height: 0.85rem;
        border-radius: 0.18rem;
      }

      .task-check-complete .task-check-box {
        background: var(--primary-solid);
        box-shadow: inset 0 0 0 1px
          color-mix(in srgb, hsl(var(--primary-foreground)) 18%, transparent);
      }

      .task-check-mark {
        width: 0.3rem;
        height: 0.55rem;
        border-right: 2px solid hsl(var(--primary-foreground));
        border-bottom: 2px solid hsl(var(--primary-foreground));
        transform: translateY(-0.05rem) rotate(45deg);
      }

      .task-check-mark-compact {
        width: 0.25rem;
        height: 0.45rem;
      }

      .task-copy {
        min-width: 0;
        max-width: 100%;
      }

      .task-trailing-actions {
        display: flex;
        align-items: flex-start;
        justify-content: flex-end;
        align-self: flex-start;
        margin-top: -0.05rem;
      }

      .task-title-row {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        flex-wrap: wrap;
        min-width: 0;
      }

      .task-badges-labels {
        display: flex;
        align-items: center;
        gap: 0.25rem;
        flex-wrap: wrap;
        min-width: 0;
      }

      .task-label-overflow-wrap {
        position: relative;
        display: inline-flex;
      }

      .task-label-overflow {
        appearance: none;
        border: 0;
        border-radius: 999px;
        background: var(--surface-container-low);
        color: var(--on-surface-muted);
        font-family: inherit;
        font-size: 0.66rem;
        font-weight: 700;
        line-height: 1;
        padding: 0.3rem 0.42rem;
        cursor: pointer;
        min-height: 1.55rem;
      }

      .task-label-overflow:hover {
        background: var(--surface-container-high);
        color: var(--on-surface);
      }

      .task-label-overflow:focus-visible {
        outline: 2px solid var(--primary-solid);
        outline-offset: 1px;
      }

      .task-label-reveal {
        min-width: 1.55rem;
        font-size: 0.9rem;
        letter-spacing: 0.05em;
      }

      .task-label-overflow-menu {
        position: absolute;
        top: calc(100% + 0.35rem);
        right: 0;
        z-index: 30;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 0.3rem;
        max-width: min(16rem, 72vw);
        padding: 0.55rem 0.65rem;
        border-radius: 0.6rem;
        background: var(--surface-card);
        box-shadow:
          0 8px 24px var(--surface-dim),
          inset 0 0 0 1px var(--outline-variant);
      }

      .task-label-overflow-menu app-label-chip {
        max-width: 100%;
      }

      .task-badges {
        margin-left: auto;
        display: flex;
        align-items: center;
        gap: 0.3rem;
        flex-wrap: wrap;
      }

      .completion-group {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        flex-wrap: wrap;
      }

      .completion-chip {
        border-radius: 999px;
        padding: 0.12rem 0.4rem;
        font-size: 0.62rem;
        font-weight: 700;
        letter-spacing: 0.03em;
        text-transform: uppercase;
      }

      .completion-chip-complete {
        background: var(--primary-soft);
        color: var(--primary-solid);
      }

      .restore-pill {
        appearance: none;
        border: 0;
        display: flex;
        align-items: center;
        gap: 0.35rem;
        background: var(--primary-soft);
        color: var(--primary-solid);
        border-radius: 999px;
        padding: 0.12rem 0.5rem;
        font-size: 0.62rem;
        font-weight: 700;
        letter-spacing: 0.03em;
        text-transform: uppercase;
        cursor: pointer;
        transition: background-color 120ms ease;
      }

      .restore-pill:hover {
        background: var(--primary-soft-strong);
      }

      @media (hover: none) {
        .restore-pill:active {
          background: var(--primary-soft-strong);
        }
      }

      .archive-pill {
        background: var(--surface-container-low);
        color: var(--on-surface-muted);
      }

      .archive-pill:hover {
        background: var(--surface-container-high);
      }

      .archive-pill-active {
        color: var(--primary-solid);
      }

      .delete-pill {
        color: var(--status-overdue);
      }

      .delete-pill:hover {
        background: var(--error-soft);
      }

      .restore-icon {
        font-size: 0.68rem;
      }

      h3 {
        margin: 0;
        font-size: 0.98rem;
        line-height: 1.25;
        letter-spacing: -0.015em;
        color: var(--on-surface);
        font-weight: 600;
        overflow-wrap: anywhere;
      }

      .task-title-button {
        appearance: none;
        border: 0;
        background: transparent;
        padding: 0;
        margin: 0;
        font: inherit;
        color: inherit;
        text-align: left;
        overflow-wrap: anywhere;
        cursor: pointer;
      }

      .task-title-button:focus-visible {
        outline: 2px solid var(--primary-solid);
        outline-offset: 2px;
        border-radius: 0.3rem;
      }

      @supports selector(:has(*)) {
        .task-title-button:focus-visible {
          outline: none;
        }
      }

      .h3-compact {
        font-size: 0.9rem;
        font-weight: 600;
        color: var(--on-surface);
      }

      .task-card-complete h3 {
        text-decoration: line-through;
      }

      .task-description {
        margin: 0.2rem 0 0;
        color: var(--on-surface-muted);
        font-size: 0.88rem;
        line-height: 1.35;
        display: -webkit-box;
        -webkit-line-clamp: 3;
        -webkit-box-orient: vertical;
        overflow: hidden;
        word-break: break-word;
      }

      .meta-pill {
        border-radius: 999px;
        padding: 0.12rem 0.4rem;
        font-size: 0.62rem;
        font-weight: 700;
        letter-spacing: 0.02em;
        text-transform: uppercase;
        white-space: nowrap;
        background: var(--surface-container-low);
        color: var(--on-surface-muted);
      }

      .priority-chip {
        display: inline-flex;
        align-items: center;
        padding: 0;
        margin-left: 0.3rem;
        background: transparent;
        font-size: 0.75rem;
        line-height: 1;
        white-space: nowrap;
      }

      .meta-pill-muted {
        background: var(--surface-container-low);
        color: var(--on-surface-subtle);
      }

      .meta-pill-date {
        background: var(--surface-container-high);
        color: var(--on-surface);
      }

      .project-inline {
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        max-width: 12rem;
        color: var(--on-surface-muted);
        font-size: 0.72rem;
        font-weight: 600;
        letter-spacing: 0;
        text-transform: none;
      }

      .project-dot {
        width: 0.45rem;
        height: 0.45rem;
        flex: 0 0 auto;
        border-radius: 999px;
        background: var(--on-surface-subtle);
        outline: 1px solid var(--project-dot-ring);
      }

      .project-name {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .meta-pill-complete {
        background: var(--primary-soft);
        color: var(--primary-solid);
      }

      .meta-pill-simple {
        background: var(--info-soft);
        color: var(--on-surface-muted);
      }

      .meta-pill-subtask {
        background: var(--accent-soft);
        color: var(--accent-strong);
      }

      .subtask-pill-done {
        background: var(--success-soft);
        color: var(--success-strong);
      }

      .subtask-pill-partial {
        background: var(--warning-soft);
        color: var(--status-pending);
      }

      .meta-pill-recurring {
        background: var(--accent-soft);
        color: var(--accent-strong);
        display: inline-flex;
        align-items: center;
        gap: 0.2rem;
      }

      .recurring-icon {
        font-size: 0.7rem;
        line-height: 1;
      }

      .priority-chip-high {
        color: var(--priority-high);
      }

      .priority-chip-medium {
        color: var(--priority-medium);
      }

      .priority-chip-low {
        color: var(--priority-low);
      }

      @media (max-width: 720px) {
        .task-card {
          padding: 0.55rem 0.7rem;
          border-radius: 0.7rem;
          gap: 0.6rem;
        }

        /* Keep completion affordances touchable on narrow cards. */
        .task-check {
          min-width: 2.75rem;
          min-height: 2.75rem;
        }

        .restore-pill {
          min-height: 2.75rem;
          padding: 0.35rem 0.85rem;
          font-size: 0.72rem;
        }

        .task-title-row {
          flex-direction: column;
          align-items: flex-start;
          gap: 0.3rem;
        }

        .task-badges {
          margin-left: 0;
          gap: 0.25rem;
        }

        /* Reduce low-value metadata pressure on narrow cards; the full
           detail set remains available in the task modal. */
        .meta-pill-simple {
          display: none;
        }

        .completion-group {
          margin-top: 0.1rem;
        }

        .meta-pill {
          font-size: 0.65rem;
          padding: 0.1rem 0.35rem;
        }

        h3 {
          font-size: 0.92rem;
        }
      }

      @media (pointer: coarse) {
        .task-check {
          min-width: 2.75rem;
          min-height: 2.75rem;
        }

        .restore-pill {
          min-height: 2.75rem;
        }
      }
    `,
    `
      .skip-confirm-label {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        font-size: 0.85rem;
        color: var(--on-surface-muted);
        cursor: pointer;
        justify-content: center;
        margin-top: 0.25rem;
      }

      .skip-confirm-label input[type='checkbox'] {
        width: 1rem;
        height: 1rem;
        cursor: pointer;
      }
    `,
  ],
})
export class PersonalTaskCardComponent {
  private readonly document = inject(DOCUMENT);
  private readonly taskService = inject(TaskService);
  private readonly statusService = inject(StatusService);
  private readonly labelService = inject(LabelService);
  private readonly projectService = inject(ProjectService);
  private readonly movementNotice = inject(TaskMovementNoticeService);
  private readonly preferences = inject(PreferencesStore);
  private readonly keyboardShortcuts = inject(KeyboardShortcutService);

  private readonly titleButton = viewChild<ElementRef<HTMLButtonElement>>('titleButton');
  private readonly quickActionsMenu = viewChild(TaskQuickActionsMenuComponent);

  protected readonly completeConfirmOpen = signal(false);
  protected readonly completing = signal(false);
  protected readonly deleteConfirmOpen = signal(false);
  protected readonly deleting = signal(false);
  protected readonly quickActionSaving = signal(false);

  private readonly optimisticOverrides = signal<Partial<Task> | null>(null);

  readonly effectiveTask = computed<Task>(() => {
    const base = this.task();
    const overrides = this.optimisticOverrides();
    if (!overrides) return base;
    return { ...base, ...overrides };
  });

  /** Task-list density preferences shared across cards. */
  protected readonly showLabelNames = this.preferences.showLabelNames;
  protected readonly colorFirstLabels = this.preferences.colorFirstLabels;
  protected dontShowAgain = false;
  protected readonly faRotate = faRotate;
  protected readonly faFlag = faFlag;
  protected readonly faRotateLeft = faRotateLeft;
  protected readonly faBoxArchive = faBoxArchive;
  protected readonly faTrash = faTrash;

  readonly task = input.required<Task>();
  @Input() mode: 'default' | 'compact' = 'default';
  @Input() tone: 'default' | 'overdue' = 'default';
  @Input() showDescription = true;
  @Input() showCompletionState = false;
  @Input() showArchiveActions = false;
  @Input() interactive = false;
  /** The card is rendered inside the visible Inbox view. */
  @Input() fromInbox = false;
  /**
   * Hides ambient task metadata (status / simple-mode pills). The Labels page
   * sets false so the chips tell the label story uncluttered.
   */
  @Input() showContextMetadata = true;
  /** Label ID to hide from the chip row — the Labels page suppresses the label being viewed. */
  readonly suppressLabelId = input<string | null>(null);
  /** Multiple active filter labels to suppress on the card. */
  readonly suppressLabelIds = input<string[]>([]);
  /** Hide the project pill where the surrounding page already names the project. */
  readonly showProject = input(true);
  @Output() readonly select = new EventEmitter<void>();
  @Output() readonly labelSelect = new EventEmitter<Label>();
  @Output() readonly togglePermanentArchive = new EventEmitter<void>();
  @Output() readonly deleteForever = new EventEmitter<void>();
  @Output() readonly requestDelete = new EventEmitter<void>();

  constructor() {
    effect(() => {
      this.task();
      untracked(() => {
        if (this.optimisticOverrides()) {
          this.optimisticOverrides.set(null);
        }
      });
    });
  }

  /**
   * Live labels in task order, skipping IDs that no longer exist (deleted mid
   * session) and the suppressed one. Two chips render inline; the rest move
   * behind a +N button with a popover that lists every label name.
   */
  protected readonly taskLabelChips = computed<Label[]>(() => {
    const labelsById = this.labelService.labelById();
    const suppressed = new Set(this.suppressLabelIds());
    const singleSuppressedLabelId = this.suppressLabelId();
    if (singleSuppressedLabelId) {
      suppressed.add(singleSuppressedLabelId);
    }
    return (this.effectiveTask().labels ?? [])
      .map((labelId) => labelsById.get(labelId))
      .filter((label): label is Label => label !== undefined && !suppressed.has(label.id));
  });

  protected readonly visibleLabelChips = computed(() => this.taskLabelChips().slice(0, 2));
  protected readonly overflowLabelChips = computed(() => this.taskLabelChips().slice(2));
  protected readonly overflowOpen = signal(false);

  /**
   * The task's project, resolved against the live project list. Cards are
   * shared across list, label, search, and archive views, so this pill is the
   * only place the task's filing context appears.
   */
  protected readonly taskProject = computed(() => {
    const projectId = this.effectiveTask().projectId;
    if (!projectId) {
      return null;
    }

    return this.projectService.projects().find((project) => project.id === projectId) ?? null;
  });

  protected readonly visibleProject = computed(() =>
    this.showProject() ? this.taskProject() : null,
  );

  protected readonly projectAccent = computed(() => {
    const project = this.visibleProject();
    return project ? projectPaletteFor(project.color).accent : null;
  });

  protected priorityLabel() {
    return `${this.effectiveTask().priority} priority`;
  }

  protected statusLabel() {
    if (this.tone === 'overdue') {
      return 'Overdue';
    }

    const task = this.effectiveTask();
    const status = task.status;
    if (task.projectId && status !== 'done' && status !== 'archived') {
      if (!task.dueDate) {
        return 'Unscheduled';
      }

      switch (getTaskViewDestination(task.dueDate, status)) {
        case 'today':
          return 'Today';
        case 'upcoming':
          return 'Upcoming';
        case 'overdue':
          return 'Overdue';
        default:
          return 'Unscheduled';
      }
    }

    switch (status) {
      case 'today':
        return 'Today';
      case 'upcoming':
        return 'Upcoming';
      case 'done':
        return 'Complete';
      case 'archived':
        return 'Completed';
      default:
        return 'Inbox';
    }
  }

  protected dateLabel() {
    const task = this.effectiveTask();
    const parsed = parseCalendarDate(task.dueDate);

    if (!parsed) {
      return '';
    }

    const formattedDate = new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(parsed.toJSDate());
    const formattedTime = formatTimeLabel(task.dueTime);

    // The time appears only when the task actually carries one.
    return formattedTime ? `${formattedDate}, ${formattedTime}` : formattedDate;
  }

  protected subtaskCount = computed(() => this.effectiveTask().subtaskCount ?? 0);
  protected subtaskDoneCount = computed(() => this.effectiveTask().subtaskCompletedCount ?? 0);
  protected subtaskAllDone = computed(
    () => this.subtaskCount() > 0 && this.subtaskDoneCount() === this.subtaskCount(),
  );

  /** Truncate description at 500 chars to avoid perf issues with markdown parser on card preview.
   *  CSS line-clamp handles visual truncation; this prevents processing very long strings. */
  protected truncatedDescription() {
    const desc = this.effectiveTask()?.description;
    if (!desc || desc.length <= 500) return desc;
    return desc.slice(0, 497) + '...';
  }

  protected recurrenceLabel() {
    const rule = this.effectiveTask().recurrenceRule;
    if (!rule) return '';

    const { frequency, interval, daysOfWeek } = rule;

    if (frequency === 'weekdays') {
      return 'Weekdays';
    }

    if (frequency === 'weekly' && daysOfWeek && daysOfWeek.length > 0) {
      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const label = daysOfWeek.map((d) => dayNames[d]).join(', ');
      return interval > 1 ? `Every ${interval} weeks (${label})` : label;
    }

    const label = frequency.charAt(0).toUpperCase() + frequency.slice(1);
    return interval > 1 ? `Every ${interval} ${frequency}` : label;
  }

  requestComplete(event?: Event) {
    event?.stopPropagation();

    if (this.preferences.skipCompleteConfirm()) {
      this.completeTask();
      return;
    }

    this.completeConfirmOpen.set(true);
  }

  protected onCardKeydown(event: KeyboardEvent) {
    if (!this.interactive || this.preferences.keyboardShortcutsEnabled?.() === false) {
      return;
    }

    if (
      event.defaultPrevented ||
      event.repeat ||
      event.isComposing ||
      event.key === 'Dead' ||
      event.key === 'Process'
    ) {
      return;
    }

    if (event.metaKey || event.ctrlKey || event.altKey || isAltGraphEvent(event)) {
      return;
    }

    if (this.keyboardShortcuts.pendingPrefix() !== null || hasBlockingOverlay(this.document)) {
      return;
    }

    const titleEl = this.titleButton()?.nativeElement;
    if (!titleEl || event.target !== titleEl) {
      return;
    }

    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;

    if (key === 'e' && !event.shiftKey) {
      if (this.completing()) return;
      event.preventDefault();
      event.stopPropagation();
      this.requestComplete();
      return;
    }

    if (key === 'a' && !event.shiftKey) {
      if (this.quickActionSaving()) return;
      event.preventDefault();
      event.stopPropagation();
      this.quickActionsMenu()?.open();
      return;
    }

    if ((key === '1' || key === '2' || key === '3') && !event.shiftKey) {
      if (this.effectiveTask().completed || this.quickActionSaving()) return;
      event.preventDefault();
      event.stopPropagation();
      const priority: Priority = key === '1' ? 'high' : key === '2' ? 'medium' : 'low';
      void this.setPriorityFromShortcut(priority);
      return;
    }

    const isDelete = key === 'Delete' || (key === 'Backspace' && event.shiftKey);
    if (isDelete) {
      if (this.deleting()) return;
      event.preventDefault();
      event.stopPropagation();
      this.onQuickActionDelete();
    }
  }

  selectFromTitle(event: MouseEvent) {
    event.stopPropagation();
    this.select.emit();
  }

  selectLabel(label: Label) {
    this.overflowOpen.set(false);
    this.labelSelect.emit(label);
  }

  protected toggleLabelOverflow(event: MouseEvent) {
    // Never reach the card's select handler or the document close listener —
    // otherwise the popover closes in the same click that opened it.
    event.stopPropagation();
    this.overflowOpen.set(!this.overflowOpen());
  }

  protected closeLabelOverflow() {
    if (this.overflowOpen()) {
      this.overflowOpen.set(false);
    }
  }

  closeCompleteConfirm() {
    this.completeConfirmOpen.set(false);
  }

  async completeTask() {
    this.completing.set(true);
    const task = this.task();
    const wasCompleted = task.completed;

    try {
      await this.taskService.updateTask(task.id, { completed: !wasCompleted });
      this.completeConfirmOpen.set(false);

      if (!wasCompleted) {
        this.movementNotice.notifyCompleted(task, this.fromInbox);
      }

      if (this.dontShowAgain) {
        this.preferences.setSkipCompleteConfirm(true);
      }
    } catch {
      // Keep the confirmation open so the attempt can be retried.
      this.statusService.show('Could not update that task right now.', 'error', 5000);
    } finally {
      this.completing.set(false);
    }
  }

  openDeleteConfirm() {
    this.deleteConfirmOpen.set(true);
  }

  onQuickActionDelete() {
    if (this.showArchiveActions) {
      this.requestDelete.emit();
      return;
    }

    this.openDeleteConfirm();
  }

  closeDeleteConfirm() {
    this.deleteConfirmOpen.set(false);
  }

  async confirmDeleteTask() {
    this.deleting.set(true);
    const task = this.task();
    try {
      await this.taskService.deleteTask(task.id, { skipErrorToast: true });
      this.deleteConfirmOpen.set(false);
      this.statusService.show('Task deleted', 'success');
    } catch {
      this.statusService.show('Could not delete your task right now.', 'error');
    } finally {
      this.deleting.set(false);
    }
  }

  private async setPriorityFromShortcut(priority: Priority) {
    const task = this.effectiveTask();
    if (task.priority === priority) {
      return;
    }
    await this.applyOptimisticPatch({ priority }, { priority });
  }

  async onQuickActionSave(event: TaskQuickActionsSaveEvent) {
    await this.applyOptimisticPatch(
      {
        dueDate: event.draft.dueDate ?? undefined,
        simpleMode: event.draft.dueDate ? false : this.effectiveTask().simpleMode,
        priority: event.draft.priority,
        labels: event.draft.labels,
        projectId: event.draft.projectId ?? undefined,
      },
      event.diff,
      event.taskId,
    );
  }

  private async applyOptimisticPatch(
    patch: Partial<Task>,
    diff: UpdateTaskDto,
    taskId = this.task().id,
  ) {
    this.quickActionSaving.set(true);
    this.optimisticOverrides.set(patch);

    try {
      await this.taskService.updateTask(taskId, diff, { skipErrorToast: true });
      this.statusService.show('Task updated', 'success');
    } catch {
      this.optimisticOverrides.set(null);
      this.statusService.show('Could not update your task right now.', 'error');
    } finally {
      this.quickActionSaving.set(false);
    }
  }
}
