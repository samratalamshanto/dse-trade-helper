'use client';

import Link from 'next/link';
import { useCallback, useState, type ReactNode } from 'react';
import { useStoredValue } from '@/components/useStored';
import { bnDigits, useLang } from '@/components/i18n';
import { Bar, Doughnut, Line } from 'react-chartjs-2';
import { useRouter } from 'next/navigation';
import { useApi } from '@/components/AppProvider';
import { ChartBox, dateTicks, useChartColors } from '@/components/charts';
import { CompanyCard } from '@/components/CompanyCard';
import { CompanyCode, useCodeInfo } from '@/components/CompanyCode';
import { DaysLeft, isTooLate, LastBuy } from '@/components/LastBuy';
import { HoldingsToday } from '@/components/HoldingsToday';
import { MarketCards } from '@/components/home/MarketCards';
import { MyStocks } from '@/components/MyStocks';
import { PlansMini, TodaysPicks } from '@/components/planner/DashboardCards';
import { Tr } from '@/components/Tr';
import { dividendParts, fmt, fmtDate, fmtDateLang, marketState, pctNum, sectorName, signed, tone } from '@/components/format';
import { FraudPill, Icon, Info, SIGNALS, Skeleton, type FraudLevel, type IconName, type Signal } from '@/components/ui';
import type { Dashboard } from '@/lib/service';
import { byCategoryImportance, categoryDown, type CategoryChange } from '@/lib/scorecard';

const SIGNAL_COLORS: Record<Signal, '--up' | '--muted' | '--warn' | '--down'> = { research: '--up', neutral: '--muted', caution: '--warn', avoid: '--down' };
const KEYS = Object.keys(SIGNALS) as Signal[];

function TodayItem({ icon, title, count, href, children }: { icon: IconName; title: string; count: number; href: string; children: ReactNode[] }) {
  return (
    <div className="today-item">
      <div className="today-head"><Icon name={icon} /><b><Tr text={title} /></b><span className="pill s-neutral mono">{count}</span><Link href={href} className="small open-link"><Tr text="Open →" /></Link></div>
      {children.length ? <ul className="today-list">{children}</ul> : <p className="small muted"><Tr text="Nothing today." /></p>}
    </div>
  );
}

const Row = ({ code, children }: { code: string; children: ReactNode }) => {
  const info = useCodeInfo();
  return <li><Link href={'/c/' + encodeURIComponent(code)} className="mono"><CompanyCode code={code} {...info(code)} /></Link><span>{children}</span></li>;
};

const CATEGORY_ROWS = 20;

function CategoryChanges({ list }: { list: CategoryChange[] }) {
  const { t, lang } = useLang();
  const info = useCodeInfo();
  const shown = [...list].sort(byCategoryImportance).slice(0, CATEGORY_ROWS);
  return (
    <section className="today-item cat-changes" aria-labelledby="cat-changes-title">
      <div className="today-head"><Icon name="tag" /><h2 id="cat-changes-title"><Tr text="Category changes (last 10 trading days)" /></h2><span className="pill s-neutral mono">{list.length}</span></div>
      {shown.length ? <ul className="today-list">{shown.map((c) => <li key={c.code + c.date}><span><Link href={'/c/' + encodeURIComponent(c.code)} className="mono"><b><CompanyCode code={c.code} category={c.to} board={info(c.code).board} /></b></Link> <span className={categoryDown(c) ? 't-warn' : 'muted'}>{c.from} → {c.to}</span></span><span className="small muted">{fmtDateLang(c.date, lang)}</span></li>)}</ul>
        : <p className="small muted"><Tr text="No category changes in the last 10 trading days." /></p>}
      {list.length > shown.length ? <p className="small muted">{t(`+${list.length - shown.length} more`)}</p> : null}
      <p className="small muted"><Tr text="Source: DSE category in the daily data." /></p>
    </section>
  );
}

function TrustCard() {
  const [hidden, setHidden] = useStoredValue('trustHidden', '0');
  if (hidden === '1') return null;
  return (
    <section className="panel start trust" aria-labelledby="trust-title">
      <div><h2 className="h3" id="trust-title"><Icon name="info" /> <Tr text="Can I trust these numbers?" /></h2>
      <ul className="small">
        <li><b><Tr text="Source:" /></b> <Tr text="the public Dhaka Stock Exchange website (dse.com.bd): prices, company pages and news." /></li>
        <li><b><Tr text="Updates:" /></b> <Tr text="prices every minute while the market is open; company figures about once a day." /></li>
        <li><b><Tr text="What it is:" /></b> <Tr text="a free learning tool. Signals come from fixed rules you can read on How it works. It is not investment advice." /></li>
        <li><b><Tr text="Who made it:" /></b> <Tr text="an independent developer. It is not linked to DSE, BSEC or any broker, and it does not sell shares." /></li>
      </ul></div>
      <button className="btn primary" type="button" onClick={() => setHidden('1')}><Tr text="Got it" /></button>
    </section>
  );
}

