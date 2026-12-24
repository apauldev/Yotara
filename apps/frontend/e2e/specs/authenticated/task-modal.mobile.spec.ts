import { test, expect, dismissTip } from '../../fixtures/auth';
import type { Page } from '@playwright/test';

const taskName = (label: string) => `${label}-mobile-${Date.now()}`;
const titlePlaceholder = 'Book a dentist appointment';
const detailsButtonName = 'Add task with details';

async function openCreateModal(page: Page, viewport?: { width: number; height: number }) {
  if (viewport) {
    await page.setViewportSize(viewport);
  }

  await page.goto('/tasks?view=inbox');
  await page.waitForLoadState('networkidle');
  await dismissTip(page);

  await page.getByPlaceholder("What's on your mind today?").fill('mobile test title');
  await page.getByRole('button', { name: detailsButtonName }).click();
  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5_000 });
}

async function expandDetails(page: Page) {
  const toggle = page.getByRole('button', { name: /More details/ });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
  }
}

async function measureTouchTargets(page: Page, selectors: string[]) {
  const targets = [];
  for (const selector of selectors) {
    const target = page.locator(selector).first();
    await expect(target, `${selector} should render`).toBeVisible();
    const box = await target.boundingBox();
    // Round fractional CSS pixels (device-scale-factor artefacts can
    // report a nominal 44px control as 43.9999).
    targets.push({
      selector,
      width: Math.round(box?.width ?? 0),
      height: Math.round(box?.height ?? 0),
    });
  }
  return targets;
}

/** The picker popover renders into a document-level portal, so lookups always
 * run against the page even when the picker was opened from nested UI. */
async function selectFutureDate(page: Page, days = 7) {
  const target = await page.evaluate((offset) => {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return {
      label: new Intl.DateTimeFormat('en-US', {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      }).format(date),
      monthLabel: new Intl.DateTimeFormat('en-US', {
        month: 'long',
        year: 'numeric',
      }).format(date),
    };
  }, days);
  const panel = page.locator('.date-picker-panel').last();
  await expect(panel).toBeVisible();
  const monthLabel = panel.locator('.date-picker-month');

  // The calendar re-renders asynchronously after each navigation click, so wait
  // for the target month to actually display instead of assuming one click is
  // enough. Clicking blindly overshoots and the detached click then silently
  // no-ops, surfacing pages later as a stale preview.
  for (
    let attempt = 0;
    attempt < 6 && (await monthLabel.textContent()) !== target.monthLabel;
    attempt += 1
  ) {
    await page.locator('.date-picker-nav:visible').last().click({ force: true });
    await expect(monthLabel).toHaveText(target.monthLabel, { timeout: 5_000 });
  }
  await expect(monthLabel).toHaveText(target.monthLabel);

  const day = panel.locator(`.date-picker-day[aria-label="${target.label}"]`);
  await day.click();
  // Selecting a date closes the popover; failing here means the click missed
  // rather than surfacing pages later as a stale preview.
  await expect(panel).toHaveCount(0);
}

test.describe.configure({ mode: 'serial' });

