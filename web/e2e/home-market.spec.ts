import type { Page } from '@playwright/test';
import { test, expect, isPhone } from './fixtures';

// Changes the live /api/market answer before the page sees it.
async function fakeMarket(page: Page, change: (j: Record<string, unknown> & { today: Record<string, unknown>; notices: unknown }) => void) {
  await page.route('**/api/market', async (r) => {
    const res = await r.fetch();
    const j = await res.json();
    change(j);
    await r.fulfill({ response: res, json: j });
  });
}

test.describe('home market cards', () => {
  test('today\'s market and notices show; the rates strip waits for the owner\'s check', async ({ page }) => {
    await page.goto('/');
    const today = page.getByRole('region', { name: /^(Today's market|Last session)$/ });
    await expect(today.getByText(/Top 10 stocks = \d+% of turnover/)).toBeVisible();
    await expect(today.getByText(/30-day average/)).toBeVisible();
    const notices = page.getByRole('region', { name: 'DSE and BSEC notices' });
    await expect(notices.getByText('Official titles and links only. Repeats hidden.')).toBeVisible();
    // data/macro.json ships with checkedBy null.
    await expect(page.getByRole('region', { name: 'Rates and calendar' })).toHaveCount(0);
  });

  test('a checked rates file shows each value with its date and source', async ({ page }) => {
    await fakeMarket(page, (j) => {
      j.macro = { policyRate: { value: 9.5, previous: 10, changed: '2026-07-30', source: 'Bangladesh Bank', url: 'https://www.bb.org.bd/' },
        usdBdt: { value: 124.75, date: '2026-12-01', source: 'Bangladesh Bank', url: 'https://www.bb.org.bd/' }, inflation: null, events: [] };
    });
    await page.goto('/');
    const strip = page.getByRole('region', { name: 'Rates and calendar' });
    await expect(strip.getByText('cut from 10.00% on 30 Jul 2026')).toBeVisible();
    await expect(strip.getByText('1 Dec 2026')).toBeVisible();
    await expect(strip.getByRole('link', { name: /Bangladesh Bank/ }).first()).toHaveAttribute('target', '_blank');
    await expect(strip.getByText('Inflation')).toHaveCount(0);
  });

  test('pre-open shows the last session with its date, not zeros', async ({ page }) => {
    await fakeMarket(page, (j) => Object.assign(j.today, { live: false, date: '2026-11-30', advanced: 141, declined: 188, unchanged: 55 }));
    await page.goto('/');
    const card = page.getByRole('region', { name: 'Last session' });
    await expect(card.getByText('30 Nov 2026')).toBeVisible();
    await expect(card.getByText('141')).toBeVisible();
  });

  test('failed notice sources show a retry message and the rest of the page stays', async ({ page }) => {
    await fakeMarket(page, (j) => { j.notices = { items: [], failed: ['DSE', 'BSEC'] }; j.macro = null; });
    await page.goto('/');
    await expect(page.getByText('Notices could not be loaded now. Try Refresh in a minute.')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Rates and calendar' })).toHaveCount(0);
    await expect(page.getByText('DSEX index')).toBeVisible();
  });

  test('no horizontal overflow on phone', async ({ page }, info) => {
    test.skip(!isPhone(info.project.name));
    await page.goto('/');
    await expect(page.getByRole('region', { name: 'DSE and BSEC notices' })).toBeVisible();
    const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    expect(sw).toBeLessThanOrEqual(iw);
  });
});
