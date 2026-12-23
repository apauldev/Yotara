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

  const snap = async (label: string) =>
    page.evaluate((label) => {
      const trigger = document.querySelector('.capture-date-picker .date-picker-trigger');
      const panel = document.querySelector('.date-picker-panel');
      const main = document.querySelector('main.content');
      const tr = trigger?.getBoundingClientRect();
      const pr = panel?.getBoundingClientRect();
      const centerX = tr ? tr.left + tr.width / 2 : 0;
      const centerY = tr ? tr.top + tr.height / 2 : 0;
      const hit = document.elementFromPoint(centerX, centerY);
      return {
        label,
        innerHeight: window.innerHeight,
        scrollTop: main?.scrollTop,
        trigger: tr && { top: tr.top, bottom: tr.bottom, left: tr.left, width: tr.width },
        panel: pr && { top: pr.top, bottom: pr.bottom, height: pr.height },
        scrollMarginTop: trigger ? getComputedStyle(trigger).scrollMarginTop : null,
        hitAtTriggerCenter: hit ? `${hit.tagName}.${(hit as HTMLElement).className}` : null,
        log: (window as unknown as { __scrollLog: string[] }).__scrollLog,
      };
    }, label);

  console.log('BEFORE', JSON.stringify(await snap('before')));
  await page.getByRole('button', { name: 'Change due date' }).click();
  await expect(page.locator('.date-picker-panel')).toBeVisible();
  console.log('IMMEDIATE', JSON.stringify(await snap('immediate')));
  await page.waitForTimeout(600);
  console.log('AFTER600', JSON.stringify(await snap('after600')));
});
