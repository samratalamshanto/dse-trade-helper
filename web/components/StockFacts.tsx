'use client';

import type { ReactNode } from 'react';
import { fmt, fmtDateLang, signed, tone } from '@/components/format';
import { bnDate, useLang } from '@/components/i18n';
import { dividendSentence, parts, SIX_MONTH_DAYS, SPONSOR_FALL_PTS, type StockFacts as Facts } from '@/lib/stock-facts';

const pct1 = (n: number | null) => (n == null ? '—' : `${fmt(n, 1)}%`);

function RankBar({ pct, label }: { pct: number; label: string }) {
  return <div className="sf-bar" role="img" aria-label={label}><i style={{ width: `${pct}%` }} /></div>;
}

// The company page "Facts" block: 6-month change, daily swing, dividend change, owners.
export function StockFacts({ facts }: { facts: Facts | null | undefined }) {
  const { t, lang } = useLang();
  if (!facts) return null;
  const { change6m, change6mRank, swing, swingRank, dividend: d, owners: o } = facts;
  const strong = change6mRank != null ? t(`Stronger than ${change6mRank}% of DSE stocks`) : null;
  const calm = swingRank != null ? t(`Calmer than ${swingRank}% of DSE stocks`) : null;
  const when = (my: string | null) => (my && lang === 'bn' ? bnDate(my) ?? my : my);
  const flagged = d && (d.kind === 'cut' || d.kind === 'skip');
  const fell = o?.sponsorFall != null && o.sponsorFall >= SPONSOR_FALL_PTS;
  return (
    <section className="panel sf-block" aria-labelledby="sf-title">
      <h2 className="h3" id="sf-title">{t('Facts')}</h2>
      <div className="sf-grid">
        <div className="sf-tile">
          <div className="sf-k">{t('6-month change')}</div>
          {change6m == null ? <>
            <div className="sf-v muted">—</div>
            <div className="small muted">{t(`Not enough price history (${facts.historyDays} of ${SIX_MONTH_DAYS + 1} trading days)`)}</div>
          </> : <>
            <div className={`sf-v mono ${tone(change6m)}`}>{signed(change6m)}</div>
            {strong ? <><RankBar pct={change6mRank!} label={strong} /><div className="small muted">{strong}</div></> : null}
          </>}
        </div>
        <div className="sf-tile">
          <div className="sf-k">{t('Daily swing (60 days)')}</div>
          {swing == null ? <>
            <div className="sf-v muted">—</div>
            <div className="small muted">{t('Not enough price history')}</div>
          </> : <>
            <div className="sf-v mono">{pct1(swing)}</div>
            {calm ? <><RankBar pct={swingRank!} label={calm} /><div className="small muted">{calm}</div></> : null}
          </>}
        </div>
        <div className={`sf-tile${flagged ? ' sf-flag' : ''}`}>
          <div className="sf-k">{t('Dividend')}</div>
          {d ? <>
            <div className="sf-v">{t(parts(d.cashPct, d.stockPct))}</div>
            <div className="small">{t(dividendSentence(d))}</div>
            <div className="small muted">{t('Announced')} {fmtDateLang(d.announced, lang)}</div>
          </> : <>
            <div className="sf-v muted">—</div>
            <div className="small muted">{t('No yearly dividend to compare in DSE data')}</div>
          </>}
        </div>
        <div className="sf-tile">
          <div className="sf-k">{t('Who owns it')}</div>
          {!o ? <div className="small muted">{t('No shareholding report in DSE data')}</div> : o.from ? <>
            <div className="small">{t('Sponsors')} <b className="mono">{pct1(o.sponsorFrom)} → {pct1(o.sponsorTo)}</b>{' '}
              {fell ? <span className="pill s-caution">{t(`−${fmt(o.sponsorFall, 1)} pts`)}</span> : null}</div>
            <div className="small">{t('Foreign')} <b className="mono">{pct1(o.foreignFrom)} → {pct1(o.foreignTo)}</b></div>
            <div className="small">{t('Institutions')} <b className="mono">{pct1(o.institutionFrom)} → {pct1(o.institutionTo)}</b></div>
            <div className="small muted">{when(o.from)} → {when(o.to)}</div>
          </> : <>
            <div className="small">{t('Sponsors')} <b className="mono">{pct1(o.sponsorTo)}</b> · {t('Foreign')} <b className="mono">{pct1(o.foreignTo)}</b></div>
            <div className="small muted">{t(`Only one report date published (${o.to})`)}</div>
          </>}
        </div>
      </div>
      <p className="small muted sf-foot">{t('Facts from DSE data. Not advice.')}</p>
    </section>
  );
}

// Column heads for the row cells below; swing adds the "Daily swing" column (holdings).
export function StockFactHeads({ swing = false }: { swing?: boolean }) {
  const { t } = useLang();
  return <><th className="n">{t('6 months')}</th>{swing ? <th className="n">{t('Daily swing')}</th> : null}<th>{t('What changed')}</th></>;
}

// Row cells for the watchlist and holdings; children (another badge) sit first in "What changed".
export function StockFactCells({ facts, swing = false, children }: { facts: Facts | null | undefined; swing?: boolean; children?: ReactNode }) {
  const { t } = useLang();
  const d = facts?.dividend, fall = facts?.owners?.sponsorFall;
  const badges: Array<[string, string]> = [];
  if (d?.recent && d.kind === 'cut') badges.push(['s-caution', t('Dividend cut')]);
  if (d?.recent && d.kind === 'skip') badges.push(['s-caution', t('Dividend skipped')]);
  if (d?.recent && d.kind === 'up') badges.push(['s-neutral', t('Dividend raised')]);
  if (fall != null && fall >= SPONSOR_FALL_PTS) badges.push(['s-caution', t(`Sponsors −${fmt(fall, 1)} pts`)]);
  if (fall != null && fall <= -SPONSOR_FALL_PTS) badges.push(['s-neutral', t(`Sponsors +${fmt(-fall, 1)} pts`)]);
  return <>
    <td className="n mono" data-label={t('6 months')}>{facts?.change6m != null ? <span className={tone(facts.change6m)}>{signed(facts.change6m, 0)}</span> : <span className="muted">—</span>}</td>
    {swing ? <td className="n mono" data-label={t('Daily swing')}>{pct1(facts?.swing ?? null)}</td> : null}
    <td className="sf-changed" data-label={t('What changed')}>{children || badges.length
      ? <div className="sf-badges">{children}{badges.map(([cls, text]) => <span key={text} className={`pill ${cls}`}>{text}</span>)}</div>
      : <span className="small muted">{t('Nothing new')}</span>}</td>
  </>;
}
