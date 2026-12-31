import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';

// Ensure the SQLite singleton uses a shared temp DB before any module imports it.
import '../db/test-db.js';

import { db } from '../db/client.js';
import { labels, projects, taskLabels, tasks, users } from '../db/schema.js';
import { nowIsoTimestamp } from '../lib/timestamps.js';
import { ALL_SEARCH_SECTIONS, searchForOwner } from './search-service.js';

function seedFixture() {
  const now = nowIsoTimestamp();
  const nowDate = new Date();
  const ownerId = `owner-${randomUUID()}`;
  const otherId = `other-${randomUUID()}`;
  const token = `cobalt${randomUUID().slice(0, 8)}`;

  const projectId = randomUUID();
  const otherProjectId = randomUUID();
  const labelId = randomUUID();
  const otherLabelId = randomUUID();
  const taskId = randomUUID();
  const plainTaskId = randomUUID();
  const otherTaskId = randomUUID();

  db.insert(users)
    .values([
      {
        id: ownerId,
        name: 'Owner',
        email: `${ownerId}@example.com`,
        emailVerified: true,
        createdAt: nowDate,
        updatedAt: nowDate,
      },
      {
        id: otherId,
        name: 'Other',
        email: `${otherId}@example.com`,
        emailVerified: true,
        createdAt: nowDate,
        updatedAt: nowDate,
      },
    ])
    .run();

  db.insert(projects)
    .values([
      {
        id: projectId,
        ownerId,
        name: `${token} SecretProj`,
        description: `projdesc-${token}`,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: otherProjectId,
        ownerId: otherId,
        name: `${token} OtherProj`,
        createdAt: now,
        updatedAt: now,
      },
    ])
    .run();

  db.insert(labels)
    .values([
      {
        id: labelId,
        userId: ownerId,
        name: `lbl-${token}`,
        nameNorm: `lbl-${token}`,
        color: '#3b82f6',
        icon: 'tag',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: otherLabelId,
        userId: otherId,
        name: `otherlbl-${token}`,
        nameNorm: `otherlbl-${token}`,
        color: '#ef4444',
        icon: 'tag',
        createdAt: now,
        updatedAt: now,
      },
    ])
    .run();

  db.insert(tasks)
    .values([
      {
        id: taskId,
        userId: ownerId,
        title: `Task ${token}`,
        projectId,
        status: 'inbox',
        priority: 'medium',
        completed: false,
        order: 0,
        simpleMode: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: plainTaskId,
        userId: ownerId,
        title: 'Ordinary title',
        projectId,
        status: 'inbox',
        priority: 'medium',
        completed: false,
        order: 1,
        simpleMode: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: otherTaskId,
        userId: otherId,
        title: `Other ${token}`,
        projectId: otherProjectId,
        status: 'inbox',
        priority: 'medium',
        completed: false,
        order: 0,
        simpleMode: true,
        createdAt: now,
        updatedAt: now,
      },
    ])
    .run();

  db.insert(taskLabels)
    .values([
      { taskId, labelId },
      { taskId: plainTaskId, labelId },
      { taskId: otherTaskId, labelId: otherLabelId },
    ])
    .run();

  return { ownerId, otherId, token, projectId, labelId, taskId, plainTaskId };
}

test('searchForOwner returns full matches, embedded project, labels, and boosted scores when all sections allowed', () => {
  const fx = seedFixture();
  const res = searchForOwner(fx.ownerId, { q: fx.token }, ALL_SEARCH_SECTIONS);

  assert.equal(res.projects.length, 1);
  assert.equal(res.projects[0]?.project.id, fx.projectId);
  assert.equal(res.labels.length, 1);
  assert.equal(res.labels[0]?.label.id, fx.labelId);
  assert.equal(res.tasks.length, 2);

  const taskHit = res.tasks.find((item) => item.task.id === fx.taskId);
  assert.ok(taskHit);
  assert.equal(taskHit.project?.id, fx.projectId);
  assert.deepEqual(taskHit.task.labels, [fx.labelId]);
  assert.ok(taskHit.matchReasons.includes('title'));
  assert.ok(taskHit.matchReasons.includes('project'));
  assert.ok(taskHit.matchReasons.includes('label'));
  // 80 (title LIKE) + 70 (project name) + 30 (project desc) + 60 (label name) = 240
  assert.equal(taskHit.score, 240);
});

