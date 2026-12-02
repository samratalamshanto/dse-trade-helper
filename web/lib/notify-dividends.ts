// Telegram alert when a watched or owned stock declares a lower cash dividend, or none after a paid year.
import { dividendSentence } from './stock-facts.ts';
import { escapeHtml } from './telegram.ts';
import type { Alert, NotifyInput } from './notify.ts';

// Shorter than the 30 days notify keeps sent keys, so each declaration is sent once.
export const DIVIDEND_ALERT_DAYS = 14;
const DAY_MS = 86_400_000;

export function dividendCutAlerts(input: Pick<NotifyInput, 'clock' | 'companies' | 'watchlist' | 'owned'>, site: string): Alert[] {
  const inScope = new Set([...input.watchlist, ...input.owned.filter((o) => o.shares > 0).map((o) => o.code)]);
  const since = new Date(Date.parse(input.clock.date + 'T00:00:00Z') - DIVIDEND_ALERT_DAYS * DAY_MS).toISOString().slice(0, 10);
  return (input.companies ?? []).flatMap((c) => {
    const d = c.facts?.dividend;
    if (!inScope.has(c.code) || !d || (d.kind !== 'cut' && d.kind !== 'skip') || d.announced < since) return [];
    const title = d.kind === 'cut' ? 'dividend cut' : 'no dividend declared';
    // One key per fiscal year, so a corrected re-announcement of the same final is not sent again.
    return [{ key: `divcut:${c.code}:${d.year}`,
      text: `✂️ <b>${escapeHtml(c.code)} — ${title}</b>\n${escapeHtml(dividendSentence(d))}\nAnnounced on DSE: ${d.announced}\nOpen: ${site}/c/${encodeURIComponent(c.code)}` }];
  });
}
