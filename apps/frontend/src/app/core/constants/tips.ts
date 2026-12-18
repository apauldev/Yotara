export interface Tip {
  readonly id: string;
  readonly text: string;
}

/**
 * Login-tip catalogue shown by the personal shell; the startup wizard curates
 * three of these via `WIZARD_TIPS` below. Every entry must describe a shipped
 * feature — do not add tips for unshipped surfaces (batch actions,
 * drag-to-reorder in lists).
 */
export const TIPS: readonly Tip[] = [
  {
    id: 'capture-label',
    text: 'Press `#` in the task input to quickly add labels to any task.',
  },
  {
    id: 'capture-project',
    text: 'Type `@` followed by a project name in the task input to file the task directly into that project.',
  },
  {
    id: 'capture-priority',
    text: 'Prepend `!high`, `!med`, or `!low` in the task input to set the task’s priority inline.',
  },
  {
    id: 'capture-date',
    text: 'Type dates in plain language — “tomorrow” or “next Friday” — and check the preview before you save.',
  },
  {
    id: 'projects-group',
    text: 'Use projects to group related tasks.',
  },
  {
    id: 'today-focus',
    text: 'Mark a task for Today to include it in your daily list.',
  },
  {
    id: 'auto-clear',
    text: 'Change how long completed tasks are kept in Settings.',
  },
  {
    id: 'recurrence',
    text: 'Recurring tasks can repeat daily, on weekdays, weekly, monthly, or yearly.',
  },
  {
    id: 'search',
    text: 'Search tasks, projects, and labels from the top bar.',
  },
  {
    id: 'subtasks',
    text: 'Break a task into smaller subtasks.',
  },
  {
    id: 'self-host',
    text: 'Self-host Yotara to keep your tasks in your own database.',
  },
  {
    id: 'labels-categorize',
    text: 'Labels help you categorize tasks across different projects and views.',
  },
  {
    id: 'labels-icon',
    text: 'Give labels their own icon and color, and pin the ones you use most so they stay at the top.',
  },
  {
    id: 'inbox-capture',
    text: 'Use the Inbox to capture ideas quickly before organizing them into projects.',
  },
  {
    id: 'inbox-unfiled',
    text: 'Inbox is for unfiled tasks — adding a project or a due date moves a task out.',
  },
  {
    id: 'today-view',
    text: 'The Today view shows everything due or marked for today in one place.',
  },
  {
    id: 'upcoming-view',
    text: 'The Upcoming view helps you plan your week and spot busy days ahead.',
  },
  {
    id: 'completed-view',
    text: 'Use Clear completed to remove completed tasks. Tasks marked “Keep forever” are skipped.',
  },
  {
    id: 'quick-add',
    text: 'Press Enter to quickly add a task from the capture bar without touching your mouse.',
  },
  {
    id: 'keyboard-shortcuts',
    text: 'Press ? anywhere outside text fields to view keyboard shortcuts, or use Q to capture and / to search.',
  },
  {
    id: 'overdue',
    text: 'Overdue tasks are marked on your task lists.',
  },
  {
    id: 'schedule',
    text: 'Schedule tasks for specific dates to plan your work ahead of time.',
  },
  {
    id: 'calendar-drag',
    text: 'On desktop, drag a task to another day in Calendar to reschedule it, or double-click a day to create one.',
  },
  {
    id: 'due-time',
    text: 'Add a due time to a task and Yotara will remind you when it comes due while the app is open.',
  },
  {
    id: 'collapse-sidebar',
    text: 'Collapse the sidebar to make more room for your tasks.',
  },
  {
    id: 'reflect',
    text: 'Review completed tasks from the Completed page.',
  },
  {
    id: 'project-colors',
    text: 'Projects support custom colors to make them easy to spot at a glance.',
  },
  {
    id: 'themes',
    text: 'Choose from nine color themes in Settings.',
  },
  {
    id: 'due-dates',
    text: 'Add due dates to surface tasks in Today and Upcoming.',
  },
  {
    id: 'browser-local',
    text: 'Your theme and display preferences are saved in this browser.',
  },
];

/**
 * Quick-add tip ids combined into one wizard card by the component.
 */
export const WIZARD_QUICK_ADD_TIP_IDS = [
  'capture-label',
  'capture-project',
  'capture-priority',
] as const;

/**
 * Look up tips by id, ignoring any unrecognized ids.
 */
export function findTipsByIds(ids: readonly string[]): Tip[] {
  return ids.flatMap((id) => {
    const tip = TIPS.find((entry) => entry.id === id);
    return tip ? [tip] : [];
  });
}

/**
 * Curated tip subset for the startup wizard, split into:
 * - a "quick add" card (# labels, @ projects, !priority tokens),
 * - an NLP date card (plain-language dates),
 * - Today view and Calendar cards.
 * The text is derived from `TIPS` by id so there is a single source of truth;
 * the wizard supplies its own title/example copy per card.
 */
export const WIZARD_TIPS: readonly Tip[] = findTipsByIds([
  'capture-date',
  'today-view',
  'calendar-drag',
]);

/** Quick-add tips in display order: label, project, priority. */
export const WIZARD_QUICK_ADD_TIPS: readonly Tip[] = findTipsByIds(WIZARD_QUICK_ADD_TIP_IDS);