test.describe('Task modal on mobile', () => {
  test('renders as a bottom sheet with a visible fixed footer', async ({ page }) => {
    await openCreateModal(page);

    const viewport = page.viewportSize();
    expect(viewport).toBeTruthy();

    const box = await page.getByRole('dialog').boundingBox();
    expect(box).toBeTruthy();
    // Bottom-sheet geometry: full-width and anchored to the viewport bottom.
    expect(box!.width).toBeGreaterThanOrEqual(viewport!.width - 4);
    expect(viewport!.height - (box!.y + box!.height)).toBeLessThanOrEqual(4);

    // The footer lives outside the scroll region and stays visible.
    await expect(page.getByRole('button', { name: 'Create Task' })).toBeVisible();
  });

  test('keeps the shared modal body as the only effective mobile scroll container', async ({
    page,
  }) => {
    await openCreateModal(page);

    const scrollOwner = await page.locator('.modal-body-scroll').evaluate((element) => {
      const styles = getComputedStyle(element);
      return {
        overflowY: styles.overflowY,
        scrollHeight: element.scrollHeight,
        clientHeight: element.clientHeight,
      };
    });
    expect(['auto', 'scroll']).toContain(scrollOwner.overflowY);
    expect(scrollOwner.scrollHeight).toBeGreaterThan(scrollOwner.clientHeight);

    const nestedScrollables = await page
      .locator('.task-main, .task-details, .subtask-list')
      .evaluateAll((elements) =>
        elements
          .filter((element) => {
            const styles = getComputedStyle(element);
            return (
              styles.display !== 'none' &&
              ['auto', 'scroll'].includes(styles.overflowY) &&
              element.scrollHeight - element.clientHeight > 4
            );
          })
          .map((element) => element.className.toString()),
      );
    expect(nestedScrollables).toEqual([]);

    await page.locator('.modal-body-scroll').evaluate((element) => element.scrollTo(0, 999_999));
    await expect(page.getByRole('button', { name: 'Create Task' })).toBeVisible();
    const footerBox = await page.getByRole('button', { name: 'Create Task' }).boundingBox();
    const viewport = page.viewportSize()!;
    expect(footerBox!.y + footerBox!.height).toBeLessThanOrEqual(viewport.height + 2);
  });

  test('focuses the title on open and restores focus on Escape', async ({ page }) => {
    await page.goto('/tasks?view=inbox');
    await page.waitForLoadState('networkidle');
    await dismissTip(page);

    // Invoke from the FAB: a stable control that survives the modal lifecycle.
    const fab = page.getByRole('button', { name: 'Quick add task' });
    await fab.focus();
    await fab.click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5_000 });

    await expect(page.getByPlaceholder(titlePlaceholder)).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await expect(fab).toBeFocused();
  });

  test('traps Tab focus inside the dialog', async ({ page }) => {
    await openCreateModal(page);

    // The advanced section starts collapsed (display:none) for a new task:
    // every Tab stop must land on a rendered control, never get swallowed by
    // a hidden one.
    let previousSeq: string | null = null;
    for (let i = 0; i < 15; i++) {
      await page.keyboard.press('Tab');
      const state = await page.evaluate(() => {
        const windowWithSeq = window as Window & { __focusSeq?: number };
        const active = document.activeElement as HTMLElement | null;
        const dialog = document.querySelector('[role="dialog"]');
        if (active instanceof HTMLElement && active.dataset['focusSeq'] === undefined) {
          windowWithSeq.__focusSeq = (windowWithSeq.__focusSeq ?? 0) + 1;
          active.dataset['focusSeq'] = String(windowWithSeq.__focusSeq);
        }
        return {
          inside: !!dialog?.contains(document.activeElement),
          visible: active instanceof HTMLElement ? active.checkVisibility() : false,
          seq: active instanceof HTMLElement ? (active.dataset['focusSeq'] ?? null) : null,
        };
      });
      expect(state.inside).toBe(true);
      expect(state.visible, 'each Tab stop should be rendered').toBe(true);
      expect(state.seq, 'focus should advance on Tab').not.toBe(previousSeq);
      previousSeq = state.seq;
    }

    await page.keyboard.press('Shift+Tab');
    const inside = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      const active = document.activeElement as HTMLElement | null;
      return (
        !!dialog?.contains(document.activeElement) &&
        (active instanceof HTMLElement ? active.checkVisibility() : false)
      );
    });
    expect(inside).toBe(true);
  });

  test('collapses More details for new tasks and expands on demand', async ({ page }) => {
    await openCreateModal(page);

    const toggle = page.getByRole('button', { name: /More details/ });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#task-project')).not.toBeVisible();

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#task-project')).toBeVisible();
    await expect(page.locator('.priority-dot[aria-label="high priority"]')).toBeVisible();
  });

  test('auto-expands More details when editing a task with metadata', async ({ page }) => {
    const name = taskName('expand');

    await page.goto('/tasks?view=inbox');
    await page.waitForLoadState('networkidle');
    await dismissTip(page);

    await page.getByPlaceholder("What's on your mind today?").fill(name);
    await page.getByRole('button', { name: detailsButtonName }).click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5_000 });
    await page.getByPlaceholder(titlePlaceholder).fill(name);

    // Advanced metadata lives behind the disclosure on mobile.
    await page.getByRole('button', { name: /More details/ }).click();
    await page.locator('.priority-dot[aria-label="high priority"]').click();
    await page.getByRole('button', { name: 'Create Task' }).click();
    await expect(page.locator('article.task-card').filter({ hasText: name })).toBeVisible({
      timeout: 10_000,
    });
    await page.waitForTimeout(500);

    await page.locator('article.task-card').filter({ hasText: name }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5_000 });

    await expect(page.getByRole('button', { name: /More details/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(page.locator('.priority-dot[aria-label="high priority"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
  });

  test('keeps the NLP date preview usable when details are collapsed', async ({ page }) => {
    const name = taskName('date-preview');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/tasks?view=inbox');
    await page.waitForLoadState('networkidle');
    await dismissTip(page);

    await page.getByPlaceholder("What's on your mind today?").fill(`${name} today`);
    await page.getByRole('button', { name: 'Add task with details' }).click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5_000 });
    const dialog = page.getByRole('dialog');
    const preview = page.locator('#task-date-preview');
    await expect(preview).toBeVisible();
    await expect(preview).toHaveAttribute('aria-live', 'polite');
    await expect(preview).toContainText('today resolves to');

    const detailsToggle = dialog.locator('.details-toggle');
    await expect(detailsToggle).toHaveAttribute('aria-expanded', 'true');
    await detailsToggle.click();
    await expect(detailsToggle).toHaveAttribute('aria-expanded', 'false');
    await expect(preview).toBeVisible();

    const previewActions = dialog.locator('.date-preview-action');
    await expect(previewActions).toHaveCount(2);
    for (let index = 0; index < 2; index += 1) {
      const box = await previewActions.nth(index).boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }

    await dialog.getByRole('button', { name: 'Change due date' }).click();
    await expect(page.locator('.date-picker-panel')).toBeVisible();
    expect(
      await page.evaluate(() => document.activeElement?.classList.contains('date-picker-nav')),
    ).toBe(true);
    await selectFutureDate(page, 2);
    // Change expands the collapsed details, but the toggle lives in the task
    // modal behind the picker popover, so it is only resolvable once the
    // popover closes after the date is picked.
    await expect(detailsToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#task-date-preview')).not.toContainText('today resolves to');

    await dialog.getByRole('button', { name: 'Clear due date' }).click();
    await expect(preview).toContainText('Due date cleared');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
  });

  test('keeps advanced fields usable after expansion', async ({ page }) => {
    await openCreateModal(page);

    await page.getByRole('button', { name: /More details/ }).click();
    await page.selectOption('#task-status', 'today');
    await expect(page.locator('#task-due-date-error, .date-picker-trigger').first()).toBeVisible();

    await page.locator('.priority-dot[aria-label="medium priority"]').click();
    await expect(page.locator('.priority-dot[aria-label="medium priority"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('keeps key task controls at least 44px on touch layouts', async ({ page }) => {
    await openCreateModal(page, { width: 390, height: 844 });
    await expandDetails(page);

    // Typing a unique name reveals the create option, so the label controls
    // are measured even when the test runs without seeded labels.
    await page.getByPlaceholder('Search or create a label').fill(`touch-label-${Date.now()}`);
    await expect(page.locator('.label-option-create')).toBeVisible();

    const targetSelectors = [
      '.modal-card .close-button',
      '.details-toggle',
      '.priority-dot',
      '.label-picker-search',
      '.label-option-create',
      '.date-picker-trigger',
      '.checkbox-control',
      '.add-subtask-button',
      '.primary-button',
      '.secondary-button',
    ];
    const targets = await measureTouchTargets(page, targetSelectors);
    expect(targets).toHaveLength(targetSelectors.length);
    for (const target of targets) {
      expect(target.width, `${target.selector} width`).toBeGreaterThanOrEqual(44);
      expect(target.height, `${target.selector} height`).toBeGreaterThanOrEqual(44);
    }

    const simpleMode = page.getByRole('checkbox', {
      name: 'Keep it lightweight with no date metadata',
    });
    if (await simpleMode.isChecked()) {
      await simpleMode.click();
    }
    await page.locator('.schedule-picker .date-picker-trigger').click();
    const calendarTargets = await measureTouchTargets(page, ['.date-picker-nav']);
    for (const target of calendarTargets) {
      expect(target.width, `${target.selector} width`).toBeGreaterThanOrEqual(44);
      expect(target.height, `${target.selector} height`).toBeGreaterThanOrEqual(44);
    }

    await page.locator('.date-picker-day:not([data-disabled])').first().click();
    await expect(page.locator('.date-picker-panel')).toHaveCount(0);
    await page.locator('.schedule-picker .date-picker-trigger').click();
    const clearTarget = await measureTouchTargets(page, ['.date-picker-clear']);
    expect(clearTarget[0].width).toBeGreaterThanOrEqual(44);
    expect(clearTarget[0].height).toBeGreaterThanOrEqual(44);
  });

  test('keeps weekday, subtask, and inline-create controls at least 44px', async ({ page }) => {
    await openCreateModal(page, { width: 390, height: 844 });
    await expandDetails(page);

    const repeatSection = page
      .locator('.task-details .sidebar-section')
      .filter({ hasText: 'Repeat' });
    await repeatSection.locator('select.status-select').selectOption('weekly');
    const dayChips = page.locator('.day-chip');
    await expect(dayChips.first()).toBeVisible();
    expect(await dayChips.count()).toBeGreaterThanOrEqual(7);
    for (let i = 0; i < 7; i++) {
      const box = await dayChips.nth(i).boundingBox();
      expect(box?.width ?? 0, `day-chip ${i} width`).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0, `day-chip ${i} height`).toBeGreaterThanOrEqual(44);
    }

    await page.getByRole('button', { name: 'Add subtask' }).click();
    const entryTargets = await measureTouchTargets(page, ['.entry-save', '.entry-cancel']);
    expect(entryTargets).toHaveLength(2);
    for (const target of entryTargets) {
      expect(target.width, `${target.selector} width`).toBeGreaterThanOrEqual(44);
      expect(target.height, `${target.selector} height`).toBeGreaterThanOrEqual(44);
    }
    await page.getByPlaceholder('What needs to be done?').fill('Touch removal target');
    await page.getByPlaceholder('What needs to be done?').press('Enter');
    const removeButton = page.getByRole('button', {
      name: 'Remove draft subtask Touch removal target',
    });
    await expect(removeButton).toBeVisible();
    const removeBox = await removeButton.boundingBox();
    expect(removeBox?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(removeBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    await page.getByPlaceholder('Search or create a label').fill(`inline-label-${Date.now()}`);
    const inlineTargets = await measureTouchTargets(page, ['.label-option-create']);
    expect(inlineTargets[0].width).toBeGreaterThanOrEqual(44);
    expect(inlineTargets[0].height).toBeGreaterThanOrEqual(44);
  });

  test('completes the advanced workflow at 320px and persists metadata', async ({ page }) => {
    const name = taskName('advanced');
    await openCreateModal(page, { width: 320, height: 568 });

    const title = page.getByPlaceholder(titlePlaceholder);
    await title.fill(name);
    await page.getByRole('textbox', { name: 'Description' }).fill('Narrow-screen details');
    await expandDetails(page);

    const labelName = `Advanced Label ${Date.now()}`;
    await page.getByPlaceholder('Search or create a label').fill(labelName);
    const createLabelOption = page.locator('.label-option-create').filter({ hasText: labelName });
    await expect(createLabelOption).toBeVisible();
    await createLabelOption.click();

    const selectedLabel = page
      .locator('.selected-labels .label-chip')
      .filter({ hasText: labelName });
    await expect(selectedLabel).toBeVisible({ timeout: 5_000 });

    const repeatSection = page
      .locator('.task-details .sidebar-section')
      .filter({ hasText: 'Repeat' });
    await repeatSection.locator('select.status-select').selectOption('weekly');
    await page.locator('.day-chip').nth(1).click();
    await expect(page.locator('.day-chip').nth(1)).toHaveAttribute('aria-pressed', 'true');
    await page.selectOption('#task-status', 'today');

    const simpleMode = page.getByRole('checkbox', {
      name: 'Keep it lightweight with no date metadata',
    });
    if (await simpleMode.isChecked()) {
      await simpleMode.click();
    }

    const schedule = page.locator('.schedule-picker .date-picker-trigger');
    await schedule.click();
    const today = new Date().getDate().toString();
    const date = page
      .locator('.date-picker-day:not([data-outside]):not([data-disabled])')
      .filter({ hasText: today })
      .first();
    await expect(date).toBeVisible();
    await date.click();
    await expect(schedule).not.toContainText('Pick a date');

    const documentWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(documentWidth).toBeLessThanOrEqual(320);

    const createResponsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && new URL(response.url()).pathname === '/tasks',
    );
    await page.getByRole('button', { name: 'Create Task' }).click();
    const createResponse = await createResponsePromise;
    expect(createResponse.status()).toBe(201);

    await page.goto('/tasks?view=today');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('article.task-card').filter({ hasText: name })).toBeVisible({
      timeout: 10_000,
    });

    await page.getByRole('button', { name: `Open task details for ${name}` }).click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5_000 });
    await expandDetails(page);
    await expect(
      page.locator('.selected-labels .label-chip').filter({ hasText: labelName }),
    ).toBeVisible();
    const reopenedRepeatSection = page
      .locator('.task-details .sidebar-section')
      .filter({ hasText: 'Repeat' });
    await expect(reopenedRepeatSection.locator('select.status-select')).toHaveValue('weekly');
    await expect(page.locator('.day-chip').nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.schedule-picker .date-picker-trigger')).not.toContainText(
      'Pick a date',
    );
  });

  test('validates empty title and restores FAB focus at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/tasks?view=inbox');
    await page.waitForLoadState('networkidle');
    await dismissTip(page);

    const fab = page.getByRole('button', { name: 'Quick add task' });
    await fab.focus();
    await fab.click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5_000 });
    await expect(page.getByPlaceholder(titlePlaceholder)).toBeFocused();

    await page.getByPlaceholder(titlePlaceholder).clear();
    await page.getByRole('button', { name: 'Create Task' }).click();

    await expect(page.getByText('Title is required')).toBeVisible({ timeout: 3_000 });
    await expect(page.getByPlaceholder(titlePlaceholder)).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByPlaceholder(titlePlaceholder)).toHaveAttribute(
      'aria-describedby',
      'task-title-error',
    );
    await expect(page.getByPlaceholder(titlePlaceholder)).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );

    await page.locator('footer').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await expect(fab).toBeFocused();
  });

  test('persists recurrence interval, weekdays, and end date', async ({ page }) => {
    const name = taskName('recurrence');
    await openCreateModal(page);
    await page.getByPlaceholder(titlePlaceholder).fill(name);
    await expandDetails(page);

    const simpleMode = page.getByRole('checkbox', {
      name: 'Keep it lightweight with no date metadata',
    });
    await expect(simpleMode).toBeVisible();
    if (await simpleMode.isChecked()) {
      await expect(page.locator('.schedule-picker .date-picker-trigger')).toBeDisabled();
      await simpleMode.click();
    }
    await expect(page.locator('.schedule-picker .date-picker-trigger')).toBeEnabled();

    const repeatSection = page
      .locator('.task-details .sidebar-section')
      .filter({ hasText: 'Repeat' });
    await repeatSection.locator('select.status-select').selectOption('weekly');
    await repeatSection.locator('.recurrence-interval-input').fill('2');
    await page.locator('.day-chip').nth(1).click();
    await page.locator('.day-chip').nth(3).click();
    await expect(page.locator('.day-chip').nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.day-chip').nth(3)).toHaveAttribute('aria-pressed', 'true');

    const endTrigger = repeatSection.locator('.date-picker-trigger');
    await endTrigger.click();
    const today = new Date().getDate().toString();
    const endDate = page
      .locator('.date-picker-day:not([data-outside]):not([data-disabled])')
      .filter({ hasText: today })
      .first();
    await expect(endDate).toBeVisible();
    await endDate.click();
    await expect(endTrigger).not.toContainText('Pick a date');

    await page.getByRole('button', { name: 'Create Task' }).click();
    await expect(page.locator('article.task-card').filter({ hasText: name }).first()).toBeVisible({
      timeout: 10_000,
    });

    await page.locator('article.task-card').filter({ hasText: name }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5_000 });
    await expandDetails(page);
    const reopenedRepeat = page
      .locator('.task-details .sidebar-section')
      .filter({ hasText: 'Repeat' });
    await expect(reopenedRepeat.locator('select.status-select')).toHaveValue('weekly');
    await expect(reopenedRepeat.locator('.recurrence-interval-input')).toHaveValue('2');
    await expect(page.locator('.day-chip').nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.day-chip').nth(3)).toHaveAttribute('aria-pressed', 'true');
    await expect(reopenedRepeat.locator('.date-picker-trigger')).not.toContainText('Pick a date');
    await page.locator('footer').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
  });

  test('creates an inline label and persists selection', async ({ page }) => {
    const name = taskName('inlinelabel');
    const labelName = `Mobile Label ${Date.now()}`;
    await openCreateModal(page, { width: 320, height: 568 });
    await page.getByPlaceholder(titlePlaceholder).fill(name);
    await expandDetails(page);

    await page.getByPlaceholder('Search or create a label').fill(labelName);
    const createOption = page.locator('.label-option-create').filter({ hasText: labelName });
    await expect(createOption).toBeVisible();
    await createOption.click();
    const newChip = page.locator('.selected-labels .label-chip').filter({ hasText: labelName });
    await expect(newChip).toBeVisible({ timeout: 5_000 });
    await expect(page.getByRole('button', { name: `Remove ${labelName}` })).toBeVisible();

    const pickerOverflow = await page.locator('.label-options').evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }));
    expect(pickerOverflow.scrollWidth).toBeLessThanOrEqual(pickerOverflow.clientWidth + 1);

    await page.getByRole('button', { name: 'Create Task' }).click();
    await expect(page.locator('article.task-card').filter({ hasText: name }).first()).toBeVisible({
      timeout: 10_000,
    });

    await page
      .locator('article.task-card')
      .filter({ hasText: name })
      .first()
      .locator('.task-title-button')
      .click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5_000 });
    await expandDetails(page);
    await expect(
      page.locator('.selected-labels .label-chip').filter({ hasText: labelName }),
    ).toBeVisible();
    await page.locator('footer').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
  });

  test('navigates, clears, and persists the date picker', async ({ page }) => {
    const name = taskName('datepicker');
    await openCreateModal(page);
    await page.getByPlaceholder(titlePlaceholder).fill(name);
    await expandDetails(page);

    const simpleMode = page.getByRole('checkbox', {
      name: 'Keep it lightweight with no date metadata',
    });
    if (await simpleMode.isChecked()) {
      await simpleMode.click();
    }

    const schedule = page.locator('.schedule-picker .date-picker-trigger');
    await schedule.click();
    const panel = page.locator('.date-picker-panel');
    await expect(panel).toBeVisible();
    const month = panel.locator('.date-picker-month');
    await expect(month).toBeVisible();
    const before = await month.innerText();
    const nav = panel.locator('.date-picker-nav');
    await expect(nav).toHaveCount(2);
    await nav.nth(1).click();
    await expect(month).not.toHaveText(before);
    const afterNext = await month.innerText();
    await nav.nth(0).click();
    await expect(month).not.toHaveText(afterNext);

    const today = new Date().getDate().toString();
    const date = page
      .locator('.date-picker-day:not([data-outside]):not([data-disabled])')
      .filter({ hasText: today })
      .first();
    await expect(date).toBeVisible();
    await date.click();
    await expect(schedule).not.toContainText('Pick a date');
    await expect(schedule).not.toHaveAttribute('aria-invalid', 'true');
    // Let the close transition finish before reopening: toggling the popover
    // mid-transition detaches the panel and flakes the Clear click in CI.
    await expect(panel).not.toBeVisible();

    await schedule.click();
    await expect(panel).toBeVisible();
    const clear = panel.locator('.date-picker-clear');
    await expect(clear).toBeVisible();
    // Dispatch rather than click: the panel can still be settling from its
    // open transition, which trips Playwright's stability checks.
    await clear.dispatchEvent('click');
    await expect(schedule).toContainText('Pick a date');
    await expect(panel).not.toBeVisible();

    await schedule.click();
    await expect(panel).toBeVisible();
    const reselected = page
      .locator('.date-picker-day:not([data-outside]):not([data-disabled])')
      .filter({ hasText: today })
      .first();
    await expect(reselected).toBeVisible();
    await reselected.click();
    await expect(schedule).not.toContainText('Pick a date');

    await page.getByRole('button', { name: 'Create Task' }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await page.goto('/tasks?view=today');
    await page.waitForLoadState('networkidle');
    await expect(page.locator('article.task-card').filter({ hasText: name }).first()).toBeVisible({
      timeout: 10_000,
    });

    await page.locator('article.task-card').filter({ hasText: name }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5_000 });
    await expandDetails(page);
    await expect(page.locator('.schedule-picker .date-picker-trigger')).not.toContainText(
      'Pick a date',
    );
    await page.locator('footer').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
  });

  test('keeps the modal usable across the responsive matrix', async ({ page }) => {
    const viewports = [
      { width: 320, height: 568 },
      { width: 390, height: 844 },
      { width: 768, height: 800 },
      { width: 1280, height: 800 },
      { width: 390, height: 500 },
    ];
    for (const viewport of viewports) {
      await openCreateModal(page, viewport);
      await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5_000 });

      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
        `horizontal overflow at ${viewport.width}x${viewport.height}`,
      ).toBeLessThanOrEqual(viewport.width + 1);

      const toggle = page.getByRole('button', { name: /More details/ });
      if (viewport.width > 960) {
        await expect(toggle, `details toggle hidden at ${viewport.width}px`).not.toBeVisible();
      } else {
        await expect(toggle, `details toggle visible at ${viewport.width}px`).toBeVisible();
      }

      await page.locator('.modal-body-scroll').evaluate((element) => element.scrollTo(0, 999_999));
      await expect(page.getByRole('button', { name: 'Create Task' })).toBeVisible();
      const footerBox = await page.getByRole('button', { name: 'Create Task' }).boundingBox();
      expect(footerBox!.y + footerBox!.height).toBeLessThanOrEqual(viewport.height + 2);

      await page.locator('footer').getByRole('button', { name: 'Cancel' }).click();
      await expect(page.getByRole('dialog')).not.toBeVisible();
    }
  });

  test('keeps the modal open and preserves drafts after a save error', async ({ page }) => {
    await page.route('**/*', async (route) => {
      const request = route.request();
      if (request.method() === 'POST' && new URL(request.url()).pathname === '/tasks') {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Could not save your task right now.' }),
        });
        return;
      }
      await route.continue();
    });

    await openCreateModal(page);
    const title = page.getByPlaceholder(titlePlaceholder);
    await title.fill('Retry this mobile save');
    await page.getByRole('button', { name: 'Create Task' }).click();

    await expect(page.getByRole('dialog').getByRole('alert')).toContainText(
      'Could not save your task right now.',
    );
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(title).toHaveValue('Retry this mobile save');

    await page.unroute('**/*');
    await page.getByRole('button', { name: 'Create Task' }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible({ timeout: 10_000 });
  });

  test('validates with associations and moves focus to the title', async ({ page }) => {
    await openCreateModal(page);

    await page.getByPlaceholder(titlePlaceholder).clear();
    await page.getByRole('button', { name: 'Create Task' }).click();

    await expect(page.getByText('Title is required')).toBeVisible({ timeout: 3_000 });
    await expect(page.getByPlaceholder(titlePlaceholder)).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByPlaceholder(titlePlaceholder)).toHaveAttribute(
      'aria-describedby',
      'task-title-error',
    );
    await expect(page.getByPlaceholder(titlePlaceholder)).toBeFocused();
  });

  test('removes draft subtasks without hover', async ({ page }) => {
    const name = taskName('draft');

    await page.goto('/tasks?view=inbox');
    await page.waitForLoadState('networkidle');
    await dismissTip(page);

    await page.getByPlaceholder("What's on your mind today?").fill(name);
    await page.getByRole('button', { name: detailsButtonName }).click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5_000 });
    await page.getByPlaceholder(titlePlaceholder).fill(name);

    await page.getByRole('button', { name: 'Add subtask' }).click();
    await page.getByPlaceholder('What needs to be done?').fill('Touch step');
    await page.getByPlaceholder('What needs to be done?').press('Enter');

    // Visible without hovering: touch layouts have no hover state.
    const removeButton = page.getByRole('button', { name: 'Remove draft subtask Touch step' });
    await expect(removeButton).toBeVisible();
    await removeButton.click();
    await expect(removeButton).not.toBeVisible();

    await page.locator('footer').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
  });

  test('creates a task end to end on mobile', async ({ page }) => {
    const name = taskName('create');

    await page.goto('/tasks?view=inbox');
    await page.waitForLoadState('networkidle');
    await dismissTip(page);

    await page.getByPlaceholder("What's on your mind today?").fill(name);
    await page.getByRole('button', { name: detailsButtonName }).click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5_000 });
    await page.getByPlaceholder(titlePlaceholder).fill(name);

    await page.getByRole('button', { name: 'Create Task' }).click();
    // Manual creation without an NLP phrase still confirms the destination view.
    await expect(page.getByText(/" added to Inbox/).first()).toBeVisible();
    await page.waitForTimeout(1000);
    await page.waitForLoadState('networkidle');

    await expect(page.locator('article.task-card').filter({ hasText: name }).first()).toBeVisible({
      timeout: 10_000,
    });
  });

  test('keeps the FAB clear of bottom content', async ({ page }) => {
    await page.goto('/tasks?view=inbox');
    await page.waitForLoadState('networkidle');
    await dismissTip(page);

    const fab = page.getByRole('button', { name: 'Quick add task' });
    await expect(fab).toBeVisible();
    const fabBox = await fab.boundingBox();
    expect(fabBox).toBeTruthy();

    const cards = page.locator('article.task-card');
    if ((await cards.count()) > 0) {
      const last = cards.last();
      await last.scrollIntoViewIfNeeded();
      const cardBox = await last.boundingBox();
      expect(cardBox).toBeTruthy();
      const overlaps =
        fabBox!.x < cardBox!.x + cardBox!.width &&
        fabBox!.x + fabBox!.width > cardBox!.x &&
        fabBox!.y < cardBox!.y + cardBox!.height &&
        fabBox!.y + fabBox!.height > cardBox!.y;
      expect(overlaps).toBe(false);
    }
  });

  test('composes a compact topbar with second-row search', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/tasks?view=inbox');
    await page.waitForLoadState('networkidle');
    await dismissTip(page);

    const brandBox = await page.locator('.topbar-brand').boundingBox();
    const actionsBox = await page.locator('.topbar-actions').boundingBox();
    const searchBox = await page.locator('.search-shell').boundingBox();
    expect(brandBox).toBeTruthy();
    expect(actionsBox).toBeTruthy();
    expect(searchBox).toBeTruthy();

    // First row: brand and actions share a vertical band.
    expect(Math.abs(brandBox!.y - actionsBox!.y)).toBeLessThanOrEqual(24);
    // Second row: the search sits below the brand row, full width.
    expect(searchBox!.y).toBeGreaterThanOrEqual(brandBox!.y + brandBox!.height - 4);
    expect(searchBox!.width).toBeGreaterThanOrEqual(390 - 40);
  });

  test('has no horizontal overflow at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/tasks?view=inbox');
    await page.waitForLoadState('networkidle');
    await dismissTip(page);

    const listOverflow = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(listOverflow).toBeLessThanOrEqual(320);

    await page.getByPlaceholder("What's on your mind today?").fill('overflow check');
    await page.getByRole('button', { name: detailsButtonName }).click();
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 5_000 });

    const modalOverflow = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(modalOverflow).toBeLessThanOrEqual(320);

    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog')).not.toBeVisible();
  });
});

