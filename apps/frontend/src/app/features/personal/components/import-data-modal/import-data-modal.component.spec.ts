import { HttpErrorResponse } from '@angular/common/http';
import { Router } from '@angular/router';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  YOTARA_IMPORT_MAX_FILE_BYTES,
  YOTARA_IMPORT_MAX_ROWS,
  YOTARA_IMPORT_MAX_TASKS,
  YOTARA_IMPORT_MAX_WARNINGS,
  buildYotaraCsvExportRows,
  getYotaraCsvColumns,
  type Label,
  type Project,
  type ProjectSection,
  type Task,
  type YotaraImportPayload,
  type YotaraImportResult,
} from '@yotara/shared';
import { TaskService } from '../../../../core/services/task.service';
import { ImportDataModalComponent } from './import-data-modal.component';

function csvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function makeYotaraCsv(
  tasks: Task[],
  projects: Project[] = [],
  sections: ProjectSection[] = [],
  labels: Label[] = [],
): string {
  const columns = getYotaraCsvColumns({ includeDescriptions: true, includeRecurrence: true });
  const rows = buildYotaraCsvExportRows({
    tasks,
    projects,
    sections,
    labels,
    options: {
      includeCompleted: true,
      includeSubtasks: true,
      includeDescriptions: true,
      includeArchived: true,
      includeRecurrence: true,
    },
  });
  const lines = [columns.map((col) => csvCell(col.label)).join(',')];
  for (const row of rows) {
    lines.push(columns.map((col) => csvCell(row[col.key] ?? '')).join(','));
  }
  return lines.join('\r\n');
}

