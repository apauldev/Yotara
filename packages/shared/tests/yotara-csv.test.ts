import assert from 'node:assert/strict';
import test from 'node:test';

import type { Label, Project, ProjectSection, Task } from '../src/domain.ts';
import {
  buildYotaraCsvExportRows,
  formatYotaraRecurrence,
  getYotaraCsvColumns,
} from '../src/yotara-csv.ts';

test('formatYotaraRecurrence formats interval, sorted weekdays, and endDate', () => {
  assert.equal(formatYotaraRecurrence(undefined), '');
  assert.equal(formatYotaraRecurrence({ frequency: 'daily', interval: 1 }), 'daily every 1');
  assert.equal(formatYotaraRecurrence({ frequency: 'weekdays', interval: 1 }), 'weekdays every 1');
  assert.equal(
    formatYotaraRecurrence({
      frequency: 'weekly',
      interval: 2,
      daysOfWeek: [5, 1, 3, 1],
      endDate: '2026-12-31',
    }),
    'weekly every 2 on Mon,Wed,Fri until 2026-12-31',
  );
});

test('getYotaraCsvColumns toggles Description and Recurrence columns', () => {
  const all = getYotaraCsvColumns();
  assert.ok(all.some((col) => col.label === 'Description'));
  assert.ok(all.some((col) => col.label === 'Recurrence'));
  assert.ok(all.some((col) => col.label === 'Due Time'));
  assert.ok(all.some((col) => col.label === 'Section'));
  assert.ok(all.some((col) => col.label === 'Total Tasks'));
  assert.ok(all.some((col) => col.label === 'Completed Tasks'));
  assert.ok(all.some((col) => col.label === 'Open Tasks'));

  const minimal = getYotaraCsvColumns({
    includeDescriptions: false,
    includeRecurrence: false,
  });
  assert.equal(
    minimal.some((col) => col.label === 'Description'),
    false,
  );
  assert.equal(
    minimal.some((col) => col.label === 'Recurrence'),
    false,
  );
});

test('buildYotaraCsvExportRows emits tasks, projects, sections, and labels with counts and consistent archive filtering', () => {
  const projects: Project[] = [
    {
      id: 'proj-1',
      name: 'Work',
      description: 'Client work',
      color: 'teal',
      kind: 'project',
      targetDate: '2026-12-31',
      sortOrder: 1,
      pinned: true,
      ownerId: 'user-1',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      taskCount: 2,
      completedTaskCount: 1,
      openTaskCount: 1,
    },
    {
      id: 'proj-archived',
      name: 'Archived Project',
      kind: 'ongoing',
      archivedAt: '2026-02-01T00:00:00.000Z',
      sortOrder: 2,
      pinned: false,
      ownerId: 'user-1',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      taskCount: 1,
      completedTaskCount: 0,
      openTaskCount: 1,
    },
  ];

  const sections: ProjectSection[] = [
    {
      id: 'sec-1',
      projectId: 'proj-1',
      name: 'In Progress',
      sortOrder: 0,
      taskCount: 1,
      completedTaskCount: 0,
      openTaskCount: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'sec-arch',
      projectId: 'proj-archived',
      name: 'Old Section',
      sortOrder: 0,
      taskCount: 1,
      completedTaskCount: 0,
      openTaskCount: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  const labels: Label[] = [
    {
      id: 'lbl-1',
      name: 'urgent',
      color: '#ff0000',
      icon: 'flame',
      pinned: true,
      userId: 'user-1',
      totalTaskCount: 3,
      completedTaskCount: 1,
      openTaskCount: 2,
    },
  ];

  const tasks: Task[] = [
    {
      id: 'task-1',
      title: 'Draft spec',
      description: 'Write details',
      status: 'upcoming',
      priority: 'high',
      completed: false,
      dueDate: '2026-06-15',
      dueTime: '09:30',
      projectId: 'proj-1',
      sectionId: 'sec-1',
      labels: ['lbl-1'],
      recurrenceRule: { frequency: 'weekly', interval: 1, daysOfWeek: [1, 3] },
      simpleMode: false,
      order: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'task-2',
      title: 'Done subtask',
      status: 'done',
      priority: 'low',
      completed: true,
      parentId: 'task-1',
      order: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'task-in-archived-project',
      title: 'Task inside archived project',
      status: 'inbox',
      priority: 'medium',
      completed: false,
      projectId: 'proj-archived',
      sectionId: 'sec-arch',
      order: 2,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  const allRows = buildYotaraCsvExportRows({ tasks, projects, sections, labels });
  assert.equal(allRows.length, 8);
  assert.deepEqual(
    allRows.map((row) => row.type),
    ['task', 'task', 'task', 'project', 'project', 'section', 'section', 'label'],
  );

  const taskRow = allRows[0];
  assert.ok(taskRow);
  assert.equal(taskRow.project, 'Work');
  assert.equal(taskRow.section, 'In Progress');
  assert.equal(taskRow.dueTime, '09:30');
  assert.equal(taskRow.labels, 'urgent');
  assert.equal(taskRow.recurrence, 'weekly every 1 on Mon,Wed');

  const workProjectRow = allRows[3];
  assert.ok(workProjectRow);
  assert.equal(workProjectRow.totalTasks, '2');
  assert.equal(workProjectRow.completedTasks, '1');
  assert.equal(workProjectRow.openTasks, '1');

  const labelRow = allRows[7];
  assert.ok(labelRow);
  assert.equal(labelRow.totalTasks, '3');
  assert.equal(labelRow.completedTasks, '1');
  assert.equal(labelRow.openTasks, '2');

  const filteredRows = buildYotaraCsvExportRows({
    tasks,
    projects,
    sections,
    labels,
    options: {
      includeCompleted: false,
      includeSubtasks: false,
      includeDescriptions: false,
      includeArchived: false,
      includeRecurrence: false,
    },
  });
  assert.deepEqual(
    filteredRows.map((row) => `${row.type}:${row.title}`),
    ['task:Draft spec', 'project:Work', 'section:In Progress', 'label:urgent'],
  );
  const firstFiltered = filteredRows[0];
  assert.ok(firstFiltered);
  assert.equal(firstFiltered.description, '');
  assert.equal(firstFiltered.recurrence, '');
});
