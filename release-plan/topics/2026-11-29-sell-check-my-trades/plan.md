# Plan — sell needs held shares, My trades page

Status: BUILT on branch `feature/sell-check-trades-page`. Not committed, not merged, not deployed.

## Contents
1. Goal
2. Deploy dependencies
3. Rollback
4. Checklist before prod
- Log

## 1 Goal
- A sell can only use shares that are held on the trade date, in the same account (real or practice).
- The check runs on add, edit and delete, in both storages: Google Sheet (server) and this browser (localStorage).
- A broker Excel import skips each sell without held shares and lists it; the other rows import.
- On Portfolio, a new sell picks its code from a dropdown of held shares ("GP — 10 held").
- New page `/my-trades`: search, side and date filters, real or practice, totals that follow the filters, profit of each sell.
- The welcome guide, the PDF guide and the demo video describe both.

## 2 Deploy dependencies
| Item | Detail |
|---|---|
| Code | `dse` repo, `web/` only. Branch `feature/sell-check-trades-page`. Commit: not yet. |
| Services | Vercel web app only. No change to the GitHub Actions jobs. |
| Config, env, secrets | None. |
| Data, migrations | None. The Sheet columns do not change. Old short sells already saved still load and can be deleted. |
| Routes | New page `/my-trades`. `/trades` still redirects to `/portfolio` (`web/next.config.ts:31`), unchanged. |
| API | `POST/PUT/DELETE /api/trades…` can now answer 400 "Not saved: you held only …". `POST /api/trades/import` lists skipped sells in `errors`. |
| Static files | `web/public/user-guide.pdf`, `web/public/demo.mp4`, `web/public/demo.vtt` replaced. |
| Deploy order | One deploy. |

## 3 Rollback
Revert the merge commit and redeploy. No data changes to undo.

## 4 Checklist before prod
- [ ] Unit tests green (`npm test`).
- [ ] e2e green, including `e2e/sell-and-trades.spec.ts`.
- [ ] Production build green.
- [ ] Review findings fixed (two review lanes).
- [ ] Sheet mode checked once with a real Google sign-in (not covered by automated tests).
- [ ] Proof checked by the user: `claude-proof/2026/11/dse-sell-check-trades-page/`.

## Log
- 2026-11-29 — built the sell check, import skip, held-shares dropdown and `/my-trades`; guide, PDF and demo video updated; commits 12feb3f + video commit, code pushed 08:45 (c13d092); video f8e4715 merged, push pending (user).
