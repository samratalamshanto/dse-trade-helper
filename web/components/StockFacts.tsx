'use client';

import type { ReactNode } from 'react';
import { fmt, fmtDateLang, tone } from '@/components/format';
import { bnDate, bnDigits, useLang } from '@/components/i18n';
import { dividendSentence, MIN_TRADED_DAYS, parts, SPONSOR_FALL_PTS, type OwnerTrend, type StockFacts as Facts } from '@/lib/stock-facts';

const NOT_ADVICE = 'Facts from DSE data. Not advice.';

// One minus sign everywhere, and a value that rounds to zero shows as 0%, never -0%.
function signedPct(n: number, d: number): string {
  const r = Number(n.toFixed(d));
  return r === 0 ? `${fmt(0, d)}%` : `${r > 0 ? '+' : '−'}${fmt(Math.abs(r), d)}%`;
}

function useDigits(): (s: string) => string {
  const { lang } = useLang();
  return (s) => (lang === 'bn' ? bnDigits(s) : s);
}

// "Jun 2025 → Oct 2026" in the page language.
function useSpan(): (o: OwnerTrend) => string {
  const { lang } = useLang();
  const my = (s: string | null) => (s && lang === 'bn' ? bnDate(s) ?? s : s ?? '—');
  return (o) => `${my(o.from)} → ${my(o.to)}`;
}

// Decoration only: the caption under it carries the same number.
function RankBar({ pct }: { pct: number }) {
  return <div className="sf-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></div>;
}

function Owners({ o }: { o: OwnerTrend | null }) {
  const { t } = useLang();
  const dg = useDigits();
  const span = useSpan();
  const pct1 = (n: number | null) => (n == null ? '—' : dg(`${fmt(n, 1)}%`));
  if (!o) return <div className="small muted">{t('No shareholding report in DSE data')}</div>;
  if (!o.from) return <>
    <div className="small">{t('Sponsors')} <b>{pct1(o.sponsorTo)}</b> · {t('Foreign')} <b>{pct1(o.foreignTo)}</b></div>
    {o.to ? <div className="small muted">{t(`One report in the last 12 months (${o.to})`)}</div> : null}
  </>;
  const fell = o.current && o.sponsorFall != null && o.sponsorFall >= SPONSOR_FALL_PTS;
  return <>
    <div className="small">{t('Sponsors')} <b>{pct1(o.sponsorFrom)} → {pct1(o.sponsorTo)}</b>{' '}
      {fell ? <span className="pill s-caution">{t(`−${fmt(o.sponsorFall, 1)} pts`)}</span> : null}</div>
    <div className="small">{t('Foreign')} <b>{pct1(o.foreignFrom)} → {pct1(o.foreignTo)}</b></div>
    <div className="small">{t('Institutions')} <b>{pct1(o.institutionFrom)} → {pct1(o.institutionTo)}</b></div>
    <div className="small muted">{span(o)}</div>
  </>;
}

