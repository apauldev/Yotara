import { CommonModule } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  NgZone,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
  inject,
  signal,
  computed,
  viewChild,
  ChangeDetectionStrategy,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DateTime } from 'luxon';
import {
  CreateTaskDto,
  Label,
  Priority,
  Project,
  ProjectSection,
  RecurrenceFrequency,
  Task,
  TaskStatus,
  UpdateTaskDto,
} from '@yotara/shared';
import { LabelService } from '../../../core/services/label.service';
import {
  KeyboardShortcutService,
  isModKeyEvent,
} from '../../../core/services/keyboard-shortcut.service';
import { PreferencesStore } from '../../../core/services/preferences-store.service';
import { TaskService } from '../../../core/services/task.service';
import { DatePickerComponent } from '../../../shared/ui/date-picker/date-picker.component';
import { TimePickerComponent } from '../../../shared/ui/time-picker/time-picker.component';
import { LabelChipComponent } from '../../../shared/ui/label-chip/label-chip.component';
import { LabelIconComponent } from '../../../shared/ui/label-icon/label-icon.component';
import { MarkdownEditorComponent } from '../../../shared/ui/markdown-editor/markdown-editor.component';
import { ModalComponent } from '../../../shared/ui/modal/modal.component';
import { formatTimeLabel, parseCalendarDate, startOfToday } from '../../../shared/utils/timestamps';
import { existingLabelFromConflict } from '../../../shared/utils/label-conflict';
import { suggestLabelIcon } from '../../../shared/utils/label-icons';
import { tryGetUserTimezone } from '../../../shared/utils/timezone';
import { timedTaskTimezoneNotice } from '../utils/timezone-notices';
import { parseTaskCommand } from '../utils/task-command-parser';
import { parseTaskDueDate } from '../utils/task-due-date-parser';
import { getTaskViewDestination } from '../utils/task-creation-notification';
import type { DueDateDraft, DueDateDraftSource } from '../utils/due-date-draft';

type SavePayload =
  | { mode: 'create'; payload: CreateTaskDto }
  | { mode: 'update'; taskId: string; payload: UpdateTaskDto };

@Component({
  selector: 'app-personal-task-modal',
  standalone: true,
  imports: [
    CommonModule,
    DatePickerComponent,
    TimePickerComponent,
    FormsModule,
    LabelChipComponent,
    LabelIconComponent,
    MarkdownEditorComponent,
    ModalComponent,
  ],
  templateUrl: './personal-task-modal.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './personal-task-modal.component.scss',
  host: {
    '(keydown)': 'onModalKeydown($event)',
  },
})
export class PersonalTaskModalComponent implements OnInit, OnDestroy {
  private readonly labelService = inject(LabelService);
  private readonly keyboardShortcuts = inject(KeyboardShortcutService);
  protected readonly preferences = inject(PreferencesStore);
  private readonly taskService = inject(TaskService);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly ngZone = inject(NgZone);
  private readonly titleInput = viewChild<ElementRef<HTMLInputElement>>('titleInput');
  private readonly labelSearchInput = viewChild<ElementRef<HTMLInputElement>>('labelSearchInput');
  private readonly subtaskInput = viewChild<ElementRef<HTMLInputElement>>('subtaskInput');
  private readonly addSubtaskButton = viewChild<ElementRef<HTMLButtonElement>>('addSubtaskButton');
  private readonly scheduleDatePicker = viewChild<DatePickerComponent>('scheduleDatePicker');
  private referenceDateTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly captureKeydownListener = (event: KeyboardEvent) => this.onCaptureKeydown(event);
  @Input() open = false;
  @Input() task: Task | null = null;
  @Input() initialTitle = '';
  @Input() initialDueDateDraft: DueDateDraft | null = null;
  @Input() initialProjectId: string | null = null;
  /** Section preselected when quick-adding from a project section. */
  @Input() initialSectionId: string | null = null;
  /** Sections of the task's project, for the section picker. */
  @Input() sections: ProjectSection[] = [];
  /** Labels applied to NEW tasks (Labels page pane); ignored when editing. */
  @Input() initialLabelIds: string[] = [];
  @Input() projects: Project[] = [];
  @Input() error: string | null = null;
  @Output() readonly close = new EventEmitter<void>();
  @Output() readonly save = new EventEmitter<SavePayload>();

