'use client';

import { type KeyboardEvent, useMemo, useRef, useState } from 'react';
import { useMode } from '@/components/portfolio-store';
import Link from 'next/link';
import { Tr } from '@/components/Tr';
import { CompanyCode } from '@/components/CompanyCode';
import { useRouter } from 'next/navigation';
import { useApi } from '@/components/AppProvider';
import { ChangeText } from '@/components/CompanyCard';
import { LastBuy } from '@/components/LastBuy';
import { useWatchlist, WatchButton } from '@/components/Watchlist';
import { fmt, fmtDateLang, monthYearShort, pctNum, sectorName } from '@/components/format';
import { FraudPill, Icon, SignalPill, type FraudLevel, type Signal } from '@/components/ui';
import { useLang } from '@/components/i18n';
import type { CalendarRow, CompanyRow } from '@/lib/service';
import type { MarketSession } from '@/lib/dse';
import { CompanySearch } from '@/components/CompanySearch';
import { PositionBar } from '@/components/PositionBar';
import { rangeStats } from '@/lib/range';
import { CategoryChangePill } from '@/components/CategoryChange';
import { StockFactCells, StockFactHeads, StockFactsNote } from '@/components/StockFacts';
import { FilterBox, matchesText } from '@/components/FilterBox';
import { Paged } from '@/components/Pager';

interface Companies { rows: CompanyRow[]; session: MarketSession | null }
interface Calendar { upcoming: CalendarRow[]; recent: CalendarRow[]; session: MarketSession | null }


