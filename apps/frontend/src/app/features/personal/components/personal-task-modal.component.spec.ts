import { signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { By } from '@angular/platform-browser';
import { provideMarkdown } from 'ngx-markdown';
import { DateTime } from 'luxon';
import { Label, Project, Task } from '@yotara/shared';
import { LabelService } from '../../../core/services/label.service';
import { PreferencesStore } from '../../../core/services/preferences-store.service';
import { TaskService } from '../../../core/services/task.service';
import { DatePickerComponent } from '../../../shared/ui/date-picker/date-picker.component';
import type { DueDateDraft } from '../utils/due-date-draft';
import { PersonalTaskModalComponent } from './personal-task-modal.component';

const testLabel: Label = {
  id: 'label-1',
  name: 'Urgent',
  color: '#d44d3c',
  icon: 'flame',
  pinned: false,
  userId: 'user-1',
};

const inferredDateDraft: DueDateDraft = {
  value: '2026-10-02',
  dueTime: null,
  source: 'inferred',
  matchedText: 'Friday',
  matchStart: 9,
  matchEnd: 15,
};

describe('PersonalTaskModalComponent', () => {
  let component: PersonalTaskModalComponent;
  let fixture: ComponentFixture<PersonalTaskModalComponent>;
  let createLabelSpy: jasmine.Spy;
  let refreshLabelsSpy: jasmine.Spy;

  beforeEach(async () => {
    createLabelSpy = jasmine.createSpy('createLabel');
    refreshLabelsSpy = jasmine.createSpy('refresh');
    const labelsSignal = signal([testLabel]);

    await TestBed.configureTestingModule({
      imports: [PersonalTaskModalComponent],
      providers: [
        provideMarkdown(),
        {
          provide: LabelService,
          useValue: {
            labels: labelsSignal,
            labelById: () => new Map(labelsSignal().map((label) => [label.id, label])),
            createLabel: createLabelSpy,
            refresh: refreshLabelsSpy,
          },
        },
        {
          // Editing an existing task loads its subtasks; without this stub the
          // modal issues a real HTTP request that never settles in the test.
          provide: TaskService,
          useValue: {
            fetchSubtasks: jasmine.createSpy('fetchSubtasks').and.resolveTo([]),
            updateTask: jasmine.createSpy('updateTask').and.resolveTo(undefined),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PersonalTaskModalComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  describe('Form Validation', () => {
    describe('Title Validation', () => {
      it('should show error when title is empty', () => {
        component['draftTitle'].set('');
        const isValid = component['validateTitle']();

        expect(isValid).toBe(false);
        expect(component['titleError']()).toBe('Title is required');
      });

      it('should show error when title is only whitespace', () => {
        component['draftTitle'].set('   ');
        const isValid = component['validateTitle']();

        expect(isValid).toBe(false);
        expect(component['titleError']()).toBe('Title is required');
      });

      it('should show error when title exceeds 200 characters', () => {
        const longTitle = 'a'.repeat(201);
        component['draftTitle'].set(longTitle);
        const isValid = component['validateTitle']();

        expect(isValid).toBe(false);
        expect(component['titleError']()).toBe('Title must be less than 200 characters');
      });

      it('should pass validation when title is valid', () => {
        component['draftTitle'].set('My Task');
        const isValid = component['validateTitle']();

        expect(isValid).toBe(true);
        expect(component['titleError']()).toBeNull();
      });

      it('should pass validation when title is at maximum length (200 characters)', () => {
        const maxTitle = 'a'.repeat(200);
        component['draftTitle'].set(maxTitle);
        const isValid = component['validateTitle']();

        expect(isValid).toBe(true);
        expect(component['titleError']()).toBeNull();
      });

      it('should clear error message on valid title', () => {
        component['draftTitle'].set('');
        component['validateTitle']();
        expect(component['titleError']()).toBe('Title is required');

        component['draftTitle'].set('Valid Title');
        component['validateTitle']();
        expect(component['titleError']()).toBeNull();
      });
    });

    describe('Due Date Validation', () => {
      it('should not require due date in simple mode', () => {
        component['draftSimpleMode'].set(true);
        const isValid = component['validateDueDate']();

        expect(isValid).toBe(true);
        expect(component['dueDateError']()).toBeNull();
      });

      it('should allow empty due date when not in simple mode', () => {
        component['draftSimpleMode'].set(false);
        component['draftDueDate'].set('');
        const isValid = component['validateDueDate']();

        expect(isValid).toBe(true);
        expect(component['dueDateError']()).toBeNull();
      });

      it('should validate valid date format', () => {
        component['draftSimpleMode'].set(false);
        component['draftDueDate'].set('2025-12-25');
        const isValid = component['validateDueDate']();

        expect(isValid).toBe(true);
        expect(component['dueDateError']()).toBeNull();
      });

      it('should show error for invalid date format', () => {
        component['draftSimpleMode'].set(false);
        component['draftDueDate'].set('invalid-date');
        const isValid = component['validateDueDate']();

        expect(isValid).toBe(false);
        expect(component['dueDateError']()).toBe('Please enter a valid date');
      });

      it('should clear error when valid date is entered', () => {
        component['draftSimpleMode'].set(false);
        component['draftDueDate'].set('invalid');
        component['validateDueDate']();
        expect(component['dueDateError']()).toBe('Please enter a valid date');

        component['draftDueDate'].set('2025-12-25');
        component['validateDueDate']();
        expect(component['dueDateError']()).toBeNull();
      });
    });

    describe('Description Validation', () => {
      it('should allow empty description', () => {
        component['draftDescription'].set('');
        const isValid = component['validateDescription']();

        expect(isValid).toBe(true);
        expect(component['descriptionError']()).toBeNull();
      });

      it('should allow description with content', () => {
        component['draftDescription'].set('My description');
        const isValid = component['validateDescription']();

        expect(isValid).toBe(true);
        expect(component['descriptionError']()).toBeNull();
      });
    });

    describe('Form Validation (All Fields)', () => {
      it('should fail when title is empty', () => {
        component['draftTitle'].set('');
        component['draftDueDate'].set('2025-12-25');
        const isValid = component['validateForm']();

        expect(isValid).toBe(false);
      });

      it('should fail when due date is invalid', () => {
        component['draftTitle'].set('My Task');
        component['draftSimpleMode'].set(false);
        component['draftDueDate'].set('invalid-date');
        const isValid = component['validateForm']();

        expect(isValid).toBe(false);
      });

      it('should pass when all fields are valid', () => {
        component['draftTitle'].set('My Task');
        component['draftSimpleMode'].set(true);
        const isValid = component['validateForm']();

        expect(isValid).toBe(true);
      });

      it('should pass with valid title and date', () => {
        component['draftTitle'].set('My Task');
        component['draftSimpleMode'].set(false);
        component['draftDueDate'].set('2025-12-25');
        const isValid = component['validateForm']();

        expect(isValid).toBe(true);
      });
    });

    describe('Submit Behavior', () => {
      it('should not emit save event when validation fails', () => {
        spyOn(component['save'], 'emit');

        component['draftTitle'].set('');
        component['submit']();

        expect(component['save'].emit).not.toHaveBeenCalled();
      });

      it('should emit save event when validation passes', () => {
        spyOn(component['save'], 'emit');

        component['draftTitle'].set('New Task');
        component['submit']();

        expect(component['save'].emit).toHaveBeenCalledWith(
          jasmine.objectContaining({
            mode: 'create',
          }),
        );
      });

      it('includes the assigned section in the saved payload', () => {
        const saveSpy = spyOn(component['save'], 'emit');
        component.sections = [
          {
            id: 'section-1',
            projectId: 'project-1',
            name: 'Planning',
            sortOrder: 0,
            taskCount: 0,
            completedTaskCount: 0,
            openTaskCount: 0,
            createdAt: '2026-04-01T00:00:00Z',
            updatedAt: '2026-04-01T00:00:00Z',
          },
        ];
        component['draftTitle'].set('New Task');
        component['draftProjectId'].set('project-1');
        component['draftSectionId'].set('section-1');
        component['submit']();

        expect(saveSpy).toHaveBeenCalledWith(
          jasmine.objectContaining({
            mode: 'create',
            payload: jasmine.objectContaining({ projectId: 'project-1', sectionId: 'section-1' }),
          }),
        );
      });

      it('should show validation error on submit with empty title', () => {
        component['draftTitle'].set('');
        component['submit']();

        expect(component['titleError']()).toBe('Title is required');
      });
    });
  });

  describe('Error Clearing', () => {
    it('should clear errors when modal hydrates with new task', () => {
      component['draftTitle'].set('');
      component['validateTitle']();
      expect(component['titleError']()).toBe('Title is required');

      // Simulate opening with a task
      fixture.componentRef.setInput('task', {
        id: '1',
        title: 'Existing Task',
        description: '',
        status: 'inbox',
        priority: 'medium',
        completed: false,
        simpleMode: true,
        order: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      fixture.detectChanges();

      expect(component['titleError']()).toBeNull();
    });

    it('does not wipe in-progress drafts when late inputs arrive', () => {
      fixture.componentRef.setInput('open', true);
      fixture.detectChanges();

      component['draftTitle'].set('In-progress title');
      component['draftPriority'].set('high');
      component['showAdvanced'].set(true);

      // Late-arriving projects must not rehydrate and wipe drafts.
      fixture.componentRef.setInput('projects', [
        { id: 'project-1', name: 'Launch Plan' } as Project,
      ]);
      fixture.detectChanges();

      expect(component['draftTitle']()).toBe('In-progress title');
      expect(component['draftPriority']()).toBe('high');
      expect(component['showAdvanced']()).toBe(true);
    });
  });

  describe('Completion Toggle', () => {
    it('should render a Font Awesome icon for the completion toggle', () => {
      component.open = true;
      fixture.detectChanges();

      const checkbox = fixture.debugElement.query(By.css('.checkbox-control'));
      expect(checkbox).toBeTruthy();
      expect(checkbox.nativeElement.querySelector('.checkbox-box')).toBeTruthy();
    });
  });

  describe('Modal shell', () => {
    it('uses app-modal with the full-height layout and forwards close', () => {
      component.open = true;
      fixture.detectChanges();

      const modal = fixture.debugElement.query(By.css('app-modal'));
      expect(modal).toBeTruthy();
      expect(modal.componentInstance.layout).toBe('full-height');
      expect(modal.componentInstance.open).toBe(true);

      const closeSpy = spyOn(component.close, 'emit');
      modal.componentInstance.close.emit();

      expect(closeSpy).toHaveBeenCalled();
    });

    it('delegates the overlay shell to app-modal instead of a custom shell', () => {
      component.open = true;
      fixture.detectChanges();

      // One shared overlay shell (from app-modal), not a task-local one.
      expect(fixture.debugElement.queryAll(By.css('app-modal')).length).toBe(1);
      expect(fixture.debugElement.query(By.css('.task-layout'))).toBeTruthy();
      // Legacy custom shell internals are gone.
      expect(fixture.debugElement.query(By.css('.modal-main'))).toBeFalsy();
      expect(fixture.debugElement.query(By.css('.modal-sidebar'))).toBeFalsy();
      expect(fixture.debugElement.query(By.css('.sidebar-scroll'))).toBeFalsy();
    });

    it('keeps an explicit desktop two-pane composition with a projected footer', () => {
      component.open = true;
      fixture.detectChanges();

      expect(fixture.debugElement.query(By.css('.task-main'))).toBeTruthy();
      expect(fixture.debugElement.query(By.css('.task-details'))).toBeTruthy();

      const footer = fixture.debugElement.query(By.css('[modal-footer]'));
      expect(footer).toBeTruthy();
      expect(footer.nativeElement.querySelector('.primary-button')).toBeTruthy();
      expect(footer.nativeElement.querySelector('.secondary-button')).toBeTruthy();
    });

    it('focuses the title input via data-autofocus without native autofocus', () => {
      component.open = true;
      fixture.detectChanges();

      const titleInput = fixture.debugElement.query(By.css('input[name="taskTitle"]'));
      expect(titleInput.nativeElement.hasAttribute('autofocus')).toBe(false);
      expect(titleInput.nativeElement.hasAttribute('data-autofocus')).toBe(true);

      // The shared modal honors data-autofocus in one step; onModalOpened is an
      // idempotent fallback onto the same element.
      expect(document.activeElement).toBe(titleInput.nativeElement);

      component['subtaskEntryMode'].set(true);
      fixture.detectChanges();

      const subtaskInput = fixture.debugElement.query(By.css('.subtask-entry input'));
      expect(subtaskInput.nativeElement.hasAttribute('autofocus')).toBe(false);
    });

    it('does not close on document-level Escape (handled locally by app-modal)', () => {
      component.open = true;
      fixture.detectChanges();

      const closeSpy = spyOn(component.close, 'emit');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

      expect(closeSpy).not.toHaveBeenCalled();
    });

    it('opens and focuses the label picker with the L shortcut', fakeAsync(() => {
      component.open = true;
      fixture.detectChanges();

      fixture.nativeElement.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'l', bubbles: true }),
      );
      flushMicrotasks();
      fixture.detectChanges();

      const labelSearch = fixture.debugElement.query(By.css('.label-picker-search'));
      expect(labelSearch).toBeTruthy();
      expect(document.activeElement).toBe(labelSearch.nativeElement);
    }));

    it('does not hijack L while typing in a text field', fakeAsync(() => {
      component.open = true;
      fixture.detectChanges();

      const titleInput = fixture.debugElement.query(By.css('input[name="taskTitle"]'));
      titleInput.nativeElement.focus();
      titleInput.nativeElement.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'l', bubbles: true }),
      );
      flushMicrotasks();
      fixture.detectChanges();

      expect(document.activeElement).toBe(titleInput.nativeElement);
    }));

    it('submits the modal on Mod+Enter inside a text field without triggering subtask add', () => {
      component.open = true;
      fixture.detectChanges();

      const saveSpy = spyOn(component.save, 'emit');
      const titleInput = fixture.debugElement.query(By.css('input[name="taskTitle"]'));
      titleInput.nativeElement.value = 'Ship shortcuts';
      titleInput.nativeElement.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      const isMac = /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent);
      titleInput.nativeElement.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          metaKey: isMac,
          ctrlKey: !isMac,
          bubbles: true,
          cancelable: true,
        }),
      );

      expect(saveSpy).toHaveBeenCalledTimes(1);
    });

    it('respects keyboardShortcutsEnabled=false for both Mod+Enter and L', fakeAsync(() => {
      const prefs = TestBed.inject(PreferencesStore);
      prefs.setKeyboardShortcutsEnabled(false);

      component.open = true;
      fixture.detectChanges();

      const saveSpy = spyOn(component.save, 'emit');
      const titleInput = fixture.debugElement.query(By.css('input[name="taskTitle"]'));
      titleInput.nativeElement.value = 'Ship shortcuts';
      titleInput.nativeElement.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      const isMac = /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent);
      titleInput.nativeElement.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          metaKey: isMac,
          ctrlKey: !isMac,
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(saveSpy).not.toHaveBeenCalled();

      fixture.nativeElement.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'l', bubbles: true }),
      );
      flushMicrotasks();
      fixture.detectChanges();

      expect(component['showAdvanced']()).toBeFalse();
      prefs.setKeyboardShortcutsEnabled(true);
    }));

    it('submits on Mod+Enter inside label search without toggling a label, and ignores Mod+Shift+Enter', () => {
      component.open = true;
      fixture.detectChanges();

      const titleInput = fixture.debugElement.query(By.css('input[name="taskTitle"]'));
      titleInput.nativeElement.value = 'Capture phase save';
      titleInput.nativeElement.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      const labelSearch = fixture.debugElement.query(By.css('.label-picker-search'));
      const saveSpy = spyOn(component.save, 'emit');
      const isMac = /mac|iphone|ipad|ipod/i.test(navigator.platform || navigator.userAgent);

      labelSearch.nativeElement.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          metaKey: isMac,
          ctrlKey: !isMac,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(saveSpy).not.toHaveBeenCalled();

      labelSearch.nativeElement.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          metaKey: isMac,
          ctrlKey: !isMac,
          bubbles: true,
          cancelable: true,
        }),
      );
      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(component['draftLabels']()).toEqual([]);
    });
  });

  describe('Field labeling', () => {
    it('should label the project select', () => {
      component.open = true;
      fixture.detectChanges();

      const projectLabel = fixture.debugElement.query(By.css('label[for="task-project"]'));
      const projectSelect = fixture.debugElement.query(By.css('#task-project'));

      expect(projectLabel.nativeElement.textContent).toContain('Project');
      expect(projectSelect).toBeTruthy();
    });

    it('should label the status select', () => {
      component.open = true;
      fixture.detectChanges();

      const statusLabel = fixture.debugElement.query(By.css('label[for="task-status"]'));
      const statusSelect = fixture.debugElement.query(By.css('#task-status'));

      expect(statusLabel.nativeElement.textContent).toContain('Status');
      expect(statusSelect).toBeTruthy();
    });

    it('should not nest labels in the completion toggle', () => {
      component.open = true;
      fixture.detectChanges();

      const completionToggle = fixture.debugElement.query(By.css('.toggle-row'));
      expect(completionToggle.nativeElement.querySelectorAll('label').length).toBe(0);
    });
  });

  describe('Project selection and filed status', () => {
    const launchPlan = {
      id: 'project-1',
      name: 'Launch Plan',
      ownerId: 'user-1',
      taskCount: 0,
      completedTaskCount: 0,
      openTaskCount: 0,
      createdAt: '2026-04-01T10:00:00.000Z',
      updatedAt: '2026-04-01T10:00:00.000Z',
    } as Project;
    const personal = { ...launchPlan, id: 'project-2', name: 'Personal' };

    function openCreateTask(initialProjectId: string | null) {
      fixture.componentRef.setInput('projects', [launchPlan, personal]);
      fixture.componentRef.setInput('initialProjectId', initialProjectId);
      fixture.componentRef.setInput('open', true);
      fixture.detectChanges();
    }

    it('starts a create draft with no project and offers an explicit No project option', () => {
      openCreateTask(null);

      expect(component['draftProjectId']()).toBeNull();
      const options = fixture.debugElement.queryAll(By.css('#task-project option'));
      expect(options[0].nativeElement.textContent).toContain('No project');
    });

    it('uses the contextual project for a create draft when one is supplied', () => {
      openCreateTask('project-2');

      expect(component['draftProjectId']()).toBe('project-2');
    });

    it('seeds the project picker from an inline @token in the initial title', () => {
      fixture.componentRef.setInput('projects', [launchPlan, personal]);
      fixture.componentRef.setInput('initialTitle', 'Prepare slides @personal');
      fixture.componentRef.setInput('open', true);
      fixture.detectChanges();

      expect(component['draftTitle']()).toBe('Prepare slides');
      expect(component['draftProjectId']()).toBe('project-2');
    });

    it('gives the inline @token precedence over the contextual project on create', () => {
      fixture.componentRef.setInput('projects', [launchPlan, personal]);
      fixture.componentRef.setInput('initialProjectId', 'project-1');
      fixture.componentRef.setInput('initialTitle', 'Prepare slides @personal');
      fixture.componentRef.setInput('open', true);
      fixture.detectChanges();

      expect(component['draftProjectId']()).toBe('project-2');
    });

    it('keeps an unresolved @token in the title and does not seed a project from it', () => {
      fixture.componentRef.setInput('projects', [launchPlan, personal]);
      fixture.componentRef.setInput('initialTitle', 'Call @Nobody');
      fixture.componentRef.setInput('open', true);
      fixture.detectChanges();

      expect(component['draftTitle']()).toBe('Call @Nobody');
      expect(component['draftProjectId']()).toBeNull();
    });

    it('files a token-seeded draft into the parsed project on save', () => {
      fixture.componentRef.setInput('projects', [launchPlan, personal]);
      fixture.componentRef.setInput('initialTitle', 'Prepare slides @personal');
      fixture.componentRef.setInput('open', true);
      fixture.detectChanges();

      const saveSpy = spyOn(component['save'], 'emit');
      component['submit']();

      expect(saveSpy).toHaveBeenCalledWith(
        jasmine.objectContaining({
          mode: 'create',
          payload: jasmine.objectContaining({ projectId: 'project-2', title: 'Prepare slides' }),
        }),
      );
    });

    it('never re-parses or rewrites tokens when editing an existing task', () => {
      fixture.componentRef.setInput('projects', [launchPlan, personal]);
      fixture.componentRef.setInput('task', {
        id: 'task-1',
        title: 'Filed @personal task',
        description: '',
        status: 'inbox',
        priority: 'medium',
        completed: false,
        simpleMode: true,
        order: 0,
        createdAt: '2026-04-18T08:00:00.000Z',
        updatedAt: '2026-04-18T08:00:00.000Z',
        projectId: 'project-1',
      } as Task);
      fixture.componentRef.setInput('open', true);
      fixture.detectChanges();

      expect(component['draftTitle']()).toBe('Filed @personal task');
      expect(component['draftProjectId']()).toBe('project-1');
    });

    it('hydrates an edited task from its own project only', () => {
      fixture.componentRef.setInput('projects', [launchPlan, personal]);
      fixture.componentRef.setInput('initialProjectId', 'project-2');
      fixture.componentRef.setInput('task', {
        id: 'task-1',
        title: 'Filed task',
        description: '',
        status: 'inbox',
        priority: 'medium',
        completed: false,
        simpleMode: true,
        order: 0,
        createdAt: '2026-04-18T08:00:00.000Z',
        updatedAt: '2026-04-18T08:00:00.000Z',
        projectId: 'project-1',
      } as Task);
      fixture.componentRef.setInput('open', true);
      fixture.detectChanges();

      expect(component['draftProjectId']()).toBe('project-1');
    });

    it('preserves an explicit No project over the contextual project on create', () => {
      openCreateTask('project-2');
      const saveSpy = spyOn(component['save'], 'emit');
      component['draftTitle'].set('Unfiled task');
      component['draftProjectId'].set(null);

      component['submit']();

      expect(saveSpy).toHaveBeenCalledWith(
        jasmine.objectContaining({
          mode: 'create',
          payload: jasmine.objectContaining({ projectId: null }),
        }),
      );
    });

    it('sends an explicit null when a project is cleared on update', () => {
      fixture.componentRef.setInput('projects', [launchPlan, personal]);
      fixture.componentRef.setInput('task', {
        id: 'task-1',
        title: 'Filed task',
        description: '',
        status: 'inbox',
        priority: 'medium',
        completed: false,
        simpleMode: true,
        order: 0,
        createdAt: '2026-04-18T08:00:00.000Z',
        updatedAt: '2026-04-18T08:00:00.000Z',
        projectId: 'project-1',
      } as Task);
      fixture.componentRef.setInput('open', true);
      fixture.detectChanges();
      const saveSpy = spyOn(component['save'], 'emit');

      component['draftProjectId'].set(null);
      component['submit']();

      expect(saveSpy).toHaveBeenCalledWith(
        jasmine.objectContaining({
          mode: 'update',
          payload: jasmine.objectContaining({ projectId: null }),
        }),
      );
    });

    it('labels and announces the filed status readout', () => {
      openCreateTask('project-2');
      component['showAdvanced'].set(true);
      fixture.detectChanges();

      const label = fixture.debugElement.query(By.css('#task-status-readout-label'));
      const readout = fixture.debugElement.query(By.css('[data-testid="task-status-readout"]'));

      expect(label.nativeElement.textContent).toContain('Status');
      expect(readout.nativeElement.getAttribute('aria-labelledby')).toBe(
        'task-status-readout-label',
      );
      expect(readout.nativeElement.getAttribute('role')).toBe('status');
    });

    it('presents an undated filed task as Unscheduled instead of Inbox', () => {
      openCreateTask('project-2');
      component['showAdvanced'].set(true);
      fixture.detectChanges();

      expect(component['statusPresentation']()).toBe('Unscheduled');
      expect(fixture.debugElement.query(By.css('#task-status'))).toBeNull();
      const readout = fixture.debugElement.query(By.css('[data-testid="task-status-readout"]'));
      expect(readout.nativeElement.textContent).toContain('Unscheduled');
    });

    it('presents a dated filed task from its date state', () => {
      openCreateTask('project-2');
      component['draftSimpleMode'].set(false);

      component['draftDueDate'].set(DateTime.now().toISODate()!);
      expect(component['statusPresentation']()).toBe('Today');

      component['draftDueDate'].set(DateTime.now().plus({ days: 2 }).toISODate()!);
      expect(component['statusPresentation']()).toBe('Upcoming');

      component['draftDueDate'].set(DateTime.now().minus({ days: 2 }).toISODate()!);
      expect(component['statusPresentation']()).toBe('Overdue');
    });

    it('keeps Inbox for an unfiled task', () => {
      openCreateTask(null);

      expect(component['statusPresentation']()).toBe('Inbox');
    });
  });

  describe('NLP date draft handoff', () => {
    function openNewTaskWithDateDraft(draft: DueDateDraft = inferredDateDraft, title?: string) {
      fixture.componentRef.setInput('initialTitle', title ?? 'Call Sam Friday');
      fixture.componentRef.setInput('initialDueDateDraft', draft);
      fixture.componentRef.setInput('open', true);
      fixture.detectChanges();
    }

    it('hydrates a date-bearing create draft and shows its preview', () => {
      openNewTaskWithDateDraft();

      expect(component['draftDueDate']()).toBe('2026-10-02');
      expect(component['draftSimpleMode']()).toBeFalse();
      expect(component['dateDraftSource']()).toBe('inferred');
      expect(component['showAdvanced']()).toBeTrue();

      const preview = fixture.debugElement.query(By.css('.date-preview'));
      expect(preview).toBeTruthy();
      expect(preview.nativeElement.textContent).toContain('Friday resolves to');
      expect(preview.nativeElement.textContent).toContain('Friday, Oct 2, 2026');
      const titleInput = fixture.debugElement.query(By.css('#task-title-input'));
      expect(titleInput.nativeElement.getAttribute('aria-describedby')).toContain(
        'task-date-preview',
      );
    });

    it('clears an inferred date when the title removes or replaces its phrase', () => {
      openNewTaskWithDateDraft();
      component['onTitleInput']('Call Sam Friday notes');
      expect(component['draftDueDate']()).toBe('2026-10-02');
      component['onTitleInput']('Call Sam');
      fixture.detectChanges();

      expect(component['draftDueDate']()).toBe('');
      expect(component['dateDraftSource']()).toBe('cleared');
      expect(component['draftSimpleMode']()).toBeFalse();

      component['onTitleInput']('Call Sam next Friday');
      expect(component['draftDueDate']()).toBe('');
      expect(component['dateDraftSource']()).toBe('cleared');
    });

    it('clears an inferred date when title edits add a time or another date', () => {
      openNewTaskWithDateDraft();

      component['onTitleInput']('Call Sam Friday 3pm');
      expect(component['dateDraftSource']()).toBe('cleared');
      expect(component['draftDueDate']()).toBe('');

      openNewTaskWithDateDraft();
      component['onTitleInput']('Call Sam Friday and Monday');
      expect(component['dateDraftSource']()).toBe('cleared');
      expect(component['draftDueDate']()).toBe('');
    });

    it('re-resolves an inferred phrase against the current day after midnight rolls over', () => {
      const staleDraft: DueDateDraft = {
        value: '2020-01-01',
        dueTime: null,
        source: 'inferred',
        matchedText: 'today',
        matchStart: 9,
        matchEnd: 14,
      };
      openNewTaskWithDateDraft(staleDraft, 'Call Sam today');
      expect(component['draftDueDate']()).toBe('2020-01-01');

      component['refreshInferredDueDate']();

      expect(component['draftDueDate']()).toBe(DateTime.local().toISODate());
      expect(component['dateDraftSource']()).toBe('inferred');
      expect(component['dateDraftMatchedText']()).toBe('today');
    });

    it('stops attributing a hand-edited time to the title’s phrase', () => {
      const timedDraft: DueDateDraft = {
        value: '2026-10-02',
        dueTime: '15:00',
        source: 'inferred',
        matchedText: 'Friday at 3pm',
        matchStart: 9,
        matchEnd: 24,
      };
      openNewTaskWithDateDraft(timedDraft, 'Call Sam Friday at 3pm');
      fixture.detectChanges();
      expect(
        fixture.debugElement.query(By.css('.date-preview')).nativeElement.textContent,
      ).toContain('Friday at 3pm resolves to');

      component['onDraftDueTimeChange']('17:00');
      fixture.detectChanges();

      // The user chose 5:00 PM, so the preview must stop claiming the title's
      // 3pm phrase resolves to it.
      expect(component['dateDraftSource']()).toBe('manual');
      expect(component['dateDraftMatchedText']()).toBeNull();
      const preview = fixture.debugElement.query(By.css('.date-preview')).nativeElement
        .textContent as string;
      expect(preview).toContain('Due Friday, Oct 2, 2026, 5:00 PM');
      expect(preview).not.toContain('resolves to');
    });

    it('keeps a hand-edited time through the midnight refresh', () => {
      const timedDraft: DueDateDraft = {
        value: '2020-01-01',
        dueTime: '15:00',
        source: 'inferred',
        matchedText: 'today',
        matchStart: 9,
        matchEnd: 14,
      };
      openNewTaskWithDateDraft(timedDraft, 'Call Sam today');

      component['onDraftDueTimeChange']('17:00');
      component['refreshInferredDueDate']();

      // A manual choice outranks the parsed one: the rollover must not put
      // 3:00 PM back.
      expect(component['draftDueTime']()).toBe('17:00');
      expect(component['draftDueDate']()).toBe('2020-01-01');
    });

    it('leaves a manual date alone when the day rolls over', () => {
      const manualDraft: DueDateDraft = {
        value: '2026-11-11',
        dueTime: null,
        source: 'manual',
        matchedText: null,
        matchStart: null,
        matchEnd: null,
      };
      openNewTaskWithDateDraft(manualDraft, 'Call Sam today');

      component['refreshInferredDueDate']();

      expect(component['draftDueDate']()).toBe('2026-11-11');
      expect(component['dateDraftSource']()).toBe('manual');
    });

    it('never re-resolves a persisted date while editing an existing task', () => {
      const existingTask: Task = {
        id: 'existing-rollover',
        title: 'Ship the report today',
        description: '',
        status: 'inbox',
        priority: 'medium',
        completed: false,
        simpleMode: false,
        dueDate: '2020-01-01',
        order: 0,
        createdAt: '2026-04-18T08:00:00.000Z',
        updatedAt: '2026-04-18T08:00:00.000Z',
      };
      fixture.componentRef.setInput('task', existingTask);
      fixture.componentRef.setInput('open', true);
      fixture.detectChanges();
      expect(component['draftDueDate']()).toBe('2020-01-01');

      component['refreshInferredDueDate']();

      expect(component['draftDueDate']()).toBe('2020-01-01');
      expect(component['dateDraftSource']()).toBe('none');
    });

    it('does not create a cleared preview when Simple Mode is enabled without a date', () => {
      component.open = true;
      fixture.detectChanges();

      component['onSimpleModeChange'](true);
      component['onTitleInput']('A task without a date');
      fixture.detectChanges();

      expect(component['dateDraftSource']()).toBe('none');
      expect(fixture.debugElement.query(By.css('.date-preview'))).toBeNull();
    });

    it('clears the date when Simple Mode is enabled and does not reapply it', () => {
      openNewTaskWithDateDraft();

      component['onSimpleModeChange'](true);
      component['onSimpleModeChange'](false);
      component['onTitleInput']('Call Sam Friday after editing the title');
      fixture.detectChanges();

      expect(component['draftSimpleMode']()).toBeFalse();
      expect(component['draftDueDate']()).toBe('');
      expect(component['dateDraftSource']()).toBe('cleared');
      expect(component['dateDraftSuppressed']()).toBeTrue();
    });

    it('keeps a manual picker choice authoritative across title edits', () => {
      openNewTaskWithDateDraft();

      const picker = fixture.debugElement.query(By.css('app-date-picker.schedule-picker'))
        .componentInstance as DatePickerComponent;
      picker.valueChange.emit('2026-10-05');
      component['onTitleInput']('Call Sam Friday and follow up');
      fixture.detectChanges();

      expect(component['draftDueDate']()).toBe('2026-10-05');
      expect(component['draftSimpleMode']()).toBeFalse();
      expect(component['dateDraftSource']()).toBe('manual');
      expect(component['dateDraftSuppressed']()).toBeFalse();
    });

    it('clears an unsaved create date without enabling Simple Mode', () => {
      openNewTaskWithDateDraft();
      const saveSpy = spyOn(component['save'], 'emit');

      fixture.debugElement
        .query(By.css('button[aria-label="Clear due date"]'))
        .nativeElement.click();
      fixture.detectChanges();
      component['submit']();

      expect(component['draftDueDate']()).toBe('');
      expect(component['draftSimpleMode']()).toBeFalse();
      expect(component['dateDraftSource']()).toBe('cleared');
      expect(saveSpy).toHaveBeenCalledWith(
        jasmine.objectContaining({
          mode: 'create',
          payload: jasmine.objectContaining({
            simpleMode: false,
          }),
        }),
      );
      const savedEvent = saveSpy.calls.mostRecent().args[0];
      expect(savedEvent).toBeDefined();
      expect(savedEvent?.payload.dueDate).toBeUndefined();
    });

    it('expands the disclosure before opening the existing date picker', () => {
      openNewTaskWithDateDraft();
      component['showAdvanced'].set(false);
      fixture.detectChanges();

      const picker = fixture.debugElement.query(By.css('app-date-picker.schedule-picker'))
        .componentInstance as DatePickerComponent;
      const openSpy = spyOn(picker, 'open').and.callThrough();
      fixture.debugElement
        .query(By.css('button[aria-label="Change due date"]'))
        .nativeElement.click();
      fixture.detectChanges();

      expect(component['showAdvanced']()).toBeTrue();
      expect(openSpy).toHaveBeenCalled();
    });

    it('does not infer or overwrite an existing task from a date-like title', () => {
      const existingTask: Task = {
        id: 'existing-1',
        title: 'Call Sam Friday',
        description: '',
        status: 'inbox',
        priority: 'medium',
        completed: false,
        simpleMode: true,
        order: 0,
        createdAt: '2026-04-18T08:00:00.000Z',
        updatedAt: '2026-04-18T08:00:00.000Z',
      };
      fixture.componentRef.setInput('task', existingTask);
      fixture.componentRef.setInput('initialDueDateDraft', inferredDateDraft);
      fixture.componentRef.setInput('open', true);
      fixture.detectChanges();

      expect(component['draftTitle']()).toBe('Call Sam Friday');
      expect(component['draftDueDate']()).toBe('');
      expect(component['dateDraftSource']()).toBe('none');
      expect(component['draftSimpleMode']()).toBeTrue();
      expect(fixture.debugElement.query(By.css('.date-preview'))).toBeNull();
    });

    it('emits the same date in the create payload', () => {
      openNewTaskWithDateDraft();
      const saveSpy = spyOn(component['save'], 'emit');

      component['submit']();

      expect(saveSpy).toHaveBeenCalledWith(
        jasmine.objectContaining({
          mode: 'create',
          payload: jasmine.objectContaining({
            dueDate: '2026-10-02',
            simpleMode: false,
          }),
        }),
      );
    });

    it('hydrates a time-bearing handoff draft and includes it in the create payload', () => {
      const inferredDateTimeDraft: DueDateDraft = {
        value: '2026-10-02',
        dueTime: '15:00',
        source: 'inferred',
        matchedText: 'Friday at 3pm',
        matchStart: 9,
        matchEnd: 22,
      };
      fixture.componentRef.setInput('initialTitle', 'Call Sam Friday at 3pm');
      fixture.componentRef.setInput('initialDueDateDraft', inferredDateTimeDraft);
      fixture.componentRef.setInput('open', true);
      fixture.detectChanges();

      expect(component['draftDueTime']()).toBe('15:00');
      const preview = fixture.debugElement.query(By.css('.date-preview'));
      expect(preview.nativeElement.textContent).toContain('Friday at 3pm resolves to');
      expect(preview.nativeElement.textContent).toContain('3:00 PM');

      const saveSpy = spyOn(component['save'], 'emit');
      component['submit']();
      expect(saveSpy).toHaveBeenCalledWith(
        jasmine.objectContaining({
          mode: 'create',
          payload: jasmine.objectContaining({
            dueDate: '2026-10-02',
            dueTime: '15:00',
            simpleMode: false,
          }),
        }),
      );
    });

    it('keeps a time-bearing inferred draft through unrelated title edits', () => {
      const inferredDateTimeDraft: DueDateDraft = {
        value: '2026-10-02',
        dueTime: '15:00',
        source: 'inferred',
        matchedText: 'Friday at 3pm',
        matchStart: 9,
        matchEnd: 22,
      };
      fixture.componentRef.setInput('initialTitle', 'Call Sam Friday at 3pm');
      fixture.componentRef.setInput('initialDueDateDraft', inferredDateTimeDraft);
      fixture.componentRef.setInput('open', true);
      fixture.detectChanges();

      component['onTitleInput']('Call Sam and Jane Friday at 3pm');
      fixture.detectChanges();

      expect(component['draftDueDate']()).toBe('2026-10-02');
      expect(component['draftDueTime']()).toBe('15:00');
      expect(component['dateDraftSource']()).toBe('inferred');
    });

    it('refreshes date and time together after midnight rolls over', () => {
      const staleTimedDraft: DueDateDraft = {
        value: '2020-01-01',
        dueTime: '15:00',
        source: 'inferred',
        matchedText: 'today at 3pm',
        matchStart: 9,
        matchEnd: 21,
      };
      openNewTaskWithDateDraft(staleTimedDraft, 'Call Sam today at 3pm');
      expect(component['draftDueDate']()).toBe('2020-01-01');

      component['refreshInferredDueDate']();

      expect(component['draftDueDate']()).toBe(DateTime.local().toISODate());
      expect(component['draftDueTime']()).toBe('15:00');
      expect(component['dateDraftSource']()).toBe('inferred');
    });
  });

  describe('Due time (manual entry)', () => {
    function openNewTask() {
      fixture.componentRef.setInput('open', true);
      fixture.detectChanges();
    }

    function openExistingTask(dueDate: string, dueTime?: string) {
      fixture.componentRef.setInput('task', {
        id: 'timed-task',
        title: 'Timed task',
        description: '',
        status: 'inbox',
        priority: 'medium',
        completed: false,
        simpleMode: false,
        dueDate,
        dueTime,
        order: 0,
        createdAt: '2026-04-18T08:00:00.000Z',
        updatedAt: '2026-04-18T08:00:00.000Z',
      } as Task);
      fixture.componentRef.setInput('open', true);
      fixture.detectChanges();
    }

    function timePicker() {
      return fixture.debugElement.query(By.css('app-time-picker'));
    }

    function timeTrigger() {
      return fixture.debugElement.query(By.css('app-time-picker .time-picker-trigger'));
    }

    // Model-to-DOM writes for ngModel-bound inputs land one change-detection
    // pass behind in this setup, so settle before asserting rendered state.
    async function settle() {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    }

    it('labels the due time field', () => {
      openNewTask();

      const label = fixture.debugElement.query(By.css('.time-picker-label'));
      expect(label.nativeElement.textContent).toContain('Due time');
    });

    it('disables the time input without a date and in Simple Mode', async () => {
      openNewTask();
      await settle();

      expect(timeTrigger().nativeElement.disabled).toBeTrue();

      component['onSimpleModeChange'](false);
      await settle();
      expect(timeTrigger().nativeElement.disabled).toBeTrue();

      component['draftDueDate'].set('2026-10-02');
      await settle();
      expect(timeTrigger().nativeElement.disabled).toBeFalse();

      component['onSimpleModeChange'](true);
      await settle();
      expect(timeTrigger().nativeElement.disabled).toBeTrue();
    });

    it('shows the resolved time in the preview and includes it in the create payload', () => {
      openNewTask();
      component['draftTitle'].set('Timed create task');
      const saveSpy = spyOn(component['save'], 'emit');

      component['onDraftDueDateChange']('2026-10-02');
      component['onDraftDueTimeChange']('15:30');
      fixture.detectChanges();

      const preview = fixture.debugElement.query(By.css('.date-preview'));
      expect(preview.nativeElement.textContent).toContain('Due Friday, Oct 2, 2026, 3:30 PM');

      component['submit']();

      expect(saveSpy).toHaveBeenCalledWith(
        jasmine.objectContaining({
          mode: 'create',
          payload: jasmine.objectContaining({
            dueDate: '2026-10-02',
            dueTime: '15:30',
            simpleMode: false,
          }),
        }),
      );
    });

    it('warns in the preview that a due time may not fire when the browser has no timezone', () => {
      spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').and.returnValue(
        {} as Intl.ResolvedDateTimeFormatOptions,
      );
      openNewTask();
      component['draftTitle'].set('Timed task');

      component['onDraftDueDateChange']('2026-10-02');
      component['onDraftDueTimeChange']('15:30');
      fixture.detectChanges();

      const note = fixture.debugElement.query(By.css('.date-preview-note'));
      expect(note).toBeTruthy();
      expect(note.nativeElement.getAttribute('role')).toBe('status');
      expect(note.nativeElement.textContent).toContain(
        "Couldn't detect your timezone — the 3:30 PM reminder may not arrive on time.",
      );
    });

    it('shows the timezone warning when editing a timed task', async () => {
      spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').and.returnValue(
        {} as Intl.ResolvedDateTimeFormatOptions,
      );
      openExistingTask('2026-10-02', '15:30');
      await settle();

      const note = fixture.debugElement.query(By.css('.date-preview-note'));
      expect(note).toBeTruthy();
      expect(note.nativeElement.getAttribute('role')).toBe('status');
      expect(note.nativeElement.textContent).toContain(
        "Couldn't detect your timezone — the 3:30 PM reminder may not arrive on time.",
      );
      expect(timeTrigger().nativeElement.getAttribute('aria-describedby')).toBe('task-date-note');
    });

    it('omits dueTime from the create payload when no time is set', () => {
      openNewTask();
      component['draftTitle'].set('Untimed create task');
      const saveSpy = spyOn(component['save'], 'emit');

      component['onDraftDueDateChange']('2026-10-02');
      component['submit']();

      const event = saveSpy.calls.mostRecent().args[0];
      expect(event?.payload.dueDate).toBe('2026-10-02');
      expect(event?.payload.dueTime).toBeUndefined();
    });

    it('hydrates an existing task time, sends changes, and clears with null', async () => {
      openExistingTask('2026-10-02', '15:30');
      await settle();
      const saveSpy = spyOn(component['save'], 'emit');

      expect(component['draftDueTime']()).toBe('15:30');
      expect(timePicker().componentInstance.value).toBe('15:30');
      expect(timeTrigger().nativeElement.disabled).toBeFalse();

      component['onDraftDueTimeChange']('09:05');
      component['submit']();

      let event = saveSpy.calls.mostRecent().args[0];
      expect(event?.mode).toBe('update');
      expect(event?.payload.dueTime).toBe('09:05');

      component['onDraftDueTimeChange']('');
      component['submit']();

      event = saveSpy.calls.mostRecent().args[0];
      expect(event?.payload.dueTime).toBeNull();
      expect(event?.payload.dueDate).toBe('2026-10-02');
    });

    it('sends a cleared due date as an explicit null so the stored date goes too', async () => {
      openExistingTask('2026-10-02', '15:30');
      await settle();
      const saveSpy = spyOn(component['save'], 'emit');

      expect(component['draftDueDate']()).toBe('2026-10-02');

      component['clearDraftDueDate']();
      component['submit']();

      const event = saveSpy.calls.mostRecent().args[0];
      expect(event?.mode).toBe('update');
      expect(event?.payload.dueDate).toBeNull();
      expect(event?.payload.dueTime).toBeNull();
    });

    it('keeps the existing due date when the schedule is untouched', async () => {
      openExistingTask('2026-10-02', '15:30');
      await settle();
      const saveSpy = spyOn(component['save'], 'emit');

      component['onTitleInput']('Timed task about the invoice');
      component['submit']();

      const event = saveSpy.calls.mostRecent().args[0];
      expect(event?.payload.dueDate).toBe('2026-10-02');
      expect(event?.payload.dueTime).toBe('15:30');
    });

    it('clears the time when Simple Mode is enabled or the date is cleared', () => {
      openNewTask();
      component['onDraftDueDateChange']('2026-10-02');
      component['onDraftDueTimeChange']('15:30');

      component['onSimpleModeChange'](true);
      expect(component['draftDueTime']()).toBe('');

      component['onSimpleModeChange'](false);
      component['onDraftDueDateChange']('2026-10-02');
      component['onDraftDueTimeChange']('15:30');
      component['clearDraftDueDate']();

      expect(component['draftDueDate']()).toBe('');
      expect(component['draftDueTime']()).toBe('');
    });
  });

  describe('Progressive disclosure', () => {
    it('collapses advanced metadata for a new task', () => {
      component.open = true;
      fixture.detectChanges();

      expect(component['showAdvanced']()).toBe(false);

      const toggle = fixture.debugElement.query(By.css('.details-toggle'));
      expect(toggle.nativeElement.getAttribute('aria-expanded')).toBe('false');
      expect(toggle.nativeElement.getAttribute('aria-controls')).toBe('task-advanced-section');

      const details = fixture.debugElement.query(By.css('#task-advanced-section'));
      expect(details.nativeElement.classList.contains('details-collapsed')).toBe(true);
    });

    it('expands the toggle when activated', () => {
      component.open = true;
      fixture.detectChanges();

      fixture.debugElement.query(By.css('.details-toggle')).nativeElement.click();
      fixture.detectChanges();

      expect(component['showAdvanced']()).toBe(true);
      const details = fixture.debugElement.query(By.css('#task-advanced-section'));
      expect(details.nativeElement.classList.contains('details-collapsed')).toBe(false);
    });

    it('auto-expands when editing a task with meaningful metadata', () => {
      fixture.componentRef.setInput('task', {
        id: '1',
        title: 'Existing Task',
        description: '',
        status: 'today',
        priority: 'high',
        dueDate: '2025-12-25',
        completed: false,
        simpleMode: false,
        order: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as Task);
      fixture.detectChanges();

      expect(component['showAdvanced']()).toBe(true);
    });

    it('stays collapsed when editing a task without meaningful metadata', () => {
      fixture.componentRef.setInput('task', {
        id: '1',
        title: 'Plain Task',
        description: '',
        status: 'inbox',
        priority: 'medium',
        completed: false,
        simpleMode: true,
        order: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      } as Task);
      fixture.detectChanges();

      expect(component['showAdvanced']()).toBe(false);
    });

    it('preserves draft values while collapsed', () => {
      component.open = true;
      fixture.detectChanges();

      component['draftDueDate'].set('2025-12-25');
      component['showAdvanced'].set(false);
      fixture.detectChanges();

      component['showAdvanced'].set(true);
      fixture.detectChanges();

      expect(component['draftDueDate']()).toBe('2025-12-25');
      const trigger = fixture.debugElement.query(By.css('.schedule-picker .date-picker-trigger'));
      expect(trigger).toBeTruthy();
    });
  });

  describe('Selected-state semantics', () => {
    it('exposes a labeled combobox whose options reflect selection', () => {
      component.open = true;
      component['showAdvanced'].set(true);
      fixture.detectChanges();

      const combobox = fixture.debugElement.query(By.css('input[role="combobox"]'));
      expect(combobox.nativeElement.getAttribute('aria-labelledby')).toBe('task-labels-label');
      expect(combobox.nativeElement.getAttribute('aria-expanded')).toBe('true');

      const listbox = fixture.debugElement.query(By.css('#task-label-options'));
      expect(listbox.nativeElement.getAttribute('role')).toBe('listbox');

      const option = fixture.debugElement.query(By.css('#task-label-options [role="option"]'));
      expect(option.nativeElement.getAttribute('aria-selected')).toBe('false');

      component['toggleLabel'](testLabel);
      fixture.detectChanges();

      const selected = fixture.debugElement.query(By.css('#task-label-options [role="option"]'));
      expect(selected.nativeElement.getAttribute('aria-selected')).toBe('true');
    });

    it('filters label options as the user types', () => {
      component.open = true;
      component['showAdvanced'].set(true);
      component['onLabelSearchChange']('urgent');
      fixture.detectChanges();

      const options = fixture.debugElement.queryAll(By.css('#task-label-options [role="option"]'));
      expect(options.length).toBe(1);
      expect(options[0].nativeElement.textContent).toContain('Urgent');
    });

    it('toggles the active label with Enter', () => {
      component.open = true;
      component['showAdvanced'].set(true);
      component['onLabelSearchChange']('urgent');
      fixture.detectChanges();

      const input = fixture.debugElement.query(By.css('input[role="combobox"]'));
      input.nativeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      fixture.detectChanges();

      expect(component['draftLabels']()).toContain(testLabel.id);
      expect(component['labelSearch']()).toBe('');
    });

    it('offers to create an unknown name with its suggested icon', async () => {
      createLabelSpy.and.resolveTo({
        ...testLabel,
        id: 'new-label',
        name: 'Writing',
        icon: 'pen',
      });
      component.open = true;
      component['showAdvanced'].set(true);
      component['onLabelSearchChange']('Writing');
      fixture.detectChanges();

      const createOption = fixture.debugElement.query(By.css('#task-label-create-option'));
      expect(createOption.nativeElement.textContent).toContain('Create “Writing”');

      await component['createLabelFromSearch']();
      fixture.detectChanges();

      expect(createLabelSpy).toHaveBeenCalledWith({ name: 'Writing', icon: 'pen' });
      expect(component['draftLabels']()).toContain('new-label');
      expect(component['labelSearch']()).toBe('');
    });

    it('selects the existing label when creation hits a duplicate 409', async () => {
      createLabelSpy.and.rejectWith(
        new HttpErrorResponse({
          status: 409,
          error: { existingLabel: { id: 'existing-label', name: 'Writing' } },
        }),
      );
      component.open = true;
      component['showAdvanced'].set(true);
      component['onLabelSearchChange']('Writing');

      await component['createLabelFromSearch']();
      fixture.detectChanges();

      expect(component['draftLabels']()).toContain('existing-label');
      expect(refreshLabelsSpy).toHaveBeenCalled();
      expect(component['labelPickerError']()).toBeNull();
    });

    it('exposes aria-pressed on priority choices within a labeled group', () => {
      component.open = true;
      component['showAdvanced'].set(true);
      fixture.detectChanges();

      const group = fixture.debugElement.query(By.css('.priority-dots'));
      expect(group.nativeElement.getAttribute('role')).toBe('group');

      const dots = fixture.debugElement.queryAll(By.css('.priority-dot'));
      expect(dots[0].nativeElement.getAttribute('aria-pressed')).toBe('false');
      expect(dots[1].nativeElement.getAttribute('aria-pressed')).toBe('true');

      component['draftPriority'].set('high');
      fixture.detectChanges();

      expect(dots[0].nativeElement.getAttribute('aria-pressed')).toBe('true');
    });

    it('shows a hover caption naming the priority being pointed at', () => {
      component.open = true;
      component['showAdvanced'].set(true);
      fixture.detectChanges();

      const hint = fixture.debugElement.query(By.css('.priority-hint'));
      expect(hint.nativeElement.textContent).toContain('Medium priority');

      const dots = fixture.debugElement.queryAll(By.css('.priority-dot'));
      dots[0].triggerEventHandler('mouseenter', null);
      fixture.detectChanges();
      expect(hint.nativeElement.textContent).toContain('High priority');

      dots[0].triggerEventHandler('mouseleave', null);
      fixture.detectChanges();
      expect(hint.nativeElement.textContent).toContain('Medium priority');
    });

    it('tints every priority dot with its level color before selection', () => {
      component.open = true;
      component['showAdvanced'].set(true);
      fixture.detectChanges();

      const backgrounds = fixture.debugElement
        .queryAll(By.css('.priority-dot'))
        .map((dot) => getComputedStyle(dot.nativeElement).backgroundColor);

      expect(backgrounds[0]).not.toBe(backgrounds[1]);
      expect(backgrounds[1]).not.toBe(backgrounds[2]);
    });

    it('exposes aria-pressed on weekday choices within a labeled group', () => {
      component.open = true;
      component['showAdvanced'].set(true);
      component['draftRecurrenceFrequency'].set('weekly');
      fixture.detectChanges();

      const group = fixture.debugElement.query(
        By.css('.day-picker-row[aria-label="Repeat on weekdays"]'),
      );
      expect(group.nativeElement.getAttribute('role')).toBe('group');

      const days = fixture.debugElement.queryAll(By.css('.day-chip'));
      expect(days[1].nativeElement.getAttribute('aria-pressed')).toBe('false');

      component['toggleDay'](1);
      fixture.detectChanges();

      expect(days[1].nativeElement.getAttribute('aria-pressed')).toBe('true');
    });
  });

  describe('Field error semantics', () => {
    it('associates the title error with the title field', () => {
      component.open = true;
      component['draftTitle'].set('');
      component['submit']();
      fixture.detectChanges();

      const input = fixture.debugElement.query(By.css('#task-title-input'));
      expect(input.nativeElement.getAttribute('aria-invalid')).toBe('true');
      expect(input.nativeElement.getAttribute('aria-describedby')).toBe('task-title-error');
      expect(fixture.debugElement.query(By.css('#task-title-error'))).toBeTruthy();
    });

    it('associates the due-date error with the date-picker trigger', () => {
      component.open = true;
      component['draftTitle'].set('Valid title');
      component['draftSimpleMode'].set(false);
      component['draftDueDate'].set('invalid-date');
      component['submit']();
      fixture.detectChanges();

      // The collapsed advanced section expands before focusing.
      expect(component['showAdvanced']()).toBe(true);

      const trigger = fixture.debugElement.query(By.css('.schedule-picker .date-picker-trigger'));
      expect(trigger.nativeElement.getAttribute('aria-invalid')).toBe('true');
      expect(trigger.nativeElement.getAttribute('aria-describedby')).toBe('task-due-date-error');
      expect(fixture.debugElement.query(By.css('#task-due-date-error'))).toBeTruthy();
      expect(document.activeElement).toBe(trigger.nativeElement);
    });

    it('focuses the title on failed submit when the title is invalid', () => {
      component.open = true;
      component['draftTitle'].set('');
      component['submit']();
      fixture.detectChanges();

      expect(document.activeElement).toBe(
        fixture.debugElement.query(By.css('#task-title-input')).nativeElement,
      );
    });
  });

  describe('Save error announcement', () => {
    it('announces save failures as blocking errors', () => {
      fixture.componentRef.setInput('error', 'Could not save your task right now.');
      component.open = true;
      fixture.detectChanges();

      const errorCopy = fixture.debugElement.query(By.css('.error-copy'));
      expect(errorCopy.nativeElement.getAttribute('role')).toBe('alert');
      expect(errorCopy.nativeElement.textContent).toContain('Could not save');
    });
  });

  describe('Subtask focus management', () => {
    it('names each draft removal after its subtask', () => {
      component.open = true;
      component['draftSubtasks'].set([{ title: 'Draft one', completed: false }]);
      fixture.detectChanges();

      const removeButton = fixture.debugElement.query(By.css('.remove-draft-button'));
      expect(removeButton.nativeElement.getAttribute('aria-label')).toBe(
        'Remove draft subtask Draft one',
      );
    });

    it('focuses the subtask input when entry opens', () => {
      component.open = true;
      fixture.detectChanges();

      component['toggleSubtaskEntry']();
      fixture.detectChanges();

      expect(document.activeElement).toBe(
        fixture.debugElement.query(By.css('.subtask-entry input')).nativeElement,
      );
    });

    it('returns focus to Add subtask after cancellation', () => {
      component.open = true;
      fixture.detectChanges();

      component['toggleSubtaskEntry']();
      fixture.detectChanges();
      component['toggleSubtaskEntry']();
      fixture.detectChanges();

      expect(document.activeElement).toBe(
        fixture.debugElement.query(By.css('.add-subtask-button')).nativeElement,
      );
    });

    it('focuses the title when the modal opens', () => {
      component.open = true;
      fixture.detectChanges();

      const modal = fixture.debugElement.query(By.css('app-modal'));
      modal.componentInstance.afterOpen.emit();
      fixture.detectChanges();

      expect(document.activeElement).toBe(
        fixture.debugElement.query(By.css('#task-title-input')).nativeElement,
      );
    });
  });
});
