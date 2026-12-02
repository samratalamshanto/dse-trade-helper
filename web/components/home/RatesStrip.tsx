'use client';

import { bnDate, useLang } from '@/components/i18n';
import { dhakaToday, fmt, fmtDate, monthName, monthYearShort } from '@/components/format';
import type { ShownMacro } from '@/lib/market-pulse';

const NEXT_EVENTS = 2;

function Source({ s }: { s: { source: string; url: string } }) {
  const { t } = useLang();
  return <a href={s.url} target="_blank" rel="noopener noreferrer">{s.source} <span aria-hidden="true">↗</span><span className="sr-only"> ({t('opens in a new tab')})</span></a>;
}

function rateChange(p: ShownMacro['policyRate'], t: (s: string) => string): string {
  if (p.value < p.previous) return t(`cut from ${fmt(p.previous)}% on ${fmtDate(p.changed)}`);
  if (p.value > p.previous) return t(`raised from ${fmt(p.previous)}% on ${fmtDate(p.changed)}`);
  return t(`unchanged since ${fmtDate(p.changed)}`);
}

// Hand-edited rates (data/macro.json), shown only after the owner checked them; each value carries its date and source.
export function RatesStrip({ macro }: { macro: ShownMacro }) {
  const { t, lang } = useLang();
  const month = (ym: string) => (lang === 'bn' ? bnDate(monthName(ym)) ?? ym : monthYearShort(ym));
  const { policyRate: p, usdBdt: u, inflation: i } = macro;
  const thisMonth = dhakaToday().slice(0, 7);
  const next = macro.events.filter((e) => e.month >= thisMonth).sort((a, b) => a.month.localeCompare(b.month)).slice(0, NEXT_EVENTS);
  return (
    <section className="panel rates-strip" aria-label={t('Rates and calendar')}>
      <ul>
        <li><span className="rate-k">{t('Policy rate')}</span> <b className="mono">{fmt(p.value)}%</b> <span className="rate-meta">{rateChange(p, t)} · <Source s={p} /></span></li>
        {u ? <li><span className="rate-k">{t('USD/BDT')}</span> <b className="mono">{fmt(u.value)}</b> <span className="rate-meta">{lang === 'bn' ? bnDate(fmtDate(u.date)) : fmtDate(u.date)} · <Source s={u} /></span></li> : null}
        {i ? <li><span className="rate-k">{t('Inflation')}</span> <b className="mono">{fmt(i.value)}%</b> <span className="rate-meta">{month(i.month)} · <Source s={i} /></span></li> : null}
        {next.length ? <li className="rate-next"><span className="rate-k">{t('Coming up')}</span> {next.map((e, n) => <span key={e.label + e.month}>{n ? ' · ' : ''}{t(e.label)} <span className="rate-meta">{month(e.month)}</span></span>)}</li> : null}
      </ul>
    </section>
  );
}
