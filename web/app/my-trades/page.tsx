'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CompanyCode, useCodeInfo } from '@/components/CompanyCode';
import { fmt, fmtDateLang } from '@/components/format';
import { FilterBox, matchesText } from '@/components/FilterBox';
import { useLang } from '@/components/i18n';
import { dropRefusedKey, listTrades, useMode } from '@/components/portfolio-store';
import { KeyStoppedNote, UnreadableNote } from '@/components/portfolio/MyData';
import { signed, tone } from '@/components/portfolio/Summary';
import { Skeleton } from '@/components/ui';
import { Paged } from '@/components/Pager';
import { boughtAndSold, holdingsFrom, tradeAmount, type Account, type Trade } from '@/lib/trades';
import css from '../portfolio/trades.module.css';

type SideFilter = 'ALL' | 'BUY' | 'SELL';

export default function TradesPage() {
  const { mode, ready } = useMode();
  const { t: tr } = useLang();
  const [account, setAccount] = useState<Account>('real');
  const [trades, setTrades] = useState<Trade[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [side, setSide] = useState<SideFilter>('ALL');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const seq = useRef(0);

  useEffect(() => {
    if (!ready) return;
    const mine = ++seq.current;
    listTrades(account)
      .then((list) => { if (mine === seq.current) { setTrades(list.trades); setError(null); } })
      .catch((e: unknown) => {
        if (mine !== seq.current) return;
        setError(e instanceof Error ? e.message : 'Could not load trades.');
        if ((e as { status?: number } | null)?.status === 401) dropRefusedKey();
      });
  }, [ready, mode, account]);

  // Profit of each sell comes from the whole account history, so a filter never changes the average cost behind it.
  const realisedBy = useMemo(() => holdingsFrom(trades ?? []).realisedBy, [trades]);
  const shown = useMemo(() => (trades ?? []).filter((t) => (side === 'ALL' || t.side === side) && (!from || t.date >= from) && (!to || t.date <= to) && matchesText(q, t.code, t.note)), [trades, side, from, to, q]);
  const totals = useMemo(() => ({ ...boughtAndSold(shown), earned: shown.reduce((a, t) => a + (realisedBy.get(t.id) ?? 0), 0) }), [shown, realisedBy]);
  const filtered = side !== 'ALL' || from || to || q.trim();
  const clear = () => { setSide('ALL'); setFrom(''); setTo(''); setQ(''); };
  const switchTo = (a: Account) => { if (a !== account) { setTrades(null); setError(null); setAccount(a); } };

  return (
    <>
      <h1>{tr('My trades')}</h1>
      <p className="muted">{tr('Every buy and sell, with what each sell earned. Search and filter; the totals follow what is shown.')} <Link href="/portfolio">{tr('Add or edit trades on Portfolio')}</Link></p>
      <KeyStoppedNote />
      <UnreadableNote />
      <div className={`tabs page-tabs ${css.switch}`} role="group" aria-label={tr('Account')}>
        <button type="button" className={`tab-link${account === 'real' ? ` ${css.on}` : ''}`} aria-pressed={account === 'real'} onClick={() => switchTo('real')}>{tr('Real')}</button>
        <button type="button" className={`tab-link${account === 'paper' ? ` ${css.on} ${css.onPractice}` : ''}`} aria-pressed={account === 'paper'} onClick={() => switchTo('paper')}>{tr('Practice')}</button>
      </div>
      {error ? <div className="note bad" role="alert">{error}</div> : null}

      {trades && !trades.length ? null : <div className={`panel ${css.section}`}>
        <div className={`${css.form} ${css.filters}`}>
          <label className={css.searchField}>{tr('Search')}<FilterBox value={q} onChange={setQ} label="Search code or note" /></label>
          <label className={css.wide}>{tr('Side')}
            <select value={side} onChange={(e) => setSide(e.target.value as SideFilter)}>
              <option value="ALL">{tr('Buys and sells')}</option><option value="BUY">{tr('Buys only')}</option><option value="SELL">{tr('Sells only')}</option>
            </select>
          </label>
          <label>{tr('From')}<input type="date" lang="en-GB" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
          <label>{tr('To')}<input type="date" lang="en-GB" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
        {from && to && from > to ? <p className={css.fieldError} role="alert">{tr('From is after To, so no date can match. Swap the dates.')}</p> : null}
        {filtered ? <p className="small"><button type="button" className="link-btn" onClick={clear}>{tr('Clear filters')}</button></p> : null}
      </div>}

      {!trades && !error ? <Skeleton label={tr('Loading trades')} rows={4} /> : null}
      {trades?.length ? (
        <div className={`panel ${css.section}`}>
          <div className={`${css.summary} ${css.totals}`}>
            <div><div className={css.label}>{tr('Trades shown')}</div><div className={css.value} aria-live="polite">{filtered ? tr(`${shown.length} of ${trades.length}`) : shown.length}</div></div>
            <div><div className={css.label}>{tr('Bought (with commission)')}</div><div className={css.value}>৳{fmt(totals.bought)}</div></div>
            <div><div className={css.label}>{tr('Sold (after commission)')}</div><div className={css.value}>৳{fmt(totals.sold)}</div></div>
            <div><div className={css.label}>{tr('Earned from sells')}</div><div className={`${css.value} ${tone(totals.earned)}`}>{signed(totals.earned)}</div></div>
          </div>
          <p className="small muted">{tr('Earned = sell amount after commission minus the average cost of the shares sold. Dividends are not included.')}</p>
        </div>
      ) : null}
      {trades ? <div className={`panel ${css.section}`}><TradeTable trades={trades} shown={shown} realisedBy={realisedBy} onClear={clear} resetKey={[account, side, from, to, q].join('|')} /></div> : null}
    </>
  );
}

function TradeTable({ trades, shown, realisedBy, onClear, resetKey }: { trades: Trade[]; shown: Trade[]; realisedBy: Map<string, number>; onClear: () => void; resetKey: string }) {
  const { t: tr, lang } = useLang();
  const info = useCodeInfo();
  if (!trades.length) return <p className="muted">{tr('No trades yet.')} <Link className="btn" href="/portfolio">{tr('Add a trade on Portfolio')}</Link></p>;
  return (
    <Paged rows={shown} resetKey={resetKey}>{(pageRows) => !pageRows.length
      // Kept inside Paged so the pager stays mounted and still sees the filter change that empties the list.
      ? <p className="muted">{tr('No trades match these filters.')} <button type="button" className="btn" onClick={onClear}>{tr('Clear filters')}</button></p>
      : <table className="cards"><thead><tr><th>{tr('Date')}</th><th>{tr('Trade')}</th><th className="n">{tr('Price')}</th><th className="n">{tr('Amount')}</th><th className="n">{tr('Earned')}</th><th>{tr('Note')}</th></tr></thead>
      <tbody>{pageRows.map((t) => {
        const earned = t.side === 'SELL' ? realisedBy.get(t.id) ?? null : null;
        return (
          <tr key={t.id}><td>{fmtDateLang(t.date, lang)}</td><td><span className={`${css.side} ${t.side === 'BUY' ? css.buy : css.sell}`}>{tr(t.side)}</span> {t.quantity} <a className="mono" href={'/c/' + encodeURIComponent(t.code)} onClick={(e) => e.stopPropagation()}><b><CompanyCode code={t.code} {...info(t.code)} /></b></a></td>
            <td className="n" data-label={tr('Price')}>৳{fmt(t.price)}</td><td className="n" data-label={tr('Amount')}>৳{fmt(tradeAmount(t))}</td>
            <td className={`n ${tone(earned)}`} data-label={tr('Earned')}>{t.side === 'SELL' ? signed(earned) : '—'}</td><td className="muted" data-label={t.note ? tr('Note') : undefined}>{t.note}</td></tr>
        );
      })}</tbody></table>}</Paged>
  );
}
