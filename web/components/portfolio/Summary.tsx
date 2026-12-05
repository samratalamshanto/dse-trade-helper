import type { ReactNode } from 'react';
import { fmt } from '@/components/format';
import { useLang } from '@/components/i18n';
import type { Valued } from '@/components/trades-client';
import { MAX_WEIGHT_PCT } from '@/lib/buy-planner';
import { breakEvenPrice } from '@/lib/positions';
import css from '@/app/portfolio/trades.module.css';

export function tone(x: number | null): string {
  if (x == null || x === 0) return '';
  return x > 0 ? css.up : css.down;
}
export function signed(x: number | null): string {
  if (x == null) return '—';
  if (x > 0) return `+৳${fmt(x)}`;
  if (x < 0) return `-৳${fmt(-x)}`;
  return `৳${fmt(0)}`;
}

export interface MoneyTotals { bought: number; sold: number }

// dividends: cash dividends received on every company traded, sold-out ones included (null while loading).
// noDividendData: codes whose company data could not be read; their dividends are left out and named.
// Total result = profit on shares held now + profit from sales + dividends received; fees are already inside all three.
export function Summary({ holdings, commissionPaid, dividends, noDividendData = [], totals, children }: { holdings: Valued[]; commissionPaid: number; dividends: number | null; noDividendData?: string[]; totals: MoneyTotals; children?: ReactNode }) {
  const { t } = useLang();
  const cost = holdings.reduce((a, h) => a + h.invested, 0);
  // A held share without a live price makes value, profit now and the total unknown; cost is never shown as value.
  const unpriced = holdings.some((h) => h.shares > 0 && h.value == null);
  const value = unpriced ? null : holdings.reduce((a, h) => a + (h.value ?? 0), 0);
  const realised = holdings.reduce((a, h) => a + h.realised, 0);
  const pl = value == null ? null : value - cost;
  const result = dividends == null || pl == null ? null : pl + realised + dividends;
  const card = (label: string, body: ReactNode, note?: ReactNode) => (
    <div><div className={css.label}>{t(label)}</div>{body}{note ? <div className="small muted">{typeof note === 'string' ? t(note) : note}</div> : null}</div>
  );
  return (
    <div className={`panel ${css.summary}`}>
      {card('Total result', <div className={`${css.value} ${css.headline} ${tone(result)}`}>{result == null ? (unpriced ? '—' : t('Working out…')) : signed(result)}</div>, 'Profit now + profit from sales + dividends')}
      {card('Value now', <div className={css.value}>{value == null ? '—' : `৳${fmt(value)}`}</div>, unpriced ? 'No live price yet' : undefined)}
      {card('Cost of shares held', <div className={css.value}>৳{fmt(cost)}</div>)}
      {card('Profit / loss now', <div className={`${css.value} ${tone(pl)}`}>{signed(pl)}{pl != null && cost ? <div className="small">({fmt((pl / cost) * 100)}%)</div> : null}</div>)}
      {card('Profit / loss from sales', <div className={`${css.value} ${tone(realised)}`}>{signed(realised)}</div>)}
      {card('Dividends received', <div className={`${css.value} ${tone(dividends)}`}>{dividends == null ? '—' : `৳${fmt(dividends)}`}</div>,
        noDividendData.length ? <>{t('Not counted, no dividend data for:')} {noDividendData.join(', ')}</> : 'Cash dividends, sold shares included')}
      {card('Total bought', <div className={css.value}>৳{fmt(totals.bought)}</div>, 'With commission')}
      {card('Total sold', <div className={css.value}>৳{fmt(totals.sold)}</div>, 'After commission')}
      {card('Broker fees paid', <div className={css.value}>৳{fmt(commissionPaid)}</div>, 'Already counted in the figures above')}
      {children ? <div className={css.summaryAction}>{children}</div> : null}
    </div>
  );
}

// Facts for the holding's Details row; numbers only, no advice.
export function SellFacts({ h, cost, dividends, feePct, weightPct }: { h: Valued; cost: number; dividends: number | null; feePct: number; weightPct: number | null }) {
  const { t } = useLang();
  const breakEven = breakEvenPrice(cost, feePct);
  const move = h.price ? ((breakEven - h.price) / h.price) * 100 : null;
  const withDividends = h.unrealised == null || dividends == null ? null : h.unrealised + dividends;
  const w = weightPct == null ? null : weightPct.toFixed(0);
  return (
    <ul className={css.reasons}>
      <li>{t('Profit / loss with dividends')}: <b className={tone(withDividends)}>{signed(withDividends)}</b>
        {withDividends != null ? ` (${t(`${signed(h.unrealised)} on price + ৳${fmt(dividends ?? 0)} cash dividends`)})` : ''}</li>
      <li>{t(`Break-even after the ${feePct}% sell commission`)}: <b>৳{fmt(breakEven)}</b>
        {move != null ? ` (${t(`${move > 0 ? '+' : ''}${move.toFixed(1)}% from the price now`)})` : ''}</li>
      {w != null ? <li>{weightPct! > MAX_WEIGHT_PCT ? t(`${w}% of your portfolio — above the ${MAX_WEIGHT_PCT}% line the planner uses`) : t(`${w}% of your portfolio`)}</li> : null}
    </ul>
  );
}
