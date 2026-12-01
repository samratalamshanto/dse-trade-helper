import { test, expect, isPhone } from './fixtures';

// List pills open a short "why" box: tap/click, Escape, outside tap, and the link to the company page.
test('Companies: the signal pill explains itself and does not open the row', async ({ page }) => {
  await page.goto('/all?sort=score&dir=1'); // lowest score first, so page 1 has a non-passing signal
  const pill = page.locator('tbody').getByRole('button', { name: /Caution|High risk|No strong signal/ }).first();
  await expect(pill).toHaveAttribute('aria-expanded', 'false');
  // On a phone the first row sits at the bottom of the screen; centre it so the box below it is reachable.
  await pill.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await pill.click();
  await expect(pill).toHaveAttribute('aria-expanded', 'true');
  const box = page.locator(`[id="${await pill.getAttribute('aria-controls')}"]`);
  await expect(box.getByText('Checks it misses')).toBeVisible();
  await expect(box.locator('li').first()).toBeVisible();
  await expect(box.getByRole('link', { name: 'See details →' })).toHaveAttribute('href', /^\/c\/[^#]+$/);
  await expect(page).toHaveURL(/\/all/);
  await page.keyboard.press('Escape');
  await expect(pill).toHaveAttribute('aria-expanded', 'false');
  await expect(pill).toBeFocused();
  await pill.click();
  await page.locator('h1').click();
  await expect(pill).toHaveAttribute('aria-expanded', 'false');
});

test('Companies: the warning pill lists its patterns and opens the safety tab', async ({ page }) => {
  await page.goto('/all?fraud=suspicious'); // one page only shows 25 rows; this list has flag pills on page 1
  const pill = page.locator('tbody').getByRole('button', { name: /flag pattern/ }).first();
  // On a phone the first row sits at the bottom of the screen; centre it so the box below it is reachable.
  await pill.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await pill.click();
  const box = page.locator(`[id="${await pill.getAttribute('aria-controls')}"]`);
  await expect(box.getByText('Patterns found')).toBeVisible();
  await box.getByRole('link', { name: 'See details →' }).click();
  await expect(page).toHaveURL(/\/c\/[^#]+#safety$/);
  await expect(page.getByRole('tab', { name: 'Safety checks' })).toHaveAttribute('aria-selected', 'true');
});

test('Watchlist: a second tap closes the box, and Bangla shows translated text', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('watchlist', '["GP"]'); localStorage.setItem('lang', 'bn'); });
  await page.goto('/watchlist');
  // In Bangla the phone card labels (data-label) are Bangla too.
  const pill = page.locator('tbody td[data-label="সংকেত"] button.pill');
  await pill.click();
  await expect(pill).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('link', { name: 'বিস্তারিত দেখুন →' })).toBeVisible();
  await expect(page).toHaveURL(/\/watchlist/);
  await pill.click();
  await expect(pill).toHaveAttribute('aria-expanded', 'false');
  await page.locator('tbody td[data-label="সতর্ক-সংকেত পরীক্ষা"] button.pill').press('Enter');
  await expect(page.getByRole('link', { name: 'বিস্তারিত দেখুন →' })).toHaveAttribute('href', '/c/GP#safety');
});

test('Desktop: hover opens the box, leaving closes it, and a click keeps it open', async ({ page }, info) => {
  test.skip(isPhone(info.project.name), 'phones have no hover');
  await page.goto('/all');
  const pill = page.locator('tbody td[data-label="Signal"] button.pill').first();
  await pill.hover();
  await expect(pill).toHaveAttribute('aria-expanded', 'true');
  await page.locator('h1').hover();
  await expect(pill).toHaveAttribute('aria-expanded', 'false');
  await pill.hover();
  await pill.click();
  await page.locator('h1').hover();
  await expect(pill).toHaveAttribute('aria-expanded', 'true');
  await pill.click();
  await expect(pill).toHaveAttribute('aria-expanded', 'false');
});

test('Warning signs: each pill counts its real flags and lists them', async ({ page }) => {
  await page.goto('/warning-signs');
  const rows = page.locator('tbody tr');
  await expect(rows.first().locator('button.pill')).toBeVisible();
  const flagCount = async (i: number) => (await rows.nth(i).locator('td[data-label="Flags"]').innerText()).split(' · ').length;
  for (let i = 0; i < Math.min(await rows.count(), 8); i++) {
    const n = await flagCount(i);
    await expect(rows.nth(i).locator('button.pill')).toHaveText(n === 1 ? '1 flag pattern' : `${n} flag patterns`);
  }
  const pill = rows.first().locator('button.pill');
  await pill.click();
  const box = page.locator(`[id="${await pill.getAttribute('aria-controls')}"]`);
  await expect(box.locator('li')).toHaveCount(await flagCount(0));
  await expect(page).toHaveURL(/\/warning-signs/);
});

test('Compare: the warning-sign row is named so, and its pills explain themselves', async ({ page }) => {
  await page.goto('/compare?codes=GP,BEXIMCO');
  await expect(page.getByRole('rowheader', { name: 'Warning-sign check' })).toBeVisible();
  await expect(page.getByRole('rowheader', { name: 'Fraud check' })).toHaveCount(0);
  const pill = page.locator('tr', { has: page.getByRole('rowheader', { name: 'Signal', exact: true }) }).locator('button.pill').first();
  await pill.click();
  await expect(page.getByRole('link', { name: 'See details →' })).toHaveAttribute('href', /^\/c\/(GP|BEXIMCO)$/);
});

test('Company page: the big signal pill opens the same box', async ({ page }) => {
  await page.goto('/c/GP');
  const pill = page.locator('.verdict button.pill');
  await pill.click();
  await expect(pill).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('link', { name: 'See details →' })).toHaveAttribute('href', '/learn#signals');
});
