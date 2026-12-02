import { test, expect } from './fixtures';

// GP trades daily, so its 6-month change, ranks and the DSEX line exist while DSE serves the index history.
test('company page: Facts block with four tiles and the not-advice line', async ({ page }) => {
  await page.goto('/c/GP');
  const block = page.getByRole('region', { name: 'Facts' });
  await expect(block).toBeVisible();
  for (const k of ['6-month change', 'Daily swing (60 days)', 'Dividend', 'Who owns it']) await expect(block.getByText(k, { exact: true })).toBeVisible();
  await expect(block.getByText(/^Above \d+% of DSE stocks on 6-month change$/)).toBeVisible();
  await expect(block.getByText(/^Calmer than \d+% of DSE stocks$/)).toBeVisible();
  await expect(block).toContainText(/DSEX [+−]?\d+(\.\d)?% in the same 6 months/);
  await expect(block).toContainText('Facts from DSE data. Not advice.');
});

test('watchlist: 6 months and What changed cells on each row', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('watchlist', JSON.stringify(['GP'])));
  await page.goto('/watchlist');
  const row = page.locator('table.cards tbody tr').filter({ has: page.getByRole('link', { name: /^GP(\[\w\])?( PUBLIC)?$/ }) });
  await expect(row.locator('td[data-label="6-month change"]')).toContainText(/^[+−]?\d+%/);
  await expect(row.locator('td[data-label="What changed"]')).toContainText(/Dividend|Sponsors|Nothing new/);
});

test('holdings: 6-month change with the daily swing under it, and What changed', async ({ page }) => {
  const trade = { id: '00000000-0000-4000-8000-000000000001', date: '2026-06-10', code: 'GP', side: 'BUY', quantity: 10, price: 250, commission: null, note: '', source: 'manual', createdAt: '2026-06-10T04:00:00.000Z', account: 'real' };
  await page.addInitScript((t) => localStorage.setItem('myTrades', JSON.stringify([t])), trade);
  await page.goto('/portfolio');
  const cell = page.locator('td[data-label="6-month change"]').first();
  await expect(cell).toContainText(/\d+%[\s\S]*swing \d+(\.\d)?%/);
  await expect(page.locator('td[data-label="What changed"]').first()).toBeVisible();
});