  protected readonly priorities: Priority[] = ['high', 'medium', 'low'];
  protected readonly draftTitle = signal('');
  protected readonly draftDescription = signal('');
  protected readonly draftStatus = signal<TaskStatus>('inbox');
  protected readonly draftPriority = signal<Priority>('medium');
  protected readonly hoveredPriority = signal<Priority | null>(null);
  protected readonly draftDueDate = signal('');
  protected readonly draftDueTime = signal('');
  protected readonly dateDraftSource = signal<DueDateDraftSource>('none');
  protected readonly dateDraftMatchedText = signal<string | null>(null);
  protected readonly dateDraftMatchStart = signal<number | null>(null);
  protected readonly dateDraftMatchEnd = signal<number | null>(null);
  protected readonly dateDraftSuppressed = signal(false);
  protected readonly draftSimpleMode = signal(true);
  protected readonly draftProjectId = signal<string | null>(null);
  protected readonly draftSectionId = signal<string | null>(null);
  protected readonly draftCompleted = signal(false);
  protected readonly draftLabels = signal<string[]>([]);
  protected readonly labelSearch = signal('');
  protected readonly activeLabelOption = signal(0);
  protected readonly labelPickerError = signal<string | null>(null);
  protected readonly draftRecurrenceFrequency = signal<RecurrenceFrequency | null>(null);
  protected readonly draftRecurrenceInterval = signal(1);
  protected readonly draftRecurrenceEndDate = signal('');
  protected readonly draftRecurrenceDaysOfWeek = signal<number[]>([]);
  protected readonly weekdayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  protected readonly recurrenceFrequencies: (RecurrenceFrequency | null)[] = [
    null,
    'daily',
    'weekdays',
    'weekly',
    'monthly',
    'yearly',
  ];
  protected readonly labels = this.labelService.labels;
  protected readonly selectedLabels = computed<Label[]>(() => {
    const selected = new Set(this.draftLabels());
    return this.labels().filter((label) => selected.has(label.id));
  });
  protected readonly filteredLabels = computed(() => {
    const query = this.labelSearch().trim().toLowerCase();
    const labels = this.labels();
    return query ? labels.filter((label) => label.name.toLowerCase().includes(query)) : labels;
  });
  /** Creating is offered only when the typed name has no exact match. */
  protected readonly canCreateLabel = computed(() => {
    const query = this.labelSearch().trim().toLowerCase();
    return query.length > 0 && !this.labels().some((label) => label.name.toLowerCase() === query);
  });
  protected readonly labelOptionCount = computed(
    () => this.filteredLabels().length + (this.canCreateLabel() ? 1 : 0),
  );
  protected readonly activeLabelDescendant = computed(() => {
    const index = this.activeLabelOption();
    const labels = this.filteredLabels();
    if (index < labels.length) {
      return `task-label-option-${labels[index].id}`;
    }
    return this.canCreateLabel() ? 'task-label-create-option' : null;
  });

  // Subtask state
  protected readonly subtasks = signal<Task[]>([]);
  protected readonly subtaskLoading = signal(false);
  protected readonly newSubtaskTitle = signal('');
  protected readonly newSubtaskCreating = signal(false);
  protected readonly subtaskEntryMode = signal(false);
  protected readonly draftSubtasks = signal<{ title: string; completed: boolean }[]>([]);

  // Validation state
  protected readonly titleError = signal<string | null>(null);
  protected readonly dueDateError = signal<string | null>(null);
  protected readonly descriptionError = signal<string | null>(null);

  // Progressive disclosure: advanced metadata is collapsed for quick capture
  // on mobile and auto-expanded when editing a task with meaningful metadata.
  // Drafts live in signals, so collapsing never discards values.
  protected readonly showAdvanced = signal(false);

  protected readonly dueDatePreviewLabel = computed(() => {
    const source = this.dateDraftSource();
    if (source === 'cleared') return 'Due date cleared';

    const value = this.draftDueDate();
    if (!value) return '';

    const date = parseCalendarDate(value);
    if (!date) return '';

    const formattedDate = new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(date.toJSDate());

    const formattedTime = formatTimeLabel(this.draftDueTime());
    const formattedValue = formattedTime ? `${formattedDate}, ${formattedTime}` : formattedDate;

    return source === 'inferred' && this.dateDraftMatchedText()
      ? `${this.dateDraftMatchedText()} resolves to ${formattedValue}`
      : `Due ${formattedValue}`;
  });

  /**
   * Mirrors the capture bar: a due time is still saved without a browser
   * timezone, but the server cannot judge when it is due, so the preview says
   * the reminder is not guaranteed.
   */
  protected readonly dueDateNotice = computed(() => {
    const timeLabel = formatTimeLabel(this.draftDueTime());
    if (!timeLabel || tryGetUserTimezone()) return null;

    return timedTaskTimezoneNotice(timeLabel);
  });

  ngOnChanges(changes: SimpleChanges) {
    // Hydrate only when a new editing session starts: the modal opening or a
    // different task being supplied. Late-arriving inputs (projects loading,
    // error updates) must not wipe in-progress drafts.
    const opened = changes['open']?.currentValue === true && !changes['open']?.previousValue;
    const taskChanged =
      'task' in changes && changes['task']?.currentValue !== changes['task']?.previousValue;
    if (opened || taskChanged) {
      this.hydrateDraft();
    }
  }

