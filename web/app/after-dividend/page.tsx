'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Tr } from '@/components/Tr';
import { CompanyCode } from '@/components/CompanyCode';
import { CompanyTabs } from '@/components/CompanyTabs';
import { useLang } from '@/components/i18n';
import { useApi, useApp } from '@/components/AppProvider';
import { SortHeader, type SortState } from '@/components/SortHeader';
import { compareNullsLast, fmt, fmtDateLang, pctNum, signed, tone } from '@/components/format';
import { RetryNote, Skeleton } from '@/components/ui';
import { FilterBox, matchesText } from '@/components/FilterBox';
import { CategoryFilter } from '@/components/CategoryFilter';
import { QuickPickChips } from '@/components/QuickPickChips';
import { Paged } from '@/components/Pager';
import { listTrades, useMode } from '@/components/portfolio-store';
import { useWatchlist } from '@/components/Watchlist';
import { picksTest, type QuickPickKey } from '@/lib/quick-picks';
import type { AfterDividendRow, CompanyRow, afterDividendList } from '@/lib/service';
import type { MarketSession } from '@/lib/dse';

type List = Awaited<ReturnType<typeof afterDividendList>>;
interface CompaniesResponse { rows: CompanyRow[]; medians?: Record<string, number | null>; session: MarketSession | null }
type Who = '' | 'watchlist' | 'holdings';
type Back = '' | 'yes' | 'no';

const DAY_MS = 86_400_000;
const PERIODS: [number, string][] = [[365, 'Last 12 months'], [90, 'Last 3 months'], [30, 'Last 30 days']];
const WHO: [Who, string][] = [['', 'All companies'], ['watchlist', 'My watchlist'], ['holdings', 'My holdings']];
const BACK: [Back, string][] = [['', 'All'], ['yes', 'Got back to buy-day price'], ['no', 'Not back yet']];
const DEFAULT_SORT: SortState = { key: 'recordDate', dir: -1 };
const ASCENDING_FIRST = new Set(['code', 'daysToBack']);
const COLS = 9;

const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return !s.length ? null : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const daysAgo = (today: string, n: number) => new Date(Date.parse(today + 'T00:00:00Z') - n * DAY_MS).toISOString().slice(0, 10);

function Toggle<T extends string>({ label, options, value, onChange }: { label: string; options: [T, string][]; value: T; onChange: (v: T) => void }) {
  const { t } = useLang();
  return (
    <div className="tabs who-tabs" role="group" aria-label={t(label)}>
      {options.map(([k, l]) => <button key={l} type="button" className="tab-link" aria-pressed={value === k} onClick={() => onChange(k)}>{t(l)}</button>)}
    </div>
  );
}