test('searchForOwner with tasks-only omits projects and labels from SQL matching, scoring, and payload', () => {
  const fx = seedFixture();
  const tasksOnly = { tasks: true, projects: false, labels: false };

  // Searching a project-only or label-only keyword yields zero hits.
  assert.deepEqual(searchForOwner(fx.ownerId, { q: `projdesc-${fx.token}` }, tasksOnly).tasks, []);
  assert.deepEqual(searchForOwner(fx.ownerId, { q: `secretproj` }, tasksOnly).tasks, []);
  assert.deepEqual(searchForOwner(fx.ownerId, { q: `lbl-${fx.token}` }, tasksOnly).tasks, []);

  // Searching a keyword present on title, project, AND label only reflects the title.
  const res = searchForOwner(fx.ownerId, { q: fx.token }, tasksOnly);
  assert.equal(res.projects.length, 0);
  assert.equal(res.labels.length, 0);
  assert.equal(res.tasks.length, 1);
  const [hit] = res.tasks;
  assert.ok(hit);
  assert.equal(hit.task.id, fx.taskId);
  assert.equal(hit.task.projectId, undefined);
  assert.equal(hit.task.sectionId, undefined);
  assert.equal(hit.project, null);
  assert.deepEqual(hit.task.labels, []);
  assert.deepEqual(hit.matchReasons, ['title']);
  // Strictly title LIKE score (80), zero boost from project or label.
  assert.equal(hit.score, 80);
});

test('searchForOwner supports projects-only, labels-only, mixed pairs, and empty allowed sets', () => {
  const fx = seedFixture();

  const projectsOnly = searchForOwner(
    fx.ownerId,
    { q: fx.token },
    { tasks: false, projects: true, labels: false },
  );
  assert.equal(projectsOnly.tasks.length, 0);
  assert.equal(projectsOnly.labels.length, 0);
  assert.equal(projectsOnly.projects.length, 1);

  const labelsOnly = searchForOwner(
    fx.ownerId,
    { q: fx.token },
    { tasks: false, projects: false, labels: true },
  );
  assert.equal(labelsOnly.tasks.length, 0);
  assert.equal(labelsOnly.projects.length, 0);
  assert.equal(labelsOnly.labels.length, 1);

  const tasksAndProjects = searchForOwner(
    fx.ownerId,
    { q: fx.token },
    { tasks: true, projects: true, labels: false },
  );
  const tpHit = tasksAndProjects.tasks.find((item) => item.task.id === fx.taskId);
  assert.ok(tpHit);
  assert.equal(tpHit.project?.id, fx.projectId);
  assert.deepEqual(tpHit.task.labels, []);
  assert.ok(!tpHit.matchReasons.includes('label'));
  // 80 (title) + 70 (project name) + 30 (project desc) = 180
  assert.equal(tpHit.score, 180);

  const tasksAndLabels = searchForOwner(
    fx.ownerId,
    { q: fx.token },
    { tasks: true, projects: false, labels: true },
  );
  const tlHit = tasksAndLabels.tasks.find((item) => item.task.id === fx.taskId);
  assert.ok(tlHit);
  assert.equal(tlHit.project, null);
  assert.deepEqual(tlHit.task.labels, [fx.labelId]);
  assert.ok(!tlHit.matchReasons.includes('project'));
  // 80 (title) + 60 (label name) = 140
  assert.equal(tlHit.score, 140);

  const noneAllowed = searchForOwner(
    fx.ownerId,
    { q: fx.token },
    { tasks: false, projects: false, labels: false },
  );
  assert.deepEqual(noneAllowed.tasks, []);
  assert.deepEqual(noneAllowed.projects, []);
  assert.deepEqual(noneAllowed.labels, []);
});

test('searchForOwner returns empty results on whitespace query and isolates owners', () => {
  const fx = seedFixture();

  const empty = searchForOwner(fx.ownerId, { q: '   ' }, ALL_SEARCH_SECTIONS);
  assert.equal(empty.query, '');
  assert.equal(empty.normalizedQuery, '');
  assert.deepEqual(empty.tasks, []);
  assert.deepEqual(empty.projects, []);
  assert.deepEqual(empty.labels, []);

  const other = searchForOwner(fx.otherId, { q: fx.token }, ALL_SEARCH_SECTIONS);
  assert.equal(other.tasks.length, 1);
  assert.equal(other.projects.length, 1);
  assert.equal(other.labels.length, 1);
  assert.notEqual(other.tasks[0]?.task.id, fx.taskId);
  assert.notEqual(other.projects[0]?.project.id, fx.projectId);
  assert.notEqual(other.labels[0]?.label.id, fx.labelId);
});
