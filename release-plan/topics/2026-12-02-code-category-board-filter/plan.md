# Plan — company code with category and board, category filter

Status: committed on local `main`. Push pending (user).

## 1 Goal
- Every visible company code shows as `GP[A]`, with the DSE board (`PUBLIC`, `SME`, ...) in small grey text after it. The idea comes from the UGrow app.
- Category chips (All / A / B / N / Z) on `/all`, `/range` and `/dividends`. On `/all` the chips replace the category dropdown that was in the folded Filters panel.
- Watchlist rows show a grey `Trd | Vol | Val` line for today. The line is hidden before the first trade.

## 2 Deploy dependencies
| Item | Detail |
|---|---|
| Code | `dse` repo, one commit (hash in the Log). New `web/components/CompanyCode.tsx` and `web/components/CategoryFilter.tsx`. |
| Services | Vercel web app only. |
| Config, env, secrets | None. |
| Routes, API | `GET /api/companies` rows add `board`, `trades`, `volume`, `valueMn`. These are new fields, so existing readers keep working. |
| Data | None. The fields come from the live DSE snapshot that is already loaded. |
| URL | `/all?cat=` already existed. `/range?cat=` is new. Dividends keeps the filter in page state only. |
| Behaviour change users notice | Codes are wider. The "Category X" / "Cat X" text under a code is removed, because the code now carries it. |

## 3 Rollback
Revert the one commit. No data or config change to undo.

## 4 Checklist before prod
- [ ] Unit tests, type check and lint green on the commit.
- [ ] Playwright e2e green on the commit.
- [ ] Check on the live site: `/all`, `/watchlist`, `/c/GP`, `/dividends`, `/range` at phone and desktop width.
- [ ] Signal scorecard shows `CODE[X]` once it has a list (it had none locally).

## Log
- 2026-12-02 — committed as 8a2d612 on local `main`. 597 unit tests pass. Browser proof is in `claude-proof/2026/12/dse-code-category/`.
- 2026-12-02 — two review lanes (TypeScript/UI and OCR) found no CRITICAL or HIGH; MEDIUM findings fixed (Clear filters with a chip only, space before the board, one lookup per list, range reads category from the row, picker and income table codes). 598 unit tests, build green, e2e 472/476 run pass; the 4 failures are 2 old Telegram tests (setup moved to Alerts in ee44660), not this change.
