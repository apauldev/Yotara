import { CommonModule } from '@angular/common';
import {
  Component,
  EventEmitter,
  Input,
  Output,
  inject,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import { CreateTaskDto, ProjectSection, Task, UpdateTaskDto } from '@yotara/shared';
import { ProjectService } from '../../../core/services/project.service';
import { StatusService } from '../../../core/services/status.service';
import { TaskService } from '../../../core/services/task.service';
import { PersonalTaskModalComponent } from './personal-task-modal.component';
import type { DueDateDraft } from '../utils/due-date-draft';
import { taskCreationNotification } from '../utils/task-creation-notification';
import { TaskMovementNoticeService } from '../utils/task-movement-notice';

type SavePayload =
  | { mode: 'create'; payload: CreateTaskDto }
  | { mode: 'update'; taskId: string; payload: UpdateTaskDto };

@Component({
  selector: 'app-personal-task-workspace',
  standalone: true,
  imports: [CommonModule, PersonalTaskModalComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <ng-content />

    <app-personal-task-modal
      [open]="modalOpen()"
      [task]="selectedTask()"
      [projects]="projectService.projects()"
      [sections]="sections"
      [initialProjectId]="draftProjectId()"
      [initialSectionId]="draftSectionId()"
      [initialTitle]="draftInitialTitle() || initialTitle"
      [initialDueDateDraft]="draftDueDateDraft()"
      [initialLabelIds]="draftInitialLabelIds()"
      [error]="modalError()"
      (close)="closeTaskModal()"
      (save)="saveTask($event)"
    />
  `,
})
export class PersonalTaskWorkspaceComponent {
  @Input() initialProjectId: string | null = null;
  @Input() initialTitle = '';
  @Input() initialDueDateDraft: DueDateDraft | null = null;
  /** Sections of the current project, passed through to the task modal. */
  @Input() sections: ProjectSection[] = [];
  /** The workspace is hosted by the visible Inbox view. */
  @Input() fromInbox = false;
  @Output() readonly taskSaved = new EventEmitter<'create' | 'update'>();
  @Output() readonly taskSaveFailed = new EventEmitter<string>();
  @Output() readonly modalClosed = new EventEmitter<void>();

  protected readonly projectService = inject(ProjectService);
  protected readonly taskService = inject(TaskService);
  private readonly statusService = inject(StatusService);
  private readonly movementNotice = inject(TaskMovementNoticeService);
  protected readonly modalOpen = signal(false);
  protected readonly selectedTask = signal<Task | null>(null);
  protected readonly draftProjectId = signal<string | null>(null);
  protected readonly draftSectionId = signal<string | null>(null);
  protected readonly draftDueDateDraft = signal<DueDateDraft | null>(null);
  protected readonly draftInitialLabelIds = signal<string[]>([]);
  protected readonly draftInitialTitle = signal('');
  protected readonly modalError = signal<string | null>(null);

  openCreateTaskModal(
    projectId?: string | null,
    dueDateDraft: DueDateDraft | null = this.initialDueDateDraft,
    initialLabelIds: string[] = [],
    initialTitle = '',
    sectionId?: string | null,
  ) {
    this.modalError.set(null);
    this.selectedTask.set(null);
    this.draftProjectId.set(projectId === undefined ? this.initialProjectId : projectId);
    this.draftSectionId.set(sectionId ?? null);
    this.draftDueDateDraft.set(dueDateDraft);
    this.draftInitialLabelIds.set(initialLabelIds);
    this.draftInitialTitle.set(initialTitle);
    this.modalOpen.set(true);
  }

  editTask(task: Task) {
    this.modalError.set(null);
    this.selectedTask.set(task);
    this.draftProjectId.set(task.projectId ?? null);
    this.draftSectionId.set(task.sectionId ?? null);
    this.draftDueDateDraft.set(null);
    this.draftInitialLabelIds.set([]);
    this.draftInitialTitle.set('');
    this.modalOpen.set(true);
  }

  closeTaskModal() {
    this.modalError.set(null);
    this.selectedTask.set(null);
    this.draftProjectId.set(null);
    this.draftSectionId.set(null);
    this.draftDueDateDraft.set(null);
    this.draftInitialLabelIds.set([]);
    this.draftInitialTitle.set('');
    this.modalOpen.set(false);
    this.modalClosed.emit();
  }

  protected async saveTask(event: SavePayload) {
    const before = event.mode === 'update' ? this.selectedTask() : null;
    const wasCompleted = before?.completed ?? false;

    try {
      let updated: Task | null = null;
      if (event.mode === 'create') {
        await this.taskService.createTask(event.payload, { skipErrorToast: true });
      } else {
        updated = await this.taskService.updateTask(event.taskId, event.payload, {
          skipErrorToast: true,
        });
      }

      if (event.mode === 'create') {
        this.statusService.success(
          taskCreationNotification({
            title: event.payload.title,
            dueDate: event.payload.dueDate,
            dueTime: event.payload.dueTime,
            status: event.payload.status ?? 'inbox',
            projects: this.projectService.projects(),
            projectId: event.payload.projectId ?? null,
          }),
        );
      }

      if (event.mode === 'update' && updated) {
        const movementSubject = before ?? updated;
        if (updated.completed && !wasCompleted) {
          this.movementNotice.notifyCompleted(movementSubject, this.fromInbox);
        } else if (before) {
          this.movementNotice.notifyMoved(before, updated, this.fromInbox);
        }
      }

      this.taskSaved.emit(event.mode);
      this.closeTaskModal();
    } catch {
      // This call site opts out of the interceptor toast and shows its own
      // message. Use an operation-specific one: taskService.error() belongs to
      // list-loading failures and may still hold a stale message from earlier.
      const message =
        event.mode === 'create'
          ? 'Could not save your task right now.'
          : 'Could not update your task right now.';
      this.modalError.set(message);
      this.taskSaveFailed.emit(message);
    }
  }
}