describe('ImportDataModalComponent', () => {
  let fixture: ComponentFixture<ImportDataModalComponent>;
  let component: ImportDataModalComponent;
  let taskServiceSpy: jasmine.SpyObj<Pick<TaskService, 'importData'>>;
  let navigateSpy: jasmine.Spy;

  const defaultResult: YotaraImportResult = {
    created: { projects: 1, sections: 1, labels: 1, tasks: 2 },
    matched: { projects: 0, sections: 0, labels: 0 },
    warnings: [],
  };

  beforeEach(async () => {
    taskServiceSpy = jasmine.createSpyObj<Pick<TaskService, 'importData'>>('TaskService', [
      'importData',
    ]);
    taskServiceSpy.importData.and.resolveTo(defaultResult);

    navigateSpy = jasmine.createSpy('navigate').and.resolveTo(true);
    await TestBed.configureTestingModule({
      imports: [ImportDataModalComponent],
      providers: [
        { provide: TaskService, useValue: taskServiceSpy },
        { provide: Router, useValue: { navigate: navigateSpy } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ImportDataModalComponent);
    component = fixture.componentInstance;
    component.open = true;
    fixture.detectChanges();
  });

  it('closes the modal and links to the in-app import and export guide', () => {
    const closeSpy = spyOn(component.close, 'emit');
    const link = fixture.nativeElement.querySelector('a.helper-link');
    if (!(link instanceof HTMLAnchorElement)) throw new Error('import help link missing');

    expect(link.getAttribute('href')).toBe('/help/import-and-export');
    link.click();

    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy).toHaveBeenCalledWith(['/help', 'import-and-export']);
  });

  it('rejects non-CSV extensions and disallowed MIME types before parsing', async () => {
    const jsonFile = new File(['{}'], 'tasks.json', { type: 'application/json' });
    await component.processFile(jsonFile);
    fixture.detectChanges();

    expect(component.step()).toBe('select');
    expect(component.fileError()).toContain('.csv');

    const badMimeCsv = new File(['Type,Title\ntask,Test'], 'tasks.csv', {
      type: 'application/pdf',
    });
    await component.processFile(badMimeCsv);
    fixture.detectChanges();

    expect(component.step()).toBe('select');
    expect(component.fileError()).toContain('.csv');

    const disguisedExe = new File(['MZ'], 'payload.exe', { type: 'text/plain' });
    await component.processFile(disguisedExe);
    fixture.detectChanges();

    expect(component.step()).toBe('select');
    expect(component.fileError()).toContain('.csv');
  });

  it('rejects files larger than the 10 MB limit and names the size cap', async () => {
    const oversized = new File(['a'], 'large.csv', { type: 'text/csv' });
    Object.defineProperty(oversized, 'size', { value: YOTARA_IMPORT_MAX_FILE_BYTES + 1 });

    await component.processFile(oversized);
    fixture.detectChanges();

    expect(component.step()).toBe('select');
    expect(component.fileError()).toContain('10 MB');
  });

  it('rejects files containing NUL bytes', async () => {
    const nulFile = new File(['Type,Title\0\ntask,Hello'], 'nul.csv', { type: 'text/csv' });

    await component.processFile(nulFile);
    fixture.detectChanges();

    expect(component.step()).toBe('select');
    expect(component.fileError()).toContain('NUL');
  });

  it('parses a valid Yotara CSV into preview counts and groups repeated warnings', async () => {
    const projects: Project[] = [
      {
        id: 'proj-1',
        name: 'Work',
        kind: 'project',
        color: 'deep-ocean',
        sortOrder: 0,
        pinned: false,
        ownerId: 'user-1',
        taskCount: 28,
        completedTaskCount: 0,
        openTaskCount: 28,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    const sections: ProjectSection[] = [
      {
        id: 'sec-1',
        projectId: 'proj-1',
        name: 'Q1',
        sortOrder: 0,
        taskCount: 28,
        completedTaskCount: 0,
        openTaskCount: 28,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    const labels: Label[] = [
      {
        id: 'lbl-1',
        name: 'Urgent',
        color: '#c44d3c',
        icon: 'tag',
        pinned: false,
        userId: 'user-1',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    const orphanTasks: Task[] = Array.from({ length: 28 }, (_, index) => ({
      id: `task-${index}`,
      title: `Orphan ${index}`,
      status: 'inbox',
      priority: 'medium',
      completed: false,
      parentId: 'missing-parent',
      projectId: 'proj-1',
      sectionId: 'sec-1',
      labels: ['lbl-1'],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      order: index,
    }));

    const csv = makeYotaraCsv(orphanTasks, projects, sections, labels);
    await component.processFile(new File([csv], 'yotara-export.csv', { type: 'text/csv' }));
    fixture.detectChanges();

    expect(component.step()).toBe('preview');
    expect(component.parsed()?.tasks.length).toBe(28);
    // All 28 orphan warnings share one reason, so they group into a single line.
    expect(component.parsed()?.warnings.length).toBe(1);
    expect(component.parsed()?.warnings[0]).toContain('Rows 2, 3, 4 (+25 more):');
    expect(component.parsed()?.warnings[0]).toContain('parent task "missing-parent" not found');
    expect(component.previewWarnings().length).toBe(1);

    const warningItems = fixture.nativeElement.querySelectorAll('.warning-list li');
    expect(warningItems.length).toBe(1);
  });

  it('reuses the exact same idempotencyKey across failed retry and completes Done step with merge notice', async () => {
    const csv = makeYotaraCsv([
      {
        id: 'task-1',
        title: 'Root task',
        status: 'today',
        priority: 'high',
        completed: false,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        order: 0,
      },
    ]);
    await component.processFile(new File([csv], 'retry.csv', { type: 'text/csv' }));
    fixture.detectChanges();

    const submittedKeys: string[] = [];
    taskServiceSpy.importData.and.callFake(async (payload: YotaraImportPayload) => {
      submittedKeys.push(payload.idempotencyKey);
      if (submittedKeys.length === 1) {
        throw new HttpErrorResponse({
          status: 503,
          error: { message: 'Temporary database error' },
        });
      }
      return {
        created: { projects: 0, sections: 0, labels: 0, tasks: 1 },
        matched: { projects: 1, sections: 0, labels: 0 },
        warnings: ['Server merged existing project Work'],
      };
    });

    const importButton = () =>
      fixture.nativeElement.querySelector('.footer-actions .primary-button') as HTMLButtonElement;

    importButton().click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.step()).toBe('preview');
    expect(component.submitError()).toBe('Temporary database error');

    importButton().click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(submittedKeys.length).toBe(2);
    expect(submittedKeys[0]).toBe(submittedKeys[1]);
    expect(taskServiceSpy.importData).toHaveBeenCalledWith(
      jasmine.objectContaining({ idempotencyKey: submittedKeys[0] }),
      { skipErrorToast: true },
    );

    expect(component.step()).toBe('done');
    const bodyText = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(bodyText).toContain('merged by name');
    expect(bodyText).toContain('duplicate tasks');
    expect(bodyText).toContain('Server merged existing project Work');
  });

  it('emits close and resets back to select when Done is clicked', async () => {
    spyOn(component.close, 'emit');
    spyOn(component.imported, 'emit');

    const csv = makeYotaraCsv([
      {
        id: 'task-1',
        title: 'Task one',
        status: 'inbox',
        priority: 'low',
        completed: false,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        order: 0,
      },
    ]);
    await component.processFile(new File([csv], 'done.csv', { type: 'text/csv' }));
    fixture.detectChanges();

    const importButton = fixture.nativeElement.querySelector(
      '.footer-actions .primary-button',
    ) as HTMLButtonElement;
    importButton.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.step()).toBe('done');
    expect(component.imported.emit).toHaveBeenCalledWith(defaultResult);

    const doneButton = fixture.nativeElement.querySelector(
      '.footer-actions .primary-button',
    ) as HTMLButtonElement;
    doneButton.click();
    fixture.detectChanges();

    expect(component.close.emit).toHaveBeenCalled();
    expect(component.step()).toBe('select');
    expect(component.parsed()).toBeNull();
  });

  function setSelectValue(select: HTMLSelectElement, value: string): void {
    select.value = value;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  it('routes a Todoist export through the mapper step into a normalized import', async () => {
    let submittedPayload: YotaraImportPayload | undefined;
    taskServiceSpy.importData.and.callFake(async (payload: YotaraImportPayload) => {
      submittedPayload = payload;
      return defaultResult;
    });

    const todoistCsv = [
      'TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,DATE',
      'section,Work,,,,',
      'task,Buy milk @home,2%,1,1,2026-03-04',
      'task,Sub task,,3,2,',
    ].join('\n');
    await component.processFile(new File([todoistCsv], 'todoist.csv', { type: 'text/csv' }));
    fixture.detectChanges();

    expect(component.step()).toBe('map');
    expect(component.isExternalImport()).toBe(true);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Detected: Todoist');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Experimental');

    const titleSelect = fixture.nativeElement.querySelector(
      'select[data-header="CONTENT"]',
    ) as HTMLSelectElement;
    expect(titleSelect.value).toBe('title');

    const defaultProjectInput = fixture.nativeElement.querySelector(
      'input[aria-label="Default project"]',
    ) as HTMLInputElement;
    defaultProjectInput.value = 'Todoist import';
    defaultProjectInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const continueButton = fixture.nativeElement.querySelector(
      '.footer-actions .primary-button',
    ) as HTMLButtonElement;
    continueButton.click();
    fixture.detectChanges();

    expect(component.step()).toBe('preview');
    expect(component.parsed()?.tasks.map((task) => task.title)).toEqual(['Buy milk', 'Sub task']);

    const importButton = fixture.nativeElement.querySelector(
      '.footer-actions .primary-button',
    ) as HTMLButtonElement;
    importButton.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.step()).toBe('done');
    expect(submittedPayload).toBeDefined();
    expect(submittedPayload?.projects.map((project) => project.name)).toEqual(['Todoist import']);
    expect(submittedPayload?.sections.map((section) => section.name)).toEqual(['Work']);
    expect(submittedPayload?.tasks[0]?.priority).toBe('high');
    expect(submittedPayload?.tasks[0]?.labels).toEqual(['home']);
    expect(submittedPayload?.tasks[1]?.parentSourceId).toBe(submittedPayload?.tasks[0]?.sourceId);
  });

  it('surfaces only unrecognized status values in the value mapper', async () => {
    const csv = ['Name,Status,Priority', 'Alpha,Bloqueado,Alta', 'Beta,En curso,Media'].join('\n');
    await component.processFile(new File([csv], 'custom.csv', { type: 'text/csv' }));
    fixture.detectChanges();

    expect(component.step()).toBe('map');
    const hostText = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(hostText).toContain('Unrecognized Status values');
    expect(hostText).toContain('"Bloqueado"');
    const unresolvedSelect = fixture.nativeElement.querySelector(
      'select[data-field="status"][data-raw-value="Bloqueado"]',
    ) as HTMLSelectElement | null;
    expect(unresolvedSelect).not.toBeNull();
    // "En curso" and "Alta" auto-resolve from the generic vocabulary.
    expect(fixture.nativeElement.querySelector('select[data-raw-value="En curso"]')).toBeNull();

    setSelectValue(unresolvedSelect as HTMLSelectElement, 'archived');

    const continueButton = fixture.nativeElement.querySelector(
      '.footer-actions .primary-button',
    ) as HTMLButtonElement;
    continueButton.click();
    fixture.detectChanges();

    expect(component.step()).toBe('preview');
    const alpha = component.parsed()?.tasks.find((task) => task.title === 'Alpha');
    const beta = component.parsed()?.tasks.find((task) => task.title === 'Beta');
    expect(alpha?.status).toBe('archived');
    expect(beta?.status).toBe('today');
    expect(beta?.priority).toBe('medium');
  });

  it('keeps Continue disabled until a column maps to Title', async () => {
    await component.processFile(new File(['Foo,Bar\nx,y'], 'custom.csv', { type: 'text/csv' }));
    fixture.detectChanges();

    expect(component.step()).toBe('map');
    const continueButton = fixture.nativeElement.querySelector(
      '.footer-actions .primary-button',
    ) as HTMLButtonElement;
    expect(continueButton.disabled).toBe(true);

    const fooSelect = fixture.nativeElement.querySelector(
      'select[data-header="Foo"]',
    ) as HTMLSelectElement;
    setSelectValue(fooSelect, 'title');
    expect(continueButton.disabled).toBe(false);
  });

  it('rejects header-only external CSV files cleanly on select', async () => {
    await component.processFile(
      new File(['Title,Priority\n'], 'empty-rows.csv', { type: 'text/csv' }),
    );
    fixture.detectChanges();

    expect(component.step()).toBe('select');
    expect(component.fileError()).toContain('headers only');
  });

  it('disambiguates duplicate or unnamed headers so each column maps independently', async () => {
    const csv = ['Date,Date,,Title', '2026-03-04,ignored,work,Fix leak'].join('\n');
    await component.processFile(new File([csv], 'dups.csv', { type: 'text/csv' }));
    fixture.detectChanges();

    expect(component.tableHeaders()).toEqual(['Date', 'Date (2)', 'Column 3', 'Title']);
    const col3Select = fixture.nativeElement.querySelector(
      'select[data-header="Column 3"]',
    ) as HTMLSelectElement | null;
    expect(col3Select).not.toBeNull();
    setSelectValue(col3Select as HTMLSelectElement, 'project');

    const continueButton = fixture.nativeElement.querySelector(
      '.footer-actions .primary-button',
    ) as HTMLButtonElement;
    continueButton.click();
    fixture.detectChanges();

    expect(component.step()).toBe('preview');
    expect(component.parsed()?.tasks[0]?.dueDate).toBe('2026-03-04');
    expect(component.parsed()?.tasks[0]?.projectName).toBe('work');
  });

  it('resets label separator and warns on missing default project or truncated values', async () => {
    const tooManyStatuses = Array.from({ length: 55 }, (_, i) => `Task ${i},CustomState-${i}`).join(
      '\n',
    );
    const tickTickCsv = [
      'Folder Name,List Name,Title,Status,Column Name,taskId',
      ',Work,Plan,UnknownState,Doing,tt-1',
    ].join('\n');
    await component.processFile(new File([tickTickCsv], 'ticktick.csv', { type: 'text/csv' }));
    fixture.detectChanges();

    expect(component.labelSeparatorChoice()).toBe(',');
    const statusSelect = fixture.nativeElement.querySelector(
      'select[data-raw-value="UnknownState"]',
    ) as HTMLSelectElement;
    setSelectValue(statusSelect, 'today');

    const presetSelect = fixture.nativeElement.querySelector(
      'select[aria-label="Source format"]',
    ) as HTMLSelectElement;
    setSelectValue(presetSelect, 'generic');
    expect(component.labelSeparatorChoice()).toBe('auto');
    expect(component.userValueMap()).toEqual({});

    const customCsv = [
      'Title,Status,Section',
      'Alpha,Weird,Doing',
      tooManyStatuses.replace(/Task /g, 'T'),
    ].join('\n');
    await component.processFile(new File([customCsv], 'many.csv', { type: 'text/csv' }));
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Sections require a project in Yotara');
    expect(text).toContain('Showing the first 50 unrecognized status values');
  });

  it('re-parses rows and resets stale user value mappings when changing delimiter', async () => {
    const ambiguousCsv = ['Title,Extra;Status', 'Alpha,1;Weird', 'Beta,2;Weird'].join('\n');
    await component.processFile(new File([ambiguousCsv], 'mixed.csv', { type: 'text/csv' }));
    fixture.detectChanges();

    expect(component.tableHeaders()).toEqual(['Title', 'Extra;Status']);
    const extraSelect = fixture.nativeElement.querySelector(
      'select[data-header="Extra;Status"]',
    ) as HTMLSelectElement;
    setSelectValue(extraSelect, 'status');

    const rawSelect = fixture.nativeElement.querySelector(
      'select[data-raw-value="1;Weird"]',
    ) as HTMLSelectElement;
    setSelectValue(rawSelect, 'today');
    expect(component.userValueMap()).toEqual({ status: { '1;Weird': 'today' } });

    const delimiterSelect = fixture.nativeElement.querySelector(
      'select[aria-label="Delimiter"]',
    ) as HTMLSelectElement;
    setSelectValue(delimiterSelect, ';');

    expect(component.delimiterChoice()).toBe(';');
    expect(component.tableHeaders()).toEqual(['Title,Extra', 'Status']);
    expect(component.userValueMap()).toEqual({});
    const weirdSelect = fixture.nativeElement.querySelector(
      'select[data-raw-value="Weird"]',
    ) as HTMLSelectElement | null;
    expect(weirdSelect).not.toBeNull();
  });

  it('routes CSVs sharing the native headers but using external Type/Status values into the mapper', async () => {
    const csv = [
      'Type,ID,Title,Status,Priority,Completed',
      'Bug,BUG-1,Fix login,In Progress,Urgent,No',
    ].join('\n');
    await component.processFile(new File([csv], 'tracker.csv', { type: 'text/csv' }));
    fixture.detectChanges();

    expect(component.step()).toBe('map');
    expect(component.isExternalImport()).toBe(true);
    expect(fixture.nativeElement.querySelector('.modal-card-full-height')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.modal-body-scroll')).not.toBeNull();
  });

  it('rejects external CSVs exceeding YOTARA_IMPORT_MAX_ROWS on select without entering the mapper', async () => {
    const header = 'Title,Priority';
    const rows = Array.from({ length: YOTARA_IMPORT_MAX_ROWS }, (_, i) => `Task ${i},high`);
    const csv = [header, ...rows].join('\n');

    await component.processFile(new File([csv], 'huge.csv', { type: 'text/csv' }));
    fixture.detectChanges();

    expect(component.step()).toBe('select');
    expect(component.fileError()).toContain('20,000-row limit');
    expect(component.tableRows().length).toBe(0);
  });

  it('allows Todoist CSVs with >10,000 raw rows when skipped rows keep tasks under the limit', async () => {
    const header = 'TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,AUTHOR,RESPONSIBLE,DATE,DATE_LANG';
    const noteRows = Array.from(
      { length: YOTARA_IMPORT_MAX_TASKS + 5 },
      (_, i) => `note,Ignored note ${i},,,,,,,,`,
    );
    const csv = [header, ...noteRows, 'task,Real task,,4,1,,,,'].join('\n');

    await component.processFile(new File([csv], 'todoist-notes.csv', { type: 'text/csv' }));
    fixture.detectChanges();

    expect(component.step()).toBe('map');

    (
      fixture.nativeElement.querySelector('.footer-actions .primary-button') as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    expect(component.step()).toBe('preview');
    expect(component.parsed()?.tasks.length).toBe(1);
    expect(component.parsed()?.tasks[0]?.title).toBe('Real task');
  });

  it('preserves pinned synthesized-entity summaries in previewWarnings when warnings exceed the cap', async () => {
    const header = 'Type,ID,Title,Status,Priority,Completed,Due Date,Parent Task ID,Project';
    const rows = Array.from(
      { length: 30 },
      (_, i) =>
        `task,t-${i},Task ${i},inbox,medium,No,bad-date-${i},missing-parent-${i},${i === 0 ? 'MissingProj' : ''}`,
    );
    const csv = [header, ...rows].join('\n');

    await component.processFile(new File([csv], 'warnings.csv', { type: 'text/csv' }));
    fixture.detectChanges();

    expect(component.step()).toBe('preview');
    expect(component.previewWarnings().length).toBe(YOTARA_IMPORT_MAX_WARNINGS + 1);
    expect(component.previewWarnings()).toContain(
      'synthesized missing project "MissingProj" referenced without a project row.',
    );
    expect(component.previewWarnings()[YOTARA_IMPORT_MAX_WARNINGS]).toBe('+ 36 more warnings');
  });

  it('retains idempotencyKey when returning from preview to map without changing compiled output, and mints a new key on change', async () => {
    const submittedKeys: string[] = [];
    taskServiceSpy.importData.and.callFake(async (payload: YotaraImportPayload) => {
      submittedKeys.push(payload.idempotencyKey);
      if (submittedKeys.length === 1) {
        throw new HttpErrorResponse({
          status: 504,
          error: { message: 'Gateway timeout' },
        });
      }
      return defaultResult;
    });

    const csv = ['Title,Priority', 'Alpha,high'].join('\n');
    await component.processFile(new File([csv], 'external.csv', { type: 'text/csv' }));
    fixture.detectChanges();

    const continueBtn = () =>
      fixture.nativeElement.querySelector('.footer-actions .primary-button') as HTMLButtonElement;
    continueBtn().click();
    fixture.detectChanges();
    expect(component.step()).toBe('preview');

    // First submit fails (e.g. timeout after commit).
    continueBtn().click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(component.step()).toBe('preview');

    // Back to mapping -> Continue to preview without changes: must reuse the same key.
    const backBtn = fixture.nativeElement.querySelector(
      '.file-bar .secondary-button',
    ) as HTMLButtonElement;
    backBtn.click();
    fixture.detectChanges();
    expect(component.step()).toBe('map');

    continueBtn().click();
    fixture.detectChanges();
    expect(component.step()).toBe('preview');

    continueBtn().click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(submittedKeys.length).toBe(2);
    expect(submittedKeys[0]).toBe(submittedKeys[1]);

    // Changing defaultProject alters the compiled payload, so a fresh key must be minted.
    component.open = false;
    component.ngOnChanges({
      open: {
        currentValue: false,
        previousValue: true,
        firstChange: false,
        isFirstChange: () => false,
      },
    });
    component.open = true;
    component.ngOnChanges({
      open: {
        currentValue: true,
        previousValue: false,
        firstChange: false,
        isFirstChange: () => false,
      },
    });
    fixture.detectChanges();

    await component.processFile(new File([csv], 'external2.csv', { type: 'text/csv' }));
    fixture.detectChanges();
    continueBtn().click();
    fixture.detectChanges();
    const keysRound2: string[] = [];
    taskServiceSpy.importData.and.callFake(async (payload: YotaraImportPayload) => {
      keysRound2.push(payload.idempotencyKey);
      if (keysRound2.length === 1) {
        throw new HttpErrorResponse({ status: 500, error: { message: 'Err' } });
      }
      return defaultResult;
    });
    continueBtn().click();
    await fixture.whenStable();
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector('.file-bar .secondary-button') as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    const defaultProjInput = fixture.nativeElement.querySelector(
      'input[aria-label="Default project"]',
    ) as HTMLInputElement;
    defaultProjInput.value = 'Work';
    defaultProjInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    continueBtn().click();
    fixture.detectChanges();
    continueBtn().click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(keysRound2.length).toBe(2);
    expect(keysRound2[0]).not.toBe(keysRound2[1]);
  });

  it('moves focus to the modal title heading across step transitions', async () => {
    const csv = ['Title,Priority', 'Alpha,high'].join('\n');
    await component.processFile(new File([csv], 'focus.csv', { type: 'text/csv' }));
    fixture.detectChanges();
    await Promise.resolve();

    const modalTitleEl = fixture.nativeElement.querySelector('.modal-header h2') as HTMLElement;
    expect(component.step()).toBe('map');
    expect(document.activeElement).toBe(modalTitleEl);

    const continueBtn = fixture.nativeElement.querySelector(
      '.footer-actions .primary-button',
    ) as HTMLButtonElement;
    continueBtn.click();
    fixture.detectChanges();
    await Promise.resolve();
    expect(component.step()).toBe('preview');
    expect(document.activeElement).toBe(modalTitleEl);

    (
      fixture.nativeElement.querySelector('.footer-actions .primary-button') as HTMLButtonElement
    ).click();
    await fixture.whenStable();
    fixture.detectChanges();
    await Promise.resolve();
    expect(component.step()).toBe('done');
    expect(document.activeElement).toBe(modalTitleEl);
  });

  it('merges overflowed client warnings and server warnings in doneWarnings for plural and singular hidden counts', async () => {
    taskServiceSpy.importData.and.resolveTo({
      ...defaultResult,
      warnings: ['Server warning 1'],
    });

    const header = 'Type,ID,Title,Status,Priority,Completed,Due Date,Parent Task ID,Project';
    const manyRows = Array.from(
      { length: 30 },
      (_, i) =>
        `task,t-${i},Task ${i},inbox,medium,No,bad-date-${i},missing-parent-${i},${i === 0 ? 'MissingProj' : ''}`,
    );
    await component.processFile(
      new File([[header, ...manyRows].join('\n')], 'many-warnings.csv', { type: 'text/csv' }),
    );
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector('.footer-actions .primary-button') as HTMLButtonElement
    ).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.step()).toBe('done');
    expect(component.allDoneWarningsCount()).toBe(62);
    expect(component.doneWarnings().length).toBe(YOTARA_IMPORT_MAX_WARNINGS + 1);
    expect(component.doneWarnings()).toContain('Server warning 1');
    expect(component.doneWarnings()[YOTARA_IMPORT_MAX_WARNINGS]).toBe('+ 37 more warnings');

    // Singular overflow case (+ 1 more warning) with zero server warnings.
    (
      fixture.nativeElement.querySelector('.footer-actions .primary-button') as HTMLButtonElement
    ).click();
    component.open = true;
    component.ngOnChanges({
      open: {
        currentValue: true,
        previousValue: false,
        firstChange: false,
        isFirstChange: () => false,
      },
    });
    fixture.detectChanges();

    taskServiceSpy.importData.and.resolveTo(defaultResult);
    const singleOverflowRows = Array.from(
      { length: 26 },
      (_, i) => `task,s-${i},Task ${i},inbox,medium,No,bad-date-${i},,`,
    );
    await component.processFile(
      new File([[header, ...singleOverflowRows].join('\n')], 'one-overflow.csv', {
        type: 'text/csv',
      }),
    );
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector('.footer-actions .primary-button') as HTMLButtonElement
    ).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(component.step()).toBe('done');
    expect(component.allDoneWarningsCount()).toBe(26);
    expect(component.doneWarnings()[YOTARA_IMPORT_MAX_WARNINGS]).toBe('+ 1 more warning');
  });

  it('skips focus effect when modal is closed and handles empty files, drag-drop, and payload cap', async () => {
    // Closing the modal before resetting step exercises the !this.open guard in the focus effect.
    const csv = [
      'Title,Priority,Completed,Labels,Due Date',
      'Alpha,Urgent,Done,a;b,01/02/2026',
    ].join('\n');
    await component.processFile(new File([csv], 'close-test.csv', { type: 'text/csv' }));
    fixture.detectChanges();
    expect(component.step()).toBe('map');

    component.open = false;
    (fixture.nativeElement.querySelector('.secondary-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(component.step()).toBe('select');

    component.open = true;
    component.ngOnChanges({
      open: {
        currentValue: true,
        previousValue: false,
        firstChange: false,
        isFirstChange: () => false,
      },
    });
    fixture.detectChanges();

    // Empty CSV rejection.
    await component.processFile(new File([''], 'empty.csv', { type: 'text/csv' }));
    fixture.detectChanges();
    expect(component.fileError()).toBe('CSV file is empty.');

    // Drag-and-drop handlers + resetToSelect button.
    const dropzone = fixture.nativeElement.querySelector('.dropzone') as HTMLElement;
    const dragOverEvent = new Event('dragover', { cancelable: true });
    dropzone.dispatchEvent(dragOverEvent);
    fixture.detectChanges();
    expect(dropzone.classList.contains('dropzone-active')).toBeTrue();

    dropzone.dispatchEvent(new Event('dragleave'));
    fixture.detectChanges();
    expect(dropzone.classList.contains('dropzone-active')).toBeFalse();

    const longSummary =
      'Very long task title exceeding forty-eight characters for sample truncation';
    const richCsv = [
      'Title;Status;Priority;Completed;Due Date;Labels',
      ...Array.from(
        { length: 7 },
        (_, i) => `${longSummary} ${i};unknown-${i};pri-${i};comp-${i};01/02/2026;work|home`,
      ),
    ].join('\n');
    const droppedFile = new File([richCsv], 'dropped.csv', { type: 'text/csv' });
    const dt = new DataTransfer();
    dt.items.add(droppedFile);
    const dropEvent = new Event('drop', { cancelable: true });
    Object.defineProperty(dropEvent, 'dataTransfer', { value: dt });
    dropzone.dispatchEvent(dropEvent);
    for (let i = 0; i < 20 && component.step() !== 'map'; i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    fixture.detectChanges();
    expect(component.step()).toBe('map');

    // Exercise mapper delimiter, date order, and label separator selects.
    const delimiterSelect = fixture.nativeElement.querySelector(
      'select[aria-label="Delimiter"]',
    ) as HTMLSelectElement;
    delimiterSelect.value = ';';
    delimiterSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    const dateOrderSelect = fixture.nativeElement.querySelector(
      'select[aria-label="Date order"]',
    ) as HTMLSelectElement;
    dateOrderSelect.value = 'DMY';
    dateOrderSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    const labelSepSelect = fixture.nativeElement.querySelector(
      'select[aria-label="Labels separator"]',
    ) as HTMLSelectElement;
    labelSepSelect.value = '|';
    labelSepSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    // Continue to preview, then use "Choose another file" (resetToSelect).
    (
      fixture.nativeElement.querySelector('.footer-actions .primary-button') as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    expect(component.step()).toBe('preview');

    const resetBtn = Array.from(
      fixture.nativeElement.querySelectorAll(
        '.file-bar .secondary-button',
      ) as NodeListOf<HTMLButtonElement>,
    ).find((btn) => btn.textContent?.includes('Choose another file'));
    resetBtn?.click();
    fixture.detectChanges();
    expect(component.step()).toBe('select');

    // Test file input change handler (onFileSelected) with a valid native CSV.
    const fileInput = fixture.nativeElement.querySelector('input.file-input') as HTMLInputElement;
    const nativeCsv = makeYotaraCsv([
      {
        id: 't-input',
        title: 'Selected via input',
        status: 'inbox',
        priority: 'medium',
        completed: false,
        labels: [],
        order: 0,
        simpleMode: false,
        permanentArchive: false,
        subtaskCount: 0,
        subtaskCompletedCount: 0,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
    const inputDt = new DataTransfer();
    inputDt.items.add(new File([nativeCsv], 'selected.csv', { type: 'text/csv' }));
    Object.defineProperty(fileInput, 'files', { value: inputDt.files, configurable: true });
    fileInput.dispatchEvent(new Event('change'));
    for (let i = 0; i < 20 && component.step() !== 'preview'; i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    fixture.detectChanges();
    expect(component.step()).toBe('preview');
  });
});