export default function WatchlistPage() {
  const { t, lang } = useLang();
  const { codes, has, toggle } = useWatchlist();
  const tradesKey = useMode().mode === 'sheet';
  const router = useRouter();
  const { data, error } = useApi<Companies>('/api/companies');
  const { data: cal } = useApi<Calendar>('/api/dividends');
  const byCode = Object.fromEntries((data?.rows || []).map((r) => [r.code, r]));
  const nextDividend = Object.fromEntries((cal?.upcoming || []).map((r) => [r.code, r]));
  const recentDividend = Object.fromEntries((cal?.recent || []).map((r) => [r.code, r]));

  const [pickQ, setPickQ] = useState('');
  const [pickedCode, setPickedCode] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [q, setQ] = useState('');
  // The search box picks a suggestion on Enter before this row sees the key; the ref hands that pick to addCompany.
  const lastPick = useRef('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const searchData = useMemo(() => (data?.rows || []).map((r) => ({ code: r.code, name: r.name, signal: r.signal })), [data]);
  const watchedSet = useMemo(() => new Set(codes), [codes]);

  const addCompany = (code = pickedCode) => {
    if (!code || has(code)) return;
    toggle(code);
    setAnnouncement(t('Added {code} to your watchlist').replace('{code}', code));
    setPickQ('');
    setPickedCode('');
    lastPick.current = '';
    inputRef.current?.focus();
  };
  // Enter adds in one press: the suggestion just picked, or a typed code that is on the DSE list.
  const onEnter = (e: KeyboardEvent) => {
    // Only from the text box: Enter on the Add button already clicks it.
    if (e.key !== 'Enter' || e.nativeEvent.isComposing || !(e.target instanceof HTMLInputElement)) return;
    const typed = pickQ.trim().toUpperCase();
    addCompany(lastPick.current || pickedCode || (byCode[typed] ? typed : ''));
  };
  const shownCodes = codes.filter((c) => matchesText(q, c, byCode[c]?.name));

  const alreadyWatched = Boolean(pickedCode) && has(pickedCode);

  return (
    <>
      <h1><Tr text="Watchlist" /></h1>
      <p className="muted">{t(tradesKey ? 'Companies you saved. They are kept in your Google Sheet, so every device shows the same list.' : 'Companies you saved. They are stored in this browser only, so they do not appear on your other devices.')}</p>
      {error && !data ? <div className="note bad">{t('Could not load prices')}: {error}. {t('Your saved list is safe; try Refresh.')}</div> : null}
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</span>
      <div className="picker-row" onKeyDown={onEnter}>
        <CompanySearch
          companies={searchData}
          value={pickQ}
          onChange={(v) => { setPickQ(v); setPickedCode(''); lastPick.current = ''; }}
          onPick={(code) => { setPickedCode(code); setPickQ(code); lastPick.current = code; }}
          label={t('Add a company')}
          placeholder={t('Add a company to your watchlist')}
          watched={watchedSet}
          inputRef={inputRef}
        />
        <button
          type="button"
          className="btn primary"
          disabled={!pickedCode || alreadyWatched}
          onClick={() => addCompany()}
          aria-label={alreadyWatched ? t('Already in watchlist') : t('Add')}
        >
          {alreadyWatched ? t('Already in watchlist') : t('Add')}
        </button>
      </div>
      {!codes.length ? (
        <div className="panel empty-state">
          <Icon name="star" />
          <p><b><Tr text="Your watchlist is empty." /></b></p>
          <p className="muted">{t('Press the ☆ next to a company in')} <Link href="/all"><Tr text="Companies" /></Link>{t(', or the Save button on a company page.')}</p>
          <p><Link className="btn primary" href="/all"><Tr text="Browse companies" /></Link></p>
        </div>
      ) : (<>
        <div className="picker-row"><FilterBox value={q} onChange={setQ} label="Find in your watchlist by code or name" /></div>
        <Paged rows={shownCodes} className="panel" resetKey={q}>{(pageRows) => !pageRows.length
          ? <p className="muted">{t('No company in your watchlist matches the search.')}</p>
          : <table className="cards wl-table">
          <thead><tr><th>{t('Company')}</th><th className="n">{t('Price')}</th><th className="n">{t('Today')}</th><th>{t('Signal')}</th><th>{t('Warning-sign check')}</th><th className="n">{t('Yield')}</th><th>{t('Next dividend')}</th><th>{t('Decision facts')}</th><StockFactHeads /></tr></thead>
          <tbody>{pageRows.map((code) => {
            const r = byCode[code];
            const dv = nextDividend[code];
            const rdv = recentDividend[code];
            const rs = r ? rangeStats({ code: r.code, price: r.price ?? null, weekLow52: r.weekLow52, weekHigh52: r.weekHigh52 }) : null;
            return (
              <tr key={code} onClick={() => router.push('/c/' + encodeURIComponent(code))}>
                <td><div className="co-cell"><WatchButton code={code} /><div>
                  <a className="mono" href={'/c/' + encodeURIComponent(code)} onClick={(e) => e.stopPropagation()}><b><CompanyCode code={code} category={r?.category} board={r?.board} /></b></a>
                  <div className="small muted">{r ? `${r.name} · ${t(sectorName(r.sector))}` : t(data ? 'Not in the latest DSE list' : 'Loading…')}</div>
                  {r?.trades != null ? <div className="small muted">{t('Trd')} {fmt(r.trades, 0)} | {t('Vol')} {fmt(r.volume, 0)} | {t('Val')} {fmt(r.valueMn, 2)} {t('mn')}</div> : null}
                  <CategoryChangePill code={code} />
                  <div className="small co-links" onClick={(e) => e.stopPropagation()}>
                    <a href={'/alerts?type=price_below&code=' + encodeURIComponent(code)} className="muted">{t('Alert if it falls')}</a>
                    {' · '}
                    <a href={'/alerts?type=price_above&code=' + encodeURIComponent(code)} className="muted">{t('Alert if it rises')}</a>
                    {' · '}
                    <a href={'/c/' + encodeURIComponent(code) + '#planner-title'} className="muted">{t('Plan')}</a>
                  </div>
                </div></div></td>
                <td className="n mono" data-label={t('Price')}>{r ? '৳' + fmt(r.price) : '—'}</td>
                <td className="n mono" data-label={t('Today')}>{r ? <ChangeText pct={r.changePct} /> : '—'}</td>
                <td data-label={t('Signal')}>{r ? <SignalPill signal={r.signal as Signal} href={'/c/' + encodeURIComponent(code)} missed={r.missed} /> : '—'}</td>
                <td data-label={t('Warning-sign check')}>{r ? <FraudPill level={r.fraud as FraudLevel} href={'/c/' + encodeURIComponent(code) + '#safety'} flags={r.flags} /> : '—'}</td>
                <td className="n mono" data-label={t('Yield')}>{r?.dividendYield != null ? fmt(r.dividendYield, 1) + '%' : '—'}</td>
                <td className="wl-next" data-label={t('Next dividend')}>
                  {dv
                    ? <>{t(`${pctNum(dv.cashPct)}%`)} · {t('buy by')} <LastBuy r={dv} /><div className="small muted">{t('record date')} {fmtDateLang(dv.recordDate, lang)}</div></>
                    : rdv && ((rdv.cashPct != null && rdv.cashPct > 0) || (rdv.stockPct != null && rdv.stockPct > 0))
                      ? <><span className="muted">{t('none upcoming')}</span><div className="small muted">
                          {rdv.cashPct != null && rdv.cashPct > 0 && rdv.stockPct != null && rdv.stockPct > 0
                            ? t(`last: ৳${fmt(rdv.cashPerShare ?? 0, 2)} + ${fmt(rdv.stockPct, 1)}% bonus, record date passed`)
                            : rdv.cashPct != null && rdv.cashPct > 0
                            ? t(`last: ৳${fmt(rdv.cashPerShare ?? 0, 2)}, record date passed`)
                            : t(`last: ${fmt(rdv.stockPct ?? 0, 1)}% bonus, record date passed`)}
                          {rdv.interim ? <> · <span className="pill s-neutral">{t('interim')}</span></> : null}
                        </div></>
                      : <span className="muted">{t('none announced')}</span>}
                </td>
                <td className="wl-facts" data-label={t('Decision facts')}>
                  {r ? (
                    <div className="small">
                      {rs ? <div><PositionBar position={rs.position} /> {t(`${fmt(rs.aboveLowPct, 1)}% above 52-wk low`)}</div> : null}
                      {r.pe != null && r.avgPastPe != null ? <div className="muted">{t(`P/E ${fmt(r.pe, 1)} vs usual ${fmt(r.avgPastPe, 1)}`)}</div> : null}
                      {r.epsCagr != null ? <div className="muted">{r.epsCagr >= 0 ? t(`EPS ↑${fmt(r.epsCagr, 1)}%/yr`) : t(`EPS ↓${fmt(Math.abs(r.epsCagr), 1)}%/yr`)}</div> : null}
                      {r.nextExpected ? <div className="muted">{t(`results ~${monthYearShort(r.nextExpected)}`)}</div> : null}
                    </div>
                  ) : '—'}
                </td>
                <StockFactCells facts={r?.facts} />
              </tr>
            );
          })}</tbody>
        </table>}</Paged>
      </>)}
      {codes.length ? <StockFactsNote /> : null}
      <p className="why">{t('Prices refresh every minute while the market is open. Press ★ to remove a company.')}</p>
    </>
  );
}
