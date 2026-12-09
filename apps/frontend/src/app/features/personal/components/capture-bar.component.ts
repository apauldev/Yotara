import {
  ChangeDetectorRef,
  Component,
  EventEmitter,
  Input,
  NgZone,
  Output,
  signal,
  computed,
  ElementRef,
  viewChild,
  inject,
  ChangeDetectionStrategy,
  OnChanges,
  OnDestroy,
  OnInit,
  SimpleChanges,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { DateTime } from 'luxon';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import { DatePickerComponent } from '../../../shared/ui/date-picker/date-picker.component';
import { formatTimeLabel, parseCalendarDate, startOfToday } from '../../../shared/utils/timestamps';
import { tryGetUserTimezone } from '../../../shared/utils/timezone';
import { timedTaskTimezoneNotice } from '../utils/timezone-notices';
import { LabelService } from '../../../core/services/label.service';
import { highlightInlineCommands } from '../../../shared/utils/html-helpers';
import { existingLabelFromConflict } from '../../../shared/utils/label-conflict';
import { suggestLabelIcon } from '../../../shared/utils/label-icons';
import {
  createClearedDueDateDraft,
  createEmptyDueDateDraft,
  type DueDateDraft,
} from '../utils/due-date-draft';
import { parseTaskDueDate, type TaskDueDateParseResult } from '../utils/task-due-date-parser';
import { isInlineTokenName } from '../utils/task-command-parser';
import { projectPaletteFor } from '../project-presentation';
import type { ProjectColor } from '@yotara/shared';

@Component({
  selector: 'app-capture-bar',
  standalone: true,
  imports: [FormsModule, FontAwesomeModule, DatePickerComponent],
  template: `
    <form id="capture" class="capture-bar" (ngSubmit)="onFormSubmit($event)">
      <div class="capture-input-container">
        <div class="capture-input-row">
          <div
            #highlighter
            class="capture-highlighter"
            aria-hidden="true"
            [innerHTML]="highlightedTitleHtml()"
          ></div>
          <input
            #captureInput
            type="text"
            name="captureTitle"
            [ngModel]="title()"
            (ngModelChange)="onTitleInput($event)"
            (input)="onCaptureInput()"
            (keydown)="onCaptureKeyDown($event)"
            placeholder="What's on your mind today?"
            autocomplete="off"
            [attr.aria-invalid]="error() ? 'true' : 'false'"
            [attr.aria-describedby]="captureInputDescribedBy()"
            [attr.aria-activedescendant]="activeSuggestionId()"
            (keydown.enter)="lastSubmissionType = 'default'"
          />

          @if (activeTagSearch() !== null && suggestionCount() > 0) {
            <ul class="tag-suggestions" role="listbox">
              @for (suggestion of tagSuggestions(); track suggestion.id; let i = $index) {
                <li
                  [id]="'capture-tag-suggestion-' + i"
                  [class.suggestion-active]="i === selectedSuggestionIndex()"
                  [attr.aria-selected]="i === selectedSuggestionIndex()"
                  (click)="selectSuggestion(suggestion.name)"
                  role="option"
                >
                  <span class="suggestion-hash">#</span>{{ suggestion.name }}
                </li>
              }
              @if (createTagName(); as createName) {
                <li
                  class="suggestion-create"
                  [id]="'capture-tag-suggestion-' + tagSuggestions().length"
                  [class.suggestion-active]="selectedSuggestionIndex() === tagSuggestions().length"
                  [attr.aria-selected]="selectedSuggestionIndex() === tagSuggestions().length"
                  (click)="createTagFromSearch()"
                  role="option"
                >
                  <span class="suggestion-hash">+</span>Create “{{ createName }}”
                </li>
              }
            </ul>
          }

          @if (activeProjectSearch() !== null && suggestionCount() > 0) {
            <ul class="tag-suggestions project-suggestions" role="listbox">
              @for (suggestion of projectSuggestions(); track suggestion.id; let i = $index) {
                <li
                  [id]="'capture-project-suggestion-' + i"
                  [class.suggestion-active]="i === selectedSuggestionIndex()"
                  [attr.aria-selected]="i === selectedSuggestionIndex()"
                  (click)="selectProjectSuggestion(suggestion.name)"
                  role="option"
                >
                  <span class="suggestion-hash">@</span>{{ suggestion.name }}
                </li>
              }
              @if (noProjectMatch(); as noMatch) {
                <li
                  class="suggestion-empty"
                  [id]="'capture-project-suggestion-' + projectSuggestions().length"
                  [class.suggestion-active]="
                    selectedSuggestionIndex() === projectSuggestions().length
                  "
                  [attr.aria-selected]="selectedSuggestionIndex() === projectSuggestions().length"
                  (click)="closeSuggestions()"
                  role="option"
                >
                  @if (unsafeProjectMatch(); as unsafe) {
                    “{{ unsafe }}” can’t be applied from a token — pick it from the project
                    dropdown.
                  } @else {
                    No project named “{{ noMatch }}”
                  }
                </li>
              }
            </ul>
          }
        </div>

        @if (captureHint(); as hint) {
          <p id="capture-inline-hint" class="capture-hint" aria-live="polite">{{ hint }}</p>
        }

        @if (dueDateDraft().source !== 'none') {
          <div
            id="capture-date-preview"
            class="capture-date-preview"
            role="group"
            aria-live="polite"
            aria-labelledby="capture-date-preview-label"
          >
            <app-date-picker
              #captureDatePicker
              class="capture-date-picker"
              [value]="dueDateDraft().value"
              [disabled]="creating"
              label="Due date"
              [describedBy]="'capture-date-preview-label'"
              (valueChange)="onDueDateChange($event)"
            />

            <div class="capture-date-copy">
              <span id="capture-date-preview-label" class="capture-date-label">
                {{ dueDatePreviewLabel() }}
              </span>
              <div class="capture-date-actions">
                @if (dueDateDraft().source !== 'none') {
                  <button
                    type="button"
                    class="capture-date-action"
                    [disabled]="creating"
                    aria-label="Change due date"
                    (click)="openDueDatePicker()"
                  >
                    Change
                  </button>
                }
                @if (dueDateDraft().source !== 'cleared') {
                  <button
                    type="button"
                    class="capture-date-action"
                    [disabled]="creating"
                    aria-label="Clear due date"
                    (click)="clearDueDate()"
                  >
                    Clear
                  </button>
                }
              </div>
            </div>
          </div>
        }
      </div>

      <div class="capture-actions">
        <label class="capture-project">
          <span class="sr-only">Project</span>
          <select
            [ngModel]="projectId()"
            (ngModelChange)="projectId.set($event)"
            name="captureProjectId"
            aria-label="Choose project"
          >
            <option [ngValue]="null">No project</option>
            @for (project of projects; track project.id) {
              <option [ngValue]="project.id">{{ project.name }}</option>
            }
          </select>
        </label>
      </div>

      <div class="capture-button-group">
        <button
          type="submit"
          class="capture-submit capture-submit-quick"
          [disabled]="creating"
          (click)="lastSubmissionType = 'quick'"
        >
          Add Task
        </button>
        <button
          type="submit"
          class="capture-submit capture-submit-details"
          [disabled]="creating"
          (click)="lastSubmissionType = 'capture'"
        >
          Add task with details
        </button>
      </div>
    </form>

    @if (error()) {
      <p id="capture-error" class="capture-error" role="alert">{{ error() }}</p>
    }

    @if (dueDateNotice(); as notice) {
      <p id="capture-date-note" class="capture-date-note" role="status">{{ notice }}</p>
    }
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: `
    :host {
      display: block;
    }

    .capture-bar {
      --capture-gap: 0.75rem;
      --capture-padding-x: 0.85rem;
      --capture-padding-y: 0.65rem;
      --capture-radius: 1.2rem;
      --input-font-size: 1.06rem;
      --input-line-height: 1.5;
      --input-font-weight: 500;

      margin-top: 2rem;
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto auto;
      align-items: center;
      gap: var(--capture-gap);
      background: var(--surface-card);
      border-radius: var(--capture-radius);
      box-shadow:
        inset 0 0 0 1px var(--outline-variant),
        0 18px 32px var(--surface-dim);
      padding: var(--capture-padding-y) var(--capture-padding-x);
      position: relative;
      transition: box-shadow 0.2s ease;

      &:focus-within {
        box-shadow:
          inset 0 0 0 1px color-mix(in srgb, var(--on-surface) 25%, transparent),
          0 12px 24px var(--surface-dim);
      }
    }

    .capture-input-container {
      flex: 1;
      min-width: 0;
      display: grid;
      align-content: center;
      gap: 0.45rem;
    }

    .capture-input-row {
      position: relative;
      min-width: 0;
      display: flex;
      align-items: center;
      background: var(--surface-container-lowest);
      border-radius: 0.75rem;
      box-shadow: inset 0 0 0 1px var(--outline-variant);
      transition: all 0.2s ease;

      &:hover {
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--on-surface) 25%, transparent);
      }

      &:focus-within {
        background: var(--surface);
        box-shadow:
          inset 0 0 0 1.5px var(--primary-solid),
          0 0 0 3px var(--primary-soft);
      }

      &:has(input[aria-invalid='true']) {
        box-shadow:
          inset 0 0 0 1.5px var(--status-overdue),
          0 0 0 3px color-mix(in srgb, var(--status-overdue) 18%, transparent);
      }
    }

    .capture-highlighter,
    .capture-bar input {
      font-family: inherit;
      font-size: var(--input-font-size);
      font-weight: var(--input-font-weight);
      line-height: var(--input-line-height);
      padding: 0.55rem 0.85rem;
      min-height: 2.75rem;
      box-sizing: border-box;
    }

    .capture-highlighter {
      position: absolute;
      inset: 0;
      white-space: pre;
      overflow: hidden;
      pointer-events: none;
      color: var(--on-surface);
      border-radius: inherit;
    }

    .capture-bar input {
      width: 100%;
      border: 0;
      outline: none;
      background: transparent;
      color: transparent;
      caret-color: var(--on-surface);
      position: relative;
      z-index: 1;
      border-radius: inherit;

      &::placeholder {
        color: var(--on-surface-subtle);
      }

      &:focus-visible {
        outline: none;
      }
    }

    .tag-suggestions {
      --suggestion-radius: 0.9rem;
      --suggestion-padding: 0.4rem;

      position: absolute;
      top: calc(100% + 0.35rem);
      left: 0;
      width: 100%;
      min-width: 14rem;
      max-width: 24rem;
      background: var(--surface-overlay);
      border-radius: var(--suggestion-radius);
      box-shadow:
        0 12px 32px var(--surface-dim),
        inset 0 0 0 1px var(--outline-variant);
      z-index: 100;
      padding: var(--suggestion-padding);
      list-style: none;
      margin: 0;
      overflow: hidden;

      li {
        padding: 0.65rem 0.85rem;
        border-radius: 0.6rem;
        cursor: pointer;
        font-size: 0.88rem;
        font-weight: 700;
        color: var(--on-surface);
        display: flex;
        align-items: center;
        gap: 0.4rem;
        transition: all 0.15s ease;

        &:hover,
        &.suggestion-active {
          background: var(--primary-soft);
          color: var(--primary-solid);
        }

        &.suggestion-create {
          border-top: 1px solid var(--outline-variant);
          color: var(--primary-solid);
        }

        &.suggestion-empty {
          color: var(--on-surface-muted);
          font-weight: 600;

          &:hover,
          &.suggestion-active {
            background: var(--primary-soft);
            color: var(--on-surface-muted);
          }
        }

        .suggestion-hash {
          opacity: 0.6;
        }
      }
    }

    .capture-hint {
      margin: 0;
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--on-surface-muted);
    }

    .capture-date-preview {
      min-width: 0;
      display: flex;
      align-items: center;
      gap: 0.65rem;
      padding: 0.45rem 0.55rem;
      border-radius: 0.85rem;
      background: var(--surface-container-low);
      box-shadow: inset 0 0 0 1px var(--outline-variant);
    }

    .capture-date-picker {
      flex: 0 1 12rem;
      min-width: 9.5rem;
    }

    .capture-date-copy {
      min-width: 0;
      display: grid;
      gap: 0.3rem;
      flex: 1;
    }

    .capture-date-label {
      min-width: 0;
      color: var(--on-surface);
      font-size: 0.82rem;
      font-weight: 700;
      line-height: 1.3;
    }

    .capture-date-actions {
      display: flex;
      align-items: center;
      gap: 0.4rem;
    }

    .capture-date-action {
      min-height: 2.75rem;
      border: 0;
      border-radius: 0.65rem;
      padding: 0 0.7rem;
      background: var(--surface-container-high);
      color: var(--on-surface);
      cursor: pointer;
      font-size: 0.78rem;
      font-weight: 800;

      &:hover:not(:disabled) {
        background: var(--surface-container-highest);
      }

      &:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }

      &:focus-visible {
        outline: 2px solid var(--primary-solid);
        outline-offset: 2px;
      }
    }

    .capture-actions {
      display: flex;
      align-items: center;
      gap: 0.6rem;
    }

    .capture-project select {
      --select-radius: 0.75rem;

      border: 0;
      border-radius: var(--select-radius);
      background: var(--surface-container-highest);
      color: var(--on-surface);
      font-size: 0.9rem;
      font-weight: 600;
      padding: 0.5rem 0.75rem;
      min-width: 8rem;
      min-height: 2.75rem;
      box-shadow: inset 0 0 0 1px var(--outline-variant);
      cursor: pointer;
      transition: all 0.2s ease;

      &:hover {
        background-color: var(--surface-container-high);
      }

      &:focus-visible {
        outline: none;
        box-shadow:
          inset 0 0 0 1px var(--primary-solid),
          0 0 0 3px var(--primary-soft);
      }
    }

    .capture-button-group {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }

    .capture-submit {
      --button-radius: 0.75rem;

      border: 0;
      border-radius: var(--button-radius);
      font-size: 0.9rem;
      font-weight: 700;
      min-height: 2.75rem;
      padding: 0 1.25rem;
      cursor: pointer;
      transition: all 0.2s ease;
      white-space: nowrap;

      &:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }

      &.capture-submit-quick {
        background: var(--surface-container-high);
        color: var(--on-surface);
        box-shadow: inset 0 0 0 1px var(--outline-variant);

        &:hover:not(:disabled) {
          background: var(--surface-container-highest);
        }
      }

      &.capture-submit-details {
        background: var(--primary-action-gradient);
        color: hsl(var(--primary-foreground));

        &:hover:not(:disabled) {
          opacity: 0.9;
          transform: translateY(-1px);
          box-shadow: 0 4px 12px var(--surface-dim);
        }

        &:active:not(:disabled) {
          transform: translateY(0);
        }
      }
    }

    .capture-error {
      margin: 0.7rem 0 0;
      color: var(--status-overdue);
    }

    .capture-date-note {
      margin: 0.55rem 0 0;
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--on-surface-muted);
    }

    @media (max-width: 720px) {
      .capture-bar {
        grid-template-columns: 1fr;
        align-items: stretch;
        gap: 0.85rem;
        padding: 1rem;
        --input-font-size: 1rem;
      }

      .capture-date-preview {
        align-items: stretch;
        flex-direction: column;
      }

      .capture-date-picker {
        width: 100%;
        min-width: 0;
      }

      .capture-date-actions {
        justify-content: flex-end;
      }

      .capture-actions {
        display: grid;
        grid-template-columns: 1fr;
        align-items: center;
        gap: 0.55rem;
      }

      .capture-project select {
        width: 100%;
      }

      .capture-button-group {
        flex-direction: column;
        align-items: stretch;
        gap: 0.6rem;
      }

      .capture-submit {
        width: 100%;
      }
    }
  `,
})
export class CaptureBarComponent implements OnChanges, OnDestroy, OnInit {
  @Input({ required: true }) projects: {
    id: string;
    name: string;
    color?: ProjectColor | null;
  }[] = [];
  @Input({ required: true }) creating = false;
  @Input() referenceDate: DateTime | null = null;
  @Output() readonly submit = new EventEmitter<void>();
  private submitEmissionPending = false;

  protected readonly title = signal('');
  protected readonly error = signal('');
  protected readonly projectId = signal<string | null>(null);
  protected readonly dueDateDraft = signal<DueDateDraft>(createEmptyDueDateDraft());
  protected readonly parserResult = signal<TaskDueDateParseResult | null>(null);
  protected lastSubmissionType: 'quick' | 'capture' | 'default' = 'default';

  protected readonly activeTagSearch = signal<string | null>(null);
  protected readonly activeProjectSearch = signal<string | null>(null);
  protected readonly selectedSuggestionIndex = signal(0);
  /** Labels created from this capture, exposed so the submit path applies them. */
  private readonly createdLabels = signal<Array<{ id: string; name: string }>>([]);
  /** Mirrors the `projects` input; plain inputs are not reactive in computed(). */
  private readonly projectOptions = signal<
    { id: string; name: string; color?: ProjectColor | null }[]
  >([]);

  private readonly labelService = inject(LabelService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly ngZone = inject(NgZone);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly currentReferenceDate = signal<DateTime>(DateTime.now().startOf('day'));
  private referenceDateTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly captureInput = viewChild<ElementRef<HTMLInputElement>>('captureInput');

  focus(): void {
    const el = this.captureInput()?.nativeElement;
    if (!el) return;
    el.focus();
    el.scrollIntoView({ block: 'nearest' });
  }
  private readonly highlighter = viewChild<ElementRef<HTMLElement>>('highlighter');
  private readonly captureDatePicker = viewChild(DatePickerComponent);

  protected readonly tagSuggestions = computed(() => {
    const search = this.activeTagSearch();
    if (search === null) return [];
    return this.labelService
      .labels()
      .filter(
        (l) => isInlineTokenName(l.name) && l.name.toLowerCase().includes(search.toLowerCase()),
      )
      .slice(0, 5);
  });

  protected readonly projectSuggestions = computed(() => {
    const search = this.activeProjectSearch();
    if (search === null) return [];
    // Only names that re-read as `@token` may be offered: inserting a name the
    // parser cannot strip back out would silently misfile the task. Unsafe
    // names (multiword, non-ASCII) stay selectable via the project dropdown.
    return this.projectOptions()
      .filter(
        (project) =>
          isInlineTokenName(project.name) &&
          project.name.toLowerCase().includes(search.toLowerCase()),
      )
      .slice(0, 5);
  });

  /** The typed name when no project matches. */
  protected readonly noProjectMatch = computed(() => {
    const search = this.activeProjectSearch();
    if (!search) return null;
    return this.projectSuggestions().length === 0 ? search : null;
  });

  /**
   * A project that substring-matches the query but whose name the token
   * grammar cannot read back (multiword, non-ASCII). It is never offered, so
   * the muted row points at the dropdown instead of claiming the project
   * does not exist.
   */
  protected readonly unsafeProjectMatch = computed(() => {
    const search = this.activeProjectSearch();
    if (!search) return null;
    return (
      this.projectOptions().find(
        (project) =>
          !isInlineTokenName(project.name) &&
          project.name.toLowerCase().includes(search.toLowerCase()),
      )?.name ?? null
    );
  });

  /** The typed name when no existing label matches exactly. */
  protected readonly createTagName = computed(() => {
    const search = this.activeTagSearch()?.trim();
    // A name the token grammar cannot read back (spaces can't be typed here,
    // but non-ASCII can) would be created and then never apply, so the create
    // row stays hidden rather than minting a dead token.
    if (!search || !isInlineTokenName(search)) {
      return null;
    }
    const exists = this.labelService
      .labels()
      .some((label) => label.name.toLowerCase() === search.toLowerCase());
    return exists ? null : search;
  });

  protected readonly suggestionCount = computed(() => {
    if (this.activeProjectSearch() !== null) {
      return this.projectSuggestions().length + (this.noProjectMatch() ? 1 : 0);
    }
    return this.tagSuggestions().length + (this.createTagName() ? 1 : 0);
  });

  /**
   * Id of the option Enter/Tab would apply, for aria-activedescendant: the
   * active row is otherwise marked only by a CSS class, which keyboard and
   * screen-reader users never hear. Null while no list is open.
   */
  protected readonly activeSuggestionId = computed(() => {
    if (this.suggestionCount() === 0) return null;
    const index = this.selectedSuggestionIndex();
    if (this.activeProjectSearch() !== null) return `capture-project-suggestion-${index}`;
    if (this.activeTagSearch() !== null) return `capture-tag-suggestion-${index}`;
    return null;
  });

  /**
   * Inline-command guidance in three states:
   * - hidden while the field is empty,
   * - a discoverability tip naming all three sigils while typing,
   * - in-token guidance naming the active completion while the caret is inside
   *   a `#` or `@` search. Announced politely for assistive technology.
   */
  protected readonly captureHint = computed(() => {
    if (!this.title().trim()) return null;
    const projectSearch = this.activeProjectSearch();
    if (projectSearch !== null) {
      const search = projectSearch.trim();
      if (search && !isInlineTokenName(search)) {
        return '@projects can only use English letters, numbers, and hyphens.';
      }
      return 'Choose a project for this task';
    }
    const tagSearch = this.activeTagSearch();
    if (tagSearch !== null) {
      const search = tagSearch.trim();
      if (search && !isInlineTokenName(search)) {
        return '#tags can only use English letters, numbers, and hyphens.';
      }
      return 'Choose or create a label for this task';
    }
    return 'Tip: use # for labels, @ for projects, and !high, !med or !low for priority.';
  });

  protected readonly highlightedTitle = computed(() => {
    const text = this.title();
    if (!text) return '';
    // Tokens advertise the entity's own color, the same language the label
    // chips and project accents use elsewhere in the app.
    const labels = this.labelService.labels().map((label) => ({
      name: label.name,
      color: label.color,
    }));
    const projects = this.projectOptions().map((project) => ({
      name: project.name,
      color: project.color ? projectPaletteFor(project.color).accent : null,
    }));
    return highlightInlineCommands(text, labels, projects);
  });

  /**
   * The highlighter markup is generated by us: user text is escaped and the
   * only dynamic attribute is a validated hex color, so Angular's default
   * sanitizer (which strips `style`) would erase the per-entity tint. Safe to
   * trust for this one overlay, never for user-authored HTML.
   */
  protected readonly highlightedTitleHtml = computed<SafeHtml>(() =>
    this.sanitizer.bypassSecurityTrustHtml(this.highlightedTitle()),
  );

  protected readonly captureInputDescribedBy = computed(() => {
    const ids: string[] = [];
    if (this.error()) ids.push('capture-error');
    if (this.captureHint()) ids.push('capture-inline-hint');
    if (this.dueDateDraft().source !== 'none') ids.push('capture-date-preview');
    if (this.dueDateNotice()) ids.push('capture-date-note');
    return ids.length > 0 ? ids.join(' ') : null;
  });

  /**
   * Explains a phrase the parser deliberately left as text. Without this, input
   * like "Friday at 3pm" simply shows no preview, which reads as a broken
   * parser rather than a date-only feature.
   */
  protected readonly dueDateNotice = computed(() => {
    const draft = this.dueDateDraft();
    const timeLabel = draft.dueTime ? formatTimeLabel(draft.dueTime) : null;
    // A picked-up time is still saved, but without a browser timezone the
    // server cannot judge when it is due, so say so where the time is shown.
    if (timeLabel && !tryGetUserTimezone()) return timedTaskTimezoneNotice(timeLabel);

    const result = this.parserResult();
    if (!result) return null;

    switch (result.status) {
      case 'time':
        return 'To set a timed due date, include a date and exact time (e.g. Friday at 3pm). Otherwise, no due date or time is set.';
      case 'recurring':
        return "Repeating isn't set from the title — set it in the task details";
      default:
        return null;
    }
  });

  protected readonly dueDatePreviewLabel = computed(() => {
    const draft = this.dueDateDraft();
    if (draft.source === 'cleared') return 'Due date cleared';
    if (!draft.value) return '';

    const date = parseCalendarDate(draft.value);
    if (!date) return '';

    const formattedDate = new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(date.toJSDate());

    const formattedTime = formatTimeLabel(draft.dueTime);
    const formattedValue = formattedTime ? `${formattedDate}, ${formattedTime}` : formattedDate;

    return draft.source === 'inferred' && draft.matchedText
      ? `${draft.matchedText} resolves to ${formattedValue}`
      : `Due ${formattedValue}`;
  });

  ngOnChanges(changes: SimpleChanges) {
    if (changes['projects']) {
      this.projectOptions.set(this.projects);
    }
    if (changes['referenceDate']) {
      this.reparseDueDate(this.title());
    }
  }

  ngOnInit() {
    this.scheduleReferenceDateRefresh();
  }

  ngOnDestroy() {
    if (this.referenceDateTimer !== null) {
      clearTimeout(this.referenceDateTimer);
      this.referenceDateTimer = null;
    }
  }

  /** Expose for parent to set initial title */
  setTitle(value: string) {
    this.updateTitle(value);
  }

  clearTitle() {
    this.updateTitle('');
    this.activeTagSearch.set(null);
    this.activeProjectSearch.set(null);
    this.selectedSuggestionIndex.set(0);
    this.parserResult.set(null);
    this.dueDateDraft.set(createEmptyDueDateDraft());
  }

  resetCapture() {
    this.clearTitle();
    this.projectId.set(null);
    this.clearError();
    this.resetSubmissionType();
    this.createdLabels.set([]);
  }

  setError(value: string) {
    this.error.set(value);
  }

  clearError() {
    this.error.set('');
  }

  getTitle(): string {
    return this.title();
  }

  getError(): string {
    return this.error();
  }

  getProjectId(): string | null {
    return this.projectId();
  }

  getDueDateDraft(): DueDateDraft {
    return { ...this.dueDateDraft() };
  }

  /** Labels created from this capture; the submit path resolves them to ids. */
  getCreatedLabels(): Array<{ id: string; name: string }> {
    return this.createdLabels();
  }

  getParserResult(): TaskDueDateParseResult | null {
    return this.parserResult();
  }

  getLastSubmissionType(): 'quick' | 'capture' | 'default' {
    return this.lastSubmissionType;
  }

  setSubmissionType(type: 'quick' | 'capture' | 'default') {
    this.lastSubmissionType = type;
  }

  resetSubmissionType() {
    this.lastSubmissionType = 'default';
  }

  protected onFormSubmit(event?: unknown) {
    // The output is named `submit`; stop the native form event from also
    // reaching the parent binding, otherwise one click can create twice.
    if (event && typeof (event as { stopPropagation?: unknown }).stopPropagation === 'function') {
      (event as Event).stopPropagation();
    }
    if (this.submitEmissionPending) return;
    this.submitEmissionPending = true;
    this.submit.emit();
    queueMicrotask(() => {
      this.submitEmissionPending = false;
    });
  }

  protected onTitleInput(value: string) {
    this.updateTitle(value);
  }

  protected openDueDatePicker() {
    this.captureDatePicker()?.open();
  }

  protected onDueDateChange(value: string) {
    const date = parseCalendarDate(value);
    if (!date) {
      this.clearDueDate();
      return;
    }

    const currentDraft = this.dueDateDraft();
    const parserResult = this.parserResult();
    const matchedText = currentDraft.matchedText ?? parserResult?.matchedText ?? null;
    const matchStart = currentDraft.matchStart ?? parserResult?.matchStart ?? null;
    const matchEnd = currentDraft.matchEnd ?? parserResult?.matchEnd ?? null;

    this.dueDateDraft.set({
      value: date.toFormat('yyyy-MM-dd'),
      dueTime: currentDraft.dueTime,
      source: 'manual',
      matchedText,
      matchStart,
      matchEnd,
    });
  }

  protected clearDueDate() {
    this.dueDateDraft.set(createClearedDueDateDraft(this.dueDateDraft()));
  }

  private updateTitle(value: string) {
    if (value === this.title()) return;
    this.title.set(value);

    if (this.dueDateDraft().source === 'manual' && value.trim() === '') {
      this.parserResult.set(null);
      this.dueDateDraft.set(createEmptyDueDateDraft());
      return;
    }

    this.reparseDueDate(value);
  }

  private reparseDueDate(value: string) {
    const result = parseTaskDueDate(value, this.referenceForParsing());
    this.parserResult.set(result);

    const currentDraft = this.dueDateDraft();
    if (currentDraft.source === 'manual') {
      return;
    }

    if (currentDraft.source === 'cleared') {
      const preservedDraft = this.findUnchangedClearedPhrase(value, currentDraft, result);
      if (preservedDraft) {
        this.dueDateDraft.set(preservedDraft);
        return;
      }
    }

    if (result.status === 'date' && result.dueDate) {
      this.dueDateDraft.set({
        value: result.dueDate,
        dueTime: result.dueTime,
        source: 'inferred',
        matchedText: result.matchedText,
        matchStart: result.matchStart,
        matchEnd: result.matchEnd,
      });
      return;
    }

    this.dueDateDraft.set(createEmptyDueDateDraft());
  }

  private findUnchangedClearedPhrase(
    value: string,
    draft: DueDateDraft,
    result: TaskDueDateParseResult,
  ): DueDateDraft | null {
    if (!draft.matchedText || result.status === 'multiple' || result.status === 'range') {
      return null;
    }

    if (result.status === 'date') {
      if (
        !result.matchedText ||
        result.matchStart === null ||
        result.matchEnd === null ||
        result.matchedText.toLowerCase() !== draft.matchedText.toLowerCase()
      ) {
        return null;
      }

      return {
        ...draft,
        matchStart: result.matchStart,
        matchEnd: result.matchEnd,
      };
    }

    const phrase = draft.matchedText.toLowerCase();
    const normalizedValue = value.toLowerCase();
    const matches: Array<{ start: number; end: number }> = [];
    let searchStart = 0;

    while (searchStart < value.length) {
      const start = normalizedValue.indexOf(phrase, searchStart);
      if (start < 0) break;
      const end = start + phrase.length;
      if (this.isStandaloneClearedPhrase(value, start, end)) {
        matches.push({ start, end });
      }
      searchStart = end;
    }

    if (matches.length !== 1) return null;
    return {
      ...draft,
      matchStart: matches[0].start,
      matchEnd: matches[0].end,
    };
  }

  private isStandaloneClearedPhrase(value: string, start: number, end: number): boolean {
    const before = value.slice(0, start);
    const after = value.slice(end);
    const previousCharacter = before.slice(-1);
    const nextCharacter = after[0] ?? '';

    if (/[A-Za-z0-9]/.test(previousCharacter) || /[A-Za-z0-9]/.test(nextCharacter)) {
      return false;
    }
    if ('#@/\\-–—'.includes(previousCharacter) || /['’@]/.test(nextCharacter)) {
      return false;
    }
    if (/(?:https?:\/\/|www\.)$/i.test(before.slice(-100)) || /[A-Za-z0-9]['’]\s*$/.test(before)) {
      return false;
    }

    const previousWord = before.trimEnd().split(/\s+/).pop()?.toLowerCase();
    return !previousWord || !['on', 'next', 'in', 'last', 'this'].includes(previousWord);
  }

  private referenceForParsing(): DateTime {
    return this.referenceDate ?? this.currentReferenceDate();
  }

  private scheduleReferenceDateRefresh() {
    if (this.referenceDateTimer !== null) {
      clearTimeout(this.referenceDateTimer);
    }

    const now = DateTime.now();
    const nextMidnight = now.plus({ days: 1 }).startOf('day');
    const delay = Math.max(1_000, Math.ceil(nextMidnight.diff(now, 'milliseconds').milliseconds));

    this.ngZone.runOutsideAngular(() => {
      this.referenceDateTimer = setTimeout(() => {
        this.referenceDateTimer = null;
        this.ngZone.run(() => {
          if (this.referenceDate === null) {
            this.currentReferenceDate.set(startOfToday());
            this.reparseDueDate(this.title());
            this.cdr.detectChanges();
          }
        });
        this.scheduleReferenceDateRefresh();
      }, delay);
    });
  }

  protected onCaptureInput() {
    const input = this.captureInput()?.nativeElement;
    if (!input) return;

    const hl = this.highlighter()?.nativeElement;
    if (hl) hl.scrollLeft = input.scrollLeft;

    const value = input.value;
    const pos = input.selectionStart || 0;

    const hashSearch = this.activeSearchBefore(value, pos, '#');
    const projectSearch = this.activeSearchBefore(value, pos, '@');

    // The two sigil searches are mutually exclusive; whichever sigil sits
    // closest to the caret owns the suggestion list.
    if (hashSearch !== null && (projectSearch === null || hashSearch.index > projectSearch.index)) {
      this.activeTagSearch.set(hashSearch.search);
      this.activeProjectSearch.set(null);
      this.selectedSuggestionIndex.set(0);
      return;
    }

    if (projectSearch !== null) {
      this.activeProjectSearch.set(projectSearch.search);
      this.activeTagSearch.set(null);
      this.selectedSuggestionIndex.set(0);
      return;
    }

    this.activeTagSearch.set(null);
    this.activeProjectSearch.set(null);
  }

  /** Text typed since the closest `sigil` before the caret, when still active. */
  private activeSearchBefore(
    value: string,
    pos: number,
    sigil: '#' | '@',
  ): { search: string; index: number } | null {
    const index = value.lastIndexOf(sigil, pos - 1);
    if (index === -1) return null;
    // A sigil must start a token: `bob@example.com` and `word#tag` are prose,
    // not a command, so they must never open the completion list.
    if (index > 0 && !/\s/.test(value[index - 1])) return null;
    const text = value.substring(index + 1, pos);
    if (text.includes(' ')) return null;
    return { search: text, index };
  }

  protected onCaptureKeyDown(event: KeyboardEvent) {
    const count = this.suggestionCount();
    if (count === 0) return;
    if (this.activeTagSearch() === null && this.activeProjectSearch() === null) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.selectedSuggestionIndex.update((i) => (i + 1) % count);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.selectedSuggestionIndex.update((i) => (i - 1 + count) % count);
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      void this.activateSuggestion();
    } else if (event.key === 'Escape') {
      this.closeSuggestions();
    }
  }

  /** Whichever search is active decides what Enter/Tab applies. */
  private async activateSuggestion() {
    const index = this.selectedSuggestionIndex();
    if (this.activeProjectSearch() !== null) {
      const suggestions = this.projectSuggestions();
      if (index < suggestions.length) {
        this.selectProjectSuggestion(suggestions[index].name);
        return;
      }
      // The unmatched-token row: leave the @token in place, close the list.
      this.closeSuggestions();
      return;
    }

    const suggestions = this.tagSuggestions();
    if (index < suggestions.length) {
      this.selectSuggestion(suggestions[index].name);
      return;
    }
    await this.createTagFromSearch();
  }

  protected selectSuggestion(labelName: string) {
    this.insertSigilToken('#', labelName, this.activeTagSearch());
  }

  protected selectProjectSuggestion(projectName: string) {
    this.insertSigilToken('@', projectName, this.activeProjectSearch());
  }

  protected closeSuggestions() {
    this.activeTagSearch.set(null);
    this.activeProjectSearch.set(null);
  }

  /**
   * Create the typed label with the suggested icon and auto-assigned color,
   * then insert its token so the submit path resolves it like any other tag.
   */
  protected async createTagFromSearch() {
    const search = this.activeTagSearch();
    const name = this.createTagName();
    if (!name) {
      return;
    }

    this.clearError();
    try {
      const created = await this.labelService.createLabel({
        name,
        icon: suggestLabelIcon(name),
      });
      this.createdLabels.update((labels) => [...labels, { id: created.id, name: created.name }]);
      this.insertSigilToken('#', created.name, search);
    } catch (error) {
      const existing = existingLabelFromConflict(error);
      if (existing) {
        this.createdLabels.update((labels) => [...labels, existing]);
        this.labelService.refresh();
        this.insertSigilToken('#', existing.name, search);
        return;
      }
      this.setError('Could not create that label. Try again.');
    }
  }

  /**
   * Replace the typed `#tag` / `@project` text with its canonical name.
   *
   * `search` is captured before an async operation: if the user keeps typing
   * while the request is in flight (#tea -> #teal), the old token is only a
   * prefix of the new one. Refuse to rewrite a token that kept typing so the
   * extra characters are never mangled.
   */
  private insertSigilToken(
    sigil: '#' | '@',
    name: string,
    search: string | null = sigil === '#' ? this.activeTagSearch() : this.activeProjectSearch(),
  ) {
    const input = this.captureInput()?.nativeElement;
    // The DOM value is the freshest during a keystroke; the signal is the
    // fallback when an async creation outlived a re-render.
    const value = input?.value || this.title();
    const caret = input?.selectionStart ?? value.length;
    const token = search ? `${sigil}${search}` : null;

    let tokenStart: number;
    let tokenEnd: number;

    if (token) {
      // Resolve the token around the caret, not `lastIndexOf(token)`: when the
      // same prefix appears twice (`@wo ... @wo`), the last copy is not the one
      // being edited. The token text must still equal the captured search, so
      // an async label create never rewrites characters typed while it ran.
      const active = this.activeSearchBefore(value, caret, sigil);
      if (!active) {
        return;
      }
      tokenStart = active.index;
      tokenEnd = active.index + 1;
      while (tokenEnd < value.length && !/\s/.test(value[tokenEnd])) {
        tokenEnd += 1;
      }
      if (value.substring(active.index + 1, tokenEnd) !== search) {
        return;
      }
    } else {
      // A bare sigil: replace the sigil closest before the caret.
      tokenStart = value.lastIndexOf(sigil, caret - 1);
      if (tokenStart === -1) return;
      tokenEnd = caret;
    }

    const suffix = value.substring(tokenEnd);
    const needsSpace = suffix.length === 0 || !/^\s/.test(suffix);
    const newValue =
      value.substring(0, tokenStart) + sigil + name + (needsSpace ? ' ' : '') + suffix;
    const newPos = tokenStart + name.length + 1 + (needsSpace ? 1 : 0);
    this.updateTitle(newValue);
    this.closeSuggestions();

    requestAnimationFrame(() => {
      const el = this.captureInput()?.nativeElement;
      if (!el) return;
      el.setSelectionRange(newPos, newPos);
      el.focus();
    });
  }
}
