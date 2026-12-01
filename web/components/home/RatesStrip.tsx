'use client';

import { bnDate, useLang } from '@/components/i18n';
import { dhakaToday, fmt, fmtDate, monthName, monthYearShort } from '@/components/format';
import type { Macro } from '@/lib/market-pulse';

const NEXT_EVENTS = 2;

function Source({ s }: { s: { source: string; url: string } }) {
  const { t } = useLang();
  return <a href={s.url} target="_blank" rel="noopener noreferrer">{s.source} <span aria-hidden="true">↗</span><span className="sr-only"> ({t('opens in a new tab')})</span></a>;
}

// Hand-edited rates (data/macro.json): each value carries its date and source; hidden when the file is missing or broken.
export function RatesStrip({ macro }: { macro: Macro }) {
  const { t, lang } = useLang();
  const month = (ym: string) => (lang === 'bn' ? bnDate(monthName(ym)) ?? ym : monthYearShort(ym));
  const { policyRate: p, usdBdt: u, inflation: i } = macro;
  const thisMonth = dhakaToday().slice(0, 7);
  const next = macro.events.filter((e) => e.month >= thisMonth).sort((a, b) => a.month.localeCompare(b.month)).slice(0, NEXT_EVENTS);
  const change = p.value < p.previous ? t(`cut from ${fmt(p.previous)}% on ${fmtDate(p.changed)}`)
    : p.value > p.previous ? t(`raised from ${fmt(p.previous)}% on ${fmtDate(p.changed)}`) : t(`unchanged since ${fmtDate(p.changed)}`);
  return (
    <section className="panel rates-strip" aria-label={t('Rates and calendar')}>
      <ul>
        <li><span className="rate-k">{t('Policy rate')}</span> <b className="mono">{fmt(p.value)}%</b> <span className="rate-meta">{change} · <Source s={p} /></span></li>
        <li><span className="rate-k">{t('USD/BDT')}</span> <b className="mono">{fmt(u.value)}</b> <span className="rate-meta">{lang === 'bn' ? bnDate(fmtDate(u.date)) : fmtDate(u.date)} · <Source s={u} /></span></li>
        <li><span className="rate-k">{t('Inflation')}</span> <b className="mono">{fmt(i.value)}%</b> <span className="rate-meta">{month(i.month)} · <Source s={i} /></span></li>
        {next.length ? <li className="rate-next"><span className="rate-k">{t('Next')}</span> {next.map((e, n) => <span key={e.label + e.month}>{n ? ' · ' : ''}{t(e.label)} <span className="rate-meta">{month(e.month)}</span></span>)}</li> : null}
      </ul>
      {macro.checkedBy ? null : <p className="small muted rate-unchecked">{t('Entered by hand and not yet checked by the site owner. Check each value at its source.')}</p>}
    </section>
  );
}
