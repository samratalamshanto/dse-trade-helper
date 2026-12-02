import { test, expect, isPhone } from './fixtures';

const group = (n: number, right: number) => ({ n, right, pctRight: n ? (right / n) * 100 : null, avgExcess: 0 });
const KEYS = ['catA', 'profit', 'growth', 'dividend', 'sponsor', 'notStretched', 'liquid', 'clean'];
const rules = (days: number) => KEYS.map((key) => ({ key, days, byHorizon: { 20: { passed: group(100, 54), failed: group(80, 20) } } }));

test.describe('/scorecard rule table', () => {
  for (const [days, cell] of [[6, 'Not enough data yet — 6 of 20 trading days'], [21, '54 of 100 (54%)']] as const) {
    test(`${days} days of check results: ${cell}`, async ({ page }, info) => {
      await page.route('**/api/scorecard', async (r) => { const res = await r.fetch(); r.fulfill({ response: res, json: { ...await res.json(), rules: rules(days) } }); });
      await page.goto('/scorecard');
      const table = page.locator('section[aria-labelledby="sc-rules"]');
      await expect(table.getByRole('heading', { name: 'How each rule did' })).toBeVisible();
      await expect(table.locator('tbody tr')).toHaveCount(8);
      await expect(table.locator('tbody tr').first()).toContainText('Category A');
      await expect(table.locator('tbody tr').first()).toContainText(cell);
      await expect(table).toContainText(`Past results of automatic rules, ${days} trading days. Not a forecast and not advice.`);
      await expect(table).toContainText('Results from nearby days overlap');
      if (!isPhone(info.project.name)) await expect(table.locator('thead th')).toHaveText(days > 20 ? ['Rule', 'Passed: beat DSEX after 20 days', 'Failed: beat DSEX after 20 days'] : ['Rule', 'Result']);
      if (isPhone(info.project.name)) await expect(table.locator('thead')).toBeHidden();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  }
});

test('/scorecard: a difference that rounds to 0.0 shows 0.0% with no sign and no right/wrong mark', async ({ page }) => {
  await page.route('**/api/scorecard', async (r) => {
    const res = await r.fetch(); const body = await res.json();
    body.bySignal.research['1'] = { n: 300, right: 150, pctRight: 50, avgExcess: -0.03 };
    r.fulfill({ response: res, json: body });
  });
  await page.goto('/scorecard');
  const first = page.locator('section[aria-labelledby="sc-research"] tbody tr').first();
  await expect(first).toContainText('0.0%');
  await expect(first).not.toContainText('-0.0%');
  await expect(first).not.toContainText(/right|wrong/);
});