  ngOnInit() {
    this.scheduleReferenceDateRefresh();
    this.host.nativeElement.addEventListener('keydown', this.captureKeydownListener, {
      capture: true,
    });
  }

  ngOnDestroy() {
    this.host.nativeElement.removeEventListener('keydown', this.captureKeydownListener, {
      capture: true,
    });
    if (this.referenceDateTimer !== null) {
      clearTimeout(this.referenceDateTimer);
      this.referenceDateTimer = null;
    }
  }

  /**
   * An inferred phrase resolves against the day it was read, so a draft that
   * says "today" would still point at yesterday if the modal is left open past
   * midnight. The capture bar already rolls over; do the same here, and only
   * for an inferred draft on a new task. A manual selection stays authoritative
   * and an existing task's persisted date is never touched.
   */
  private scheduleReferenceDateRefresh() {
    if (this.referenceDateTimer !== null) {
      clearTimeout(this.referenceDateTimer);
    }

    const now = DateTime.now();
    const delay = Math.max(
      1_000,
      Math.ceil(now.plus({ days: 1 }).startOf('day').diff(now, 'milliseconds').milliseconds),
    );

    // Outside the zone on purpose: the timer reschedules itself for the rest of
    // the component's life, and a repeating in-zone timer would keep the zone
    // unstable, which stalls anything awaiting stability (tests, SSR, hydration).
    this.ngZone.runOutsideAngular(() => {
      this.referenceDateTimer = setTimeout(() => {
        this.referenceDateTimer = null;
        this.ngZone.run(() => {
          this.refreshInferredDueDate();
          this.cdr.detectChanges();
        });
        this.scheduleReferenceDateRefresh();
      }, delay);
    });
  }

  private refreshInferredDueDate() {
    if (!this.open || this.task || this.dateDraftSource() !== 'inferred') {
      return;
    }

    const result = parseTaskDueDate(this.draftTitle(), startOfToday());
    if (result.status !== 'date' || !result.dueDate) {
      this.clearDraftDueDate();
      return;
    }

    const nextDueTime = result.dueTime ?? '';
    if (result.dueDate === this.draftDueDate() && nextDueTime === this.draftDueTime()) {
      return;
    }

    this.draftDueDate.set(toDateInputValue(result.dueDate));
    this.draftDueTime.set(nextDueTime);
    this.dateDraftMatchedText.set(result.matchedText);
    this.dateDraftMatchStart.set(result.matchStart);
    this.dateDraftMatchEnd.set(result.matchEnd);
  }

  protected selectedContextLabel() {
    const projectName = this.projects.find((project) => project.id === this.draftProjectId())?.name;
    return projectName ?? 'No project';
  }

  protected sectionsForSelectedProject(): ProjectSection[] {
    const projectId = this.draftProjectId();
    return projectId ? this.sections.filter((section) => section.projectId === projectId) : [];
  }

  /** Changing the project clears a section that no longer belongs to it. */
  protected onProjectChange(projectId: string | null) {
    this.draftProjectId.set(projectId);
    if (
      this.draftSectionId() &&
      !this.sectionsForSelectedProject().some((s) => s.id === this.draftSectionId())
    ) {
      this.draftSectionId.set(null);
    }
  }