function MarketCharts({ d, liveNow }: { d: Dashboard; liveNow: boolean }) {
  const colors = useChartColors();
  const router = useRouter();
  const { t } = useLang();
  if (!colors) return null;
  return (
    <>
      <h2>{t('Market in pictures')}</h2>
      <div className="grid g3">
        <div className="panel"><h3>{t(`${d.companyCount} companies by signal`)} <Info text="Every DSE company, sorted by our rules. Click a slice to see that list." /></h3>
          <ChartBox label={KEYS.map((k) => `${SIGNALS[k].label} ${d.counts[k]}`).join(', ')}>
            <Doughnut data={{ labels: KEYS.map((k) => t(SIGNALS[k].label)), datasets: [{ data: KEYS.map((k) => d.counts[k]), backgroundColor: KEYS.map((k) => colors[SIGNAL_COLORS[k]]), borderColor: colors['--panel'], borderWidth: 2 }] }}
              options={{ maintainAspectRatio: false, cutout: '58%', interaction: { mode: 'nearest', intersect: true },
                onClick: (_e, els) => { if (els[0]) router.push('/all?signal=' + KEYS[els[0].index]); },
                plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: (ctx) => `${ctx.label}: ${ctx.parsed} companies` } } } }} />
          </ChartBox></div>
        <div className="panel"><h3>{t(liveNow ? 'Sectors today' : 'Sectors, last session')} <Info text="Average price change of the companies in each sector." /></h3>
          <ChartBox height={Math.max(240, d.sectors.length * 18)} label="Average price change by sector">
            <Bar data={{ labels: d.sectors.map((s) => t(sectorName(s.sector))), datasets: [{ data: d.sectors.map((s) => s.avg), backgroundColor: d.sectors.map((s) => colors[s.avg >= 0 ? '--up' : '--down']), borderRadius: 3 }] }}
              options={{ indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { displayColors: false, callbacks: { label: (ctx) => `${signed(ctx.parsed.x, 2)} average · ${d.sectors[ctx.dataIndex].n} companies` } } },
                scales: { x: { ticks: { callback: (v) => v + '%' } }, y: { ticks: { autoSkip: false, font: { size: 11 } } } } }} />
          </ChartBox></div>
        <div className="panel"><h3>{t('Turnover, last 10 days')} <Info text="Value of shares traded each day, in crore taka." /></h3>
          <ChartBox label="Daily turnover for the last 10 sessions">
            <Bar data={{ labels: d.daily.map((x) => x.date), datasets: [{ data: d.daily.map((x) => x.turnover / 10), backgroundColor: colors['--accent'], borderRadius: 3 }] }}
              options={{ maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { displayColors: false, callbacks: {
                title: (items) => d.daily[items[0].dataIndex].date,
                label: (ctx) => `৳${fmt(ctx.parsed.y, 0)} crore · ${d.daily[ctx.dataIndex].advanced} up / ${d.daily[ctx.dataIndex].declined} down` } } },
                scales: { x: { ticks: { ...dateTicks, maxRotation: 0 } } } }} />
          </ChartBox></div>
      </div>
    </>
  );
}

function DsexLine({ d }: { d: Dashboard }) {
  const colors = useChartColors();
  const { t } = useLang();
  const dsex = d.index.find((x) => x.key === 'DSEX');
  if (!d.intraday.length) return <div className="chart-empty">{t('The DSEX line through the day appears after trading starts at 10:00.')}</div>;
  if (!colors) return null;
  return (
    <ChartBox height={160} label={`DSEX through the day, ${fmtDate(d.intradayDay)}`}>
      <Line data={{ labels: d.intraday.map((p) => p.t), datasets: [{ data: d.intraday.map((p) => p.value), borderColor: colors[(dsex?.change ?? 0) >= 0 ? '--up' : '--down'], pointRadius: 0, pointHoverRadius: 4, borderWidth: 2, tension: 0.2 }] }}
        options={{ maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { displayColors: false, callbacks: { label: (ctx) => 'DSEX ' + fmt(ctx.parsed.y) } } }, scales: { x: { ticks: { maxTicksLimit: 8 } } } }} />
    </ChartBox>
  );
}

