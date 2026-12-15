import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  computed,
  inject,
  signal,
} from '@angular/core';
import {
  YOTARA_IMPORT_MAX_FILE_BYTES,
  YOTARA_IMPORT_MAX_PAYLOAD_BYTES,
  YOTARA_IMPORT_MAX_WARNINGS,
  YotaraCsvImportError,
  formatImportWarnings,
  parseYotaraCsvImport,
  type ParsedYotaraCsvImport,
  type YotaraImportPayload,
  type YotaraImportResult,
} from '@yotara/shared';
import { TaskService } from '../../../../core/services/task.service';
import { ModalComponent } from '../../../../shared/ui/modal/modal.component';

type ImportStep = 'select' | 'preview' | 'done';

const ALLOWED_MIME_TYPES = new Set(['text/csv', 'text/plain']);
const SAMPLE_TASK_LIMIT = 5;

/**
 * Three-step modal (`Select CSV -> Preview & Warnings -> Done`) for importing
 * a Yotara-format CSV export entirely in the browser before submitting normalized JSON.
 */
@Component({
  selector: 'app-import-data-modal',
  standalone: true,
  imports: [CommonModule, ModalComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-modal
      [open]="open"
      [title]="modalTitle()"
      size="lg"
      [closeOnBackdrop]="!isSubmitting()"
      [closeOnEsc]="!isSubmitting()"
      (close)="handleClose()"
    >
      <p modal-subtitle class="modal-subtitle">
        @switch (step()) {
          @case ('select') {
            Choose a Yotara CSV export file to review before importing.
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
              <span class="dropzone-title">Drop your Yotara CSV file here</span>
              <span class="dropzone-hint">
                Or click to browse (.csv, max {{ maxFileSizeMb }} MB, up to 10,000 tasks)
              </span>
            </label>

            <p class="helper-copy">
              Files are parsed locally in your browser first; only normalized task, project,
              section, and label data is sent when you confirm the import.
            </p>

            @if (fileError(); as error) {
              <div class="banner banner-error" role="alert">{{ error }}</div>
            }
          </div>
        }

        @case ('preview') {
          @if (parsed(); as data) {
            <div class="step-content">
              <div class="file-bar">
                <div class="file-meta">
                  <strong>{{ selectedFileName() }}</strong>
                  <span>Ready to import</span>
                </div>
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
      .dropzone-active {
        border-color: var(--primary-solid);
        background: var(--surface-container-high);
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

  @Input() open = false;
  @Output() readonly close = new EventEmitter<void>();

  readonly maxFileSizeMb = Math.round(YOTARA_IMPORT_MAX_FILE_BYTES / (1024 * 1024));

  readonly step = signal<ImportStep>('select');
  readonly isDragActive = signal(false);
  readonly selectedFileName = signal('');
  readonly parsed = signal<ParsedYotaraCsvImport | null>(null);
  readonly fileError = signal<string | null>(null);
  readonly submitError = signal<string | null>(null);
  readonly isSubmitting = signal(false);
  readonly result = signal<YotaraImportResult | null>(null);

  private idempotencyKey: string | null = null;

  readonly modalTitle = computed(() => {
    switch (this.step()) {
      case 'select':
        return 'Import CSV data';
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

  readonly previewWarnings = computed(() => {
    const data = this.parsed();
    return data ? formatImportWarnings(data.warnings, YOTARA_IMPORT_MAX_WARNINGS) : [];
  });

  readonly allDoneWarningsCount = computed(() => {
    const clientWarnings = this.parsed()?.warnings ?? [];
    const serverWarnings = this.result()?.warnings ?? [];
    return clientWarnings.length + serverWarnings.length;
  });

  readonly doneWarnings = computed(() => {
    const clientWarnings = this.parsed()?.warnings ?? [];
    const serverWarnings = this.result()?.warnings ?? [];
    return formatImportWarnings([...clientWarnings, ...serverWarnings], YOTARA_IMPORT_MAX_WARNINGS);
  });

  ngOnChanges(changes: SimpleChanges) {
    if (changes['open'] && this.open && !changes['open'].previousValue) {
      this.resetAll();
    }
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
      text = await file.text();
    } catch {
      this.fileError.set('Could not read the selected CSV file.');
      return;
    }

    if (text.includes('\0')) {
      this.fileError.set('File contains invalid NUL bytes and cannot be imported.');
      return;
    }

    try {
      const parsed = parseYotaraCsvImport(text);
      this.parsed.set(parsed);
      this.selectedFileName.set(file.name);
      this.idempotencyKey = crypto.randomUUID();
      this.result.set(null);
      this.step.set('preview');
    } catch (error) {
      if (error instanceof YotaraCsvImportError) {
        this.fileError.set(error.message);
      } else {
        this.fileError.set('Could not parse the selected CSV file.');
      }
    }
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
  }
}
