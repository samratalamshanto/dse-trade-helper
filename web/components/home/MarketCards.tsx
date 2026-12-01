'use client';

import { useApi } from '@/components/AppProvider';
import { useLang } from '@/components/i18n';
import { fmt, fmtDateLang } from '@/components/format';
import { Info, Skeleton } from '@/components/ui';
import { RatesStrip } from '@/components/home/RatesStrip';
import type { MarketPulse } from '@/lib/market-pulse';

const BANGLA = /[ঀ-৿]/;

type Today = NonNullable<MarketPulse['today']>;

function averageLine(d: Today, t: (s: string) => string): string {
  if (d.average.avg == null) return t(`30-day average: shown after ${d.averageNeeds} trading days (${d.average.days} so far)`);
  return t(`30-day average ${fmt(d.average.avg, 0)}%`);
}

function TodayCard({ d }: { d: Today }) {
  const { t, lang } = useLang();
  const dsex = d.dsex ? fmt(d.dsex.avg, 0) : '';
  return (
    <section className="panel mkt-card" aria-labelledby="mkt-today">
      <div className="mkt-card-head"><h2 className="h3" id="mkt-today">{t(d.live ? "Today's market" : 'Last session')}</h2><span className="small muted">{fmtDateLang(d.date, lang)}</span></div>
      {d.top10Share == null ? <p className="small muted">{t('The top-10 share was not stored for this day.')}</p>
        : <p className="mkt-share">{t(`Top 10 stocks = ${fmt(d.top10Share, 0)}% of turnover`)} <Info text="Share of the day's traded value in DSE's price list taken by the 10 stocks with the most value traded." />
          <span className="small muted mkt-sub">{averageLine(d, t)}</span></p>}
      <p className="mkt-breadth">{t('Up')} <b className="mono up">{d.advanced}</b> · {t('Down')} <b className="mono down">{d.declined}</b> · {t('Unchanged')} <b className="mono">{d.unchanged}</b></p>
      {d.dsex ? <p className="small muted">{t(d.dsex.above ? `DSEX is above its 200-day average (${dsex}).` : `DSEX is below its 200-day average (${dsex}).`)}</p> : null}
      <p className="small muted mkt-foot">{t('Source: DSE price list and DSEX history.')}</p>
    </section>
  );
}

function NoticesCard({ n }: { n: MarketPulse['notices'] }) {
  const { t, lang } = useLang();
  const has = n.items.length > 0;
  return (
    <section className="panel mkt-card" aria-labelledby="mkt-notices">
      <div className="mkt-card-head"><h2 className="h3" id="mkt-notices">{t('DSE and BSEC notices')}</h2></div>
      {has ? <ul className="mkt-notices">
        {n.items.map((x) => (
          <li key={x.via + x.title}><a href={x.url} target="_blank" rel="noopener noreferrer">
            <span className="mkt-title" lang={BANGLA.test(x.title) ? 'bn' : 'en'}>{x.title}</span>
            <span className="small muted">{t(x.via === 'bsec-press' ? 'BSEC press release · PDF' : 'via DSE news page')} · {fmtDateLang(x.date, lang)} <span aria-hidden="true">↗</span><span className="sr-only"> ({t('opens in a new tab')})</span></span>
          </a></li>
        ))}
      </ul> : null}
      {!has && n.failed.length === 2 ? <p className="note warn small">{t('Notices could not be loaded now. Try Refresh in a minute.')}</p> : null}
      {!has && n.failed.length < 2 ? <p className="small muted">{t('No DSE or BSEC notice in the latest DSE news feed.')}</p> : null}
      {has && n.failed.includes('BSEC') ? <p className="small muted">{t('BSEC press releases could not be loaded now.')}</p> : null}
      {has && n.failed.includes('DSE') ? <p className="small muted">{t('DSE news could not be loaded now.')}</p> : null}
      {has ? <p className="small muted mkt-foot">{t('Official titles and links only. Repeats hidden.')}</p> : null}
    </section>
  );
}

// Rates strip and market cards on the home page.
export function MarketCards() {
  const { t } = useLang();
  const { data, error } = useApi<MarketPulse>('/api/market');
  if (error && !data) return <p className="note warn small">{t('Market cards could not be loaded')}: {error}. {t('Try Refresh in a minute.')}</p>;
  if (!data) return <div className="mkt-grid grid"><Skeleton label="Loading market cards…" rows={4} /></div>;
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
