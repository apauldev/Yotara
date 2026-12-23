import { expect, test, dismissTip } from '../../fixtures/auth';

test('debug date picker positioning at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/tasks?view=inbox');
  await page.waitForLoadState('networkidle');
  await dismissTip(page);

  const input = page.getByPlaceholder("What's on your mind today?");
  await input.fill('debug task today');
  await page.getByRole('button', { name: 'Change due date' }).click();
  await expect(page.locator('.date-picker-panel')).toBeVisible();
  await page.waitForTimeout(600);

  const info = await page.evaluate(() => {
    const trigger = document.querySelector('.capture-date-picker .date-picker-trigger');
    const panel = document.querySelector('.date-picker-panel');
    const main = document.querySelector('main.content');
    const pane = panel?.closest('.cdk-overlay-pane') as HTMLElement | null;
    const bb = pane?.parentElement as HTMLElement | null;
    const tr = trigger?.getBoundingClientRect();
    const pr = panel?.getBoundingClientRect();
    const paneR = pane?.getBoundingClientRect();
    const bbR = bb?.getBoundingClientRect();
    return {
      scrollTop: main?.scrollTop,
      trigger: tr && { top: tr.top, bottom: tr.bottom, left: tr.left, width: tr.width },
      panel: pr && { top: pr.top, bottom: pr.bottom, height: pr.height, left: pr.left, width: pr.width },
      pane: paneR && { top: paneR.top, bottom: paneR.bottom, left: paneR.left, width: paneR.width, height: paneR.height },
      paneStyle: pane?.getAttribute('style'),
      paneTransform: pane ? getComputedStyle(pane).transform : null,
      paneParentClass: bb?.className,
      bb: bbR && { top: bbR.top, bottom: bbR.bottom, left: bbR.left, width: bbR.width, height: bbR.height },
      bbStyle: bb?.getAttribute('style'),
      panelOffsetTopInPane: panel && pane ? pr!.top - paneR!.top : null,
    };
  });
  console.log('DBG3', JSON.stringify(info));
});
