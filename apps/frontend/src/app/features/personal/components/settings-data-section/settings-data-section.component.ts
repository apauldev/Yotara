import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import {
  buildYotaraCsvExportRows,
  getYotaraCsvColumns,
  YOTARA_EXPORT_FILENAME,
  type ProjectSection,
} from '@yotara/shared';
import { LabelService } from '../../../../core/services/label.service';
import { LogService } from '../../../../core/services/log.service';
import { ProjectService } from '../../../../core/services/project.service';
import { TaskService } from '../../../../core/services/task.service';
import { downloadCsv } from '../../../../shared/utils/export';
import { ImportDataModalComponent } from '../import-data-modal/import-data-modal.component';

@Component({
  selector: 'app-settings-data-section',
  standalone: true,
  imports: [ImportDataModalComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="settings-section">
      <h2 class="section-title">Data</h2>

      <div class="settings-item">
        <div class="settings-item-copy">
          <strong>Export data</strong>
          <span>Download your tasks, projects, sections, and labels as one CSV file.</span>
        </div>
        <button
          type="button"
          class="export-button"
          [disabled]="isExporting()"
          (click)="exportData()"
        >
          {{ isExporting() ? 'Exporting…' : 'Export' }}
        </button>
      </div>
      @if (exportError()) {
        <p class="data-inline-error" role="alert">{{ exportError() }}</p>
      }
      @if (exportWarning()) {
        <p class="data-notice" role="status">{{ exportWarning() }}</p>
      }

      <details class="export-options">
        <summary class="export-options-summary">Advanced options</summary>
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
        <p class="export-note">
          Exports your projects, sections, labels, and up to 10,000 tasks in a single CSV file. For
          larger datasets, use a database-level export.
        </p>
      </details>

      <div class="settings-item">
        <div class="settings-item-copy">
          <div class="settings-item-heading">
            <strong>Import data</strong>
            <span class="experimental-badge">Experimental</span>
          </div>
          <span>
            Import from a Yotara CSV directly, or try experimental mapping for Todoist, TickTick,
            and custom CSVs.
          </span>
        </div>
        <button type="button" class="import-button" (click)="isImportOpen.set(true)">Import</button>
      </div>
    </div>

    <app-import-data-modal [open]="isImportOpen()" (close)="isImportOpen.set(false)" />
  `,
  styles: [
    `
      :host {
        display: block;
        scroll-margin-top: 1rem;
      }

      .settings-section {
        display: flex;
        flex-direction: column;
        gap: 1rem;
      }

      .section-title {
        margin: 0;
        padding: 0 0.5rem 0.65rem;
        border-bottom: 1px solid var(--outline-variant);
        color: var(--on-surface);
        font-size: 1rem;
        font-weight: 800;
        line-height: 1.3;
        letter-spacing: -0.01em;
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

      .settings-item-copy {
        display: flex;
        flex-direction: column;
        gap: 0.2rem;
      }

      .settings-item-heading {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        flex-wrap: wrap;
      }

      .settings-item-heading .experimental-badge {
        display: inline-flex;
        align-items: center;
        padding: 0.12rem 0.5rem;
        border-radius: 999px;
        background: var(--warning-soft);
        color: var(--status-pending);
        font-size: 0.72rem;
        font-weight: 700;
        letter-spacing: 0.02em;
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

      .export-button,
      .import-button {
        flex: 0 0 auto;
        min-height: 2.5rem;
        padding: 0 1.1rem;
        border-radius: 0.7rem;
        font: inherit;
        font-size: 0.9rem;
        font-weight: 800;
        cursor: pointer;
        transition: opacity 0.15s ease;
      }

      .export-button {
        border: 0;
        background: var(--primary-gradient);
        color: hsl(var(--primary-foreground));
      }

      .import-button {
        border: 1px solid var(--outline-variant);
        background: var(--surface-card);
        color: var(--on-surface);
      }

      .export-button:hover:not(:disabled) {
        opacity: 0.92;
      }

      .export-button:focus-visible {
        outline: 2px solid var(--primary-solid);
        outline-offset: 2px;
      }

      .export-button:disabled {
        opacity: 0.6;
        cursor: wait;
      }

      .data-inline-error {
        margin: 0.35rem 0 0.25rem;
        color: var(--status-overdue);
        font-size: 0.88rem;
        font-weight: 600;
      }

      .data-notice {
        margin: 0;
        color: var(--on-surface-muted);
        font-size: 0.88rem;
        line-height: 1.45;
      }

      .export-options {
        margin-top: 0;
        border-radius: 0.75rem;
        background: var(--surface-container-low);
        padding: 0 0.5rem;
      }

      .export-options[open] {
        padding-bottom: 0.75rem;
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

      @media (max-width: 640px) {
        .settings-item {
          flex-direction: column;
          align-items: stretch;
          gap: 1rem;
          padding: 0.5rem;
        }

        .export-button,
        .import-button {
          align-self: flex-start;
        }
      }
    `,
  ],
})
export class SettingsDataSectionComponent {
  readonly isImportOpen = signal(false);
  private readonly taskService = inject(TaskService);
  private readonly projectService = inject(ProjectService);
  private readonly labelService = inject(LabelService);
  private readonly logService = inject(LogService);

  readonly includeCompleted = signal(true);
  readonly includeSubtasks = signal(true);
  readonly includeDescriptions = signal(true);
  readonly includeArchived = signal(true);
  readonly includeRecurrence = signal(true);

  readonly isExporting = signal(false);
  readonly exportError = signal('');
  readonly exportWarning = signal('');

  async exportData(): Promise<void> {
    if (this.isExporting()) {
      return;
    }

    this.isExporting.set(true);
    this.exportError.set('');
    this.exportWarning.set('');

    try {
      const includeArchived = this.includeArchived();
      const [allTasks, projects] = await Promise.all([
        this.taskService.fetchAllTasks(),
        this.projectService.getProjectsByStatus('all'),
      ]);

      const includedProjects = projects.filter((project) => includeArchived || !project.archivedAt);
      const sectionResults = await Promise.allSettled(
        includedProjects.map((project) => this.projectService.getSections(project.id)),
      );

      const sections: ProjectSection[] = [];
      let failedSections = 0;
      for (const result of sectionResults) {
        if (result.status === 'fulfilled') {
          sections.push(...result.value);
        } else {
          failedSections += 1;
          this.logService.warn(
            'Failed to fetch project sections for export',
            result.reason,
            'SettingsDataSectionComponent',
          );
        }
      }

      if (failedSections > 0) {
        this.exportWarning.set(
          'Exported CSV, but sections (and task section names) for some projects could not be loaded.',
        );
      }

      const options = {
        includeCompleted: this.includeCompleted(),
        includeSubtasks: this.includeSubtasks(),
        includeDescriptions: this.includeDescriptions(),
        includeArchived,
        includeRecurrence: this.includeRecurrence(),
      };

      const columns = getYotaraCsvColumns(options);
      const rows = buildYotaraCsvExportRows({
        tasks: allTasks,
        projects,
        sections,
        labels: this.labelService.labels(),
        options,
      });

      downloadCsv(rows, columns, YOTARA_EXPORT_FILENAME);
    } catch (error) {
      this.logService.error('Failed to export data', error, 'SettingsDataSectionComponent');
      this.exportError.set('Could not export your data right now. Please try again.');
    } finally {
      this.isExporting.set(false);
    }
  }
}
