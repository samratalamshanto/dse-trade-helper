'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Tr } from '@/components/Tr';
import { CompanyCode } from '@/components/CompanyCode';
import { CompanyTabs } from '@/components/CompanyTabs';
import { useLang } from '@/components/i18n';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useApi } from '@/components/AppProvider';
import { SortHeader } from '@/components/SortHeader';
import { RangeCell } from '@/components/PositionBar';
import { rangePos } from '@/lib/dividend-checks';
import { WatchButton } from '@/components/Watchlist';
import { compareNullsLast, fmt, fmtDateLang, moneyPerDay, sectorName, signed, tone } from '@/components/format';
import { FRAUD, FraudPill, Icon, SIGNAL_ORDER, SIGNALS, SignalPill, Skeleton, type FraudLevel, type IconName, type Signal } from '@/components/ui';
import type { CompanyRow } from '@/lib/service';
import type { MarketSession } from '@/lib/dse';
import { QUICK_PICKS, parsePickList, picksTest } from '@/lib/quick-picks';
import { QuickPickChips } from '@/components/QuickPickChips';
import { CompanySearch } from '@/components/CompanySearch';
import { DIV_LABEL, divState } from '@/lib/column-filters';
import { dhakaToday } from '@/lib/dhaka';
import { Paged } from '@/components/Pager';
import { CategoryFilter } from '@/components/CategoryFilter';

interface CompaniesResponse { rows: CompanyRow[]; codes: { code: string; sector: string }[]; medians: Record<string, number | null>; session: MarketSession | null }


// Cheapest P/E and A–Z code are the natural first view; everything else starts with the biggest value.
const ASCENDING_FIRST = new Set(['code', 'pe', 'pos']);
const SORTS: [string, string][] = [['score', 'Score'], ['signalRank', 'Signal'], ['code', 'Company'], ['price', 'Price'], ['pos', '52-wk'], ['pe', 'P/E'], ['dividendYield', 'Yield'], ['dailyValue', 'Traded / day'], ['change1y', '1 year'], ['recordDate', 'Dividend date'], ['fraud', 'Warnings']];
// Warning-sign sort: level first, then the number of flags, so the default (high to low) puts the worst first.
const FRAUD_RANK: Record<FraudLevel, number> = { clean: 0, suspicious: 1, high: 2 };

