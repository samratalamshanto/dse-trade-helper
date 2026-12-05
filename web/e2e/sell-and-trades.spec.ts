import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';

// Browser mode (no key): trades live in localStorage under myTrades. Covers the sell check and the /my-trades page.
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('myTrades') ?? '[]') as { code: string; side: string; quantity: number }[]);
const tr = (id: string, date: string, code: string, side: 'BUY' | 'SELL', quantity: number, price: number, commission: number | null = null, note = '') =>
  ({ id: `00000000-0000-4000-8000-${id.padStart(12, '0')}`, date, code, side, quantity, price, commission, note, source: 'manual', createdAt: `${date}T04:00:00.000Z`, account: 'real' });

async function seed(page: Page, trades: unknown[]) {
  await page.addInitScript((t) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('myTrades', JSON.stringify(t)); sessionStorage.setItem('seeded', '1'); } }, trades);
}

// The form opens by itself on an empty desktop list once loaded, so wait for the list before opening it.
async function openForm(page: Page) {
  await expect(page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'All trades' }) })).toContainText(/No trades yet|BUY|SELL/);
  if (!(await page.getByLabel('Quantity').isVisible())) await page.getByText('Add or import trades').click();
  await expect(page.getByLabel('Quantity')).toBeVisible();
}

const side = (page: Page) => page.getByRole('combobox', { name: /^Side/ });

async function addTrade(page: Page, which: 'BUY' | 'SELL', code: string, quantity: string, price: string, date?: string) {
  await openForm(page);
  await side(page).selectOption(which);
  if (date) await page.getByLabel('Date', { exact: true }).fill(date);
  // A new sell picks the code from the shares held; a buy types it.
  if (which === 'SELL') await page.getByRole('combobox', { name: /^Code/ }).selectOption(code);
  else await page.getByLabel('Code').fill(code);
  await page.getByLabel('Quantity').fill(quantity);
  await page.getByLabel('Price ৳').fill(price);
  await page.getByRole('button', { name: 'Add trade' }).click();
}

test.beforeEach(async ({ page }) => {
  await page.route('http://127.0.0.1:3011/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"key":""}' }));
  await page.route('**/api/trades**', (r) => r.abort());
});

