import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {
  CSV_IMPORT_TARGET_FIELDS,
  YOTARA_IMPORT_MAX_FILE_BYTES,
  YOTARA_IMPORT_MAX_PAYLOAD_BYTES,
  YOTARA_IMPORT_MAX_WARNINGS,
  YotaraCsvImportError,
  autoMapCsvColumns,
  buildPresetCsvMapping,
  compileExternalCsvImport,
  decodeCsvBytes,
  detectCsvDelimiter,
  detectCsvImportPreset,
  disambiguateCsvHeaders,
  formatImportWarnings,
  getCsvImportPreset,
  hasExcelSepDirective,
  isNativeYotaraCsvHeaders,
  parseCsvTable,
  parseYotaraCsvImport,
  type CsvDateOrder,
  type CsvDelimiter,
  type CsvImportMappingConfig,
  type CsvImportPreset,
  type CsvImportTargetField,
  type CsvImportValueMap,
  type CsvValueField,
  type ParsedYotaraCsvImport,
  type YotaraImportPayload,
  type YotaraImportResult,
} from '@yotara/shared';
import { TaskService } from '../../../../core/services/task.service';
import { getUserTimezone } from '../../../../shared/utils/timezone';
import { ModalComponent } from '../../../../shared/ui/modal/modal.component';
import {
  ImportColumnMapperComponent,
  VALUE_IGNORE_TOKEN,
} from '../import-column-mapper/import-column-mapper.component';

type ImportStep = 'select' | 'map' | 'preview' | 'done';

const ALLOWED_MIME_TYPES = new Set(['text/csv', 'text/plain']);
const SAMPLE_TASK_LIMIT = 5;

/**
 * Import modal (`Select CSV -> Map Columns & Values -> Preview & Warnings
 * -> Done`). Native Yotara exports skip the mapping step; CSVs from other
 * apps (Todoist, TickTick, or anything else) are compiled to the same
 * normalized shape entirely in the browser before submitting JSON.
 */
