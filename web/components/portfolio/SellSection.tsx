import Link from 'next/link';
import { CompanyCode, useCodeInfo } from '@/components/CompanyCode';
import { fmt } from '@/components/format';
import { useLang } from '@/components/i18n';
import type { SellNow } from '@/lib/sell-now';
import { signed, tone } from '@/components/portfolio/Summary';
import css from '@/app/portfolio/trades.module.css';

export interface SellTotals { cash: number; fee: number; pl: number; noPrice: number; cost: number }

// "If you sold today" group under the summary: its own heading, so it is not mixed with the figures that leave out the sell commission.
export function SellCards({ totals, pct }: { totals: SellTotals; pct: number }) {
  const { t } = useLang();
  return (
    <section className={`panel ${css.section}`} aria-labelledby="sell-cards-h">
      <h2 className="h3" id="sell-cards-h">{t('If you sold everything today')}</h2>
      <p className="small muted">{t(`Buy and sell commission both counted (${pct}%). Profit / loss now above leaves out the sell commission.`)}{totals.noPrice ? ' ' + t(`Leaves out ${totals.noPrice} without a live price.`) : ''}</p>
      <div className={css.summary}>
        <div><div className={css.label}>{t('Cash back')}</div><div className={`${css.value} ${css.headline}`}>৳{fmt(totals.cash)}</div><div className="small muted">{t(`after ৳${fmt(totals.fee)} sell commission`)}</div></div>
        <div><div className={css.label}>{t('Profit / loss after selling')}</div><div className={`${css.value} ${css.headline} ${tone(totals.pl)}`}>{signed(totals.pl)}{totals.cost ? ` (${fmt((totals.pl / totals.cost) * 100)}%)` : ''}</div></div>
      </div>
    </section>
  );
}

// One row a held code: the price that gets its cost back after both commissions, and what selling all of it now returns.
export function SellSection({ rows, pct }: { rows: SellNow[]; pct: number }) {
  const { t } = useLang();
  const info = useCodeInfo();
  if (!rows.length) return null;
  return (
    <section className={`panel table-wrap ${css.section}`} aria-labelledby="sell-now-h">
      <h2 className="h3" id="sell-now-h">{t('Selling: break-even after commission')}</h2>
      <p className="small muted">{t(`Your cost includes the ${pct}% buy commission. The break-even price gets it back after the ${pct}% sell commission.`)}</p>
      <table className="cards">
        <thead><tr><th>{t('Code')}</th><th className="n">{t('Shares')}</th><th className="n">{t('Your cost per share')}</th><th className="n">{t('Break-even price')}</th><th className="n">{t('Price now')}</th><th className="n">{t('Rise needed')}</th><th className="n">{t('Cash back')}</th><th className="n">{t('Profit / loss')}</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.code}>
            <td><Link href={`/c/${encodeURIComponent(r.code)}`}><b><CompanyCode code={r.code} {...info(r.code)} /></b></Link></td>
            <td className="n" data-label={t('Shares')}>{r.shares}</td>
            <td className="n" data-label={t('Your cost per share')}>৳{fmt(r.cost)}</td>
            <td className="n" data-label={t('Break-even price')}><b>৳{fmt(r.breakEven)}</b></td>
            <td className="n" data-label={t('Price now')}>{r.price == null ? '—' : `৳${fmt(r.price)}`}</td>
            <td className="n" data-label={t('Rise needed')}>{r.price == null || r.gapPct == null ? '—' : r.reached ? <span className={css.up}>{t('Reached')}</span> : `+${r.gapPct.toFixed(1)}% (৳${fmt(r.breakEven - r.price)})`}</td>
            <td className="n" data-label={t('Cash back')}>{r.cash == null ? '—' : `৳${fmt(r.cash)}`}</td>
            <td className={`n ${tone(r.pl)}`} data-label={t('Profit / loss')}>{signed(r.pl)}</td>
          </tr>
        ))}</tbody>
      </table>
    </section>
  );
}
