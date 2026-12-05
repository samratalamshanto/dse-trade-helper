'use client';

import Link from 'next/link';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { codeWithCategory, fmt, fmtDate, fmtDateLang } from '@/components/format';
import { CompanyCode, useCodeInfo } from '@/components/CompanyCode';
import { dhakaToday } from '@/lib/dhaka';
import { Icon, RetryNote, SignalPill, Skeleton, type Signal } from '@/components/ui';
import { CheckBadge, type TradesList as List } from '@/components/trades-client';
import { deleteTrade, dropRefusedKey, importFile, listTrades, saveLimits, saveTrade, unpricedTrades, useBrowserData, useKeyStopped, useMode, type ImportResult } from '@/components/portfolio-store';
import { useLang } from '@/components/i18n';
import { boughtAndSold, commissionFor, MAX_COMMISSION_PCT, parseAmount, tradeAmount, tradesCsv, type Account, type Trade, type TradeInput } from '@/lib/trades';
import { useApi } from '@/components/AppProvider';
import { answeredMessage } from '@/components/read-answer';
import { useStoredValue } from '@/components/useStored';
import { BROKER_COMMISSION_PCT } from '@/lib/buy-planner';
import { dividendsReceived } from '@/lib/positions';
import type { Declaration } from '@/lib/types';
import { aggregateLots, type Lot } from '@/lib/portfolio';
import { SellFacts, signed, Summary, tone } from '@/components/portfolio/Summary';
import { SellCards, SellSection } from '@/components/portfolio/SellSection';
import { Paged } from '@/components/Pager';
import { costsWithBuyFee, sellNow, sellTotals } from '@/lib/sell-now';
import { LimitsPanel } from '@/components/portfolio/LimitsPanel';
import { OldLots } from '@/components/portfolio/OldLots';
import { SyncPanel } from '@/components/portfolio/SyncPanel';
import { BackupPanel, KeyStoppedNote, UnreadableNote } from '@/components/portfolio/MyData';
import type { CalendarRow, CompanyRow } from '@/lib/service';
import type { MarketSession } from '@/lib/dse';
import { AllocationChart } from '@/components/portfolio/AllocationChart';
import { IncomeSection } from '@/components/portfolio/IncomeSection';
import { WhatIfCalc } from '@/components/portfolio/WhatIfCalc';
import css from './trades.module.css';
import { RangeCell } from '@/components/PositionBar';
import { CategoryChangePill } from '@/components/CategoryChange';
import { StockFactCells, StockFactHeads, StockFactsNote } from '@/components/StockFacts';

interface Companies { rows: CompanyRow[]; session: MarketSession | null }
interface Dividends { upcoming: CalendarRow[]; recent: CalendarRow[]; expected: CalendarRow[]; session: MarketSession | null }
type PastDividends = { declarations: Declaration[]; faceValue: number } | null;

const blank = (): Record<Exclude<keyof TradeInput, 'account'>, string> => ({ date: dhakaToday(), code: '', side: 'BUY', quantity: '', price: '', commission: '', note: '' });

// Company pages read at the same time for the dividend totals.
const DIVIDEND_FETCHES = 6;
// A company page that does not answer in time counts as "no dividend data", so the total never waits forever.
const DIVIDEND_TIMEOUT_MS = 15_000;

// On a phone the long add form starts folded, so the rest of the page is not buried under it.
const PHONE = typeof window === 'undefined' ? { matches: false } : window.matchMedia('(max-width: 640px)');

