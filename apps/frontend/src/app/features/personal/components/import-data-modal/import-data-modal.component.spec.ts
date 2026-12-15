import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  YOTARA_IMPORT_MAX_FILE_BYTES,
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

    await TestBed.configureTestingModule({
      imports: [ImportDataModalComponent],
      providers: [{ provide: TaskService, useValue: taskServiceSpy }],
    }).compileComponents();

    fixture = TestBed.createComponent(ImportDataModalComponent);
    component = fixture.componentInstance;
    component.open = true;
    fixture.detectChanges();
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

  it('parses a valid Yotara CSV into preview counts and caps warnings at 25', async () => {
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
    expect(component.parsed()?.warnings.length).toBe(28);
    expect(component.previewWarnings().length).toBe(YOTARA_IMPORT_MAX_WARNINGS + 1);
    expect(component.previewWarnings()[YOTARA_IMPORT_MAX_WARNINGS]).toContain('+ 3 more warnings');

    const warningItems = fixture.nativeElement.querySelectorAll('.warning-list li');
    expect(warningItems.length).toBe(YOTARA_IMPORT_MAX_WARNINGS + 1);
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

    const doneButton = fixture.nativeElement.querySelector(
      '.footer-actions .primary-button',
    ) as HTMLButtonElement;
    doneButton.click();
    fixture.detectChanges();

    expect(component.close.emit).toHaveBeenCalled();
    expect(component.step()).toBe('select');
    expect(component.parsed()).toBeNull();
  });
});
