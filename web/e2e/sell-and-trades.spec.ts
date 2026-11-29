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
    expect(await stored(page)).toEqual([]);
  });

  test('the sell code list shows only held shares with their count', async ({ page }) => {
    await seed(page, [tr('1', '2026-01-05', 'GP', 'BUY', 10, 250), tr('2', '2026-01-05', 'BXPHARMA', 'BUY', 3, 100), tr('3', '2026-01-06', 'BXPHARMA', 'SELL', 3, 110)]);
    await page.goto('/portfolio');
    await openForm(page);
    await side(page).selectOption('SELL');
    const code = page.getByRole('combobox', { name: /^Code/ });
    await expect(code.locator('option')).toHaveText(['Pick a share you hold', 'GP — 10 held']);
    await code.selectOption('GP');
    await expect(page.locator('#held-hint')).toHaveText(/You hold 10$/);
  });

  test('a sell dated before the buy is refused with a message', async ({ page }) => {
    await seed(page, [tr('1', '2026-01-05', 'GP', 'BUY', 10, 250)]);
    await page.goto('/portfolio');
    await addTrade(page, 'SELL', 'GP', '1', '260', '2026-01-04');
    await expect(page.getByRole('alert').filter({ hasText: 'Not saved' })).toContainText('you held only 0 GP on 2026-01-04');
    expect((await stored(page)).length).toBe(1);
  });

  test('a sell up to the held shares is saved; one more is refused', async ({ page }) => {
    await seed(page, [tr('1', '2026-01-05', 'GP', 'BUY', 10, 250)]);
    await page.goto('/portfolio');
    await addTrade(page, 'SELL', 'GP', '4', '260');
    await expect.poll(async () => (await stored(page)).map((t) => `${t.side} ${t.quantity}`)).toEqual(['BUY 10', 'SELL 4']);
    await addTrade(page, 'SELL', 'GP', '7', '260');
    await expect(page.getByRole('alert').filter({ hasText: 'Not saved' })).toContainText('you held only 6 GP');
    expect((await stored(page)).length).toBe(2);
  });

  test('deleting a buy that a later sell needs is refused', async ({ page }) => {
    await seed(page, [tr('1', '2026-01-05', 'GP', 'BUY', 10, 250), tr('2', '2026-01-06', 'GP', 'SELL', 10, 260)]);
    await page.goto('/portfolio');
    page.once('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: 'Delete BUY 10 GP on 2026-01-05' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Not saved' })).toContainText('cannot sell 10');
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
    await expect(page.getByText('Skipped SELL 3 BXPHARMA on 2026-01-07', { exact: false })).toBeVisible();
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

  test('empty account says how to start', async ({ page }) => {
    await page.goto('/my-trades');
    await expect(page.getByText('No trades yet. Import your broker file or add one on Portfolio.')).toBeVisible();
  });
});