// The capture bar has its own picker instance, preview, and actions, none of
// which the modal journeys above exercise. These cover that surface on touch
// layouts, where it is the primary way a task is created.
test.describe('Capture bar on mobile', () => {
  const captureInput = (page: Page) => page.getByPlaceholder("What's on your mind today?");
  const datePreview = (page: Page) => page.locator('#capture-date-preview');
  // The picker popover renders into a portal on the document, so the panel is
  // not a descendant of the capture bar.
  const pickerPanel = (page: Page) => page.locator('.date-picker-panel').last();

  async function openInbox(page: Page, viewport?: { width: number; height: number }) {
    if (viewport) {
      await page.setViewportSize(viewport);
    }

    await page.goto('/tasks?view=inbox');
    await page.waitForLoadState('networkidle');
    await dismissTip(page);
  }

  test('previews the inferred due date with accessible context', async ({ page }) => {
    await openInbox(page, { width: 390, height: 844 });
    const input = captureInput(page);
    await input.fill(`${taskName('capture-preview')} today`);

    const preview = datePreview(page);
    await expect(preview).toBeVisible();
    await expect(preview).toHaveAttribute('aria-live', 'polite');
    await expect(preview).toContainText('today resolves to');
    await expect(input).toHaveAttribute('aria-describedby', /capture-date-preview/);

    // The actions are real buttons, not clickable spans, so they stay reachable
    // by keyboard and assistive tech.
    await expect(page.getByRole('button', { name: 'Change due date' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Clear due date' })).toBeVisible();
  });

  test('explains that only exact times are understood on mobile', async ({ page }) => {
    await openInbox(page, { width: 390, height: 844 });
    await captureInput(page).fill(`${taskName('capture-time')} friday morning`);

    const note = page.locator('#capture-date-note');
    await expect(note).toBeVisible();
    await expect(note).toHaveText(/include a date and exact time/);
    await expect(note).toHaveAttribute('role', 'status');
    // Nothing was inferred, so there is no date preview to contradict the note.
    await expect(page.locator('#capture-date-preview')).toHaveCount(0);
  });

  test('changes the inferred date from the capture-bar picker', async ({ page }) => {
    await openInbox(page, { width: 390, height: 844 });
    await captureInput(page).fill(`${taskName('capture-change')} today`);

    await expect(page.locator('.date-picker-panel')).toHaveCount(0);

    await page.getByRole('button', { name: 'Change due date' }).click();
    const panel = pickerPanel(page);
    await expect(panel).toBeVisible();
    expect(
      await page.evaluate(() => document.activeElement?.classList.contains('date-picker-nav')),
    ).toBe(true);

    await selectFutureDate(page);
    await expect(datePreview(page)).not.toContainText('today resolves to');
    await expect(datePreview(page)).toContainText('Due ');
  });

  test('clears the date and keeps it cleared until the phrase changes', async ({ page }) => {
    await openInbox(page, { width: 390, height: 844 });
    const input = captureInput(page);
    const name = taskName('capture-clear');
    await input.fill(`${name} today`);

    await page.getByRole('button', { name: 'Clear due date' }).click();
    const preview = datePreview(page);
    await expect(preview).toContainText('Due date cleared');
    // Nothing left to clear, and Change stays available to pick another date.
    await expect(page.getByRole('button', { name: 'Clear due date' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Change due date' })).toBeVisible();

    // Unrelated edits must not resurrect the suppressed phrase.
    await input.fill(`${name} today and then call the bank`);
    await expect(preview).toContainText('Due date cleared');

    // Replacing the phrase re-infers.
    await input.fill(`${name} in 3 days`);
    await expect(preview).toContainText('in 3 days resolves to');
  });

  test('keeps the capture controls usable at 320px', async ({ page }) => {
    await openInbox(page, { width: 320, height: 568 });
    await captureInput(page).fill(`${taskName('capture-touch')} today`);
    await expect(datePreview(page)).toContainText('today resolves to');

    for (const name of ['Change due date', 'Clear due date']) {
      const box = await page.getByRole('button', { name }).boundingBox();
      expect(box?.width ?? 0, `${name} width`).toBeGreaterThanOrEqual(44);
      expect(box?.height ?? 0, `${name} height`).toBeGreaterThanOrEqual(44);
    }

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );

    await page.getByRole('button', { name: 'Change due date' }).click();
    const panel = pickerPanel(page);
    await expect(panel).toBeVisible();
    // The overlay must not introduce a horizontal scrollbar at the narrowest width.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      320,
    );

    const navBox = await panel.locator('.date-picker-nav').first().boundingBox();
    expect(navBox?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(navBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    // Day cells are sized by the 7-column grid rather than a fixed target, so
    // they only get a floor here; the nav buttons carry the 44px guarantee.
    const dayBox = await panel.locator('.date-picker-day').first().boundingBox();
    expect(dayBox?.width ?? 0).toBeGreaterThanOrEqual(32);
    expect(dayBox?.height ?? 0).toBeGreaterThanOrEqual(32);

    // The trigger toggles the overlay closed again. Force the click: the
    // trigger is visible and uncovered (panel opens below it), but
    // Playwright's actionability scroll centers the trigger in the
    // viewport, which makes CDK reposition the panel over it at this
    // height and the click lands on the panel instead. A real tap does
    // not scroll ahead of the click. Guard the force by polling that the
    // panel rect does not overlap the trigger rect, so a positioning
    // regression that genuinely covers the trigger (where a real tap
    // would land on the panel) still fails here. Poll because CDK
    // repositions the panel on scroll via rAF and it may still be
    // settling immediately after opening.
    await panel.locator('.date-picker-trigger, .date-picker-nav').first().waitFor();
    const trigger = page.locator('.capture-date-picker .date-picker-trigger');
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const target = document.querySelector('.capture-date-picker .date-picker-trigger');
            const panelEl = document.querySelector('.date-picker-panel');
            if (!target || !panelEl) return 'missing';
            const t = target.getBoundingClientRect();
            const p = panelEl.getBoundingClientRect();
            const overlaps =
              p.top < t.bottom - 1 && p.bottom > t.top + 1 && p.left < t.right && p.right > t.left;
            return overlaps
              ? `overlap panel=${p.top}..${p.bottom} trigger=${t.top}..${t.bottom}`
              : 'clear';
          }),
        { message: 'panel must not overlap the date-picker trigger', timeout: 10000 },
      )
      .toBe('clear');
    await trigger.click({ force: true });
    await expect(page.locator('.date-picker-panel')).toHaveCount(0);
  });

  test('submits the inferred date during mobile quick capture', async ({ page }) => {
    await openInbox(page, { width: 390, height: 844 });
    const name = taskName('capture-submit');
    await captureInput(page).fill(`${name} in 3 days`);
    await expect(datePreview(page)).toContainText('in 3 days resolves to');

    const dueDate = await page.evaluate(() => {
      const target = new Date();
      target.setDate(target.getDate() + 3);
      const month = String(target.getMonth() + 1).padStart(2, '0');
      const day = String(target.getDate()).padStart(2, '0');
      return `${target.getFullYear()}-${month}-${day}`;
    });

    const createResponsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && new URL(response.url()).pathname === '/tasks',
    );
    await page.getByRole('button', { name: 'Add Task', exact: true }).click();
    const createResponse = await createResponsePromise;
    expect(createResponse.status()).toBe(201);

    const payload = createResponse.request().postDataJSON() as {
      title?: string;
      dueDate?: string;
      simpleMode?: boolean;
    };
    expect(payload.title).toContain(name);
    expect(payload.dueDate).toBe(dueDate);
    expect(payload.simpleMode).toBe(false);

    const created = (await createResponse.json()) as { dueDate?: string };
    expect(created.dueDate).toBe(dueDate);

    await expect(page.getByText(/" added to Upcoming/).first()).toBeVisible();
  });

  test('submits the inferred time during mobile quick capture', async ({ page }) => {
    await openInbox(page, { width: 390, height: 844 });
    const name = taskName('capture-timed');

    // A vague time stays text and explains the supported forms.
    await captureInput(page).fill(`${name} today morning`);
    await expect(page.locator('#capture-date-note')).toContainText(
      'To set a timed due date, include a date and exact time',
    );
    await expect(datePreview(page)).toHaveCount(0);

    await captureInput(page).fill(`${name} today at 3pm`);
    await expect(datePreview(page)).toContainText('today at 3pm resolves to');
    await expect(datePreview(page)).toContainText('3:00 PM');

    const today = await page.evaluate(() => {
      const target = new Date();
      const month = String(target.getMonth() + 1).padStart(2, '0');
      const day = String(target.getDate()).padStart(2, '0');
      return `${target.getFullYear()}-${month}-${day}`;
    });

    const createResponsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && new URL(response.url()).pathname === '/tasks',
    );
    await page.getByRole('button', { name: 'Add Task', exact: true }).click();
    const createResponse = await createResponsePromise;
    expect(createResponse.status()).toBe(201);

    const payload = createResponse.request().postDataJSON() as {
      dueDate?: string;
      dueTime?: string;
    };
    expect(payload.dueDate).toBe(today);
    expect(payload.dueTime).toBe('15:00');
    const created = (await createResponse.json()) as { dueTime?: string };
    expect(created.dueTime).toBe('15:00');
  });
});