@Component({
  selector: 'app-import-data-modal',
  standalone: true,
  imports: [CommonModule, ModalComponent, ImportColumnMapperComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-modal
      [open]="open"
      [title]="modalTitle()"
      size="lg"
      layout="full-height"
      [closeOnBackdrop]="!isSubmitting()"
      [closeOnEsc]="!isSubmitting()"
      (close)="handleClose()"
    >
      <p modal-subtitle class="modal-subtitle" aria-live="polite">
        @switch (step()) {
          @case ('select') {
            Choose a CSV file to review before importing. Yotara exports import directly; mapping
            for other apps and custom CSVs is experimental.
          }
          @case ('map') {
            Map each column to a Yotara field, and translate any values we don't recognize.
          }
          @case ('preview') {
            Review the parsed items and warnings before adding them to your account.
          }
          @case ('done') {
            Your CSV import finished.
          }
        }
      </p>

      @switch (step()) {
        @case ('select') {
          <div class="step-content">
            <label
              class="dropzone"
              [class.dropzone-active]="isDragActive()"
              (dragover)="onDragOver($event)"
              (dragleave)="onDragLeave()"
              (drop)="onDrop($event)"
            >
              <input
                type="file"
                class="file-input"
                accept=".csv,text/csv,text/plain"
                (change)="onFileSelected($event)"
              />
              <span class="dropzone-title">Drop your CSV file here</span>
              <span class="dropzone-hint">
                Or click to browse (.csv, max {{ maxFileSizeMb }} MB, up to 10,000 tasks)
              </span>
            </label>

            <p class="helper-copy">
              Files are parsed locally in your browser first; only normalized task, project,
              section, and label data is sent when you confirm the import.
            </p>

            <p class="helper-copy">
              Need the details? Read the
              <a class="helper-link" href="/help/import-and-export" (click)="openGuide($event)"
                >import and export guide</a
              >.
            </p>

            @if (fileError(); as error) {
              <div class="banner banner-error" role="alert">{{ error }}</div>
            }
          </div>
        }

        @case ('map') {
          <app-import-column-mapper
            [detectedPreset]="detectedPreset()"
            [appliedPresetId]="appliedPresetId()"
            [presetChoice]="presetChoice()"
            [delimiterChoice]="delimiterChoice()"
            [dateOrderChoice]="dateOrderChoice()"
            [labelSeparatorChoice]="labelSeparatorChoice()"
            [defaultProjectName]="defaultProjectName()"
            [headers]="tableHeaders()"
            [rows]="tableRows()"
            [columnMap]="columnMap()"
            [presetValueMap]="presetValueMap()"
            [userValueMap]="userValueMap()"
            [hasTitleMapping]="hasTitleMapping()"
            [fileError]="fileError()"
            (presetChoiceChange)="onPresetChoice($event)"
            (delimiterChoiceChange)="onDelimiterChange($event)"
            (dateOrderChoiceChange)="dateOrderChoice.set($event)"
            (labelSeparatorChoiceChange)="labelSeparatorChoice.set($event)"
            (defaultProjectNameChange)="defaultProjectName.set($event)"
            (columnTargetChange)="onColumnTargetChange($event.header, $event.target)"
            (valueChoiceChange)="onValueChoice($event.field, $event.rawValue, $event.token)"
          />
        }

        @case ('preview') {
          @if (parsed(); as data) {
            <div class="step-content">
              <div class="file-bar">
                <div class="file-meta">
                  <strong>{{ selectedFileName() }}</strong>
                  <span>Ready to import</span>
                </div>
                @if (isExternalImport()) {
                  <button
                    type="button"
                    class="secondary-button"
                    [disabled]="isSubmitting()"
                    (click)="backToMap()"
                  >
                    Back to mapping
                  </button>
                }
                <button
                  type="button"
                  class="secondary-button"
                  [disabled]="isSubmitting()"
                  (click)="resetToSelect()"
                >
                  Choose another file
                </button>
              </div>

              <div class="stats-grid" aria-label="Import summary">
                <div class="stat-card">
                  <span class="stat-value">{{ topLevelTaskCount() }}</span>
                  <span class="stat-label">Tasks</span>
                </div>
                <div class="stat-card">
                  <span class="stat-value">{{ data.subtaskCount }}</span>
                  <span class="stat-label">Subtasks</span>
                </div>
                <div class="stat-card">
                  <span class="stat-value">{{ data.projects.length }}</span>
                  <span class="stat-label">Projects</span>
                </div>
                <div class="stat-card">
                  <span class="stat-value">{{ data.sections.length }}</span>
                  <span class="stat-label">Sections</span>
                </div>
                <div class="stat-card">
                  <span class="stat-value">{{ data.labels.length }}</span>
                  <span class="stat-label">Labels</span>
                </div>
              </div>

              @if (previewWarnings().length > 0) {
                <div class="banner banner-warning" role="status">
                  <strong>Normalization warnings ({{ data.warnings.length }})</strong>
                  <ul class="warning-list">
                    @for (warning of previewWarnings(); track $index) {
                      <li>{{ warning }}</li>
                    }
                  </ul>
                </div>
              }

              @if (sampleTasks().length > 0) {
                <div class="preview-block">
                  <h3 class="block-heading">Sample normalized tasks</h3>
                  <ul class="sample-list">
                    @for (task of sampleTasks(); track task.sourceId) {
                      <li class="sample-item">
                        <div class="sample-main">
                          <span class="sample-title">{{ task.title }}</span>
                          @if (task.parentSourceId) {
                            <span class="sample-pill">Subtask</span>
                          }
                        </div>
                        <span class="sample-meta">
                          {{ task.status }} · {{ task.priority }}
                          @if (task.projectName) {
                            · {{ task.projectName }}
                          }
                          @if (task.sectionName) {
                            / {{ task.sectionName }}
                          }
                        </span>
                      </li>
                    }
                  </ul>
                </div>
              }

              @if (submitError(); as error) {
                <div class="banner banner-error" role="alert">{{ error }}</div>
              }
            </div>
          }
        }

        @case ('done') {
          @if (result(); as res) {
            <div class="step-content">
              <div class="banner banner-success" role="status">
                <strong>Import complete</strong>
                <span>
                  Created {{ res.created.tasks }} task{{ res.created.tasks === 1 ? '' : 's' }}
                  @if (subtaskCount() > 0) {
                    (including {{ subtaskCount() }} subtask{{ subtaskCount() === 1 ? '' : 's' }})
                  }
                  .
                </span>
              </div>

              <div class="stats-grid" aria-label="Imported counts">
                <div class="stat-card">
                  <span class="stat-value">{{ res.created.tasks }}</span>
                  <span class="stat-label">Tasks created</span>
                </div>
                <div class="stat-card">
                  <span class="stat-value"
                    >{{ res.created.projects }} / {{ res.matched.projects }}</span
                  >
                  <span class="stat-label">Projects new / merged</span>
                </div>
                <div class="stat-card">
                  <span class="stat-value"
                    >{{ res.created.sections }} / {{ res.matched.sections }}</span
                  >
                  <span class="stat-label">Sections new / merged</span>
                </div>
                <div class="stat-card">
                  <span class="stat-value"
                    >{{ res.created.labels }} / {{ res.matched.labels }}</span
                  >
                  <span class="stat-label">Labels new / merged</span>
                </div>
              </div>

              <p class="helper-copy">
                Existing projects, sections, and labels were matched and merged by name. All tasks
                were created as new items, so re-importing the same file will create duplicate
                tasks.
              </p>

              @if (doneWarnings().length > 0) {
                <div class="banner banner-warning" role="status">
                  <strong>Import warnings ({{ allDoneWarningsCount() }})</strong>
                  <ul class="warning-list">
                    @for (warning of doneWarnings(); track $index) {
                      <li>{{ warning }}</li>
                    }
                  </ul>
                </div>
              }
            </div>
          }
        }
      }

      <div modal-footer class="footer-actions">
        @switch (step()) {
          @case ('select') {
            <button type="button" class="secondary-button" (click)="handleClose()">Cancel</button>
          }
          @case ('map') {
            <button type="button" class="secondary-button" (click)="resetToSelect()">Back</button>
            <button
              type="button"
              class="primary-button"
              [disabled]="!hasTitleMapping()"
              (click)="continueToPreview()"
            >
              Preview import
            </button>
          }
          @case ('preview') {
            <button
              type="button"
              class="secondary-button"
              [disabled]="isSubmitting()"
              (click)="handleClose()"
            >
              Cancel
            </button>
            <button
              type="button"
              class="primary-button"
              [disabled]="isSubmitting()"
              (click)="confirmImport()"
            >
              @if (isSubmitting()) {
                Importing…
              } @else {
                Import {{ parsed()?.tasks?.length ?? 0 }} tasks
              }
            </button>
          }
          @case ('done') {
            <button type="button" class="primary-button" (click)="handleClose()">Done</button>
          }
        }
      </div>
    </app-modal>
  `,
  styles: [
    `
      .modal-subtitle {
        margin: 0.35rem 0 0;
        color: var(--on-surface-muted);
        font-size: 0.88rem;
        line-height: 1.4;
      }

      .step-content {
        display: grid;
        gap: 1rem;
      }

      .dropzone {
        position: relative;
        display: grid;
        place-items: center;
        gap: 0.35rem;
        padding: 2rem 1.25rem;
        border: 1.5px dashed var(--outline-variant);
        border-radius: 1rem;
        background: var(--surface-container-low);
        text-align: center;
        cursor: pointer;
        transition:
          border-color 0.15s ease,
          background-color 0.15s ease;
      }

      .dropzone:hover,
      .dropzone:focus-within,
      .dropzone-active {
        border-color: var(--primary-solid);
        background: var(--surface-container-high);
      }

      .dropzone:focus-within {
        outline: 2px solid var(--primary-solid);
        outline-offset: 2px;
      }

      .file-input {
        position: absolute;
        inset: 0;
        opacity: 0;
        cursor: pointer;
      }

      .dropzone-title {
        font-size: 0.96rem;
        font-weight: 700;
        color: var(--on-surface);
      }

      .dropzone-hint,
      .helper-copy {
        margin: 0;
        color: var(--on-surface-muted);
        font-size: 0.84rem;
        line-height: 1.45;
      }

      .helper-link {
        color: var(--primary-solid);
        font-weight: 600;
        text-decoration: underline;
        text-underline-offset: 2px;
      }

      .file-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
        padding: 0.75rem 0.9rem;
        border-radius: 0.85rem;
        background: var(--surface-container-low);
        border: 1px solid var(--outline-variant);
      }

      .file-meta {
        display: grid;
        gap: 0.15rem;
        min-width: 0;
      }

      .file-meta strong {
        font-size: 0.9rem;
        color: var(--on-surface);
        overflow-wrap: anywhere;
      }

      .file-meta span {
        font-size: 0.78rem;
        color: var(--on-surface-subtle);
      }

      .stats-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(7.25rem, 1fr));
        gap: 0.6rem;
      }

      .stat-card {
        display: grid;
        gap: 0.15rem;
        padding: 0.7rem 0.8rem;
        border-radius: 0.8rem;
        background: var(--surface-container-low);
        border: 1px solid var(--outline-variant);
      }

      .stat-value {
        font-size: 1.15rem;
        font-weight: 800;
        color: var(--on-surface);
      }

      .stat-label {
        font-size: 0.76rem;
        color: var(--on-surface-muted);
      }

      .preview-block {
        display: grid;
        gap: 0.5rem;
      }

      .block-heading {
        margin: 0;
        font-size: 0.85rem;
        font-weight: 700;
        color: var(--on-surface-muted);
      }

      .sample-list {
        margin: 0;
        padding: 0;
        list-style: none;
        display: grid;
        gap: 0.45rem;
      }

      .sample-item {
        display: grid;
        gap: 0.15rem;
        padding: 0.55rem 0.75rem;
        border-radius: 0.7rem;
        background: var(--surface-container-low);
        border: 1px solid var(--outline-variant);
      }

      .sample-main {
        display: flex;
        align-items: center;
        gap: 0.45rem;
        min-width: 0;
      }

      .sample-title {
        font-size: 0.88rem;
        font-weight: 600;
        color: var(--on-surface);
        overflow-wrap: anywhere;
      }

      .sample-pill {
        flex: 0 0 auto;
        padding: 0.1rem 0.4rem;
        border-radius: 999px;
        background: var(--surface-container-high);
        color: var(--on-surface-muted);
        font-size: 0.72rem;
        font-weight: 700;
      }

      .sample-meta {
        font-size: 0.76rem;
        color: var(--on-surface-subtle);
      }

      .banner {
        display: grid;
        gap: 0.35rem;
        padding: 0.75rem 0.9rem;
        border-radius: 0.8rem;
        font-size: 0.84rem;
        line-height: 1.4;
      }

      .banner-error {
        background: var(--danger-soft);
        color: var(--status-overdue);
      }

      .banner-warning {
        background: var(--warning-soft);
        color: var(--status-pending);
      }

      .banner-success {
        background: var(--success-soft);
        color: var(--success-strong);
      }

      .warning-list {
        margin: 0;
        padding-left: 1.1rem;
        display: grid;
        gap: 0.2rem;
        max-height: 9rem;
        overflow-y: auto;
      }

      .footer-actions {
        display: flex;
        justify-content: flex-end;
        gap: 0.6rem;
      }

      .primary-button,
      .secondary-button {
        min-height: 2.35rem;
        padding: 0 1rem;
        border-radius: 0.7rem;
        font: inherit;
        font-size: 0.88rem;
        font-weight: 700;
        cursor: pointer;
        transition: opacity 0.15s ease;
      }

      .primary-button {
        border: 0;
        background: var(--primary-gradient);
        color: hsl(var(--primary-foreground));
      }

      .secondary-button {
        border: 1px solid var(--outline-variant);
        background: var(--surface-card);
        color: var(--on-surface);
      }

      .primary-button:disabled,
      .secondary-button:disabled {
        opacity: 0.6;
        cursor: not-allowed;
      }
    `,
  ],
})
export class ImportDataModalComponent implements OnChanges {
  private readonly taskService = inject(TaskService);
  private readonly router = inject(Router);

  private readonly modal = viewChild(ModalComponent);

  @Input() open = false;
  @Output() readonly close = new EventEmitter<void>();
  @Output() readonly imported = new EventEmitter<YotaraImportResult>();

  readonly maxFileSizeMb = Math.round(YOTARA_IMPORT_MAX_FILE_BYTES / (1024 * 1024));

  readonly step = signal<ImportStep>('select');
  readonly isDragActive = signal(false);
  readonly selectedFileName = signal('');
  readonly parsed = signal<ParsedYotaraCsvImport | null>(null);
  readonly fileError = signal<string | null>(null);
  readonly submitError = signal<string | null>(null);
  readonly isSubmitting = signal(false);
  readonly result = signal<YotaraImportResult | null>(null);

  // ---- External-CSV mapping state (map step) ----
  readonly valueMapperFields: readonly CsvValueField[] = ['status', 'priority', 'completed'];

  readonly tableHeaders = signal<string[]>([]);
  readonly tableRows = signal<string[][]>([]);
  private readonly sourceText = signal('');
  readonly detectedPreset = signal<CsvImportPreset | null>(null);
  readonly appliedPresetId = signal<string | null>(null);
  readonly presetChoice = signal('auto');
  readonly columnMap = signal<Record<string, string>>({});
  readonly presetValueMap = signal<CsvImportValueMap>({});
  readonly userValueMap = signal<CsvImportValueMap>({});
  readonly delimiterChoice = signal<'auto' | CsvDelimiter>('auto');
  readonly dateOrderChoice = signal<'auto' | CsvDateOrder>('auto');
  readonly labelSeparatorChoice = signal<'auto' | ',' | ';' | '|'>('auto');
  readonly defaultProjectName = signal('');
  readonly isExternalImport = signal(false);

  readonly hasTitleMapping = computed(() => Object.values(this.columnMap()).includes('title'));

  private idempotencyKey: string | null = null;
  private lastCompiledSignature: string | null = null;
  private lastStepForFocus: ImportStep = 'select';

  constructor() {
    effect(() => {
      const current = this.step();
      if (!this.open) {
        this.lastStepForFocus = current;
        return;
      }
      if (current !== this.lastStepForFocus) {
        this.lastStepForFocus = current;
        queueMicrotask(() => this.modal()?.focusTitle());
      }
    });
  }

  readonly modalTitle = computed(() => {
    switch (this.step()) {
      case 'select':
        return 'Import CSV data';
      case 'map':
        return 'Map columns & values';
      case 'preview':
        return 'Preview CSV import';
      case 'done':
        return 'Import summary';
    }
  });

  readonly subtaskCount = computed(() => this.parsed()?.subtaskCount ?? 0);

  readonly topLevelTaskCount = computed(() => {
    const data = this.parsed();
    if (!data) {
      return 0;
    }
    return Math.max(0, data.tasks.length - data.subtaskCount);
  });

  readonly sampleTasks = computed(() => this.parsed()?.tasks.slice(0, SAMPLE_TASK_LIMIT) ?? []);

  readonly previewWarnings = computed(() => this.parsed()?.warnings ?? []);

  readonly allDoneWarningsCount = computed(() => {
    const client = splitOverflowWarning(this.parsed()?.warnings ?? []);
    const serverWarnings = this.result()?.warnings ?? [];
    return client.items.length + client.overflowCount + serverWarnings.length;
  });

  readonly doneWarnings = computed(() => {
    const client = splitOverflowWarning(this.parsed()?.warnings ?? []);
    const serverWarnings = this.result()?.warnings ?? [];
    if (client.overflowCount === 0) {
      return formatImportWarnings([...client.items, ...serverWarnings], YOTARA_IMPORT_MAX_WARNINGS);
    }
    const visibleServer = serverWarnings.slice(0, YOTARA_IMPORT_MAX_WARNINGS);
    const clientBudget = Math.max(0, YOTARA_IMPORT_MAX_WARNINGS - visibleServer.length);
    const visibleClient = client.items.slice(0, clientBudget);
    const totalHidden =
      client.overflowCount +
      (client.items.length - visibleClient.length) +
      (serverWarnings.length - visibleServer.length);
    return [
      ...visibleClient,
      ...visibleServer,
      `+ ${totalHidden} more ${totalHidden === 1 ? 'warning' : 'warnings'}`,
    ];
  });

  ngOnChanges(changes: SimpleChanges) {
    if (changes['open'] && this.open && !changes['open'].previousValue) {
      this.resetAll();
    }
  }

  protected openGuide(event: Event): void {
    event.preventDefault();
    if (this.isSubmitting()) {
      return;
    }
    this.handleClose();
    void this.router.navigate(['/help', 'import-and-export']);
  }

  protected handleClose() {
    if (this.isSubmitting()) {
      return;
    }
    this.resetAll();
    this.close.emit();
  }

  protected resetToSelect() {
    if (this.isSubmitting()) {
      return;
    }
    this.resetAll();
  }

  protected onDragOver(event: DragEvent) {
    event.preventDefault();
    this.isDragActive.set(true);
  }

  protected onDragLeave() {
    this.isDragActive.set(false);
  }

  protected onDrop(event: DragEvent) {
    event.preventDefault();
    this.isDragActive.set(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      void this.processFile(file);
    }
  }

  protected onFileSelected(event: Event) {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (input) {
      input.value = '';
    }
    if (file) {
      void this.processFile(file);
    }
  }

  /** Exposed for unit tests to exercise file validation/parsing without DOM DataTransfer quirks. */
  async processFile(file: File): Promise<void> {
    this.fileError.set(null);
    this.submitError.set(null);

    if (!this.isAcceptedCsvFile(file)) {
      this.fileError.set('Please select a CSV file (.csv, text/csv, or text/plain).');
      return;
    }

    if (file.size > YOTARA_IMPORT_MAX_FILE_BYTES) {
      this.fileError.set(
        `File exceeds the ${this.maxFileSizeMb} MB file size limit for CSV imports.`,
      );
      return;
    }

    let text: string;
    try {
      text = decodeCsvBytes(new Uint8Array(await file.arrayBuffer()));
    } catch {
      this.fileError.set('Could not read the selected CSV file.');
      return;
    }

    if (text.includes('\0')) {
      this.fileError.set('File contains invalid NUL bytes and cannot be imported.');
      return;
    }

    try {
      const detectedDelimiter = detectCsvDelimiter(text);
      const table = parseCsvTable(text, { delimiter: detectedDelimiter });
      if (table.length === 0) {
        throw new YotaraCsvImportError('CSV file is empty.');
      }
      const headers = table[0] ?? [];
      this.selectedFileName.set(file.name);

      const dataRows = table.slice(1);
      if (isNativeYotaraCsvHeaders(headers, dataRows)) {
        const parsed = parseYotaraCsvImport(text, { delimiter: detectedDelimiter });
        this.parsed.set(parsed);
        this.isExternalImport.set(false);
        this.lastCompiledSignature = null;
        this.idempotencyKey = crypto.randomUUID();
        this.result.set(null);
        this.step.set('preview');
        return;
      }

      if (dataRows.every((row) => row.every((cell) => !cell.trim()))) {
        throw new YotaraCsvImportError('CSV file contains headers only and has no rows to import.');
      }

      const uniqueHeaders = disambiguateCsvHeaders(headers);

      // External or custom CSV: park the raw text/table and let the user
      // map columns (and any unrecognized values) before compiling.
      this.sourceText.set(text);
      this.tableHeaders.set(uniqueHeaders);
      this.tableRows.set(dataRows);
      this.delimiterChoice.set('auto');
      this.dateOrderChoice.set('auto');
      this.labelSeparatorChoice.set('auto');
      this.defaultProjectName.set('');
      this.userValueMap.set({});
      this.isExternalImport.set(true);
      this.detectedPreset.set(detectCsvImportPreset(uniqueHeaders) ?? null);
      this.presetChoice.set('auto');
      this.applyPresetChoice('auto', uniqueHeaders);
      this.parsed.set(null);
      this.result.set(null);
      this.idempotencyKey = null;
      this.lastCompiledSignature = null;
      this.step.set('map');
    } catch (error) {
      if (error instanceof YotaraCsvImportError) {
        this.fileError.set(error.message);
      } else {
        this.fileError.set('Could not parse the selected CSV file.');
      }
    }
  }

  protected onColumnTargetChange(header: string, target: string): void {
    this.columnMap.update((current) => {
      const next = { ...current };
      if (target) {
        // One source column per Yotara field: clear any previous claim.
        for (const [otherHeader, otherTarget] of Object.entries(next)) {
          if (otherHeader !== header && otherTarget === target) {
            next[otherHeader] = '';
          }
        }
      }
      next[header] = target;
      return next;
    });
  }

  protected onPresetChoice(choice: string): void {
    this.presetChoice.set(choice);
    this.userValueMap.set({});
    this.applyPresetChoice(choice, this.tableHeaders());
  }

  private applyPresetChoice(choice: string, headers: readonly string[]): void {
    const preset =
      choice === 'auto'
        ? detectCsvImportPreset(headers)
        : choice === 'generic'
          ? undefined
          : getCsvImportPreset(choice);
    this.appliedPresetId.set(preset?.id ?? null);

    const mapping: CsvImportMappingConfig = preset
      ? buildPresetCsvMapping(preset, headers)
      : { columnMap: autoMapCsvColumns(headers) };
    const fullMap: Record<string, string> = {};
    for (const header of headers) {
      fullMap[header] = mapping.columnMap[header] ?? '';
    }
    this.columnMap.set(fullMap);
    this.presetValueMap.set(mapping.valueMap ?? {});
    this.labelSeparatorChoice.set(mapping.labelSeparator ?? 'auto');
  }

  protected onDelimiterChange(choice: 'auto' | CsvDelimiter): void {
    this.delimiterChoice.set(choice);
    try {
      const delimiter = choice === 'auto' ? detectCsvDelimiter(this.sourceText()) : choice;
      const table = parseCsvTable(this.sourceText(), { delimiter });
      if (table.length === 0) {
        return;
      }
      const dataRows = table.slice(1);
      const uniqueHeaders = disambiguateCsvHeaders(table[0] ?? []);
      this.tableHeaders.set(uniqueHeaders);
      this.tableRows.set(dataRows);
      this.userValueMap.set({});
      this.detectedPreset.set(detectCsvImportPreset(uniqueHeaders) ?? null);
      this.applyPresetChoice(this.presetChoice(), uniqueHeaders);
      this.fileError.set(null);
    } catch (error) {
      this.fileError.set(
        error instanceof YotaraCsvImportError
          ? error.message
          : 'Could not parse the selected CSV file.',
      );
    }
  }

  protected onValueChoice(field: CsvValueField, rawValue: string, token: string): void {
    this.userValueMap.update((current) => ({
      ...current,
      [field]: { ...(current[field] ?? {}), [rawValue]: token },
    }));
  }

  protected backToMap(): void {
    if (this.isSubmitting()) {
      return;
    }
    this.fileError.set(null);
    this.step.set('map');
  }

  protected continueToPreview(): void {
    const columnMap: Record<string, CsvImportTargetField> = {};
    for (const [header, target] of Object.entries(this.columnMap())) {
      if (this.isTargetField(target)) {
        columnMap[header] = target;
      }
    }

    const valueMap: CsvImportValueMap = {};
    for (const field of this.valueMapperFields) {
      const merged: Record<string, string> = { ...(this.presetValueMap()[field] ?? {}) };
      for (const [rawValue, token] of Object.entries(this.userValueMap()[field] ?? {})) {
        merged[rawValue] = token === VALUE_IGNORE_TOKEN ? '' : token;
      }
      if (Object.keys(merged).length > 0) {
        valueMap[field] = merged;
      }
    }

    const config: CsvImportMappingConfig = {
      columnMap,
      dateOrder: this.dateOrderChoice(),
      labelSeparator: this.labelSeparatorChoice(),
    };
    if (Object.keys(valueMap).length > 0) {
      config.valueMap = valueMap;
    }
    const appliedPresetId = this.appliedPresetId();
    if (appliedPresetId) {
      config.presetId = appliedPresetId;
    }
    const defaultProject = this.defaultProjectName().trim();
    if (defaultProject) {
      config.defaultProject = defaultProject;
    }

    try {
      const parsed = compileExternalCsvImport(
        {
          headers: this.tableHeaders(),
          rows: this.tableRows(),
          rowNumberOffset: hasExcelSepDirective(this.sourceText()) ? 1 : 0,
        },
        config,
        { timeZone: getUserTimezone() },
      );
      const signature = JSON.stringify({
        projects: parsed.projects,
        sections: parsed.sections,
        labels: parsed.labels,
        tasks: parsed.tasks,
      });
      if (!this.idempotencyKey || signature !== this.lastCompiledSignature) {
        this.idempotencyKey = crypto.randomUUID();
        this.lastCompiledSignature = signature;
      }
      this.parsed.set(parsed);
      this.submitError.set(null);
      this.fileError.set(null);
      this.step.set('preview');
    } catch (error) {
      this.fileError.set(
        error instanceof YotaraCsvImportError
          ? error.message
          : 'Could not map the selected CSV file.',
      );
    }
  }

  private isTargetField(value: string): value is CsvImportTargetField {
    return CSV_IMPORT_TARGET_FIELDS.some((field) => field.key === value);
  }

  protected async confirmImport(): Promise<void> {
    const data = this.parsed();
    if (!data || this.isSubmitting()) {
      return;
    }

    if (!this.idempotencyKey) {
      this.idempotencyKey = crypto.randomUUID();
    }

    const payload: YotaraImportPayload = {
      idempotencyKey: this.idempotencyKey,
      projects: data.projects,
      sections: data.sections,
      labels: data.labels,
      tasks: data.tasks,
    };

    const payloadBytes = new Blob([JSON.stringify(payload)]).size;
    if (payloadBytes > YOTARA_IMPORT_MAX_PAYLOAD_BYTES) {
      const maxPayloadMb = Math.round(YOTARA_IMPORT_MAX_PAYLOAD_BYTES / (1024 * 1024));
      this.submitError.set(
        `Normalized import payload exceeds the ${maxPayloadMb} MB request limit. Please split the CSV into smaller batches.`,
      );
      return;
    }

    this.isSubmitting.set(true);
    this.submitError.set(null);

    try {
      const importResult = await this.taskService.importData(payload, { skipErrorToast: true });
      this.result.set(importResult);
      this.step.set('done');
      this.imported.emit(importResult);
    } catch (error) {
      this.submitError.set(this.describeSubmitError(error));
    } finally {
      this.isSubmitting.set(false);
    }
  }

  private isAcceptedCsvFile(file: File): boolean {
    const normalizedName = file.name.trim().toLowerCase();
    const dotIndex = normalizedName.lastIndexOf('.');
    const extension = dotIndex >= 0 ? normalizedName.slice(dotIndex) : '';
    const normalizedType = file.type.trim().toLowerCase();
    const hasAllowedMime = normalizedType !== '' && ALLOWED_MIME_TYPES.has(normalizedType);

    if (normalizedType !== '' && !hasAllowedMime) {
      return false;
    }
    if (extension === '.csv') {
      return true;
    }
    if (extension !== '' && extension !== '.txt') {
      return false;
    }
    return hasAllowedMime;
  }

  private describeSubmitError(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      const apiMessage =
        typeof error.error === 'object' &&
        error.error !== null &&
        'message' in error.error &&
        typeof error.error.message === 'string'
          ? error.error.message
          : null;
      return apiMessage || error.message || 'Import failed. Please try again.';
    }
    if (error instanceof Error && error.message) {
      return error.message;
    }
    return 'Import failed. Please try again.';
  }

  private resetAll() {
    this.step.set('select');
    this.isDragActive.set(false);
    this.selectedFileName.set('');
    this.parsed.set(null);
    this.fileError.set(null);
    this.submitError.set(null);
    this.isSubmitting.set(false);
    this.result.set(null);
    this.idempotencyKey = null;
    this.lastCompiledSignature = null;
    this.sourceText.set('');
    this.tableHeaders.set([]);
    this.tableRows.set([]);
    this.detectedPreset.set(null);
    this.appliedPresetId.set(null);
    this.presetChoice.set('auto');
    this.columnMap.set({});
    this.presetValueMap.set({});
    this.userValueMap.set({});
    this.delimiterChoice.set('auto');
    this.dateOrderChoice.set('auto');
    this.labelSeparatorChoice.set('auto');
    this.defaultProjectName.set('');
    this.isExternalImport.set(false);
  }
}

function splitOverflowWarning(warnings: readonly string[]): {
  items: readonly string[];
  overflowCount: number;
} {
  const last = warnings[warnings.length - 1];
  const match = last ? /^\+ (\d+) more warnings?$/.exec(last) : null;
  if (!match) {
    return { items: warnings, overflowCount: 0 };
  }
  return {
    items: warnings.slice(0, -1),
    overflowCount: Number(match[1]),
  };
}