test.describe('selling needs shares you hold', () => {
  test('with nothing held, a sell has no code to pick and cannot be added', async ({ page }) => {
    await page.goto('/portfolio');
    await openForm(page);
    await side(page).selectOption('SELL');
    await expect(page.getByRole('combobox', { name: /^Code/ })).toBeDisabled();
    await expect(page.getByRole('combobox', { name: /^Code/ })).toContainText('None held');
    await expect(page.getByRole('button', { name: 'Add trade' })).toBeDisabled();
    await expect(page.getByText('You hold no shares in this account, so there is nothing to sell.')).toBeVisible();
    expect(await stored(page)).toEqual([]);
  });

  test('the sell code list shows only held shares with their count', async ({ page }) => {
    await seed(page, [tr('1', '2026-01-05', 'GP', 'BUY', 10, 250), tr('2', '2026-01-05', 'BXPHARMA', 'BUY', 3, 100), tr('3', '2026-01-06', 'BXPHARMA', 'SELL', 3, 110)]);
    await page.goto('/portfolio');
    await openForm(page);
    await side(page).selectOption('SELL');
    const code = page.getByRole('combobox', { name: /^Code/ });
    await expect(code.locator('option')).toHaveText(['Pick a share you hold', /^GP(\[\w\])? — 10 held$/]);
    await code.selectOption('GP');
    await expect(page.getByText('Quantity · You hold 10')).toBeVisible();
  });

  test('a sell dated before the buy is refused with a message', async ({ page }) => {
    await seed(page, [tr('1', '2026-01-05', 'GP', 'BUY', 10, 250)]);
    await page.goto('/portfolio');
    await addTrade(page, 'SELL', 'GP', '1', '260', '2026-01-04');
    // The refusal shows inside the form, next to the button, and stays in view.
    const refusal = page.locator('form').getByRole('alert').filter({ hasText: 'Not saved' });
    await expect(refusal).toContainText('you held only 0 GP on 4 Jan 2026');
    await expect(refusal).toBeInViewport();
    expect((await stored(page)).length).toBe(1);
  });

  test('a saved sell says so beside the button; typing more than held warns at once and blocks Add', async ({ page }) => {
    await seed(page, [tr('1', '2026-01-05', 'GP', 'BUY', 10, 250)]);
    await page.goto('/portfolio');
    await addTrade(page, 'SELL', 'GP', '4', '260');
    await expect(page.locator('form').getByRole('status')).toContainText('Saved: SELL 4 GP');
    await expect.poll(async () => (await stored(page)).map((t) => `${t.side} ${t.quantity}`)).toEqual(['BUY 10', 'SELL 4']);
    await side(page).selectOption('SELL');
    await page.getByRole('combobox', { name: /^Code/ }).selectOption('GP');
    await page.getByLabel('Quantity').fill('89');
    await expect(page.locator('#too-many')).toHaveText('You hold only 6 GP. You cannot sell 89.');
    await expect(page.getByLabel('Quantity')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByRole('button', { name: 'Add trade' })).toBeDisabled();
    await page.getByLabel('Quantity').fill('6');
    await expect(page.locator('#too-many')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Add trade' })).toBeEnabled();
    expect((await stored(page)).length).toBe(2);
  });

  test('deleting a buy that a later sell needs is refused', async ({ page }) => {
    await seed(page, [tr('1', '2026-01-05', 'GP', 'BUY', 10, 250), tr('2', '2026-01-06', 'GP', 'SELL', 10, 260)]);
    await page.goto('/portfolio');
    page.once('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: 'Delete BUY 10 GP on 2026-01-05' }).click();
    const panel = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'All trades' }) });
    await expect(panel.getByRole('alert')).toContainText('Not deleted: your sell of 10 GP on 6 Jan 2026 needs these shares');
    expect((await stored(page)).length).toBe(2);
  });

  test('broker import: a sell without held shares is skipped and named; the rest is saved', async ({ page }) => {
    await seed(page, [tr('1', '2026-01-05', 'GP', 'BUY', 5, 250)]);
    const input = (code: string, side: string, quantity: number) => ({ date: '2026-01-07', code, side, quantity, price: 100, commission: null, note: 'from order summary 2026-01-07' });
    await page.route('**/api/portfolio/import', (r) => r.fulfill({ status: 200, contentType: 'application/json',
      body: JSON.stringify({ date: '2026-01-07', trades: [input('GP', 'SELL', 5), input('BXPHARMA', 'SELL', 3), input('WALTONHIL', 'BUY', 2)], errors: [] }) }));
    await page.goto('/portfolio');
    await openForm(page);
    await page.getByLabel('Choose broker file (.xlsx)').setInputFiles({ name: 'order-summary-07-Jan-2026.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('x') });
    await expect(page.getByText('Skipped SELL 3 BXPHARMA on 7 Jan 2026', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: /^Save/ }).click();
    await expect.poll(async () => (await stored(page)).map((t) => `${t.side} ${t.code}`).sort()).toEqual(['BUY GP', 'BUY WALTONHIL', 'SELL GP']);
  });
});