export default function AfterDividendPage() {
  const { data: d, error, loading } = useApi<List>('/api/after-dividend');
  const { data: companies, error: companiesError } = useApi<CompaniesResponse>('/api/companies');
  const { refresh } = useApp();
  const { t, lang } = useLang();
  const router = useRouter();
  const { codes: watchlistCodes } = useWatchlist();
  const { mode, ready } = useMode();
  const [held, setHeld] = useState<Set<string> | null>(null);
  const [heldFailed, setHeldFailed] = useState(false);
  const [who, setWho] = useState<Who>('');
  const [picks, setPicks] = useState<QuickPickKey[]>([]);
  const [back, setBack] = useState<Back>('');
  const [period, setPeriod] = useState(365);
  const [cat, setCat] = useState('');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState(DEFAULT_SORT);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    listTrades('real').then((l) => { if (!active) return; setHeldFailed(false); setHeld(new Set(l.holdings.filter((h) => h.shares > 0).map((h) => h.code))); },
      (e: unknown) => { if (!active) return; console.warn('after-dividend: could not load your holdings', e); setHeldFailed(true); });
    return () => { active = false; };
  }, [ready, mode]);

  const byCode = useMemo(() => new Map((companies?.rows ?? []).map((r) => [r.code, r])), [companies]);
  const passes = useMemo(() => {
    if (!picks.length || !companies) return null;
    const test = picksTest(picks, companies.rows, companies.medians);
    return new Set(companies.rows.filter(test).map((r) => r.code));
  }, [picks, companies]);

  const head = <><h1><Tr text="After dividend" /></h1><CompanyTabs /></>;
  if (error && !d) return <>{head}<RetryNote busy={loading} onRetry={() => refresh()}>{t('Could not load the after-dividend list')}: {t(error)}</RetryNote></>;
  if (!d) return <>{head}<Skeleton label={t('Loading after-dividend list')} rows={8} /></>;

  const watched = new Set(watchlistCodes);
  const from = daysAgo(d.today, period);
  const rows = d.rows.filter((r) => r.recordDate >= from && matchesText(q, r.code, r.name) && (!cat || r.category === cat)
    && (who !== 'watchlist' || watched.has(r.code)) && (who !== 'holdings' || !!held?.has(r.code))
    && (!passes || passes.has(r.code)) && (!back || (back === 'yes') === (r.daysToBack != null)));
  const sorted = [...rows].sort((a, b) => compareNullsLast((a as unknown as Record<string, unknown>)[sort.key], (b as unknown as Record<string, unknown>)[sort.key], sort.dir));
  const onSort = (k: string) => setSort({ key: k, dir: sort.key === k ? -sort.dir : ASCENDING_FIRST.has(k) ? 1 : -1 });
  const gotBack = rows.filter((r) => r.daysToBack != null);
  const avgChange = avg(rows.map((r) => r.changePct)), avgCash = avg(rows.filter((r) => r.cashPaidPct > 0).map((r) => r.cashPaidPct)), mid = median(gotBack.map((r) => r.daysToBack as number));

  const empty = () => {
    if (who === 'holdings' && heldFailed) return t('Could not load your holdings. Try again in a minute.');
    if (who === 'holdings' && !held) return t('Loading…');
    if (who === 'holdings' && held?.size === 0) return <><Tr text="No holdings yet. Add trades on" /> <Link href="/portfolio"><Tr text="Portfolio" /></Link>.</>;
    if (who === 'watchlist' && !watched.size) return <><Tr text="Your watchlist is empty." /> <Link href="/all"><Tr text="Browse companies" /></Link>.</>;
    if (picks.length && !companies) return companiesError ? t('Quick picks are not available now. Turn them off or try again in a minute.') : t('Loading…');
    return t('No dividend matches these filters. Clear a filter to see more.');
  };

  return (
    <>
      {head}
      <p className="small muted"><Tr text="How the price moved from the last day to buy (on or before the record date) to the first trading day after it. DSE gives about one year of daily prices, so this list covers the last 12 months. Past moves, not advice." /></p>

      <div className="panel filter-panel">
        <Toggle label="Who to show" options={WHO} value={who} onChange={setWho} />
        <QuickPickChips active={picks} onPick={(p, wasOn) => setPicks(wasOn ? picks.filter((k) => k !== p.key) : [...picks, p.key])} />
        <p className="small muted"><Tr text="Tap more than one to combine them: a company must pass all of them." /></p>
        {picks.length && companiesError && !companies ? <p className="small t-warn" role="alert">{t('Quick picks are not available now. Turn them off or try again in a minute.')}</p> : null}
        <Toggle label="After the dividend" options={BACK} value={back} onChange={setBack} />
        <div className="page-toolbar">
          <FilterBox value={q} onChange={setQ} label={t('Find a company (code or name)')} />
          <label className="small">{t('Record date')}{' '}
            <select value={period} onChange={(e) => setPeriod(Number(e.target.value))}>
              {PERIODS.map(([n, l]) => <option key={n} value={n}>{t(l)}</option>)}
            </select></label>
        </div>
        <CategoryFilter value={cat} onChange={setCat} />
      </div>

      {rows.length ? <div className="grid g4">
        <div className="panel stat"><div className="k">{t('Dividends in list')}</div><div className="v mono">{rows.length}</div></div>
        <div className="panel stat"><div className="k">{t('Average price change')}</div><div className={`v mono ${tone(avgChange)}`}>{signed(avgChange)}</div></div>
        <div className="panel stat"><div className="k">{t('Average cash paid')}</div><div className="v mono">{avgCash != null ? `${fmt(avgCash, 1)}%` : '—'}</div></div>
        <div className="panel stat"><div className="k">{t('Back to buy-day price')}</div><div className="v mono">{t(`${gotBack.length} of ${rows.length}`)}</div>
          <div className="small muted">{mid != null ? t(`median ${mid} days`) : t('none yet')}</div></div>
      </div> : null}

      <Paged rows={sorted} className="panel" resetKey={[who, picks.join(','), back, period, cat, q].join('|')}>{(pageRows) => <table className="cards">
        <thead><tr>
          <SortHeader k="code" label="Company" sort={sort} onSort={onSort} />
          <th><Tr text="Dividend" /></th>
          <SortHeader k="recordDate" label="Record date" sort={sort} onSort={onSort} />
          <SortHeader k="cumPrice" label="Last day to buy" sort={sort} onSort={onSort} numeric />
          <SortHeader k="exPrice" label="First day after" sort={sort} onSort={onSort} numeric />
          <SortHeader k="changePct" label="Price change" sort={sort} onSort={onSort} numeric />
          <SortHeader k="cashPaidPct" label="Cash paid" sort={sort} onSort={onSort} numeric />
          <SortHeader k="daysToBack" label="Back to buy-day price?" sort={sort} onSort={onSort} />
          <SortHeader k="price" label="Price now" sort={sort} onSort={onSort} numeric />
        </tr></thead>
        <tbody>
          {pageRows.length ? pageRows.map((r: AfterDividendRow) => (
            <tr key={r.code + r.recordDate} onClick={() => router.push('/c/' + encodeURIComponent(r.code))}>
              <td><b className="mono"><a href={'/c/' + encodeURIComponent(r.code)} onClick={(e) => e.stopPropagation()}><CompanyCode code={r.code} category={r.category} board={byCode.get(r.code)?.board ?? null} /></a></b>
                {held?.has(r.code) ? <> <span className="pill s-info"><Tr text="You hold" /></span></> : null}
                <div className="small muted">{r.name}</div></td>
              <td data-label={t('Dividend')}>{[r.cashPct ? t(`${pctNum(r.cashPct)}% cash`) : '', r.stockPct ? t(`${pctNum(r.stockPct)}% bonus`) : ''].filter(Boolean).join(' + ')}
                {r.cashPerShare ? <div className="small muted">{t(`৳${fmt(r.cashPerShare)}/share`)}</div> : null}</td>
              <td className="mono" data-label={t('Record date')}>{fmtDateLang(r.recordDate, lang)}</td>
              <td className="n mono" data-label={t('Last day to buy')}>৳{fmt(r.cumPrice)}<div className="small muted">{fmtDateLang(r.cumDate, lang)}</div></td>
              <td className="n mono" data-label={t('First day after')}>৳{fmt(r.exPrice)}<div className="small muted">{fmtDateLang(r.exDate, lang)}</div></td>
              <td className={`n mono ${tone(r.changePct)}`} data-label={t('Price change')}>{signed(r.changePct)}</td>
              <td className="n mono muted" data-label={t('Cash paid')}>{r.cashPaidPct ? `${fmt(r.cashPaidPct, 1)}%` : '—'}</td>
              <td data-label={t('Back to buy-day price?')}>{r.daysToBack != null
                ? <><span className="pill s-research">{t(`Yes, in ${r.daysToBack} days`)}</span><div className="small muted">{fmtDateLang(r.backDate, lang)}</div></>
                : <span className="pill s-caution"><Tr text="Not yet" /></span>}</td>
              <td className="n mono" data-label={t('Price now')}>{r.price != null ? `৳${fmt(r.price)}` : '—'}</td>
            </tr>
          )) : <tr><td colSpan={COLS} className="empty">{empty()}</td></tr>}
        </tbody>
      </table>}</Paged>
      <p className="small muted"><Tr text="Cash paid = the cash dividend ÷ the price on the last day to buy. A price change smaller than this means the price fell less than the cash paid. For a bonus, the price change and getting back use the buy-day price ÷ (1 + bonus %)." /></p>
    </>
  );
}