export default function DashboardPage() {
  const { t, lang } = useLang();
  const { data: d, error } = useApi<Dashboard & { categoryChanges?: CategoryChange[] }>('/api/dashboard');
  const [held, setHeld] = useState<string[]>([]);
  const onHeld = useCallback((codes: string[]) => setHeld(codes), []);
  if (error && !d) return <div className="note bad">{t('Could not load the dashboard')}: {error}. {t('Try Refresh in a minute.')}</div>;
  if (!d) return <><h1 className="sr-title">{t('DSE dashboard')}</h1><Skeleton label={t('Loading dashboard')} rows={7} /></>;

  const dsex = d.index.find((x) => x.key === 'DSEX');
  const b = d.breadth, traded = (b.advanced || 0) + (b.declined || 0) + (b.unchanged || 0);
  const notTraded = Math.max(0, d.companyCount - traded), total = traded + notTraded || 1;
  const turnoverChange = d.previous?.turnover ? ((d.totals.turnover - d.previous.turnover) / d.previous.turnover) * 100 : null;
  const state = marketState(d.session);
  // After the close DSE still reports today's trades; "today" wording is only for an open market.
  const liveNow = d.live && state.key === 'open';
  const today = d.today;
  const buyable = d.recordSoon.filter((r) => !isTooLate(r, today))
    .sort((x, y) => Number(x.fraud !== 'clean') - Number(y.fraud !== 'clean') || (x.lastBuyDate || '').localeCompare(y.lastBuyDate || ''));

  return (
    <>
      <h1 className="sr-title">{t('DSE dashboard')}</h1>
      <TrustCard />
      <section className="panel market" aria-label={t('Market')}>
        {d.live ? null : <p className="small muted session-note">{t('Showing the last session')}, <b>{fmtDateLang(d.showingDate, lang)}</b>. {t("Today's figures appear when trading starts.")}</p>}
        <div className="market-top">
          <div><div className="small muted">{t('DSEX index')} <Info text="The main index of the Dhaka Stock Exchange." /></div>
            <div className="big-num mono">{fmt(dsex?.value)}</div>
            <div className={`mono ${tone(dsex?.change)}`}>{dsex?.change == null ? t('change not available') : `${dsex.change >= 0 ? '+' : ''}${fmt(dsex.change)} (${signed(dsex.percent, 2)})`}</div></div>
          <div className="market-stats">
            <div><div className="small muted">{t('Turnover')}</div><div className="mono stat">৳{fmt(d.totals.turnover / 10, 0)} cr</div>
              <div className={`small ${tone(turnoverChange)}`}>{turnoverChange == null ? '' : signed(turnoverChange) + ' ' + t('vs day before')}</div></div>
            <div><div className="small muted">{t('Trades')}</div><div className="mono stat">{fmt(d.totals.trades, 0)}</div></div>
            <div><div className="small muted">{t('Market now')}</div><div className="stat"><span className={`pill ${state.key === 'open' ? 's-research' : 's-neutral'}`}>{t(state.short.replace('● ', ''))}</span></div>
              <div className="small muted">{t("figures")}: {fmtDateLang(d.showingDate, lang)}</div></div>
          </div>
        </div>
        <DsexLine d={d} />
        <div className="breadth" role="img" aria-label={`${b.advanced} up, ${b.declined} down, ${b.unchanged} unchanged, ${notTraded} not traded, of ${d.companyCount} companies`}>
          <i style={{ width: `${(b.advanced / total) * 100}%`, background: 'var(--up)' }} />
          <i style={{ width: `${(b.unchanged / total) * 100}%`, background: 'var(--muted)' }} />
          <i style={{ width: `${(b.declined / total) * 100}%`, background: 'var(--down)' }} />
          <i style={{ width: `${(notTraded / total) * 100}%`, background: 'var(--panel-2)' }} />
        </div>
        <div className="small breadth-labels"><span className="up">{lang === 'bn' ? bnDigits(String(b.advanced)) : b.advanced} {t('up')}</span><span className="muted">{lang === 'bn' ? bnDigits(String(b.unchanged)) : b.unchanged} {t('unchanged')}</span><span className="down">{lang === 'bn' ? bnDigits(String(b.declined)) : b.declined} {t('down')}</span>
          {notTraded ? <span className="muted">+ {lang === 'bn' ? bnDigits(String(notTraded)) : notTraded} {t('not traded')}</span> : null}</div>
      </section>
      <MarketCards />
      <HoldingsToday onHeld={onHeld} />
      <MyStocks exclude={held} />
      <PlansMini />

      <div className="grid g4 quick">
        <Link className="panel card quick-card" href="/all?signal=research"><Icon name="star" /><div><div className="small muted">{t('Passes the checks')}</div><div className="stat mono">{d.counts.research}</div><div className="small muted">{t('all 8 rule checks passed')}</div></div></Link>
        <Link className="panel card quick-card" href="/dividends"><Icon name="calendar" /><div><div className="small muted">{t('Dividends coming')}</div><div className="stat mono">{d.upcomingCount}</div><div className="small muted">{t('all record dates ahead')}</div></div></Link>
        <Link className="panel card quick-card" href="/warning-signs"><Icon name="high" /><div><div className="small muted">{t('Warning signs')}</div><div className="stat mono">{d.fraudCount}</div><div className="small muted">{t('companies with warnings')}</div></div></Link>
        <Link className="panel card quick-card" href="/learn"><Icon name="help" /><div><div className="small muted">{t('New here?')}</div><div className="stat">{t('How it works')}</div><div className="small muted">{t('signals in plain words')}</div></div></Link>
      </div>

      <h2>{t(liveNow ? "Today's important things" : 'Important things from the last session')}</h2>
      <div className="grid g3 today-grid">
        <TodayItem icon="calendar" title="Still buyable, record date within 7 days" count={buyable.length} href="/dividends">
          {buyable.slice(0, 5).map((r) => <Row key={r.code} code={r.code}>{r.cashPerShare != null ? t(`৳${fmt(r.cashPerShare, 2)}/share`) : r.stockPct ? t(`${pctNum(r.stockPct)}% bonus`) : '—'}{r.yieldPct != null ? ` · ${t(`${fmt(r.yieldPct, 2)}% yield`)}` : ''} · {r.lastBuyDate === today ? <DaysLeft r={r} /> : <>{t('last day to buy')} <LastBuy r={r} /></>}{r.fraud !== 'clean' ? <> <FraudPill level={r.fraud as FraudLevel} flags={r.flags as string[]} /></> : null}</Row>)}
        </TodayItem>
        <TodayItem icon="research" title="Dividends declared this week" count={d.declaredThisWeek.length} href="/dividends">
          {d.declaredThisWeek.slice(0, 5).map((r) => <Row key={r.code} code={r.code}>{dividendParts(r.cashPct, r.stockPct).map(t).join(' + ') || '—'} · {fmtDateLang(r.announced, lang)}{r.fraud !== 'clean' ? <> <FraudPill level={r.fraud as FraudLevel} flags={r.flags} /></> : null}</Row>)}
        </TodayItem>
        <TodayItem icon="caution" title="Unusual trading volume" count={d.unusualCount} href="/warning-signs">
          {d.unusual.map((u) => <Row key={u.code} code={u.code}>{t(`${fmt(u.x, 1)}× normal volume`)}{u.fraud !== 'clean' ? <> <FraudPill level={u.fraud as FraudLevel} flags={u.flags as string[]} /></> : null}</Row>)}
        </TodayItem>
        <TodayItem icon="trend" title={liveNow ? 'Top gainers today' : "Last session's top gainers"} count={d.gainers.length} href="/all">
          {d.gainers.map((g) => <Row key={g.code} code={g.code}><span className="up mono">{signed(g.percent, 2)}</span> · ৳{fmt(g.price)}{g.fraud !== 'clean' ? <> <FraudPill level={g.fraud as FraudLevel} flags={g.flags as string[]} /></> : null}</Row>)}
        </TodayItem>
        <TodayItem icon="avoid" title={liveNow ? 'Top losers today' : "Last session's top losers"} count={d.losers.length} href="/all">
          {d.losers.map((g) => <Row key={g.code} code={g.code}><span className="down mono">{signed(g.percent, 2)}</span> · ৳{fmt(g.price)}{g.fraud !== 'clean' ? <> <FraudPill level={g.fraud as FraudLevel} flags={g.flags as string[]} /></> : null}</Row>)}
        </TodayItem>
        <TodayItem icon="high" title="Warning signs (outside category Z)" count={d.fraudCount} href="/warning-signs">
          {d.fraudTop.map((f) => <Row key={f.code} code={f.code}><span className="small">{f.flags.map(t).join(', ')}</span></Row>)}
        </TodayItem>
        <CategoryChanges list={d.categoryChanges ?? []} />
      </div>

      <TodaysPicks />
      <MarketCharts d={d} liveNow={liveNow} />

      <h2>{t('Highest scores among companies that pass the checks')}</h2>
      <p className="muted small">{t('Companies that pass every research check, best score first. A place to start research, not a buy order.')}</p>
      <div className="grid g3">{d.shortlist.length ? d.shortlist.map((r) => <CompanyCard key={r.code} r={r} />) : <div className="empty panel">{t('No company has passed yet.')}</div>}</div>
      <p><Link href="/all?signal=research">{t('See all →')}</Link></p>
    </>
  );
}