// The company page "Facts" block: 6-month change, daily swing, dividend change, owners.
export function StockFacts({ facts }: { facts: Facts | null | undefined }) {
  const { t, lang } = useLang();
  const dg = useDigits();
  if (!facts) return null;
  const { change6m, change6mRank, dsex6m, dsexAboveAverage, swing, swingRank, dividend: d } = facts;
  const above = change6mRank != null ? t(`Above ${change6mRank}% of DSE stocks on 6-month change`) : null;
  const calm = swingRank != null ? t(`Calmer than ${swingRank}% of DSE stocks`) : null;
  const flagged = !!d?.recent && (d.kind === 'cut' || d.kind === 'skip');
  const market = dsexAboveAverage == null ? null : t(dsexAboveAverage ? 'Market: DSEX is above its 200-day average.' : 'Market: DSEX is below its 200-day average.');
  return (
    <section className="panel sf-block" aria-labelledby="sf-title">
      <h2 className="h3" id="sf-title">{t('Facts')}</h2>
      <div className="sf-grid">
        <div className="sf-tile">
          <div className="sf-k">{t('6-month change')}</div>
          {change6m == null ? <>
            <div className="sf-v muted">—</div>
            <div className="small muted">{facts.historyDays < MIN_TRADED_DAYS ? t(`Not enough price history (${facts.historyDays} of ${MIN_TRADED_DAYS} trading days)`) : t('Not enough price history')}</div>
          </> : <>
            <div className={`sf-v ${tone(change6m)}`}>{dg(signedPct(change6m, 1))}</div>
            {dsex6m != null ? <div className="small">{t(`DSEX ${signedPct(dsex6m, 1)} in the same 6 months`)}</div> : null}
            {above ? <><RankBar pct={change6mRank!} /><div className="small muted">{above}</div></> : null}
          </>}
        </div>
        <div className="sf-tile">
          <div className="sf-k">{t('Daily swing (60 days)')}</div>
          {swing == null ? <>
            <div className="sf-v muted">—</div>
            <div className="small muted">{t('Not enough price history')}</div>
          </> : <>
            <div className="sf-v">{dg(`${fmt(swing, 1)}%`)}</div>
            {calm ? <><RankBar pct={swingRank!} /><div className="small muted">{calm}</div></> : null}
          </>}
        </div>
        <div className={`sf-tile${flagged ? ' sf-flag' : ''}`}>
          <div className="sf-k">{t('Dividend')}</div>
          {d ? <>
            <div className="sf-v">{t(d.cashPct + d.stockPct === 0 ? 'No dividend declared' : parts(d.cashPct, d.stockPct))}</div>
            <div className="small">{t(dividendSentence(d))}</div>
            <div className="small muted">{t('Announced')} {fmtDateLang(d.announced, lang)}</div>
          </> : <>
            <div className="sf-v muted">—</div>
            <div className="small muted">{t('No yearly dividend to compare in DSE data')}</div>
          </>}
        </div>
        <div className="sf-tile">
          <div className="sf-k">{t('Who owns it')}</div>
          <Owners o={facts.owners} />
        </div>
      </div>
      <p className="small muted sf-foot">{market ? `${market} · ` : ''}{t(NOT_ADVICE)}</p>
    </section>
  );
}

// Column heads for the row cells below (the holdings swing line is labelled in its cell).
export function StockFactHeads() {
  const { t } = useLang();
  return <><th className="n sf-th">{t('6-month change')}</th><th className="sf-th">{t('What changed')}</th></>;
}

function badgesOf(facts: Facts | null | undefined, span: (o: OwnerTrend) => string): Array<{ cls: string; text: string; title?: string }> {
  const d = facts?.dividend, o = facts?.owners;
  const out: Array<{ cls: string; text: string; title?: string }> = [];
  if (d?.recent && d.kind === 'cut') out.push({ cls: 's-caution', text: 'Dividend cut' });
  if (d?.recent && d.kind === 'skip') out.push({ cls: 's-caution', text: 'No dividend declared' });
  if (d?.recent && d.kind === 'up') out.push({ cls: 's-neutral', text: 'Dividend raised' });
  const fall = o?.current && o.from ? o.sponsorFall : null;
  const title = o?.from ? span(o) : undefined;
  if (fall != null && fall >= SPONSOR_FALL_PTS) out.push({ cls: 's-caution', text: `Sponsors −${fmt(fall, 1)} pts`, title });
  if (fall != null && fall <= -SPONSOR_FALL_PTS) out.push({ cls: 's-neutral', text: `Sponsors +${fmt(-fall, 1)} pts`, title });
  return out;
}

// Row cells for the watchlist and holdings. children: a badge from another feature (category change) that sits first in "What changed".
export function StockFactCells({ facts, swing = false, children }: { facts: Facts | null | undefined; swing?: boolean; children?: ReactNode }) {
  const { t } = useLang();
  const dg = useDigits();
  const badges = badgesOf(facts, useSpan());
  return <>
    <td className="n" data-label={t('6-month change')}>
      {facts?.change6m != null ? <span className={tone(Math.round(facts.change6m))}>{dg(signedPct(facts.change6m, 0))}</span> : <span className="muted">—</span>}
      {facts?.change6m != null && facts.dsex6m != null ? <div className="small muted">{t(`vs DSEX ${signedPct(facts.dsex6m, 0)}`)}</div> : null}
      {swing && facts?.swing != null ? <div className="small muted">{t(`swing ${fmt(facts.swing, 1)}%`)}</div> : null}</td>
    <td className="sf-changed" data-label={t('What changed')}>{children || badges.length
      ? <div className="sf-badges">{children}{badges.map((b) => <span key={b.text} className={`pill ${b.cls}`} title={b.title}>{t(b.text)}</span>)}</div>
      : <span className="small muted">{t('Nothing new')}</span>}</td>
  </>;
}

// The muted line under the watchlist and holdings tables.
export function StockFactsNote() {
  const { t } = useLang();
  return <p className="small muted">{t(NOT_ADVICE)}</p>;
}
