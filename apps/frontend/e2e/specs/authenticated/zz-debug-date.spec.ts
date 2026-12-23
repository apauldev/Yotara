import { expect, test, dismissTip } from '../../fixtures/auth';

test('debug date picker positioning at 320px', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __dbgLog: string[] };
    w.__dbgLog = [];
    const t0 = performance.now();
    const stamp = () => Math.round(performance.now() - t0);
    const origSinv = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (arg?: boolean | ScrollIntoViewOptions) {
      const el = this as HTMLElement;
      w.__dbgLog.push(`[${stamp()}] scrollIntoView ${el.tagName}.${el.className} ${JSON.stringify(arg)}`);
      return origSinv.call(this, arg as never);
    };
    const origFocus = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (opts?: FocusOptions) {
      const el = this as HTMLElement;
      w.__dbgLog.push(`[${stamp()}] focus ${el.tagName}.${el.className} ${JSON.stringify(opts)}`);
      return origFocus.call(this, opts);
    };
    document.addEventListener(
      'scroll',
      (e) => {
        const target = e.target as HTMLElement;
        const main = document.querySelector('main.content');
        w.__dbgLog.push(
          `[${stamp()}] scroll target=${target === document ? 'document' : `${target.tagName}.${target.className}`} mainScrollTop=${main?.scrollTop}`,
        );
      },
      true,
    );
  });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/tasks?view=inbox');
  await page.waitForLoadState('networkidle');
  await dismissTip(page);

  const input = page.getByPlaceholder("What's on your mind today?");
  await input.fill('debug task today');
  await page.evaluate(() => {
    (window as unknown as { __dbgLog: string[] }).__dbgLog = [];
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
    return {
      scrollTop: main?.scrollTop,
      trigger: tr && { top: tr.top, bottom: tr.bottom },
      panel: pr && { top: pr.top, bottom: pr.bottom, height: pr.height },
      log: (window as unknown as { __dbgLog: string[] }).__dbgLog,
    };
  });
  console.log('DBG', JSON.stringify(info, null, 2));
});