const csvCell = (v: unknown) => (/[",\n]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ''));

function downloadCsv(rows: CompanyRow[]) {
  const head = ['code', 'name', 'sector', 'category', 'signal', 'score', 'fraud', 'price', 'pe', 'dividend_yield_pct', 'traded_per_day_bdt', 'change_1y_pct', 'record_date', 'old_data'];
  const lines = rows.map((r) => [r.code, r.name, r.sector, r.category, r.signal, r.score, r.fraud, r.price, r.pe, r.dividendYield, r.dailyValue, r.change1y, r.recordDate, r.stale ? 'yes' : ''].map(csvCell).join(','));
  const url = URL.createObjectURL(new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'dse-companies.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

const FILTERS = ['signal', 'sector', 'fraud', 'cat', 'yield', 'liquid'] as const;
type Filter = (typeof FILTERS)[number];

function AllCompanies() {
  const { t, lang } = useLang();
  const { data, error } = useApi<CompaniesResponse>('/api/companies');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const codeFilter = params.get('code') || '';
  const [companyQ, setCompanyQ] = useState(codeFilter);
  useEffect(() => { setCompanyQ(codeFilter); }, [codeFilter]);
  // A stored page can lack the sector ("—"); the live DSE list still knows it.
  const rows = useMemo(() => {
    const live = Object.fromEntries((data?.codes ?? []).map((c) => [c.code, c.sector]));
    return (data?.rows ?? []).map((r) => (r.sector && r.sector !== '—' ? r : { ...r, sector: live[r.code] || '' }));
  }, [data]);
  const sectors = useMemo(() => [...new Set(rows.map((r) => r.sector).filter(Boolean))].sort(), [rows]);
  const allowed: Record<Filter, readonly string[]> = {
    signal: Object.keys(SIGNALS), sector: sectors, fraud: Object.keys(FRAUD), cat: ['A', 'B', 'N', 'Z'], yield: ['3', '5', '8'], liquid: ['10', '100'],
  };
  // `fraud` has no select any more; old ?fraud= links still filter, and Clear filters drops it.
  // Ignore unknown URL values instead of filtering everything away.
  const state = Object.fromEntries(FILTERS.map((k) => [k, allowed[k].includes(params.get(k) || '') ? params.get(k) || '' : ''])) as Record<Filter, string>;
  const sort = { key: params.get('sort') || 'score', dir: Number(params.get('dir')) || -1 };

  const setParams = (patch: Record<string, string | number>) => {
    const q = new URLSearchParams(params.toString());
    // Any filter, pick, search or sort change starts again at page 1.
    q.delete('page');
    for (const [k, v] of Object.entries(patch)) { if (v === '' || (k === 'sort' && v === 'score') || (k === 'dir' && v === -1)) q.delete(k); else q.set(k, String(v)); }
    router.replace(pathname + (q.toString() ? '?' + q : ''), { scroll: false });
  };
  const onSort = (k: string) => setParams({ sort: k, dir: sort.key === k ? -sort.dir : ASCENDING_FIRST.has(k) ? 1 : -1 });

  const key = (r: CompanyRow): unknown => (sort.key === 'signalRank' ? SIGNAL_ORDER[r.signal as Signal] * 1000 + r.score
    : sort.key === 'fraud' ? FRAUD_RANK[r.fraud as FraudLevel] * 1000 + r.flags.length
    : sort.key === 'pos' ? rangePos(r.price, r.weekLow52, r.weekHigh52) : (r as unknown as Record<string, unknown>)[sort.key]);
  // ?preset=good,dividend: a company must pass every chosen pick. The old one-value form reads the same way.
  const presets = parsePickList(params.get('preset'));
  const today = dhakaToday();
  const passesPicks = picksTest(presets, rows, data?.medians || {});
  const shown = rows
    .filter(passesPicks)
    .filter((r) => (!state.signal || r.signal === state.signal) && (!state.sector || r.sector === state.sector) && (!state.fraud || r.fraud === state.fraud)
      && (!state.cat || r.category === state.cat) && (!state.yield || (r.dividendYield ?? 0) >= Number(state.yield))
      && (!state.liquid || (r.dailyValue ?? 0) >= Number(state.liquid) * 1e5))
    .filter((r) => !codeFilter || r.code === codeFilter)
    .sort((a, b) => compareNullsLast(key(a), key(b), sort.dir));
  const searchData = useMemo(() => rows.map((r) => ({ code: r.code, name: r.name, signal: r.signal })), [rows]);

  if (error && !data) return <div className="note bad">Could not load the companies: {error}</div>;
  const fresh = rows.filter((r) => !r.stale).length;
  // The category chips stay visible, so the folded-panel count leaves them out.
  const activeFilters = FILTERS.filter((k) => k !== 'cat' && state[k]).length;
  const filtered = presets.length > 0 || activeFilters > 0 || Boolean(state.cat) || Boolean(codeFilter);

  const select = (k: Filter, label: string, icon: IconName, options: [string, string][]) => (
    <span className="select-ic"><Icon name={icon} />
      <select id={'f-' + k} aria-label={label} value={state[k]} onChange={(e) => setParams({ [k]: e.target.value })}>
        {options.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}
      </select>
    </span>
  );

  return (
    <>
      <h1><Tr text="Companies" /></h1>
      <p className="small muted"><Tr text="Automatic rule results, not advice." /></p>
      <CompanyTabs />
      <p className="muted">{data ? <><Tr text="{n} companies listed" n={rows.length} />{fresh < rows.length ? <>, <Tr text="{n} with the newest data" n={fresh} /></> : ''}. </> : null}<Tr text="Click a row for the full explanation." /></p>
      <div className="panel filter-panel">
        <QuickPickChips active={presets} onPick={(p, wasOn) => {
          const next = wasOn ? presets.filter((k) => k !== p.key) : [...presets, p.key];
          // The first chip sets the sort; more chips only narrow the list; none left goes back to score.
          const first = QUICK_PICKS.find((x) => x.key === next[0]);
          let sortPatch = {};
          if (next.length === 0) sortPatch = { sort: 'score', dir: -1 };
          else if (presets.length === 0 && first) sortPatch = { sort: first.sort, dir: first.dir };
          setParams({ preset: next.join(','), ...sortPatch });
        }} />
        <CategoryFilter value={state.cat} onChange={(c) => setParams({ cat: c })} />
        {/* On a phone the four selects fold behind this button; the search stays visible. */}
        <button type="button" className="btn filter-toggle" aria-expanded={filtersOpen} aria-controls="all-filters" onClick={() => setFiltersOpen(!filtersOpen)}>
          <Icon name="list" />{t('Filters')}{activeFilters ? ` (${activeFilters})` : ''}</button>
        <div id="all-filters" className={`filter-grid all-filters${filtersOpen ? ' open' : ''}`}>
          <div className="picker-row grid-search">
            <CompanySearch
              companies={searchData}
              value={companyQ}
              onChange={(q) => { setCompanyQ(q); if (codeFilter) setParams({ code: '' }); }}
              onPick={(code) => { setCompanyQ(code); setParams({ code }); }}
              label={t('Pick a company')}
              placeholder={t('Pick a company')}
            />
            {codeFilter && (
              <button type="button" className="btn ghost" onClick={() => { setCompanyQ(''); setParams({ code: '' }); }}>
                <Icon name="cross" />{t('Show all')}
              </button>
            )}
          </div>
          {select('signal', 'Signal', 'research', [['', 'Any signal'], ...Object.entries(SIGNALS).map(([k, s]) => [k, s.label] as [string, string])])}
          {select('sector', 'Sector', 'grid', [['', 'All sectors'], ...sectors.map((s) => [s, sectorName(s)] as [string, string])])}
          {select('yield', 'Dividend yield', 'coins', [['', 'Any dividend yield'], ['3', 'Yield 3%+'], ['5', 'Yield 5%+'], ['8', 'Yield 8%+']])}
          {select('liquid', 'Trading', 'columns', [['', 'Any trading volume'], ['10', '৳0.1 cr+ a day'], ['100', '৳1 cr+ a day']])}
        </div>
      </div>
      <div className="list-toolbar">
        <span className="small muted" aria-live="polite">{data ? t('Showing {n} companies').replace('{n}', String(shown.length)) : t('Loading companies…')}</span>
        {/* Disabled, not removed, when nothing is set, so keyboard focus is not lost after a click. */}
        <button type="button" className="btn ghost" disabled={!filtered}
          onClick={() => { setCompanyQ(''); setParams({ preset: '', sort: 'score', dir: -1, code: '', ...Object.fromEntries(FILTERS.map((k) => [k, ''])) }); }}>
          <Icon name="cross" />{t('Clear filters')}</button>
        <button type="button" className="btn ghost" onClick={() => downloadCsv(shown)} disabled={!shown.length}>
          <Icon name="download" />{t('Download list')} <span className="small muted">CSV</span></button>
      </div>
      {/* Phones hide the table header that holds the sort buttons, so the card layout gets its own control. */}
      <div className="filters card-sort">
        <select aria-label={t('Sort by')} value={sort.key} onChange={(e) => setParams({ sort: e.target.value, dir: ASCENDING_FIRST.has(e.target.value) ? 1 : -1 })}>
          {SORTS.map(([k, l]) => <option key={k} value={k}>{t('Sort by')}: {t(l)}</option>)}
        </select>
        <button type="button" className="btn" onClick={() => setParams({ dir: -sort.dir })}>{sort.dir > 0 ? t('Low to high') : t('High to low')}</button>
      </div>
      <Paged rows={shown} className="panel">{(pageRows) => (
        <table className="cards all-table">
          <thead><tr>
            <SortHeader k="code" label="Company" sort={sort} onSort={onSort} /><SortHeader k="signalRank" label="Signal" sort={sort} onSort={onSort} /><SortHeader k="fraud" label="Warnings" sort={sort} onSort={onSort} />
            <SortHeader k="score" label="Score" sort={sort} onSort={onSort} numeric /><SortHeader k="price" label="Price" sort={sort} onSort={onSort} numeric /><SortHeader k="pos" label="52-wk" sort={sort} onSort={onSort} />
            <SortHeader k="pe" label="P/E" sort={sort} onSort={onSort} numeric /><SortHeader k="dividendYield" label="Yield" sort={sort} onSort={onSort} numeric />
            <SortHeader k="dailyValue" label="Traded / day" sort={sort} onSort={onSort} numeric /><SortHeader k="change1y" label="1 year" sort={sort} onSort={onSort} numeric /><SortHeader k="recordDate" label="Dividend date" sort={sort} onSort={onSort} />
          </tr></thead>
          <tbody>{!data ? <tr><td colSpan={11} className="empty">{t('Loading…')}</td></tr> : pageRows.length ? pageRows.map((r) => (
            <tr key={r.code} onClick={() => router.push('/c/' + encodeURIComponent(r.code))}>
              <td><div className="co-cell"><WatchButton code={r.code} /><div><a className="mono" href={'/c/' + encodeURIComponent(r.code)} onClick={(e) => e.stopPropagation()}><b><CompanyCode code={r.code} category={r.category} board={r.board} /></b></a>
                <div className="small muted">{r.name}{r.sector ? ' · ' + sectorName(r.sector) : ''}</div>
                {r.stale ? <span className="pill s-neutral" title={t('Saved before the latest rule update; it refreshes in the background.')}>{t('old data')}</span> : null}</div></div></td>
              <td data-label="Signal"><SignalPill signal={r.signal as Signal} href={'/c/' + encodeURIComponent(r.code)} missed={r.missed} /></td>
              <td data-label="Warnings"><FraudPill level={r.fraud as FraudLevel} href={'/c/' + encodeURIComponent(r.code) + '#safety'} flags={r.flags} />{r.flags.length ? <div className="small muted">{r.flags.map((f) => t(f)).join(', ')}</div> : null}</td>
              <td className="n mono" data-label="Score">{r.score}</td><td className="n mono" data-label="Price">৳{fmt(r.price)}</td>
              <td data-label="52-wk"><RangeCell price={r.price} low={r.weekLow52} high={r.weekHigh52} /></td>
              <td className="n mono" data-label="P/E">{fmt(r.pe, 1)}</td><td className="n mono" data-label="Yield">{r.dividendYield != null ? fmt(r.dividendYield, 1) + '%' : '—'}</td>
              <td className="n mono" data-label="Traded / day">{moneyPerDay(r.dailyValue)}</td>
              <td className={`n mono ${tone(r.change1y)}`} data-label="1 year">{signed(r.change1y)}</td>
              <td className="mono" data-label="Dividend date">{fmtDateLang(r.recordDate, lang)}
                <div className="small muted">{t(DIV_LABEL[divState(r.recordDate, today)])}</div></td>
            </tr>
          )) : <tr><td colSpan={11} className="empty">{t(presets.length > 1 && !activeFilters && !codeFilter ? 'No company passes all the quick picks you chose. Turn one off to see more.' : 'No company matches these filters.')}</td></tr>}</tbody>
        </table>
      )}</Paged>
    </>
  );
}

export default function AllCompaniesPage() {
  return <Suspense fallback={<Skeleton label="Loading companies…" />}><AllCompanies /></Suspense>;
}
