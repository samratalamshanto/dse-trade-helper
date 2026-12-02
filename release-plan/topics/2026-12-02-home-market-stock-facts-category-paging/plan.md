# Plan — home market cards, stock facts, category alerts, pagination, sell break-even

Status: PUSHED to `origin/main` up to bdb6b93 (07:16 and 07:35, 2 Dec). Sell break-even batch 45e49b6 and live-audit fixes (bb1e577, 698db1b, dcb4b1b, 2ba3e55) merged on local `main`, push pending.
These four features go out in one push, so they share one plan. Each one has its own row below.

## Contents
1. Goal
2. Deploy dependencies
3. Rollback
4. Checklist before prod
- Log

## 1 Goal
- Pagination: lists on `/all`, `/dividends`, `/warning-signs` and `/my-trades` show pages with Previous and Next.
- Home market cards: market breadth, top-10 share of turnover, a 30-day average, DSE and BSEC notices, and a rates strip (policy rate, USD/BDT, inflation).
- Category alerts: a pill shows a DSE category move (for example A → Z) on home, company, watchlist and portfolio. Telegram sends an alert. The scorecard grades each rule.
- Sell break-even: on Portfolio, a "Selling" table (cost with the buy commission, break-even price after the sell commission, cash back, profit/loss) and an "If you sold everything today" group. Pager always shown with a 10-row size, also on Portfolio All trades and Alerts rules; alert rules get filters and an "Already true" badge.
- Live-audit fixes: a failed or cut-off request keeps the last data with Retry (no crash); untraded shares get no 52-week range or verdict; market cap at price now; pagers on /range, /watchlist and price history; plan status filter; alert form warns when a target is already met; **old price rules without a stop now fire once and turn off**; duplicate alert rules merged.
- Stock facts: 6-month change against DSEX, daily swing, a dividend cut alert and sponsor ownership on company, watchlist and holdings.

## 2 Deploy dependencies
| Item | Detail |
|---|---|
| Code | `dse` repo. Commits: 44ec6c7 (pagination), e13ef6e (market cards merge), 9b3e889 (category merge), bdb6b93 (stock facts merge), 45e49b6 (sell break-even, pager, alert filters merge), bb1e577 + 698db1b + dcb4b1b + 2ba3e55 (live-audit fixes). |
| Services | Vercel web app. GitHub Actions `refresh-data.yml` now also commits `data/market-days.json`. |
| Config, env, secrets | None new. Telegram alerts use the existing bot settings. |
| Behaviour change users notice | A saved price alert with no stop setting now fires once and turns off (was: every trading day). Duplicate alert rules show once. Market cap uses price now. |
| Data | New `web/data/macro.json` (seed, `checkedBy: null`, so the rates strip stays hidden until the owner checks the values). New `web/data/market-days.json` (the daily job fills it; the 30-day average shows after 20 trading days). |
| Routes, API | New `GET /api/market` and `GET /api/category-changes`. `/api/dashboard` adds `categoryChanges`. |
| Outside sources | DSE and BSEC notice pages, and the DSEX index history from DSE. A failed fetch hides that part and shows a note. |
| Deploy order | One push to `main`, then the Vercel deploy. |

## 3 Rollback
Revert the four commits listed above and push. No stored user data changes. `market-days.json` can stay.

## 4 Checklist before prod
- [x] Unit tests green: 572 pass on bdb6b93; 580 pass on 45e49b6.
- [x] Types: `npx tsc --noEmit` exit 0 on bdb6b93.
- [x] Production build green (`next build --webpack`, scratch copy): exit 0 on bdb6b93 and on the sell worktree.
- [ ] e2e: 444 passed on bdb6b93 and on the sell worktree. Still failing on both, not from these changes: `e2e/bangla.spec.ts:40` (alerts in Bangla, two "Add rule" buttons) and `e2e/trades.spec.ts:243,327` (Telegram panel text).
- [x] Review: category diff PASS (1 LOW, deferred); stock facts diff PASS (1 MEDIUM and 1 LOW fixed in 89797b3, 2 LOW deferred).
- [ ] Owner checks `macro.json` values and sets `checkedBy` before the rates strip shows.
- [ ] Proof checked by the user: `claude-proof/2026/12/{dse-pagination,trade-helper-home-market,trade-helper-category-and-rule-grading,trade-helper-stock-facts,trade-helper-sell-breakeven}/`.
- [ ] Pushed by the user.

Deferred LOW findings:
- `web/lib/notify.ts:219`: the same category move three times in three days can delay that alert by one day.
- `web/lib/stock-facts.ts:35`: for a share halted for months, the 6-month window is longer than 6 months.
- `web/components/StockFacts.tsx:135`: at exactly ±0.5 %, the colour and the text can round differently.

## Log
- 2026-12-02 — merged pagination, market cards, category alerts and stock facts on local `main`. Fixed two stock-facts review findings. Unit tests and types green. Push pending (user).
- 2026-12-02 — bdb6b93 found on origin (pushed 07:35, not by this session). Built sell break-even, always-on pager (10/25/50/100) and alert rule filters + already-true badge (33ce503, merged 45e49b6); code and design review findings fixed before commit. Push pending (user).
- 2026-12-02 — live-site DevTools audit (21 routes × 3 sizes) → 4 fix lanes, each reviewed and its findings fixed, merged as bb1e577, 698db1b, dcb4b1b, 2ba3e55. 596 unit tests pass; build green. Push pending.
