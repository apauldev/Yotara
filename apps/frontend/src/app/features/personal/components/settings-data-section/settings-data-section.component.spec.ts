import { Router } from '@angular/router';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { Label, Project, ProjectSection, Task } from '@yotara/shared';
import { LabelService } from '../../../../core/services/label.service';
import { LogService } from '../../../../core/services/log.service';
import { ProjectService } from '../../../../core/services/project.service';
import { TaskService } from '../../../../core/services/task.service';
import { SettingsDataSectionComponent } from './settings-data-section.component';

const mockProjects: Project[] = [
  {
    id: 'proj-1',
    name: 'Work',
    kind: 'ongoing',
    sortOrder: 1,
    pinned: false,
    ownerId: 'user-1',
    createdAt: '',
    updatedAt: '',
    taskCount: 2,
    completedTaskCount: 1,
    openTaskCount: 1,
  },
  {
    id: 'proj-2',
    name: 'Personal',
    kind: 'ongoing',
    sortOrder: 2,
    pinned: false,
    ownerId: 'user-1',
    createdAt: '',
    updatedAt: '',
    taskCount: 1,
    completedTaskCount: 0,
    openTaskCount: 1,
  },
];

const mockLabels: Label[] = [
  {
    id: 'lbl-1',
    name: 'urgent',
    color: '#ff0000',
    icon: 'flame',
    pinned: false,
    userId: 'user-1',
    openTaskCount: 2,
    completedTaskCount: 1,
    totalTaskCount: 3,
    taskCount: 3,
  },
  {
    id: 'lbl-2',
    name: 'design',
    color: '#00ff00',
    icon: 'pen',
    pinned: false,
    userId: 'user-1',
    openTaskCount: 1,
    completedTaskCount: 0,
    totalTaskCount: 1,
    taskCount: 1,
  },
];

const mockSectionsByProject: Record<string, ProjectSection[]> = {
  'proj-1': [
    {
      id: 'sec-1',
      projectId: 'proj-1',
      name: 'In Progress',
      sortOrder: 0,
      taskCount: 1,
      completedTaskCount: 0,
      openTaskCount: 1,
      createdAt: '',
      updatedAt: '',
    },
  ],
  'proj-2': [],
};

const mockTasks: Task[] = [
  {
    id: 'task-1',
    title: 'Active task',
    status: 'inbox',
    priority: 'high',
    completed: false,
    order: 0,
    createdAt: '',
    updatedAt: '',
    dueDate: '2026-06-10',
    dueTime: '14:30',
    projectId: 'proj-1',
    sectionId: 'sec-1',
    labels: ['lbl-1'],
  },
  {
    id: 'task-2',
    title: 'Completed task',
    status: 'done',
    priority: 'medium',
    completed: true,
    order: 1,
    createdAt: '',
    updatedAt: '',
    projectId: 'proj-1',
    labels: [],
  },
  {
    id: 'task-3',
    title: 'Subtask',
    status: 'inbox',
    priority: 'low',
    completed: false,
    order: 2,
    createdAt: '',
    updatedAt: '',
    parentId: 'task-1',
    labels: [],
  },
  {
    id: 'task-4',
    title: 'Archived task',
    status: 'done',
    priority: 'low',
    completed: true,
    order: 3,
    createdAt: '',
    updatedAt: '',
    archivedAt: '2026-01-01T00:00:00.000Z',
    labels: [],
    description: 'Long description with markdown',
    recurrenceRule: { frequency: 'weekly', interval: 1 },
  },
  {
    id: 'task-5',
    title: 'Upcoming task',
    status: 'upcoming',
    priority: 'medium',
    completed: false,
    order: 4,
    createdAt: '',
    updatedAt: '',
    dueDate: '2026-06-15',
    projectId: 'proj-2',
    labels: ['lbl-1', 'lbl-2'],
    recurrenceRule: { frequency: 'daily', interval: 1 },
    subtaskCount: 1,
    subtaskCompletedCount: 0,
  },
];

