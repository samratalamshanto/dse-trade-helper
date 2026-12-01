'use client';

import { useApi } from '@/components/AppProvider';
import { useLang } from '@/components/i18n';
import { fmt, fmtDateLang } from '@/components/format';
import { Info, Skeleton } from '@/components/ui';
import { RatesStrip } from '@/components/home/RatesStrip';
import type { MarketPulse } from '@/lib/market-pulse';

const BANGLA = /[ঀ-৿]/;

function TodayCard({ d }: { d: NonNullable<MarketPulse['today']> }) {
  const { t, lang } = useLang();
  const avg = d.average;
  return (
    <section className="panel mkt-card" aria-labelledby="mkt-today">
      <div className="mkt-card-head"><h2 className="h3" id="mkt-today">{t(d.live ? "Today's market" : 'Last session')}</h2><span className="small muted">{fmtDateLang(d.date, lang)}</span></div>
      <dl className="mkt-breadth">
        <div><dt>{t('Up')}</dt><dd className="mono up">{d.advanced}</dd></div>
        <div><dt>{t('Down')}</dt><dd className="mono down">{d.declined}</dd></div>
        <div><dt>{t('Same')}</dt><dd className="mono">{d.unchanged}</dd></div>
      </dl>
      {d.top10Share == null ? <p className="small muted">{t('The top-10 share was not stored for this day.')}</p>
        : <p className="mkt-line">{t(`Top 10 stocks = ${fmt(d.top10Share, 0)}% of turnover`)} <Info text="Share of the day's traded value in DSE's price list taken by the 10 stocks with the most value traded." />
          <span className="small muted mkt-sub">{avg.avg == null ? t(`30-day average: building, ${avg.days} of ${d.averageNeeds} days`) : t(`30-day average ${fmt(avg.avg, 0)}%`)}</span></p>}
      {d.dsex ? <p className="small muted mkt-line">{t(d.dsex.above ? `DSEX is above its 200-day average (${fmt(d.dsex.avg, 0)}).` : `DSEX is below its 200-day average (${fmt(d.dsex.avg, 0)}).`)}</p> : null}
      <p className="small muted mkt-foot">{t('Source: DSE price list and DSEX history.')}</p>
    </section>
  );
}

function NoticesCard({ n }: { n: MarketPulse['notices'] }) {
  const { t, lang } = useLang();
  const allFailed = n.failed.length === 2;
  return (
    <section className="panel mkt-card" aria-labelledby="mkt-notices">
      <div className="mkt-card-head"><h2 className="h3" id="mkt-notices">{t('DSE and BSEC notices')}</h2></div>
      {n.items.length ? <ul className="mkt-notices">
        {n.items.map((x) => (
          <li key={x.via + x.title}><a href={x.url} target="_blank" rel="noopener noreferrer">
            <span className="mkt-title" lang={BANGLA.test(x.title) ? 'bn' : 'en'}>{x.title}</span>
            <span className="small muted mkt-meta">{t(x.via === 'bsec-press' ? 'BSEC press release · PDF' : 'DSE news')} · {fmtDateLang(x.date, lang)} <span aria-hidden="true">↗</span><span className="sr-only"> ({t('opens in a new tab')})</span></span>
          </a></li>
        ))}
      </ul> : <p className="small muted">{t(allFailed ? 'Notices could not be loaded now. Try Refresh in a minute.' : 'No DSE or BSEC notice in the latest DSE news feed.')}</p>}
      {n.items.length && n.failed.includes('BSEC') ? <p className="small muted">{t('BSEC press releases could not be loaded now.')}</p> : null}
      {n.items.length && n.failed.includes('DSE') ? <p className="small muted">{t('DSE news could not be loaded now.')}</p> : null}
      <p className="small muted mkt-foot">{t('Official titles and links only. Repeats hidden.')}</p>
    </section>
  );
}

// Rates strip and market cards on the home page.
export function MarketCards() {
  const { t } = useLang();
  const { data, error } = useApi<MarketPulse>('/api/market');
  if (!data) return error ? <p className="note warn small">{t('Market cards could not be loaded')}: {error}. {t('Try Refresh in a minute.')}</p> : <div className="mkt-grid grid"><Skeleton label="Loading market cards" rows={4} /></div>;
  return (
    <>
      {data.macro ? <RatesStrip macro={data.macro} /> : null}
      <div className="grid mkt-grid">
        {data.today ? <TodayCard d={data.today} /> : null}
        <NoticesCard n={data.notices} />
      </div>
    </>
  );
}