export default function PortfolioPage() {
  const { mode, ready } = useMode();
  const sheet = mode === 'sheet';
  // Telegram still sends to the one owner chat (lib/trades-http.ts ownerOnly): only the owner key may test it.
  const browserData = useBrowserData();
  const browserTrades = browserData.trades.good;
  const { t: tr, lang } = useLang();
  const info = useCodeInfo();
  const keyStopped = useKeyStopped();
  // Settings opens by itself when the Sheet panel inside needs the user (same test as SyncPanel's "pending").
  const settingsNeeded = keyStopped || (sheet && (browserTrades.length + browserData.plans.good.length > 0 || browserData.hasLimits));
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Opens once when it becomes needed; the user can still fold it again.
  const [wasNeeded, setWasNeeded] = useState(false);
  if (settingsNeeded !== wasNeeded) { setWasNeeded(settingsNeeded); if (settingsNeeded) setSettingsOpen(true); }
  const [tab, setTab] = useState<'allocation' | 'income'>('allocation');
  const [data, setData] = useState<List | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The last list stays on screen when a reload fails; this shows the Retry beside it. '' = no answer, else the server's message.
  const [loadFailed, setLoadFailed] = useState<string | null>(null);
  // Save and delete answers show next to the button that was pressed, not at the top of the page.
  const [formNote, setFormNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  // The code the price was typed for; a price for one company is not kept when another company is picked.
  const [priceCode, setPriceCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(blank);
  const [editing, setEditing] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ file: File; result: ImportResult } | null>(null);
  const [importDate, setImportDate] = useState('');
  const [openReasons, setOpenReasons] = useState<string | null>(null);
  const [account, setAccount] = useState<Account>('real');
  const paper = account === 'paper';
  const [addOpen, setAddOpen] = useState(false);
  const [feePct, setFeePct] = useStoredValue('brokerCommissionPct', String(BROKER_COMMISSION_PCT));
  const addRef = useRef<HTMLDetailsElement>(null);
  const { data: compData } = useApi<Companies>('/api/companies');
  const { data: divData } = useApi<Dividends>('/api/dividends');
  const companies = useMemo(() => compData?.rows ?? [], [compData]);
  const dividends = useMemo(() => (divData ? [...divData.upcoming, ...divData.recent, ...divData.expected] : []), [divData]);
  // Income and allocation reuse the lot maths, with one lot per holding at its average cost.
  const lots = useMemo<Lot[]>(() => (data?.holdings ?? []).filter((h) => h.shares > 0).map((h) => ({ code: h.code, shares: h.shares, buyPrice: h.avgCost })), [data]);
  const liveMap = useMemo(() => Object.fromEntries(companies.map((c) => [c.code, { price: c.price, changePct: c.changePct ?? null }])), [companies]);
  const grouped = useMemo(() => aggregateLots(lots, liveMap), [lots, liveMap]);
  // Every past declaration of each code ever traded (sold-out ones paid dividends too), from the company page's data; a code that fails to load shows "—".
  const heldCodes = useMemo(() => [...new Set((data?.trades ?? []).map((t) => t.code))].sort().join(','), [data]);
  // A code read once keeps its answer for the visit; only new codes are fetched, a few at a time.
  const [pastDividends, setPastDividends] = useState<Record<string, PastDividends>>({});
  const asked = useRef(new Set<string>());
  useEffect(() => {
    const missing = heldCodes ? heldCodes.split(',').filter((c) => !asked.current.has(c)) : [];
    if (!missing.length) return;
    missing.forEach((c) => asked.current.add(c));
    const readOne = (code: string): Promise<[string, PastDividends]> => fetch(`/api/company/${encodeURIComponent(code)}`, { signal: AbortSignal.timeout(DIVIDEND_TIMEOUT_MS) })
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { company?: { events?: { declarations?: Declaration[] }; faceValue?: number | null } } | null): [string, PastDividends] =>
        [code, b?.company ? { declarations: b.company.events?.declarations ?? [], faceValue: b.company.faceValue || 10 } : null],
      (): [string, PastDividends] => [code, null]);
    void (async () => {
      for (let i = 0; i < missing.length; i += DIVIDEND_FETCHES) {
        const pairs = await Promise.all(missing.slice(i, i + DIVIDEND_FETCHES).map(readOne));
        setPastDividends((p) => ({ ...p, ...Object.fromEntries(pairs) }));
      }
    })();
  }, [heldCodes]);

  const loadSeq = useRef(0);
  const load = useCallback(async (acc: Account = 'real') => {
    const seq = ++loadSeq.current;
    setBusy(true);
    try {
      const list = await listTrades(acc);
      // A slower answer for the other account must never replace the list now shown (Practice could show real trades).
      if (seq === loadSeq.current) { setData(list); setError(null); setLoadFailed(null); if (!list.trades.length && !PHONE.matches) setAddOpen(true); }
    } catch (e) {
      if (seq !== loadSeq.current) return;
      console.warn('portfolio: trades not loaded; keeping the last list', e);
      setLoadFailed(answeredMessage(e));
      // Nothing shown yet: this browser's own trades, without prices, rather than an empty page.
      setData((d) => d ?? unpricedTrades(acc));
      // A key that stopped working falls back to this browser; the Sheet is not touched.
      if ((e as { status?: number }).status === 401) dropRefusedKey();
    } finally { if (seq === loadSeq.current) setBusy(false); }
  }, []);

  // Loads again whenever the account or the source changes (connect, disconnect, the dev key arriving).
  useEffect(() => {
    if (!ready) return;
    let active = true;
    void Promise.resolve().then(() => { if (active) void load(account); });
    return () => { active = false; };
  }, [ready, mode, account, load]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setFormNote(null); setListError(null);
    try {
      await saveTrade({ ...form, account }, editing);
      const done = `Saved: ${form.side} ${parseAmount(form.quantity) ?? form.quantity} ${form.code.trim().toUpperCase()} on ${fmtDate(form.date)}.`;
      setForm(blank()); setEditing(null); setPriceCode(''); await load(account);
      setFormNote({ ok: true, text: done });
    } catch (err) { setFormNote({ ok: false, text: err instanceof Error ? err.message : 'Could not save the trade.' }); setBusy(false); }
  };

  const remove = async (t: Trade) => {
    if (!window.confirm(`Delete ${t.side} ${t.quantity} ${t.code} on ${fmtDate(t.date)}?`)) return;
    setBusy(true); setListError(null); setFormNote(null);
    try { await deleteTrade(t.id); await load(account); } catch (err) { setListError(err instanceof Error ? err.message : 'Could not delete.'); setBusy(false); }
  };

  // One normal save per old lot, through the same path as Add trade (this browser or the Sheet).
  const postOldLot = async (l: Lot) => {
    setBusy(true);
    await saveTrade({ date: l.buyDate || dhakaToday(), code: l.code, side: 'BUY', quantity: String(l.shares), price: String(l.buyPrice), commission: '', note: 'moved from the old Portfolio page', account: 'real' });
  };
  // Reload first (some may have moved), then show the error, since a good reload clears the message.
  const oldLotsDone = (err?: unknown) => {
    void load().then(() => { if (err) setError(err instanceof Error ? err.message : 'Could not move the saved holdings.'); });
  };

  const switchTo = (acc: Account) => {
    if (acc === account) return;
    setAccount(acc); setData(null); setEditing(null); setForm(blank()); setPreview(null); setFormNote(null); setListError(null); setPriceCode('');
  };

  // Uses the normal delete path one trade at a time; the list holds only practice trades, so real rows are never touched.
  const resetPractice = async () => {
    // Sells go first, so no delete leaves a sell without the buy it needs.
    const paperTrades = (data?.trades ?? []).filter((t) => t.account === 'paper').sort((a, b) => (a.side === 'SELL' ? 0 : 1) - (b.side === 'SELL' ? 0 : 1));
    if (!paper || !paperTrades.length || !window.confirm(`Delete all ${paperTrades.length} practice trades? Real trades are not touched.`)) return;
    setBusy(true);
    try {
      for (const t of paperTrades) await deleteTrade(t.id);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not reset the practice account.'); }
    await load('paper');
  };

  const upload = async (file: File, saveIt: boolean) => {
    setBusy(true);
    setPreview(null);
    try {
      const result = await importFile(file, importDate, saveIt, feePct);
      setPreview(saveIt ? null : { file, result }); setError(null);
      // A date typed for one file must not silently apply to the next one.
      if (saveIt) { setImportDate(''); await load(); } else setBusy(false);
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not read the file.'); setBusy(false); }
  };

  if (!ready) return <><h1>{tr('Portfolio')}</h1><Skeleton label={tr('Loading trades')} rows={4} /></>;

  const set = (k: keyof ReturnType<typeof blank>) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  // The commission follows quantity, price and rate until the user types an amount of their own.
  const isAuto = (f: ReturnType<typeof blank>) => f.commission === '' || f.commission === commissionFor(f.quantity, f.price, feePct);
  const setAmount = (k: 'quantity' | 'price') => (e: { target: { value: string } }) => setForm((f) => {
    const next = { ...f, [k]: e.target.value };
    return isAuto(f) ? { ...next, commission: commissionFor(next.quantity, next.price, feePct) } : next;
  });
  // For a trade dated today, a known code fills in today's price until the user types a price of their own.
  const livePrice = (code: string) => { const p = companies.find((c) => c.code === code)?.price; return p == null ? '' : String(p); };
  const setCode = (v: string) => setForm((f) => {
    const code = v.toUpperCase();
    // A price typed for one company never carries over to another: a new code brings its own price (today) or none.
    const known = (c: string) => companies.some((x) => x.code === c);
    if (code !== f.code && f.price !== '' && known(priceCode) && known(code) && code !== priceCode) {
      const price = f.date === dhakaToday() ? livePrice(code) : '';
      return { ...f, code, price, commission: isAuto(f) ? commissionFor(f.quantity, price, feePct) : f.commission };
    }
    if (f.date !== dhakaToday() || (f.price !== '' && f.price !== livePrice(f.code))) return { ...f, code };
    const price = livePrice(code);
    return { ...f, code, price, commission: isAuto(f) ? commissionFor(f.quantity, price, feePct) : f.commission };
  });
  const changePct = (v: string) => { setForm((f) => (isAuto(f) ? { ...f, commission: commissionFor(f.quantity, f.price, v) } : f)); setFeePct(v); };
  const badPct = feePct.trim() !== '' && commissionFor('1', '1', feePct) === '';
  const commissionPaid = (data?.trades ?? []).reduce((a, t) => a + (t.commission ?? 0), 0);
  // Selling facts: dividends on the shares held at each record date, break-even after the sell fee, and share of the portfolio.
  const held = (data?.holdings ?? []).filter((h) => h.shares > 0);
  const today = dhakaToday();
  const dividendsOf = (code: string) => { const p = pastDividends[code]; return p && data ? dividendsReceived(data.trades, code, p.declarations, p.faceValue, today) : null; };
  // Still loading while any traded code has no answer yet; a code with no data is left out and named, so the total never hangs.
  const tradedCodes = heldCodes ? heldCodes.split(',') : [];
  const noDividendData = tradedCodes.filter((c) => pastDividends[c] === null);
  const allDividends = tradedCodes.some((c) => !(c in pastDividends)) ? null : tradedCodes.reduce((a, c) => a + (dividendsOf(c) ?? 0), 0);
  const moneyTotals = boughtAndSold(data?.trades ?? []);
  const closed = (data?.holdings ?? []).filter((h) => h.shares === 0);
  const sellFeePct = feePct.trim() !== '' && !badPct ? Number(feePct) : BROKER_COMMISSION_PCT;
  // A holding without a live price gets no weight rather than one made up from its cost.
  const portfolioValue = held.reduce((a, h) => a + (h.value ?? 0), 0);
  const buyCosts = costsWithBuyFee(data?.trades ?? [], sellFeePct);
  const costOf = (h: { code: string; avgCost: number }) => buyCosts.get(h.code) ?? h.avgCost;
  const sellRows = held.map((h) => sellNow(h, costOf(h), sellFeePct));
  const sellCards = sellRows.length ? { ...sellTotals(sellRows), cost: sellRows.filter((r) => r.cash != null).reduce((a, r) => a + r.shares * r.cost, 0) } : undefined;

  // A new sell picks from the shares held now, so a share you do not hold cannot be chosen; the save still checks the trade date.
  const sellPick = form.side === 'SELL' && !editing;
  const heldNow = sellPick ? held.find((h) => h.code === form.code) : undefined;
  const qty = parseAmount(form.quantity);
  const tooMany = heldNow != null && qty != null && qty > heldNow.shares;
  // A code that is not held is cleared with the price it filled in, so a sell never keeps another company's price.
  const setSide = (side: string) => setForm((f) => ({ ...f, side, ...(side === 'SELL' && !editing && !held.some((h) => h.code === f.code) ? { code: '', price: '', commission: '' } : {}) }));

  const startSell = (code: string) => { setEditing(null); setFormNote(null); setForm({ ...blank(), side: 'SELL', code, price: livePrice(code) }); setPriceCode(code); openAdd(); };
  // A warning, not a block: the list holds today's DSE shares only, so funds, bonds and delisted codes are missing from it.
  const typedCode = form.code.trim().toUpperCase();
  const unknownCode = !sellPick && !editing && companies.length > 0 && typedCode !== '' && !companies.some((c) => c.code === typedCode) && !(data?.trades ?? []).some((t) => t.code === typedCode);

  const openAdd = () => { setAddOpen(true); requestAnimationFrame(() => addRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })); };

  return (
    <>
      <h1>{tr('Portfolio')}</h1>
      {sheet ? <p className="muted">{tr('Your shares, worked out from your buys and sells. Saved in your own Google Sheet, so every device shows the same numbers.')}</p> : (
        <p className="muted">{tr('Your shares, worked out from your buys and sells. Saved in this browser only. To see them on other devices, turn on Google Sheet sync in Settings at the bottom.')}
          {browserTrades.length ? <> <a href={'data:text/csv;charset=utf-8,' + encodeURIComponent(tradesCsv(browserTrades))} download="my-trades.csv">{tr('Trades as a spreadsheet (CSV)')}</a></> : null}</p>
      )}
      <KeyStoppedNote />
      <UnreadableNote />
      <div className={`tabs page-tabs ${css.switch}`} role="group" aria-label={tr('Account')}>
        <button type="button" className={`tab-link${paper ? '' : ` ${css.on}`}`} aria-pressed={!paper} disabled={busy} onClick={() => switchTo('real')}>{tr('Real')}</button>
        <button type="button" className={`tab-link${paper ? ` ${css.on} ${css.onPractice}` : ''}`} aria-pressed={paper} disabled={busy} onClick={() => switchTo('paper')}>{tr('Practice')}</button>
      </div>
      {paper ? (
        <div className={`note warn ${css.banner}`} role="status">
          <b>{tr('PRACTICE — not real money.')}</b> {tr('Try buys, sells and plans here to learn; these trades are kept apart from your real ones and never count in your real holdings.')}
        </div>
      ) : null}
      <div className={paper ? css.practice : undefined}>
      {error ? <div className="note bad" role="alert">{error}</div> : null}
      {loadFailed != null ? <RetryNote busy={busy} onRetry={() => void load(account)}>
        {loadFailed ? `${tr(loadFailed)} ${tr(sheet ? 'Nothing was changed.' : 'Your trades are safe in this browser.')}` : tr(sheet ? 'Could not load your trades from your Google Sheet. Nothing was changed.' : 'Could not update the figures. Your trades are safe in this browser.')}
        {data ? null : ` ${tr('Your data is not shown until it loads.')}`}
      </RetryNote> : null}
      {data?.warnings.map((w) => <div key={w} className="note warn">{tr(w)}</div>)}
      {data?.badRows.length ? <div className="note warn">{tr(`Rows ${data.badRows.join(', ')} in your Google Sheet could not be read; fix them in the Sheet.`)}</div> : null}
      {paper ? null : <OldLots busy={busy} postLot={postOldLot} onDone={oldLotsDone} />}
      {data ? (
        <Summary holdings={data.holdings} commissionPaid={commissionPaid} dividends={allDividends} noDividendData={noDividendData} totals={moneyTotals}>
          <button type="button" className="btn" onClick={openAdd}>{tr(paper ? 'Add a practice trade' : 'Add a trade')}</button>
        </Summary>
      ) : busy ? <Skeleton label={tr('Loading trades')} rows={4} /> : null}
      {data && sellCards ? <SellCards totals={sellCards} pct={sellFeePct} /> : null}
      {data?.holdings.length ? (
        <div className={`panel table-wrap ${css.section}`}><h2 className="h3">{tr('Holdings')}</h2>
        {!held.length ? <p className="muted">{tr('You hold no shares now.')}</p> : <>
        <p className="small muted">{tr('The status comes from fixed rules on your numbers and public DSE data. It is a learning aid, not advice. Tap a status to see why.')}</p>
        <table className="cards">
          <thead><tr><th>{tr('Code')}</th><th className="n">{tr('Shares')}</th><th className="n">{tr('Avg cost')}</th><th className="n">{tr('Price now')}</th><th className="n">{tr('Value')}</th><th className="n">{tr('Profit / loss')}</th><th>{tr('52-wk')}</th><StockFactHeads /><th>{tr('Signal · your rules')}</th></tr></thead>
          <tbody>{held.map((h) => {
            const open = openReasons === h.code;
            const co = companies.find((x) => x.code === h.code);
            return (
              <Fragment key={h.code}>
                <tr><td><Link href={`/c/${encodeURIComponent(h.code)}`}><b><CompanyCode code={h.code} {...info(h.code)} /></b></Link> <CategoryChangePill code={h.code} /> <button type="button" className="link-btn" aria-label={tr(`Sell ${h.code}`)} onClick={() => startSell(h.code)}>{tr('Sell')}</button></td><td className="n" data-label={tr('Shares')}>{h.shares}</td><td className="n" data-label={tr('Avg cost')}>৳{fmt(h.avgCost)}</td>
                  <td className="n" data-label={tr('Price now')}>{h.price == null ? '—' : `৳${fmt(h.price)}`}</td><td className="n" data-label={tr('Value')}>{h.value == null ? '—' : `৳${fmt(h.value)}`}</td><td className={`n ${tone(h.unrealised)}`} data-label={tr('Profit / loss')}>{signed(h.unrealised)}</td>
                  <td data-label={tr('52-wk')}><RangeCell price={h.price} low={co?.weekLow52 ?? null} high={co?.weekHigh52 ?? null} /></td>
                  <StockFactCells facts={co?.facts} swing />
                  <td className={css.check}>{co ? <><SignalPill signal={co.signal as Signal} href={'/c/' + encodeURIComponent(h.code)} missed={co.missed} /> </> : null}{h.check || h.shares > 0 ? (
                    <button type="button" className={css.checkToggle} aria-expanded={open} onClick={() => setOpenReasons((c) => (c === h.code ? null : h.code))}>
                      {/* "No rule triggered" says nothing on its own; the signal pill leads and the reasons stay under Details. */}
                      {h.check && h.check.action !== 'hold' ? <CheckBadge check={{ ...h.check, label: tr(h.check.label) }} /> : null}<span className="small">{tr(open ? 'Hide' : 'Details')}</span>
                    </button>
                  ) : <span className="muted">—</span>}</td></tr>
                {open ? (
                  <tr className={css.detail}><td colSpan={10}>
                    {h.check ? <ul className={css.reasons}>{h.check.reasons.map((r) => <li key={r}>{tr(r)}</li>)}</ul> : null}
                    {h.shares > 0 ? <SellFacts h={h} cost={costOf(h)} dividends={dividendsOf(h.code)} feePct={sellFeePct} weightPct={portfolioValue > 0 && h.value != null ? (h.value / portfolioValue) * 100 : null} /> : null}
                    {h.limits ? <p className="small muted">{tr('Your limits')}: {tr(`stop-loss ${h.limits.stopPct}%, target ${h.limits.targetPct}%`)}</p> : null}
                  </td></tr>
                ) : null}
              </Fragment>
            );
          })}</tbody></table><StockFactsNote /></>}
        {closed.length ? <p className={`small ${css.closed}`}>{tr('Sold out')}: {closed.map((h, i) => <span key={h.code}>{i ? ', ' : ''}<b><CompanyCode code={h.code} {...info(h.code)} /></b> <span className={tone(h.realised)}>{signed(h.realised)}</span></span>)} · <Link href="/my-trades">{tr('See each sell on My trades')}</Link></p> : null}
        </div>
      ) : null}
      <SellSection rows={sellRows} pct={sellFeePct} />
      {paper ? null : (
        <div className={`panel ${css.section}`}>
          <div className={`tabs page-tabs ${css.tabsTop}`} role="tablist" aria-label={tr('Allocation and dividend income')}
            onKeyDown={(e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; const next = tab === 'allocation' ? 'income' : 'allocation'; setTab(next); document.getElementById(`tab-${next}`)?.focus(); }}>
            <button type="button" className="tab-link" role="tab" id="tab-allocation" aria-controls="tab-pane" aria-selected={tab === 'allocation'} tabIndex={tab === 'allocation' ? 0 : -1} onClick={() => setTab('allocation')}>{tr('Allocation')}</button>
            <button type="button" className="tab-link" role="tab" id="tab-income" aria-controls="tab-pane" aria-selected={tab === 'income'} tabIndex={tab === 'income' ? 0 : -1} onClick={() => setTab('income')}>{tr('Dividend income')}</button>
          </div>
          <div id="tab-pane" role="tabpanel" aria-labelledby={`tab-${tab}`}>
            {tab === 'allocation' ? (
              grouped.length ? <><p className="small muted">{tr('How your money is spread, by value now.')}</p><AllocationChart holdings={grouped} /></> : <p className="muted">{tr('No holdings yet.')}</p>
            ) : (
              <>
                <IncomeSection lots={lots} dividends={dividends} totalCost={lots.reduce((a, l) => a + l.shares * l.buyPrice, 0)} />
                <div className={`panel ${css.section}`}><WhatIfCalc companies={companies} dividends={dividends} /></div>
              </>
            )}
          </div>
        </div>
      )}
      <details ref={addRef} className={`panel ${css.section}`} open={addOpen} onToggle={(e) => setAddOpen(e.currentTarget.open)}>
        <summary className="h3">{tr(paper ? 'Add a practice trade' : 'Add or import trades')}</summary>
      {paper ? null : <div className={css.section}>
        <h3>{tr('Import from your broker (Excel order summary)')}</h3>
        <p className="muted">{tr('Pick the day’s')} <b>order_summary_….xlsx</b>{tr('. You see what will be added first; trades you already have are skipped.')} {tr('The file has no commission, so')} {feePct.trim() ? tr(`each trade gets your broker rate (${feePct}%) — set it in the form below.`) : tr('set your broker rate in the form below, or trades come in with no commission.')}</p>
        <div className={css.form}>
          <label className="btn"><Icon name="upload" />{tr('Choose broker file (.xlsx)')}<input className="sr-only" type="file" accept=".xlsx" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f, false); e.target.value = ''; }} /></label>
          <label>{tr('Trade date (only if the file name has none)')}<input type="date" lang="en-GB" value={importDate} max={dhakaToday()} onChange={(e) => setImportDate(e.target.value)} /></label>
        </div>
        {preview ? (
          <div className={css.section}>
            <p><b>{fmtDateLang(preview.result.date, lang)}</b>: {tr(`${preview.result.added.length} to add, ${preview.result.skipped.length} already in your trades.`)}</p>
            <ul>{preview.result.added.map((t, i) => <li key={`${i}-${t.code}-${t.side}`}><span className={`${css.side} ${t.side === 'BUY' ? css.buy : css.sell}`}>{t.side}</span> {t.quantity} <CompanyCode code={t.code} {...info(t.code)} /> @ ৳{fmt(t.price)}{t.commission != null ? <span className="muted"> + {tr(`৳${fmt(t.commission)} commission`)}</span> : null}</li>)}</ul>
            {preview.result.errors.map((e) => <p key={e} className={css.error}>{e}</p>)}
            {preview.result.added.length ? (
              <div className={css.actions}>
                <button className="btn primary" type="button" disabled={busy} onClick={() => void upload(preview.file, true)}>{preview.result.added.length === 1 ? tr(`Save ${preview.result.added.length} trade`) : tr(`Save ${preview.result.added.length} trades`)}</button>
                <button className="link-btn" type="button" onClick={() => setPreview(null)}>{tr('Cancel')}</button>
              </div>
            ) : (
              <p className="muted">{tr('Nothing new to add — this file is already in your trades.')} <button className="link-btn" type="button" onClick={() => setPreview(null)}>{tr('Close')}</button></p>
            )}
          </div>
        ) : null}
      </div>}
      <form className={css.section} onSubmit={save} onChange={() => setFormNote(null)}>
        <h3>{tr(editing ? 'Edit trade' : 'Add a trade')}{paper ? ' ' + tr('(practice)') : ''}</h3>
        <div className={`${css.form} ${css.tradeForm}`}>
          <label>{tr('Date')}<input type="date" lang="en-GB" value={form.date} max={dhakaToday()} onChange={set('date')} required /></label>
          <label>{tr('Side')}<select value={form.side} onChange={(e) => setSide(e.target.value)}><option>BUY</option><option>SELL</option></select></label>
          {sellPick ? (
            <label>{tr('Code')}<select value={form.code} onChange={(e) => setCode(e.target.value)} required disabled={!held.length}>
              {held.length ? <option value="">{tr('Pick a share you hold')}</option> : <option value="">{tr('None held')}</option>}
              {held.map((h) => <option key={h.code} value={h.code}>{tr(`${codeWithCategory(h.code, info(h.code).category)} — ${h.shares} held`)}</option>)}
            </select></label>
          ) : (
            <div className={css.field}><label>{tr('Code')}<input list="trade-codes" value={form.code} onChange={(e) => setCode(e.target.value)} placeholder={tr('e.g. GP')} required aria-describedby={unknownCode ? 'bad-code' : undefined} /></label>
              {unknownCode ? <span id="bad-code" className={css.fieldWarn}>{tr(`${typedCode} is not on today's DSE share list. Check the code.`)}</span> : null}</div>
          )}
          <datalist id="trade-codes">{companies.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</datalist>
          <div className={css.field}><label><span>{tr('Quantity')}{sellPick && heldNow ? <span> · {tr(`You hold ${heldNow.shares}`)}</span> : null}</span>
            <input inputMode="numeric" value={form.quantity} onChange={setAmount('quantity')} required aria-invalid={tooMany || undefined} aria-describedby={tooMany ? 'too-many' : undefined} className={tooMany ? css.invalid : undefined} /></label>
            {tooMany ? <span id="too-many" className={css.fieldError} aria-live="polite">{tr(`You hold only ${heldNow.shares} ${heldNow.code}. You cannot sell ${form.quantity}.`)}</span> : null}</div>
          <label>{tr('Price ৳')}<input inputMode="decimal" value={form.price} onChange={(e) => { setPriceCode(form.code.trim().toUpperCase()); setAmount('price')(e); }} required /></label>
          <label>{tr('Commission % (broker fee)')}<input type="number" min={0} max={MAX_COMMISSION_PCT} step={0.01} value={feePct} onChange={(e) => changePct(e.target.value)} aria-describedby="fee-hint" /></label>
          <label>{tr('Commission ৳')}<input inputMode="decimal" value={form.commission} onChange={set('commission')} aria-describedby="fee-hint" /></label>
          <label>{tr('Note')}<input value={form.note} onChange={set('note')} maxLength={200} /></label>
          <div className={css.actions}>
            <button className="btn primary" type="submit" disabled={busy || (sellPick && !held.length) || tooMany}>{tr(editing ? 'Save changes' : paper ? 'Add practice trade' : 'Add trade')}</button>
            {editing ? <button className="link-btn" type="button" onClick={() => { setEditing(null); setForm(blank()); setPriceCode(''); setFormNote(null); }}>{tr('Cancel')}</button> : null}
            {heldNow && qty !== heldNow.shares ? <button type="button" className="link-btn" onClick={() => { setFormNote(null); setAmount('quantity')({ target: { value: String(heldNow.shares) } }); }}>{tr(`Sell all ${heldNow.shares} ${heldNow.code}`)}</button> : null}
            {data && sellPick && !held.length ? <span className={css.fieldError}>{tr('You hold no shares in this account, so there is nothing to sell. Switch Side to BUY, or add your buy first.')}</span> : null}
            <span role="status" className={formNote?.ok ? `note good ${css.formNote}` : undefined}>{formNote?.ok ? tr(formNote.text) : ''}</span>
            {formNote && !formNote.ok ? <span className={`note bad ${css.formNote}`} role="alert">{tr(formNote.text)}</span> : null}
          </div>
        </div>
        {badPct ? <p className="note warn" role="alert">{tr(`Commission % must be from 0 to ${MAX_COMMISSION_PCT}.`)} {tr('Commission is not filled in until it is fixed.')}</p> : null}
        <p id="fee-hint" className="small muted">{tr(sheet ? 'Picking a code fills in today’s price; commission fills in at your commission % (saved in your Google Sheet).' : 'Picking a code fills in today’s price; commission fills in at your commission % (saved in this browser).')} {tr('Check both, and type the exact amounts from your broker slip to replace them.')}</p>
      </form>
      </details>
      <div className={`panel ${css.section}`}><div className={css.listHead}><h2 className="h3">{tr('All trades')}</h2><Link className="btn" href="/my-trades">{tr('Search trades and earnings')}</Link></div>
        {listError ? <div className="note bad" role="alert">{tr(listError)}</div> : null}
        {data && !data.trades.length ? <p className="muted">{tr(paper ? 'No practice trades yet. Add one above to try it out.' : 'No trades yet. Import your broker file or add one above.')}</p> : null}
        {data?.trades.length ? (
          <Paged rows={data.trades} resetKey={account}>{(pageRows) => <table className="cards"><thead><tr><th>{tr('Date')}</th><th>{tr('Trade')}</th><th className="n">{tr('Price')}</th><th className="n">{tr('Amount')}</th><th>{tr('Note')}</th><th>{tr('Actions')}</th></tr></thead>
            <tbody>{pageRows.map((t) => (
              <tr key={t.id}><td>{fmtDateLang(t.date, lang)}</td><td><span className={`${css.side} ${t.side === 'BUY' ? css.buy : css.sell}`}>{tr(t.side)}</span> {t.quantity} <a className="mono" href={'/c/' + encodeURIComponent(t.code)} onClick={(e) => e.stopPropagation()}><b><CompanyCode code={t.code} {...info(t.code)} /></b></a></td>
                <td className="n" data-label={tr('Price')}>৳{fmt(t.price)}</td><td className="n" data-label={tr('Amount')}>৳{fmt(tradeAmount(t))}</td><td className="muted" data-label={t.note ? tr('Note') : undefined}>{t.note}</td>
                <td><div className={css.actions}>
                  <button className="link-btn" type="button" aria-label={`Edit ${t.side} ${t.quantity} ${t.code} on ${t.date}`} onClick={() => { setFormNote(null); setListError(null); setEditing(t.id); setPriceCode(t.code); setForm({ date: t.date, code: t.code, side: t.side, quantity: String(t.quantity), price: String(t.price), commission: t.commission == null ? '' : String(t.commission), note: t.note }); openAdd(); }}>{tr('Edit')}</button>
                  <button className="link-btn danger" type="button" aria-label={`Delete ${t.side} ${t.quantity} ${t.code} on ${t.date}`} onClick={() => void remove(t)}>{tr('Delete')}</button>
                </div></td></tr>
            ))}</tbody></table>}</Paged>
        ) : null}
        {paper && data?.trades.length ? <div className={`${css.actions} ${css.section}`}><button className="link-btn danger" type="button" disabled={busy} onClick={() => void resetPractice()}>{tr('Reset practice account')}</button></div> : null}
      </div>
      </div>
      <details className={`panel ${css.section}`} open={settingsOpen} onToggle={(e) => setSettingsOpen(e.currentTarget.open)}>
        <summary className="h3">{tr('Settings')} <span className="small muted">{tr('Your stop-loss and target, backup and Google Sheet sync.')}</span></summary>
        {!paper && data?.settings ? <LimitsPanel key={JSON.stringify(data.settings)} settings={data.settings} held={data.holdings.filter((h) => h.shares > 0).map((h) => h.code)}
          onSave={async (s) => { await saveLimits(s); await load(account); }} /> : null}
        <p className={`small ${css.section}`}>{tr('Phone alerts (Telegram) are set up on the')} <Link href="/alerts#phone-alerts">{tr('Alerts page')}</Link>{tr('.')}</p>
        <div className={`panel ${css.section}`}>
          <h2 className="h3">{tr('My data')}</h2>
          <BackupPanel mode={mode} onChanged={() => void load(account)} />
        </div>
        <SyncPanel mode={mode} onChanged={() => void load(account)} />
      </details>
    </>
  );
}
