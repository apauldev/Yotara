import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
} from '@angular/core';
import {
  CSV_IMPORT_PRESETS,
  CSV_IMPORT_TARGET_FIELDS,
  isCsvValueAutoResolved,
  type CsvDateOrder,
  type CsvDelimiter,
  type CsvImportPreset,
  type CsvImportValueMap,
  type CsvValueField,
} from '@yotara/shared';

export const VALUE_IGNORE_TOKEN = '__ignore__';
const MAX_DISTINCT_VALUE_OPTIONS = 50;

interface UnresolvedValuesSummary {
  values: string[];
  truncated: boolean;
}

/**
 * Column and value mapping step rendered inside `ImportDataModalComponent` for
 * non-Yotara CSVs. Pure presentation + local distinct-value scanning.
 */
@Component({
  selector: 'app-import-column-mapper',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="step-content">
      @if (detectedPreset; as preset) {
        <div class="banner banner-info" role="status">
          <div class="banner-heading-row">
            <strong>Detected: {{ preset.label }}</strong>
            <span class="experimental-badge">Experimental</span>
          </div>
          <span>We've pre-filled the mapping below — review carefully on the next screen.</span>
        </div>
      } @else {
        <div class="banner banner-info" role="status">
          <div class="banner-heading-row">
            <strong>External CSV mapping</strong>
            <span class="experimental-badge">Experimental</span>
          </div>
          <span>Check the parsed preview and warnings carefully before importing.</span>
        </div>
      }

      <div class="mapper-controls">
        <label class="mapper-control">
          <span>Source format</span>
          <select
            aria-label="Source format"
            class="mapper-select"
            (change)="onSelectChange($event, presetChoiceChange)"
          >
            <option value="auto" [selected]="presetChoice === 'auto'">Auto-detect</option>
            @for (preset of csvPresets; track preset.id) {
              <option [value]="preset.id" [selected]="presetChoice === preset.id">
                {{ preset.label }}
              </option>
            }
            <option value="generic" [selected]="presetChoice === 'generic'">
              Generic / custom CSV
            </option>
          </select>
        </label>
        <label class="mapper-control">
          <span>Delimiter</span>
          <select aria-label="Delimiter" class="mapper-select" (change)="onDelimiterSelect($event)">
            <option value="auto" [selected]="delimiterChoice === 'auto'">Auto</option>
            <option value="," [selected]="delimiterChoice === ','">Comma (,)</option>
            <option value=";" [selected]="delimiterChoice === ';'">Semicolon (;)</option>
            <option value="&#9;" [selected]="delimiterChoice === '	'">Tab</option>
          </select>
        </label>
        <label class="mapper-control">
          <span>Date order</span>
          <select
            aria-label="Date order"
            class="mapper-select"
            (change)="onDateOrderSelect($event)"
          >
            <option value="auto" [selected]="dateOrderChoice === 'auto'">Auto</option>
            <option value="MDY" [selected]="dateOrderChoice === 'MDY'">Month/Day/Year</option>
            <option value="DMY" [selected]="dateOrderChoice === 'DMY'">Day/Month/Year</option>
          </select>
        </label>
        <label class="mapper-control">
          <span>Labels separator</span>
          <select
            aria-label="Labels separator"
            class="mapper-select"
            (change)="onLabelSeparatorSelect($event)"
          >
            <option value="auto" [selected]="labelSeparatorChoice === 'auto'">Auto</option>
            <option value="," [selected]="labelSeparatorChoice === ','">Comma</option>
            <option value=";" [selected]="labelSeparatorChoice === ';'">Semicolon</option>
            <option value="|" [selected]="labelSeparatorChoice === '|'">Pipe</option>
          </select>
        </label>
        <label class="mapper-control default-project-control">
          <span>Default project (optional)</span>
          <input
            type="text"
            class="mapper-input"
            placeholder="e.g. Inbox"
            aria-label="Default project"
            [value]="defaultProjectName"
            (input)="onDefaultProjectInput($event)"
          />
        </label>
      </div>

      @if (needsDefaultProjectHint()) {
        <div class="banner banner-warning" role="status">
          Sections require a project in Yotara — add a <strong>Default project</strong> above (or
          map a Project column), otherwise sections will be dropped.
        </div>
      }

      <div class="mapper-table-wrap">
        <table class="mapper-table">
          <thead>
            <tr>
              <th scope="col">CSV column</th>
              <th scope="col">Sample values</th>
              <th scope="col">Yotara field</th>
            </tr>
          </thead>
          <tbody>
            @for (header of headers; track $index) {
              <tr>
                <td class="mapper-header">{{ header }}</td>
                <td class="mapper-samples">{{ sampleValuesFor(header) }}</td>
                <td>
                  <select
                    class="target-select"
                    [attr.data-header]="header"
                    [attr.aria-label]="'Map column ' + header"
                    (change)="onColumnTargetSelect(header, $event)"
                  >
                    <option value="" [selected]="!columnMap[header]">Ignore</option>
                    @for (field of targetFields; track field.key) {
                      <option [value]="field.key" [selected]="columnMap[header] === field.key">
                        {{ field.label }}
                      </option>
                    }
                  </select>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>

      @for (field of valueMapperFields; track field) {
        @let summary = unresolvedSummary(field);
        @if (summary.values.length > 0) {
          @let sourceHeader = mappedSourceHeader(field);
          <div class="value-mapper-block">
            <h3 class="block-heading">Unrecognized {{ valueFieldLabel(field) }} values</h3>
            <p class="helper-copy">
              Found in your
              @if (sourceHeader) {
                "{{ sourceHeader }}"
              } @else {
                mapped {{ valueFieldLabel(field).toLowerCase() }}
              }
              column — choose how to import each value, or pick Ignore to skip it (otherwise the
              default applies).
            </p>
            @if (summary.truncated) {
              <p class="banner banner-warning" role="status">
                Showing the first {{ maxDistinctValues }} unrecognized
                {{ valueFieldLabel(field).toLowerCase() }} values — double-check that this column
                isn't free text.
              </p>
            }
            @for (value of summary.values; track value) {
              <div class="value-row">
                <span class="value-raw">"{{ value }}"</span>
                <select
                  class="value-select"
                  [attr.data-field]="field"
                  [attr.data-raw-value]="value"
                  [attr.aria-label]="'Map ' + valueFieldLabel(field) + ' value ' + value + ' to'"
                  (change)="onValueSelect(field, value, $event)"
                >
                  <option value="" [selected]="!userValueChoice(field, value)">Choose…</option>
                  @for (option of valueOptions(field); track option.value) {
                    <option
                      [value]="option.value"
                      [selected]="userValueChoice(field, value) === option.value"
                    >
                      {{ option.label }}
                    </option>
                  }
                </select>
              </div>
            }
          </div>
        }
      }

      <p class="helper-copy">
        Columns mapped to Ignore are left out. Projects, sections, and labels are matched by name
        when they already exist in your account.
        @if (!hasTitleMapping) {
          <strong>Map a column to Title to continue.</strong>
        }
      </p>

      @if (fileError; as error) {
        <div class="banner banner-error" role="alert">{{ error }}</div>
      }
    </div>
  `,
  styles: [
    `
      .step-content {
        display: grid;
        gap: 0.75rem;
      }

      .helper-copy {
        margin: 0;
        color: var(--on-surface-muted);
        font-size: 0.84rem;
        line-height: 1.45;
      }

      .block-heading {
        margin: 0;
        font-size: 0.85rem;
        font-weight: 700;
        color: var(--on-surface-muted);
      }

      .banner {
        display: grid;
        gap: 0.25rem;
        margin: 0;
        padding: 0.55rem 0.75rem;
        border-radius: 0.8rem;
        font-size: 0.82rem;
        line-height: 1.38;
      }

      .banner-error {
        background: var(--danger-soft);
        color: var(--status-overdue);
      }

      .banner-warning {
        background: var(--warning-soft);
        color: var(--status-pending);
      }

      .banner-info {
        background: var(--surface-container-low);
        color: var(--on-surface);
      }

      .banner-heading-row {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        flex-wrap: wrap;
      }

      .experimental-badge {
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

      .mapper-controls {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 10.5rem), 1fr));
        gap: 0.65rem 0.75rem;
      }

      .mapper-control {
        display: grid;
        gap: 0.25rem;
        min-width: 0;
        font-size: 0.78rem;
        font-weight: 600;
        color: var(--on-surface-muted);
      }

      .default-project-control {
        grid-column: span 2;
      }

      .mapper-select,
      .mapper-input,
      .target-select,
      .value-select {
        width: 100%;
        min-width: 0;
        max-width: 100%;
        box-sizing: border-box;
        min-height: 1.95rem;
        padding: 0.25rem 0.5rem;
        border-radius: 0.55rem;
        border: 1px solid var(--outline-variant);
        background: var(--surface-card);
        color: var(--on-surface);
        font: inherit;
        font-size: 0.82rem;
        font-weight: 400;
      }

      .mapper-table-wrap {
        max-height: 18rem;
        overflow: auto;
        border: 1px solid var(--outline-variant);
        border-radius: 0.8rem;
      }

      .mapper-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.82rem;
        line-height: 1.35;
      }

      .mapper-table th,
      .mapper-table td {
        padding: 0.35rem 0.55rem;
        text-align: left;
        vertical-align: middle;
      }

      .mapper-table thead th {
        position: sticky;
        top: 0;
        z-index: 1;
        background: var(--surface-container-low);
        color: var(--on-surface-muted);
        font-weight: 700;
      }

      .mapper-table tbody tr + tr td {
        border-top: 1px solid var(--outline-variant);
      }

      .mapper-header {
        font-weight: 600;
        color: var(--on-surface);
        overflow-wrap: anywhere;
      }

      .mapper-samples {
        color: var(--on-surface-subtle);
        overflow-wrap: anywhere;
      }

      .target-select,
      .value-select {
        width: 100%;
        min-width: 8.5rem;
      }

      .value-mapper-block {
        display: grid;
        gap: 0.45rem;
      }

      .value-row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(8.5rem, 12rem);
        align-items: center;
        gap: 0.6rem;
      }

      .value-raw {
        color: var(--on-surface);
        overflow-wrap: anywhere;
      }

      @media (max-width: 520px) {
        .default-project-control {
          grid-column: auto;
        }
      }
    `,
  ],
})
export class ImportColumnMapperComponent implements OnChanges {
  readonly targetFields = CSV_IMPORT_TARGET_FIELDS;
  readonly csvPresets = CSV_IMPORT_PRESETS;
  readonly valueMapperFields: readonly CsvValueField[] = ['status', 'priority', 'completed'];
  readonly maxDistinctValues = MAX_DISTINCT_VALUE_OPTIONS;

  @Input() detectedPreset: CsvImportPreset | null = null;
  @Input() appliedPresetId: string | null = null;
  @Input() presetChoice = 'auto';
  @Input() delimiterChoice: 'auto' | CsvDelimiter = 'auto';
  @Input() dateOrderChoice: 'auto' | CsvDateOrder = 'auto';
  @Input() labelSeparatorChoice: 'auto' | ',' | ';' | '|' = 'auto';
  @Input() defaultProjectName = '';
  @Input() headers: readonly string[] = [];
  @Input() rows: readonly (readonly string[])[] = [];
  @Input() columnMap: Readonly<Record<string, string>> = {};
  @Input() presetValueMap: CsvImportValueMap = {};
  @Input() userValueMap: CsvImportValueMap = {};
  @Input() hasTitleMapping = false;
  @Input() fileError: string | null = null;

  @Output() readonly presetChoiceChange = new EventEmitter<string>();
  @Output() readonly delimiterChoiceChange = new EventEmitter<'auto' | CsvDelimiter>();
  @Output() readonly dateOrderChoiceChange = new EventEmitter<'auto' | CsvDateOrder>();
  @Output() readonly labelSeparatorChoiceChange = new EventEmitter<'auto' | ',' | ';' | '|'>();
  @Output() readonly defaultProjectNameChange = new EventEmitter<string>();
  @Output() readonly columnTargetChange = new EventEmitter<{ header: string; target: string }>();
  @Output() readonly valueChoiceChange = new EventEmitter<{
    field: CsvValueField;
    rawValue: string;
    token: string;
  }>();

  private cachedSamples = new Map<string, string>();
  private cachedUnresolved = new Map<CsvValueField, UnresolvedValuesSummary>();

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['headers'] || changes['rows']) {
      this.rebuildSampleCache();
      this.rebuildUnresolvedCache();
      return;
    }
    if (changes['columnMap'] || changes['presetValueMap']) {
      this.rebuildUnresolvedCache();
    }
  }

  private rebuildSampleCache(): void {
    this.cachedSamples.clear();
    for (const header of this.headers) {
      if (!this.cachedSamples.has(header)) {
        this.cachedSamples.set(header, this.computeSampleValuesFor(header));
      }
    }
  }

  private rebuildUnresolvedCache(): void {
    this.cachedUnresolved.clear();
    for (const field of this.valueMapperFields) {
      this.cachedUnresolved.set(field, this.computeUnresolvedSummary(field));
    }
  }

  protected needsDefaultProjectHint(): boolean {
    if (this.defaultProjectName.trim()) {
      return false;
    }
    const mappedTargets = new Set(Object.values(this.columnMap).filter(Boolean));
    if (mappedTargets.has('project')) {
      return false;
    }
    return mappedTargets.has('section') || this.appliedPresetId === 'todoist';
  }

  protected sampleValuesFor(header: string): string {
    return this.cachedSamples.get(header) ?? '—';
  }

  private computeSampleValuesFor(header: string): string {
    const index = this.headers.indexOf(header);
    if (index < 0) {
      return '—';
    }
    const samples: string[] = [];
    const seen = new Set<string>();
    for (const row of this.rows) {
      const value = (row[index] ?? '').trim();
      if (!value || seen.has(value)) {
        continue;
      }
      seen.add(value);
      samples.push(value.length > 48 ? `${value.slice(0, 48)}…` : value);
      if (samples.length >= 3) {
        break;
      }
    }
    return samples.length > 0 ? samples.join(' · ') : '—';
  }

  protected mappedSourceHeader(field: CsvValueField): string | undefined {
    return Object.entries(this.columnMap).find(([, target]) => target === field)?.[0];
  }

  protected unresolvedSummary(field: CsvValueField): UnresolvedValuesSummary {
    return this.cachedUnresolved.get(field) ?? { values: [], truncated: false };
  }

  private computeUnresolvedSummary(field: CsvValueField): UnresolvedValuesSummary {
    const header = this.mappedSourceHeader(field);
    if (!header) {
      return { values: [], truncated: false };
    }
    const index = this.headers.indexOf(header);
    if (index < 0) {
      return { values: [], truncated: false };
    }
    const distinct: string[] = [];
    const seen = new Set<string>();
    for (const row of this.rows) {
      const value = (row[index] ?? '').trim();
      if (!value || seen.has(value)) {
        continue;
      }
      seen.add(value);
      if (!isCsvValueAutoResolved(field, value, this.presetValueMap)) {
        if (distinct.length >= MAX_DISTINCT_VALUE_OPTIONS) {
          return { values: distinct, truncated: true };
        }
        distinct.push(value);
      }
    }
    return { values: distinct, truncated: false };
  }

  protected valueFieldLabel(field: CsvValueField): string {
    switch (field) {
      case 'status':
        return 'Status';
      case 'priority':
        return 'Priority';
      case 'completed':
        return 'Completed';
    }
  }

  protected valueOptions(field: CsvValueField): { value: string; label: string }[] {
    const ignore = { value: VALUE_IGNORE_TOKEN, label: 'Ignore' };
    switch (field) {
      case 'priority':
        return [
          { value: 'high', label: 'High' },
          { value: 'medium', label: 'Medium' },
          { value: 'low', label: 'Low' },
          ignore,
        ];
      case 'status':
        return [
          { value: 'inbox', label: 'Inbox' },
          { value: 'today', label: 'Today' },
          { value: 'upcoming', label: 'Upcoming' },
          { value: 'done', label: 'Done' },
          { value: 'archived', label: 'Archived' },
          ignore,
        ];
      case 'completed':
        return [
          { value: 'Yes', label: 'Yes (completed)' },
          { value: 'No', label: 'No (open)' },
          ignore,
        ];
    }
  }

  protected userValueChoice(field: CsvValueField, rawValue: string): string {
    return this.userValueMap[field]?.[rawValue] ?? '';
  }

  protected onSelectChange(event: Event, emitter: EventEmitter<string>): void {
    emitter.emit((event.target as HTMLSelectElement).value);
  }

  protected onDelimiterSelect(event: Event): void {
    emitterValue(event, (value) => this.delimiterChoiceChange.emit(value as 'auto' | CsvDelimiter));
  }

  protected onDateOrderSelect(event: Event): void {
    emitterValue(event, (value) => this.dateOrderChoiceChange.emit(value as 'auto' | CsvDateOrder));
  }

  protected onLabelSeparatorSelect(event: Event): void {
    emitterValue(event, (value) =>
      this.labelSeparatorChoiceChange.emit(value as 'auto' | ',' | ';' | '|'),
    );
  }

  protected onDefaultProjectInput(event: Event): void {
    this.defaultProjectNameChange.emit((event.target as HTMLInputElement).value);
  }

  protected onColumnTargetSelect(header: string, event: Event): void {
    this.columnTargetChange.emit({
      header,
      target: (event.target as HTMLSelectElement).value,
    });
  }

  protected onValueSelect(field: CsvValueField, rawValue: string, event: Event): void {
    this.valueChoiceChange.emit({
      field,
      rawValue,
      token: (event.target as HTMLSelectElement).value,
    });
  }
}

function emitterValue(event: Event, fn: (value: string) => void): void {
  fn((event.target as HTMLSelectElement).value);
}