test.describe('/my-trades: search, filters and earnings', () => {
  const TRADES = [
    tr('1', '2026-01-05', 'GP', 'BUY', 10, 250, 10),
    tr('2', '2026-02-10', 'GP', 'SELL', 4, 280, 4, 'half profit'),
    tr('3', '2026-01-08', 'BXPHARMA', 'BUY', 20, 100),
    tr('4', '2026-03-01', 'BXPHARMA', 'SELL', 20, 90),
  ];
  // GP avg cost (2500 + 10) / 10 = 251 → sell 4 × 280 − 4 − 4 × 251 = +112. BXPHARMA 20 × 90 − 20 × 100 = −200.

  test('Portfolio has a button to the trades page', async ({ page }) => {
    await seed(page, TRADES);
    await page.goto('/portfolio');
    await page.getByRole('link', { name: 'Search trades and earnings' }).click();
    await expect(page).toHaveURL(/\/my-trades$/);
    await expect(page.getByRole('heading', { name: 'My trades' })).toBeVisible();
  });

  test('totals for all trades, then for each filter', async ({ page }) => {
    await seed(page, TRADES);
    await page.goto('/my-trades');
    const tile = (label: string) => page.getByText(label, { exact: true }).locator('..');
    await expect(tile('Trades shown')).toContainText('4');
    await expect(tile('Bought (with commission)')).toContainText('৳4,510.00');
    await expect(tile('Sold (after commission)')).toContainText('৳2,916.00');
    await expect(tile('Earned from sells')).toContainText('-৳88.00');

    await page.getByLabel('Search code or note').fill('gp');
    await expect(tile('Trades shown')).toContainText('2');
    await expect(tile('Earned from sells')).toContainText('+৳112.00');

    await page.getByLabel('Search code or note').fill('half');
    await expect(tile('Trades shown')).toContainText('1');

    await page.getByRole('button', { name: 'Clear filters' }).click();
    await side(page).selectOption('SELL');
    await expect(tile('Trades shown')).toContainText('2');
    await expect(tile('Bought (with commission)')).toContainText('৳0.00');
    await expect(page.locator('tbody tr')).toHaveCount(2);

    await page.getByLabel('From', { exact: true }).fill('2026-02-15');
    await expect(tile('Earned from sells')).toContainText('-৳200.00');
    await page.getByLabel('To', { exact: true }).fill('2026-02-20');
    await expect(page.getByText('No trades match these filters.')).toBeVisible();
  });

  test('each sell row shows its own profit; buys show a dash', async ({ page }) => {
    await seed(page, TRADES);
    await page.goto('/my-trades');
    await expect(page.locator('tbody tr').filter({ hasText: 'half profit' })).toContainText('+৳112.00');
    await expect(page.locator('tbody tr').filter({ hasText: 'BXPHARMA' }).filter({ hasText: 'SELL' })).toContainText('-৳200.00');
  });

  test('pages a long list; a filter that empties it, then Clear, goes back to page 1', async ({ page }) => {
    await seed(page, Array.from({ length: 30 }, (_, i) => tr(String(100 + i), `2026-01-${String(1 + (i % 28)).padStart(2, '0')}`, 'GP', 'BUY', 1, 250)));
    await page.goto('/my-trades');
    const pager = page.getByRole('navigation', { name: 'Pages' });
    await expect(page.locator('tbody tr')).toHaveCount(25);
    await pager.getByRole('button', { name: /Next/ }).click();
    await expect(page).toHaveURL(/[?&]page=2/);
    await expect(page.locator('tbody tr')).toHaveCount(5);
    await page.getByLabel('Search code or note').fill('nothing-matches');
    await expect(page.getByText('No trades match these filters.')).toBeVisible();
    await page.getByRole('button', { name: 'Clear filters' }).first().click();
    await expect(page).not.toHaveURL(/page=/);
    await expect(pager.locator('[aria-live]')).toHaveText('Showing 1–25 of 30');
  });

  test('empty account says how to start', async ({ page }) => {
    await page.goto('/my-trades');
    await expect(page.getByText('No trades yet.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Add a trade on Portfolio' })).toHaveAttribute('href', '/portfolio');
    await expect(page.getByText('Trades shown')).toHaveCount(0);
  });
});

