import type { Page, Route } from '@playwright/test';
import { test, expect } from './fixtures';

// A failed or cut-off API answer keeps what the page already knows on screen and puts a Retry next to the message.
const TRADE = { id: '11111111-1111-4111-8111-111111111111', date: '2026-01-05', code: 'GP', side: 'BUY', quantity: 10, price: 100, commission: null, note: '', source: 'manual', createdAt: '2026-01-05T04:00:00.000Z', account: 'real' };
const PLAN = { id: '22222222-2222-4222-8222-222222222222', code: 'GP', quantity: 20, boughtNow: 0, targetPrice: 90, until: null, note: '', status: 'active', createdAt: '2026-01-01T04:00:00.000Z' };
const holdingsPanel = (page: Page) => page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'Holdings', exact: true }) });

test.use({ allowedConsole: [/Failed to load resource/] });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(([t, p]) => { localStorage.setItem('myTrades', JSON.stringify([t])); localStorage.setItem('myPlans', JSON.stringify([p])); }, [TRADE, PLAN] as const);
});

test('portfolio keeps the trades and shows Retry when the value call fails', async ({ page }) => {
  let fail = true;
  await page.route('**/api/portfolio/value', (r: Route) => (fail ? r.abort() : r.fallback()));
  await page.goto('/portfolio');
  const note = page.locator('.note.retry');
  await expect(note).toContainText('Could not update the figures. Your trades are safe in this browser.');
  await expect(page.getByText('Failed to fetch')).toHaveCount(0);
  await expect(holdingsPanel(page).locator('tbody tr').filter({ hasText: 'GP' })).toContainText('10');
  fail = false;
  await note.getByRole('button', { name: 'Retry' }).click();
  await expect(note).toHaveCount(0);
  await expect(holdingsPanel(page).locator('tbody tr').filter({ hasText: 'GP' })).toContainText('10');
});

test('plans keep the saved plan and show Retry when the plans call fails', async ({ page }) => {
  let fail = true;
  await page.route('**/api/portfolio/plans', (r: Route) => (fail ? r.abort() : r.fallback()));
  await page.goto('/plans');
  const note = page.locator('.note.retry');
  await expect(note).toContainText('Could not update the plans. Your plans are safe in this browser.');
  await expect(page.getByRole('article', { name: 'GP plan' })).toBeVisible();
  fail = false;
  await note.getByRole('button', { name: 'Retry' }).click();
  await expect(note).toHaveCount(0);
  await expect(page.getByRole('article', { name: 'GP plan' })).toBeVisible();
});

test('dividends: a failed calendar shows Retry beside the message, and Retry loads it', async ({ page }) => {
  let fail = true;
  await page.route('**/api/dividends', (r: Route) => (fail ? r.abort() : r.fallback()));
  await page.goto('/dividends');
  const note = page.locator('.note.retry');
  await expect(note).toContainText('Could not load the dividend calendar: Could not reach the server. Try again.');
  fail = false;
  await note.getByRole('button', { name: 'Retry' }).click();
  await expect(note).toHaveCount(0);
  await expect(page.locator('table').first()).toBeVisible();
});

test('a cut-off company list does not crash the page', async ({ page }) => {
  await page.route('**/api/companies', (r: Route) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"rows":[{"code":"GP"' }));
  await page.goto('/all');
  await expect(page.getByText('Could not read the answer. Try again.').first()).toBeVisible();
  await expect(page.locator('#nav')).toBeVisible();
});
