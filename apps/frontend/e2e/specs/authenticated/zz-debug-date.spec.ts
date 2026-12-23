import { expect, test, dismissTip } from '../../fixtures/auth';

test('debug date picker positioning at 320px', async ({ page }) => {
  await page.addInitScript(() => {
    const orig = Element.prototype.scrollIntoView;
    (window as unknown as { __scrollLog: string[] }).__scrollLog = [];
    Element.prototype.scrollIntoView = function (arg?: boolean | ScrollIntoViewOptions) {
      const el = this as HTMLElement;
      (window as unknown as { __scrollLog: string[] }).__scrollLog.push(
        `${el.tagName}.${el.className} arg=${JSON.stringify(arg)}`,
      );
      return orig.call(this, arg as never);
    };
  });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/tasks?view=inbox');
  await page.waitForLoadState('networkidle');
  await dismissTip(page);

  const input = page.getByPlaceholder("What's on your mind today?");
  await input.fill('debug task today');
  await page.evaluate(() => {
    (window as unknown as { __scrollLog: string[] }).__scrollLog = [];
  });
  await page.getByRole('button', { name: 'Change due date' }).click();
  await expect(page.locator('.date-picker-panel')).toBeVisible();
  await page.waitForTimeout(600);

  const info = await page.evaluate(() => {
    const trigger = document.querySelector('.capture-date-picker .date-picker-trigger');
    const panel = document.querySelector('.date-picker-panel');
    const main = document.querySelector('main.content');
    const tr = trigger?.getBoundingClientRect();
    const pr = panel?.getBoundingClientRect();
    const mr = main?.getBoundingClientRect();
    const centerX = tr ? tr.left + tr.width / 2 : 0;
    const centerY = tr ? tr.top + tr.height / 2 : 0;
    const hit = document.elementFromPoint(centerX, centerY);
    return {
      innerHeight: window.innerHeight,
      mainRect: mr && { top: mr.top, height: mr.height },
      scrollTop: main?.scrollTop,
      trigger: tr && { top: tr.top, bottom: tr.bottom, left: tr.left },
      panel: pr && { top: pr.top, bottom: pr.bottom, height: pr.height },
      hitAtTriggerCenter: hit ? `${hit.tagName}.${(hit as HTMLElement).className}` : null,
      log: (window as unknown as { __scrollLog: string[] }).__scrollLog,
    };
  });
  console.log('DBG2', JSON.stringify(info));
});