  /**
   * Filed tasks are presented through their project and date, not through the
   * stored inbox fallback. The coarse status select remains available only for
   * tasks that still belong to Inbox.
   */
  protected statusPresentation() {
    if (this.draftProjectId() === null) {
      switch (this.draftStatus()) {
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

    if (this.draftStatus() === 'done') return 'Complete';
    if (this.draftStatus() === 'archived') return 'Completed';

    const dueDate = this.draftSimpleMode() ? '' : this.draftDueDate();
    if (!dueDate) return 'Unscheduled';

    switch (getTaskViewDestination(dueDate, this.draftStatus())) {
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

  protected titleDescribedBy(): string | null {
    const ids: string[] = [];
    if (this.titleError()) ids.push('task-title-error');
    if (!this.task && this.dateDraftSource() !== 'none') ids.push('task-date-preview');
    if (!this.task && this.dueDateNotice()) ids.push('task-date-note');
    return ids.length > 0 ? ids.join(' ') : null;
  }

  protected toggleDay(day: number) {
    this.draftRecurrenceDaysOfWeek.update((days) =>
      days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort(),
    );
  }

  protected toggleAdvanced() {
    this.showAdvanced.update((v) => !v);
  }

  protected onTitleInput(value: string) {
    this.draftTitle.set(value);

    if (this.task || this.dateDraftSource() === 'manual') {
      return;
    }

    if (this.dateDraftSource() === 'inferred') {
      const result = parseTaskDueDate(value, startOfToday());
      const match = this.findInferredDatePhrase(value);
      const samePhrase =
        result.matchedText?.toLowerCase() === this.dateDraftMatchedText()?.toLowerCase();
      // The phrase must survive unchanged: a title that now resolves a
      // different phrase (for example a date that gained a time) must not keep
      // a stale inferred draft.
      const stillValid =
        samePhrase && (result.status === 'date' || result.status === 'unsupported');
      if (!match || !stillValid) {
        this.clearDraftDueDate();
        return;
      }

      this.dateDraftMatchStart.set(match.start);
      this.dateDraftMatchEnd.set(match.end);
      return;
    }

    if (this.dateDraftSuppressed() && this.dateDraftSource() !== 'none') {
      this.draftDueDate.set('');
      this.dateDraftSource.set('cleared');
      this.dateDraftMatchStart.set(null);
      this.dateDraftMatchEnd.set(null);
    }
  }

  private findInferredDatePhrase(value: string): { start: number; end: number } | null {
    const phrase = this.dateDraftMatchedText();
    if (!phrase) return null;

    const normalizedValue = value.toLowerCase();
    const normalizedPhrase = phrase.toLowerCase();
    const matches: Array<{ start: number; end: number }> = [];
    let searchStart = 0;

    while (searchStart < value.length) {
      const start = normalizedValue.indexOf(normalizedPhrase, searchStart);
      if (start < 0) break;
      const end = start + phrase.length;
      if (this.isStandaloneDatePhrase(value, start, end)) {
        matches.push({ start, end });
      }
      searchStart = end;
    }

    return matches.length === 1 ? matches[0] : null;
  }

  private isStandaloneDatePhrase(value: string, start: number, end: number): boolean {
    const before = value.slice(0, start);
    const after = value.slice(end);
    const previousCharacter = before.slice(-1);
    const nextCharacter = after[0] ?? '';

    if (/[A-Za-z0-9]/.test(previousCharacter) || /[A-Za-z0-9]/.test(nextCharacter)) {
      return false;
    }
    if (previousCharacter && '#@/\\-–—?&=:;'.includes(previousCharacter)) {
      return false;
    }
    if (/['’@]/.test(nextCharacter) || /[A-Za-z0-9]['’]\s*$/.test(before)) {
      return false;
    }
    if (/(?:https?:\/\/|www\.)\S*$/i.test(before.slice(-100))) {
      return false;
    }

    const previousWord = before.trimEnd().split(/\s+/).pop()?.toLowerCase();
    if (previousWord && ['on', 'next', 'in', 'last', 'this'].includes(previousWord)) {
      return false;
    }

    const nextWord = after.trimStart().split(/\s+/)[0]?.toLowerCase();
    return (
      !nextWord || !['at', 'morning', 'afternoon', 'evening', 'tonight', 'utc'].includes(nextWord)
    );
  }

  protected openDueDatePicker() {
    if (!this.task && this.draftSimpleMode()) {
      this.draftSimpleMode.set(false);
    }

    const detailsToggle = this.host.nativeElement.querySelector('.details-toggle');
    if (detailsToggle instanceof HTMLButtonElement) {
      detailsToggle.focus();
    }
    this.showAdvanced.set(true);
    this.cdr.detectChanges();
    const datePickerTrigger = this.host.nativeElement.querySelector(
      '.schedule-picker .date-picker-trigger',
    );
    if (datePickerTrigger instanceof HTMLElement) {
      datePickerTrigger.scrollIntoView({ block: 'center' });
    }
    this.scheduleDatePicker()?.open();
  }

  protected onDraftDueDateChange(value: string) {
    if (this.task) {
      this.draftDueDate.set(value);
      return;
    }

    if (!value) {
      this.clearDraftDueDate();
      return;
    }

    this.draftDueDate.set(value);
    this.draftSimpleMode.set(false);
    this.takeManualOwnershipOfSchedule();
  }

  protected onDraftDueTimeChange(value: string) {
    this.draftDueTime.set(value);
    // Only an inferred draft changes hands here. A date already picked by hand
    // needs no promotion, and a draft with no date has nothing to take over —
    // the time control is disabled in that case anyway.
    if (this.dateDraftSource() === 'inferred') {
      this.takeManualOwnershipOfSchedule();
    }
  }

  /**
   * A hand-edited schedule is no longer inferred: the preview must describe what
   * will be saved instead of claiming the title's phrase resolves to it, and the
   * midnight refresh must not restore the parsed time over the user's choice.
   */
  private takeManualOwnershipOfSchedule() {
    this.dateDraftSource.set('manual');
    this.dateDraftMatchedText.set(null);
    this.dateDraftMatchStart.set(null);
    this.dateDraftMatchEnd.set(null);
    this.dateDraftSuppressed.set(false);
  }

  protected clearDraftDueDate() {
    this.draftDueDate.set('');
    this.draftDueTime.set('');

    if (!this.task) {
      this.dateDraftSource.set('cleared');
      this.dateDraftMatchedText.set(null);
      this.dateDraftMatchStart.set(null);
      this.dateDraftMatchEnd.set(null);
      this.dateDraftSuppressed.set(true);
    }
  }

  protected hasMeaningfulMetadata() {
    return (
      this.draftDueDate().trim() !== '' ||
      this.draftRecurrenceFrequency() !== null ||
      this.draftLabels().length > 0 ||
      this.draftStatus() !== 'inbox' ||
      this.draftPriority() !== 'medium' ||
      this.draftCompleted() ||
      // A project assignment only counts as meaningful when editing: new
      // tasks do not default into a project, so a contextual assignment should
      // not force the advanced section open.
      (this.task !== null && this.draftProjectId() !== null) ||
      (this.task !== null && this.draftSectionId() !== null)
    );
  }

  protected advancedSummary() {
    const parts: string[] = [];
    const projectName = this.projects.find((project) => project.id === this.draftProjectId())?.name;
    if (projectName) {
      parts.push(projectName);
    }
    const sectionName = this.sections.find((section) => section.id === this.draftSectionId())?.name;
    if (sectionName) {
      parts.push(sectionName);
    }
    if (this.draftPriority() !== 'medium') {
      parts.push(`${this.draftPriority()} priority`);
    }
    if (this.draftDueDate().trim() !== '') {
      parts.push(this.draftDueDate().trim());
    }
    return parts.join(' · ');
  }

  protected recurrenceFrequencyLabel() {
    const freq = this.draftRecurrenceFrequency();
    if (!freq) return 'None';
    if (freq === 'weekdays') return 'Weekdays';
    const label = freq.charAt(0).toUpperCase() + freq.slice(1);
    const interval = this.draftRecurrenceInterval();
    return interval > 1 ? `Every ${interval} ${freq}` : label;
  }

  protected subtaskCount = computed(() => this.subtasks().length + this.draftSubtasks().length);

  protected isRecurrenceDisabled() {
    return !!this.task?.parentId;
  }

  protected doneSubtaskCount = computed(() => {
    return (
      this.subtasks().filter((s) => s.completed).length +
      this.draftSubtasks().filter((s) => s.completed).length
    );
  });

  protected allSubtasksDone = computed(() => {
    const total = this.subtaskCount();
    return total > 0 && this.doneSubtaskCount() === total;
  });

  protected async loadSubtasks(taskId: string) {
    this.subtaskLoading.set(true);
    try {
      const tasks = await this.taskService.fetchSubtasks(taskId);
      this.subtasks.set(tasks);
    } finally {
      this.subtaskLoading.set(false);
    }
  }

  protected async toggleSubtask(subtask: Task) {
    if (!this.task) return;
    await this.taskService.updateTask(subtask.id, { completed: !subtask.completed });
    this.loadSubtasks(this.task.id);
  }

  protected toggleDraftSubtask(index: number) {
    this.draftSubtasks.update((subs) => {
      const next = [...subs];
      if (next[index]) {
        next[index] = { ...next[index], completed: !next[index].completed };
      }
      return next;
    });
  }

  protected toggleSubtaskEntry() {
    const opening = !this.subtaskEntryMode();
    this.subtaskEntryMode.update((m) => !m);
    if (!this.subtaskEntryMode()) {
      this.newSubtaskTitle.set('');
      // Return focus to Add subtask after cancellation.
      this.cdr.detectChanges();
      this.addSubtaskButton()?.nativeElement.focus();
      return;
    }
    // Focus the newly shown subtask input for immediate typing.
    if (opening) {
      this.cdr.detectChanges();
      this.subtaskInput()?.nativeElement.focus();
    }
  }

  protected quickAddSubtask() {
    const title = this.newSubtaskTitle().trim();
    if (!title) {
      this.subtaskEntryMode.set(false);
      this.cdr.detectChanges();
      this.addSubtaskButton()?.nativeElement.focus();
      return;
    }

    this.draftSubtasks.update((subs) => [...subs, { title, completed: false }]);
    this.newSubtaskTitle.set('');
    this.cdr.detectChanges();
    this.subtaskInput()?.nativeElement.focus();
  }

  protected removeDraftSubtask(index: number) {
    this.draftSubtasks.update((subs) => subs.filter((_, i) => i !== index));
  }

  protected onSimpleModeChange(value: boolean) {
    this.draftSimpleMode.set(value);

    if (value) {
      this.draftDueDate.set('');
      this.draftDueTime.set('');
      if (!this.task) {
        if (this.dateDraftSource() !== 'none') {
          this.dateDraftSource.set('cleared');
          this.dateDraftMatchedText.set(null);
          this.dateDraftMatchStart.set(null);
          this.dateDraftMatchEnd.set(null);
        }
        this.dateDraftSuppressed.set(true);
      }
    }
  }

  protected validateTitle(): boolean {
    const title = this.draftTitle().trim();

    if (!title) {
      this.titleError.set('Title is required');
      return false;
    }

    if (title.length > 200) {
      this.titleError.set('Title must be less than 200 characters');
      return false;
    }

    this.titleError.set(null);
    return true;
  }

  protected validateDueDate(): boolean {
    if (this.draftSimpleMode()) {
      this.dueDateError.set(null);
      return true;
    }

    const dueDate = this.draftDueDate().trim();

    if (!dueDate) {
      this.dueDateError.set(null);
      return true;
    }

    const dateObj = parseCalendarDate(dueDate);
    if (!dateObj) {
      this.dueDateError.set('Please enter a valid date');
      return false;
    }

    this.dueDateError.set(null);
    return true;
  }

  protected validateDescription(): boolean {
    // Description is optional by default; extend this if requirements change
    this.descriptionError.set(null);
    return true;
  }

  protected validateForm(): boolean {
    const titleValid = this.validateTitle();
    const dueDateValid = this.validateDueDate();
    const descriptionValid = this.validateDescription();

    return titleValid && dueDateValid && descriptionValid;
  }

  protected submit() {
    if (!this.validateForm()) {
      this.focusFirstInvalid();
      return;
    }

    const freq = this.draftRecurrenceFrequency();
    const daysOfWeek =
      freq === 'weekdays'
        ? [1, 2, 3, 4, 5]
        : freq === 'weekly' && this.draftRecurrenceDaysOfWeek().length > 0
          ? this.draftRecurrenceDaysOfWeek()
          : undefined;

    const recurrenceRule =
      freq && !this.isRecurrenceDisabled()
        ? {
            frequency: freq,
            interval: this.draftRecurrenceInterval(),
            endDate: this.draftRecurrenceEndDate() || undefined,
            daysOfWeek,
          }
        : null;

    const dueDate = this.draftSimpleMode()
      ? undefined
      : normalizeDateInputValue(this.draftDueDate());
    const dueTime = this.draftSimpleMode() ? undefined : this.draftDueTime().trim() || undefined;
    const payload: CreateTaskDto = {
      title: this.draftTitle(),
      description: this.draftDescription().trim() || undefined,
      status: this.draftStatus(),
      priority: this.draftPriority(),
      ...(dueDate ? { dueDate } : {}),
      ...(dueTime ? { dueTime } : {}),
      simpleMode: this.draftSimpleMode(),
      projectId: this.draftProjectId(),
      sectionId: this.draftSectionId(),
      labels: this.draftLabels(),
      recurrenceRule: recurrenceRule ?? undefined,
      subtasks: this.draftSubtasks().length > 0 ? this.draftSubtasks() : undefined,
    };

    if (this.task) {
      this.save.emit({
        mode: 'update',
        taskId: this.task.id,
        payload: {
          ...payload,
          projectId: this.draftProjectId(),
          completed: this.draftCompleted(),
          labels: this.draftLabels(),
          recurrenceRule: this.isRecurrenceDisabled() ? undefined : recurrenceRule,
          // The update draft is the task's full state, so a cleared date is sent
          // as an explicit null. Omitting the key would leave the stored date in
          // place, which is how a cleared date used to silently survive a save.
          dueDate: this.draftSimpleMode() ? null : (dueDate ?? null),
          dueTime: this.draftSimpleMode() ? null : this.draftDueTime().trim() || null,
        },
      });
      return;
    }

    this.save.emit({
      mode: 'create',
      payload,
    });
  }

  protected labelSelected(label: Label) {
    return this.draftLabels().includes(label.id);
  }

  protected toggleLabel(label: Label) {
    const current = this.draftLabels();
    this.draftLabels.set(
      current.includes(label.id) ? current.filter((id) => id !== label.id) : [...current, label.id],
    );
    this.labelPickerError.set(null);
  }

  protected removeLabel(label: Label) {
    this.draftLabels.set(this.draftLabels().filter((id) => id !== label.id));
  }

  protected onLabelSearchChange(value: string) {
    this.labelSearch.set(value);
    this.activeLabelOption.set(0);
    this.labelPickerError.set(null);
  }

  /**
   * ARIA combobox keys: arrows move the active option, Enter applies it, and
   * Escape clears the query before the modal-level Escape can close.
   */
  protected onLabelSearchKeydown(event: KeyboardEvent) {
    const count = this.labelOptionCount();

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.activeLabelOption.set(count === 0 ? 0 : (this.activeLabelOption() + 1) % count);
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.activeLabelOption.set(
          count === 0 ? 0 : (this.activeLabelOption() - 1 + count) % count,
        );
        break;
      case 'Enter':
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
          break;
        }
        event.preventDefault();
        void this.selectActiveLabelOption();
        break;
      case 'Escape':
        if (this.labelSearch()) {
          event.preventDefault();
          event.stopPropagation();
          this.labelSearch.set('');
          this.activeLabelOption.set(0);
        }
        break;
    }
  }

  private async selectActiveLabelOption() {
    const labels = this.filteredLabels();
    const index = this.activeLabelOption();
    if (index < labels.length) {
      this.toggleLabel(labels[index]);
      this.labelSearch.set('');
      this.activeLabelOption.set(0);
      return;
    }
    if (this.canCreateLabel()) {
      await this.createLabelFromSearch();
    }
  }

  protected async createLabelFromSearch() {
    const name = this.labelSearch().trim();
    if (!name) {
      return;
    }

    this.labelPickerError.set(null);
    try {
      const created = await this.labelService.createLabel({
        name,
        icon: suggestLabelIcon(name),
      });
      this.applyLabelId(created.id);
      this.labelSearch.set('');
      this.activeLabelOption.set(0);
    } catch (error) {
      const existing = existingLabelFromConflict(error);
      if (existing) {
        // Duplicate names are rejected server-side; select what exists
        // instead of leaving the user at a dead end.
        if (!this.labels().some((label) => label.id === existing.id)) {
          this.labelService.refresh();
        }
        this.applyLabelId(existing.id);
        this.labelSearch.set('');
        this.activeLabelOption.set(0);
        return;
      }
      this.labelPickerError.set('Could not create the label. Try again.');
    }
  }

  private applyLabelId(labelId: string) {
    if (!this.draftLabels().includes(labelId)) {
      this.draftLabels.set([...this.draftLabels(), labelId]);
    }
  }

  protected onModalOpened() {
    this.titleInput()?.nativeElement.focus();
  }

  /**
   * Intercepts `Mod + Enter` (`⌘ Cmd + Enter` on macOS, `⌃ Ctrl + Enter` on
   * Windows/Linux) in the capture phase so child inputs with plain `Enter`
   * bindings (subtasks, label combobox, time picker) do not also fire.
   */
  private onCaptureKeydown(event: KeyboardEvent) {
    if (
      this.preferences.keyboardShortcutsEnabled?.() === false ||
      event.defaultPrevented ||
      event.isComposing ||
      event.repeat
    ) {
      return;
    }

    if (event.key === 'Enter' && isModKeyEvent(event, this.keyboardShortcuts.isMac)) {
      event.preventDefault();
      event.stopPropagation();
      this.submit();
    }
  }

  /** `L` jumps to the label picker when focus is outside text inputs. */
  protected onModalKeydown(event: KeyboardEvent) {
    if (
      this.preferences.keyboardShortcutsEnabled?.() === false ||
      event.isComposing ||
      event.repeat
    ) {
      return;
    }

    if (event.key.toLowerCase() !== 'l' || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }

    const target = event.target;
    if (
      target instanceof HTMLElement &&
      target.closest('input, textarea, select, [contenteditable="true"]')
    ) {
      return;
    }

    event.preventDefault();
    this.showAdvanced.set(true);
    this.cdr.detectChanges();
    queueMicrotask(() => this.labelSearchInput()?.nativeElement.focus());
  }

  private focusFirstInvalid() {
    // The due-date control lives in the collapsible advanced section;
    // expand it before focusing so the target is visible and tabbable.
    if (this.dueDateError() && !this.titleError()) {
      this.showAdvanced.set(true);
    }
    this.cdr.detectChanges();

    const titleEl = this.titleInput()?.nativeElement;
    if (this.titleError() && titleEl) {
      titleEl.focus();
      titleEl.scrollIntoView({ block: 'nearest' });
      return;
    }

    if (this.dueDateError()) {
      // The schedule trigger lives inside app-date-picker; scope the query
      // to the Schedule control (the popover directive owns the trigger id).
      const trigger = this.host.nativeElement.querySelector(
        '.schedule-picker .date-picker-trigger',
      );
      if (trigger instanceof HTMLElement) {
        trigger.focus();
        trigger.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  private hydrateDraft() {
    const rawTitle = this.task?.title ?? this.initialTitle;
    const { title, priority, labelNames, projectName } = parseTaskCommand(rawTitle, {
      knownLabelNames: this.labelService.labels().map((l) => l.name),
      knownProjectNames: this.projects.map((p) => p.name),
    });

    // If editing, use raw title. If creating from initialTitle, use cleaned title.
    this.draftTitle.set(this.task ? rawTitle : title);
    this.draftDescription.set(this.task?.description ?? '');
    this.draftStatus.set(this.task?.status ?? 'inbox');

    let parsedProjectId: string | null = null;
    if (!this.task && this.initialTitle) {
      this.draftPriority.set(priority ?? 'medium');

      const parsedLabelIds = this.labelService
        .labels()
        .filter((l) => labelNames.some((name) => name.toLowerCase() === l.name.toLowerCase()))
        .map((l) => l.id);

      // Pane-seeded labels (initialLabelIds) apply on top of parsed ones only
      // when creating a fresh task.
      this.draftLabels.set([...new Set([...parsedLabelIds, ...this.initialLabelIds])]);

      // An inline `@project` token in the initial title files the task before
      // the modal ever opens; seed the picker from it the same way.
      if (projectName) {
        const parsedProject = this.projects.find(
          (p) => p.name.toLowerCase() === projectName.toLowerCase(),
        );
        if (parsedProject) {
          parsedProjectId = parsedProject.id;
        }
      }
    } else {
      this.draftPriority.set(this.task?.priority ?? 'medium');
      this.draftLabels.set(this.task?.labels ?? [...this.initialLabelIds]);
    }

    const initialDraft = this.task ? null : this.initialDueDateDraft;
    const initialDueDate = this.task
      ? this.task.dueDate
      : initialDraft?.source === 'cleared'
        ? undefined
        : initialDraft?.value;
    const initialDueTime = this.task
      ? this.task.dueTime
      : initialDraft?.source === 'cleared'
        ? undefined
        : (initialDraft?.dueTime ?? undefined);
    const initialDateSource =
      initialDraft?.source === 'cleared' || initialDraft?.value
        ? (initialDraft.source ?? 'none')
        : 'none';
    this.draftDueDate.set(toDateInputValue(initialDueDate));
    this.draftDueTime.set(initialDueTime ?? '');
    this.draftSimpleMode.set(this.task?.simpleMode ?? !initialDueDate);
    this.dateDraftSource.set(initialDateSource);
    this.dateDraftMatchedText.set(
      initialDateSource === 'inferred' ? (initialDraft?.matchedText ?? null) : null,
    );
    this.dateDraftMatchStart.set(
      initialDateSource === 'inferred' ? (initialDraft?.matchStart ?? null) : null,
    );
    this.dateDraftMatchEnd.set(
      initialDateSource === 'inferred' ? (initialDraft?.matchEnd ?? null) : null,
    );
    this.dateDraftSuppressed.set(initialDateSource === 'cleared');
    const resolvedProjectId = this.task
      ? (this.task.projectId ?? null)
      : (parsedProjectId ?? this.initialProjectId ?? null);
    this.draftProjectId.set(resolvedProjectId);
    const requestedSectionId = this.initialSectionId;
    this.draftSectionId.set(
      this.task
        ? (this.task.sectionId ?? null)
        : requestedSectionId &&
            this.sections.some(
              (section) =>
                section.id === requestedSectionId && section.projectId === resolvedProjectId,
            )
          ? requestedSectionId
          : null,
    );
    this.draftCompleted.set(this.task?.completed ?? false);
    this.draftRecurrenceFrequency.set(this.task?.recurrenceRule?.frequency ?? null);
    this.draftRecurrenceInterval.set(this.task?.recurrenceRule?.interval ?? 1);
    this.draftRecurrenceEndDate.set(this.task?.recurrenceRule?.endDate ?? '');
    this.draftRecurrenceDaysOfWeek.set(this.task?.recurrenceRule?.daysOfWeek ?? []);
    this.labelSearch.set('');
    this.activeLabelOption.set(0);
    this.labelPickerError.set(null);
    this.subtaskEntryMode.set(false);
    this.draftSubtasks.set([]);
    // Clear validation errors when modal opens
    this.clearValidationErrors();
    // Collapse advanced metadata for quick capture; auto-expand when the
    // edited task already carries meaningful metadata.
    this.showAdvanced.set(this.hasMeaningfulMetadata());

    // Load subtasks when editing an existing task
    if (this.task) {
      this.loadSubtasks(this.task.id);
    } else {
      this.subtasks.set([]);
    }
  }

  private clearValidationErrors() {
    this.titleError.set(null);
    this.dueDateError.set(null);
    this.descriptionError.set(null);
  }
}

function toDateInputValue(value?: string | null) {
  const date = parseCalendarDate(value);
  if (!date) {
    return '';
  }

  return date.toFormat('yyyy-MM-dd');
}

function normalizeDateInputValue(value: string) {
  const date = parseCalendarDate(value);
  return date ? date.toFormat('yyyy-MM-dd') : undefined;
}