test.describe('portfolio summary and holdings, from a user point of view', () => {
  // GP: buy 10 @250 (+10 fee) → avg 251; sell 4 @280 (−4 fee) → +112. SPCL: buy 6 @68 (+2), sell all 6 @70 (−2) → +8.
  const TRADES = [
    tr('1', '2026-01-05', 'GP', 'BUY', 10, 250, 10), tr('2', '2026-02-10', 'GP', 'SELL', 4, 280, 4),
    tr('3', '2026-01-06', 'SPCL', 'BUY', 6, 68, 2), tr('4', '2026-02-11', 'SPCL', 'SELL', 6, 70, 2),
  ];
  const card = (page: Page, label: string) => page.locator('.panel').filter({ hasText: 'Total result' }).first().getByText(label, { exact: true }).locator('..');

  test.beforeEach(async ({ page }) => {
    // SPCL paid ৳1 a share with a record date while 6 were held: ৳6 received, though SPCL is sold out now.
    await page.route('**/api/company/SPCL', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ company: { faceValue: 10, events: { declarations: [{ recordDate: '2026-02-01', cashPct: 10 }] } } }) }));
    await page.route('**/api/company/GP', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ company: { faceValue: 10, events: { declarations: [] } } }) }));
  });

  test('summary shows total bought, total sold, dividends received (sold-out included) and a total result', async ({ page }) => {
    await seed(page, TRADES);
    await page.goto('/portfolio');
    await expect(card(page, 'Total bought')).toContainText('৳2,920.00');
    await expect(card(page, 'Total sold')).toContainText('৳1,534.00');
    await expect(card(page, 'Profit / loss from sales')).toContainText('+৳120.00');
    await expect(card(page, 'Dividends received')).toContainText('৳6.00');
    await expect(card(page, 'Cost of shares held')).toContainText('৳1,506.00');
    await expect(card(page, 'Broker fees paid')).toContainText('Already counted in the figures above');
  });

  test('sold-out holdings leave the table and show their result in one line; a held row has a Sell button that fills the form', async ({ page }) => {
    await seed(page, TRADES);
    await page.goto('/portfolio');
    const holdings = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'Holdings', exact: true }) });
    await expect(holdings.locator('tbody tr').filter({ hasText: 'SPCL' })).toHaveCount(0);
    await expect(holdings.getByText('Sold out:')).toContainText(/SPCL(\[\w\])?(\sPUBLIC)? \+৳8\.00/);
    await holdings.getByRole('button', { name: 'Sell GP' }).click();
    await expect(side(page)).toHaveValue('SELL');
    await expect(page.getByRole('combobox', { name: /^Code/ })).toHaveValue('GP');
    await page.getByLabel('Quantity').fill('৮৯');
    await expect(page.locator('#too-many')).toHaveText('You hold only 6 GP. You cannot sell ৮৯.');
    await page.getByRole('button', { name: 'Sell all 6 GP' }).click();
    await expect(page.getByLabel('Quantity')).toHaveValue('6');
    await expect(page.getByRole('button', { name: 'Sell all 6 GP' })).toHaveCount(0);
  });

  test('a typed code that is not on the DSE share list gets a warning; funds and delisted codes can still be added', async ({ page }) => {
    await page.goto('/portfolio');
    await openForm(page);
    await page.getByLabel('Code').fill('ZZZNOPE');
    await expect(page.locator('#bad-code')).toHaveText("ZZZNOPE is not on today's DSE share list. Check the code.");
    await expect(page.getByRole('button', { name: 'Add trade' })).toBeEnabled();
    await page.getByLabel('Code').fill('GP');
    await expect(page.locator('#bad-code')).toHaveCount(0);
  });

  test('a company with no dividend data is left out and named; the total result still shows', async ({ page }) => {
    await page.unroute('**/api/company/SPCL');
    await page.route('**/api/company/SPCL', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
    await seed(page, TRADES);
    await page.goto('/portfolio');
    await expect(card(page, 'Dividends received')).toContainText('Not counted, no dividend data for: SPCL');
    await expect(card(page, 'Total result')).not.toContainText('Working out');
    await expect(card(page, 'Total result')).toContainText('৳');
  });

  test('a price typed for one company does not carry over when the code changes', async ({ page }) => {
    await seed(page, TRADES);
    await page.goto('/portfolio');
    await openForm(page);
    await page.getByLabel('Code').fill('GP');
    await page.getByLabel('Price ৳').fill('999');
    await page.getByLabel('Code').fill('SPCL');
    await expect(page.getByLabel('Price ৳')).not.toHaveValue('999');
  });
});