describe('SettingsDataSectionComponent', () => {
  let fixture: ComponentFixture<SettingsDataSectionComponent>;
  let comp: SettingsDataSectionComponent;
  const originalCreateElement = document.createElement.bind(document);
  let projectsSignal: ReturnType<typeof signal<Project[]>>;
  let labelsSignal: ReturnType<typeof signal<Label[]>>;
  let createObjectURLSpy: jasmine.Spy;
  let anchor!: HTMLAnchorElement;
  let taskServiceMock: { fetchAllTasks: jasmine.Spy };
  let projectServiceMock: {
    projects: typeof projectsSignal;
    getProjectsByStatus: jasmine.Spy;
    getSections: jasmine.Spy;
  };
  let logServiceMock: { error: jasmine.Spy; warn: jasmine.Spy };

  function lastBlobContent(): Promise<string> {
    const blob = createObjectURLSpy.calls.mostRecent().args[0] as Blob;
    return blob.text();
  }

  function openExportOptions() {
    const summary = fixture.debugElement.query(By.css('.export-options-summary'));
    if (summary) {
      summary.nativeElement.click();
      fixture.detectChanges();
    }
  }

  beforeEach(async () => {
    projectsSignal = signal([...mockProjects]);
    labelsSignal = signal([...mockLabels]);

    createObjectURLSpy = spyOn(URL, 'createObjectURL').and.returnValue('blob:test');
    spyOn(URL, 'revokeObjectURL').and.returnValue();
    spyOn(document, 'createElement').and.callFake((tag: string) => {
      const el = originalCreateElement(tag);
      if (el instanceof HTMLAnchorElement) {
        anchor = el;
        spyOn(el, 'click');
      }
      return el;
    });

    taskServiceMock = {
      fetchAllTasks: jasmine.createSpy('fetchAllTasks').and.resolveTo([...mockTasks]),
    };
    projectServiceMock = {
      projects: projectsSignal,
      getProjectsByStatus: jasmine
        .createSpy('getProjectsByStatus')
        .and.callFake(() => Promise.resolve([...projectsSignal()])),
      getSections: jasmine
        .createSpy('getSections')
        .and.callFake((projectId: string) =>
          Promise.resolve(mockSectionsByProject[projectId] ?? []),
        ),
    };
    logServiceMock = {
      error: jasmine.createSpy('error'),
      warn: jasmine.createSpy('warn'),
    };

    await TestBed.configureTestingModule({
      imports: [SettingsDataSectionComponent],
      providers: [
        { provide: TaskService, useValue: taskServiceMock },
        { provide: ProjectService, useValue: projectServiceMock },
        { provide: LabelService, useValue: { labels: labelsSignal } },
        { provide: LogService, useValue: logServiceMock },
        {
          provide: Router,
          useValue: { navigate: jasmine.createSpy('navigate').and.resolveTo(true) },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SettingsDataSectionComponent);
    comp = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  describe('export data', () => {
    it('renders an Export button and triggers a unified CSV download', async () => {
      const btn = fixture.debugElement.query(By.css('button.export-button'))?.nativeElement as
        | HTMLButtonElement
        | undefined;
      expect(btn).toBeTruthy();
      expect(btn?.textContent?.trim()).toBe('Export');

      btn?.click();
      await fixture.whenStable();

      expect(anchor.download).toBe('yotara-export.csv');
      expect(anchor.click).toHaveBeenCalledTimes(1);
      expect(createObjectURLSpy).toHaveBeenCalled();
    });

    it('includes tasks, projects, sections, and labels in one CSV by default', async () => {
      await comp.exportData();
      const content = await lastBlobContent();
      const lines = content.trim().split('\n');

      // 5 tasks + 2 projects + 1 section + 2 labels = 10 data rows
      expect(lines.length - 1).toBe(10);
      expect(content).toContain('task,task-1,Active task');
      expect(content).toContain('Completed task');
      expect(content).toContain('Subtask');
      expect(content).toContain('Archived task');
      expect(content).toContain('Upcoming task');
      expect(content).toContain('project,proj-1,Work');
      expect(content).toContain('project,proj-2,Personal');
      expect(content).toContain('section,sec-1,In Progress');
      expect(content).toContain('label,lbl-1,urgent');
      expect(content).toContain('label,lbl-2,design');
    });

    it('excludes completed tasks when toggle is off', async () => {
      comp.includeCompleted.set(false);
      await comp.exportData();
      const content = await lastBlobContent();

      expect(content).toContain('Active task');
      expect(content).not.toContain('Completed task');
      expect(content).not.toContain('Archived task');
    });

    it('excludes subtasks when toggle is off', async () => {
      comp.includeSubtasks.set(false);
      await comp.exportData();
      const content = await lastBlobContent();
      const dataLines = content.trim().split('\n').slice(1);

      expect(content).toContain('Active task');
      expect(dataLines.find((l) => l.includes(',Subtask,'))).toBeUndefined();
    });

    it('excludes archived items and tasks inside archived projects when toggle is off', async () => {
      const archivedProject: Project = {
        ...mockProjects[0]!,
        id: 'proj-arch',
        name: 'Old Archive',
        archivedAt: '2026-02-01T00:00:00.000Z',
      };
      const taskInArchivedProject: Task = {
        ...mockTasks[0]!,
        id: 'task-in-arch-proj',
        title: 'Task inside archived project',
        projectId: 'proj-arch',
      };
      projectServiceMock.getProjectsByStatus.and.resolveTo([...mockProjects, archivedProject]);
      taskServiceMock.fetchAllTasks.and.resolveTo([...mockTasks, taskInArchivedProject]);

      comp.includeArchived.set(false);
      await comp.exportData();
      const content = await lastBlobContent();

      expect(projectServiceMock.getProjectsByStatus).toHaveBeenCalledWith('all');
      expect(content).toContain('Active task');
      expect(content).not.toContain('Archived task');
      expect(content).not.toContain('Old Archive');
      expect(content).not.toContain('Task inside archived project');
    });

    it('omits the description column when toggle is off', async () => {
      comp.includeDescriptions.set(false);
      await comp.exportData();

      const content = await lastBlobContent();
      expect(content).not.toContain('Description');
    });

    it('omits the recurrence column when toggle is off', async () => {
      comp.includeRecurrence.set(false);
      await comp.exportData();

      const content = await lastBlobContent();
      expect(content).not.toContain('Recurrence');
    });

    it('resolves project, section, dueTime, and label names on task rows', async () => {
      await comp.exportData();
      const content = await lastBlobContent();
      const lines = content.trim().split('\n');

      const activeTaskLine = lines.find((l) => l.includes(',Active task,'));
      expect(activeTaskLine).toBeTruthy();
      expect(activeTaskLine).toContain('Work');
      expect(activeTaskLine).toContain('In Progress');
      expect(activeTaskLine).toContain('14:30');

      const upcomingLine = lines.find((l) => l.includes(',Upcoming task,'));
      expect(upcomingLine).toBeTruthy();
      expect(upcomingLine).toContain('urgent; design');
    });

    it('writes a header row matching the toggled columns', async () => {
      comp.includeDescriptions.set(false);
      comp.includeRecurrence.set(false);
      await comp.exportData();

      const content = await lastBlobContent();
      const header = content.trim().split('\n')[0] ?? '';

      expect(header).toContain('Type');
      expect(header).toContain('ID');
      expect(header).toContain('Title');
      expect(header).not.toContain('Description');
      expect(header).toContain('Status');
      expect(header).toContain('Priority');
      expect(header).toContain('Completed');
      expect(header).toContain('Due Date');
      expect(header).toContain('Due Time');
      expect(header).toContain('Project');
      expect(header).toContain('Section');
      expect(header).toContain('Labels');
      expect(header).toContain('Parent Task ID');
      expect(header).toContain('Subtasks');
      expect(header).toContain('Subtasks Done');
      expect(header).not.toContain('Recurrence');
      expect(header).toContain('Simple Mode');
      expect(header).toContain('Color');
      expect(header).toContain('Icon');
      expect(header).toContain('Project Kind');
      expect(header).toContain('Pinned');
      expect(header).toContain('Total Tasks');
      expect(header).toContain('Completed Tasks');
      expect(header).toContain('Open Tasks');
      expect(header).toContain('Order');
      expect(header).toContain('Archived At');
      expect(header).toContain('Created At');
      expect(header).toContain('Updated At');
    });

    it('formats the completed column as Yes/No', async () => {
      await comp.exportData();
      const content = await lastBlobContent();
      const lines = content.trim().split('\n');

      const headerCols = (lines[0] ?? '').replace(/^\uFEFF/, '').split(',');
      const completedIdx = headerCols.indexOf('Completed');
      const activeLine = lines.find((l) => l.includes(',Active task,'));
      const completedLine = lines.find((l) => l.includes(',Completed task,'));

      expect(completedIdx).toBeGreaterThan(-1);
      expect(activeLine).toBeTruthy();
      expect(completedLine).toBeTruthy();

      expect(activeLine?.split(',')[completedIdx]).toBe('No');
      expect(completedLine?.split(',')[completedIdx]).toBe('Yes');
    });

    it('shows an inline error and clears isExporting if fetching data fails', async () => {
      taskServiceMock.fetchAllTasks.and.rejectWith(new Error('network down'));

      await comp.exportData();
      fixture.detectChanges();

      expect(comp.isExporting()).toBeFalse();
      expect(comp.exportError()).toBe('Could not export your data right now. Please try again.');
      expect(anchor.click).not.toHaveBeenCalled();
    });

    it('still exports CSV with a warning if one project section fetch fails', async () => {
      projectServiceMock.getSections.and.callFake((projectId: string) =>
        projectId === 'proj-1' ? Promise.reject(new Error('section error')) : Promise.resolve([]),
      );

      await comp.exportData();
      fixture.detectChanges();

      expect(anchor.download).toBe('yotara-export.csv');
      expect(anchor.click).toHaveBeenCalledTimes(1);
      expect(comp.exportWarning()).toBe(
        'Exported CSV, but sections (and task section names) for some projects could not be loaded.',
      );
      expect(comp.exportError()).toBe('');
      expect(logServiceMock.warn).toHaveBeenCalled();
    });

    it('fetches all projects including archived when includeArchived is enabled', async () => {
      const archivedProject: Project = {
        ...mockProjects[0]!,
        id: 'proj-arch',
        name: 'Old Archive',
        archivedAt: '2026-02-01T00:00:00.000Z',
      };
      projectServiceMock.getProjectsByStatus.and.resolveTo([...mockProjects, archivedProject]);

      await comp.exportData();
      const content = await lastBlobContent();

      expect(projectServiceMock.getProjectsByStatus).toHaveBeenCalledWith('all');
      expect(content).toContain('project,proj-arch,Old Archive');
    });
  });

  describe('export options toggles', () => {
    it('labels the collapsible disclosure as Advanced options', () => {
      const summary = fixture.debugElement.query(By.css('.export-options-summary'))
        ?.nativeElement as HTMLElement | undefined;
      expect(summary?.textContent?.trim()).toBe('Advanced options');
    });

    it('renders five toggle checkboxes when expanded', () => {
      openExportOptions();
      const checkboxes = fixture.debugElement.queryAll(
        By.css('.export-checkbox input[type="checkbox"]'),
      );
      expect(checkboxes.length).toBe(5);
    });

    it('defaults all toggles to checked', () => {
      openExportOptions();
      const checkboxes = fixture.debugElement.queryAll(
        By.css('.export-checkbox input[type="checkbox"]'),
      );
      for (const cb of checkboxes) {
        expect(cb.nativeElement.checked).toBeTrue();
      }
    });

    it('clicking a toggle updates the component signal', () => {
      openExportOptions();
      const checkboxes = fixture.debugElement.queryAll(
        By.css('.export-checkbox input[type="checkbox"]'),
      );

      checkboxes[0]!.nativeElement.click();
      fixture.detectChanges();
      expect(comp.includeCompleted()).toBeFalse();

      checkboxes[1]!.nativeElement.click();
      fixture.detectChanges();
      expect(comp.includeSubtasks()).toBeFalse();

      checkboxes[2]!.nativeElement.click();
      fixture.detectChanges();
      expect(comp.includeDescriptions()).toBeFalse();
    });

    it('checkboxes reflect signal state after programmatic toggle', () => {
      comp.includeCompleted.set(false);
      comp.includeArchived.set(false);
      fixture.detectChanges();

      openExportOptions();
      const checkboxes = fixture.debugElement.queryAll(
        By.css('.export-checkbox input[type="checkbox"]'),
      );
      expect(checkboxes[0]!.nativeElement.checked).toBeFalse();
      expect(checkboxes[3]!.nativeElement.checked).toBeFalse();
      expect(checkboxes[1]!.nativeElement.checked).toBeTrue();
    });
  });

  describe('import modal trigger', () => {
    it('renders an Import button, Experimental badge, and opens the import modal when clicked', () => {
      const badge = fixture.debugElement.query(By.css('.experimental-badge'))?.nativeElement as
        | HTMLElement
        | undefined;
      expect(badge?.textContent?.trim()).toBe('Experimental');

      const importBtn = fixture.debugElement.query(By.css('.import-button'))?.nativeElement as
        | HTMLButtonElement
        | undefined;
      expect(importBtn).toBeTruthy();
      expect(importBtn?.textContent?.trim()).toBe('Import');
      expect(comp.isImportOpen()).toBeFalse();

      importBtn?.click();
      fixture.detectChanges();

      expect(comp.isImportOpen()).toBeTrue();
      const modalTitle = fixture.nativeElement.querySelector(
        'app-import-data-modal h2',
      ) as HTMLElement | null;
      expect(modalTitle?.textContent?.trim()).toBe('Import CSV data');
    });
  });
});
