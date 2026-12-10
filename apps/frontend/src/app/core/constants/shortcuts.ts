export interface ShortcutDisplayItem {
  readonly keys: readonly string[];
  readonly separator?: 'then' | '+';
  readonly description: string;
}

export interface ShortcutDisplaySection {
  readonly id: string;
  readonly title: string;
  readonly items: readonly ShortcutDisplayItem[];
}

export interface PlatformNavigatorLike {
  readonly platform?: string;
  readonly userAgent?: string;
  readonly userAgentData?: { readonly platform?: string };
}

function readUserAgentPlatform(nav: PlatformNavigatorLike): string {
  const uaPlatform = nav.userAgentData?.platform;
  if (typeof uaPlatform === 'string' && uaPlatform.length > 0) {
    return uaPlatform;
  }
  return nav.platform ?? nav.userAgent ?? '';
}

export function detectMacPlatform(
  nav: PlatformNavigatorLike | null = typeof navigator !== 'undefined'
    ? (navigator as PlatformNavigatorLike)
    : null,
): boolean {
  if (!nav) {
    return false;
  }

  return /mac|iphone|ipad|ipod/i.test(readUserAgentPlatform(nav));
}

/**
 * Single source of truth for shipped keyboard shortcuts shown in the `?`
 * help modal. Keep this strictly aligned with live handlers — do not list
 * unshipped shortcuts.
 */
export function buildShortcutSections(isMac: boolean): readonly ShortcutDisplaySection[] {
  const modKey = isMac ? '⌘ Cmd' : '⌃ Ctrl';
  const deleteKeys = isMac ? ['⇧ Delete', 'Fn + Delete'] : ['Delete', '⇧ Backspace'];

  return [
    {
      id: 'global',
      title: 'General & capture',
      items: [
        { keys: ['Q'], description: 'Quick capture or create a new task' },
        { keys: ['/'], description: 'Focus search bar' },
        { keys: ['M'], description: 'Collapse or expand sidebar' },
        { keys: ['?'], description: 'Open keyboard shortcuts help' },
      ],
    },
    {
      id: 'navigation',
      title: 'Navigation',
      items: [
        { keys: ['G', 'I'], separator: 'then', description: 'Go to Inbox' },
        { keys: ['G', 'T'], separator: 'then', description: 'Go to Today' },
        { keys: ['G', 'U'], separator: 'then', description: 'Go to Upcoming' },
        { keys: ['G', 'C'], separator: 'then', description: 'Go to Calendar' },
        { keys: ['G', 'P'], separator: 'then', description: 'Go to Projects' },
        { keys: ['G', 'L'], separator: 'then', description: 'Go to Labels' },
        { keys: ['G', 'A'], separator: 'then', description: 'Go to Completed' },
        { keys: ['G', 'S'], separator: 'then', description: 'Go to Settings' },
      ],
    },
    {
      id: 'task-list',
      title: 'Task list (focused task)',
      items: [
        { keys: ['J', 'K'], description: 'Focus next or previous task' },
        { keys: ['Enter'], description: 'Open task details' },
        { keys: ['E'], description: 'Complete or restore task' },
        { keys: ['A'], description: 'Open quick actions menu' },
        { keys: ['1', '2', '3'], description: 'Set priority (high, medium, low)' },
        { keys: deleteKeys, description: 'Delete task' },
      ],
    },
    {
      id: 'calendar',
      title: 'Calendar',
      items: [
        { keys: ['P', 'N'], description: 'Previous or next month' },
        { keys: ['T'], description: 'Jump to today' },
        { keys: ['←', '→', '↑', '↓'], description: 'Move across calendar days' },
      ],
    },
    {
      id: 'modal',
      title: 'Task modal & dialogs',
      items: [
        { keys: [modKey, 'Enter'], separator: '+', description: 'Save or create task' },
        { keys: ['L'], description: 'Jump to label picker (outside text fields)' },
        { keys: ['Esc'], description: 'Close active modal or popover' },
      ],
    },
    {
      id: 'inline',
      title: 'Inline capture syntax',
      items: [
        { keys: ['#label'], description: 'Add a label while typing a task' },
        { keys: ['@project'], description: 'Assign to a project while typing' },
        { keys: ['!high', '!med', '!low'], description: 'Set priority inline' },
        { keys: ['tomorrow'], description: 'Parse natural-language due dates' },
      ],
    },
  ];
}
