'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useApi } from '@/components/AppProvider';
import { ChangeText } from '@/components/CompanyCard';
import { CompanyCode } from '@/components/CompanyCode';
import { HeaderStats, Overview, RangeBar52 } from '@/components/company/Overview';
import { Dividends } from '@/components/company/Dividends';
import { Financials } from '@/components/company/Financials';
import { Owners, Safety } from '@/components/company/SafetyOwners';
import { Valuation } from '@/components/company/Valuation';
import { News } from '@/components/company/News';
import { PriceHistory } from '@/components/company/PriceHistory';
import { Details } from '@/components/company/Details';
import { StockFacts } from '@/components/StockFacts';
import Link from 'next/link';
import { bnDigits, useLang } from '@/components/i18n';
import { WatchButton } from '@/components/Watchlist';
import { CategoryChangeLine } from '@/components/CategoryChange';
import { scrollFade } from '@/components/scroll-fade';
import { fmt, fmtDateLang, scoreRefs, sectorName } from '@/components/format';
import { categoryText, flagCountText } from '@/lib/glossary';
import { Tr } from '@/components/Tr';
import { FRAUD, Icon, Info, SignalPill, type FraudLevel, type IconName, type Signal } from '@/components/ui';
import type { CompanyDetail, CompanyRow } from '@/lib/service';
import type { MarketSession } from '@/lib/dse';

const TABS = [['overview', 'Overview'], ['history', 'Price history (52 weeks)'], ['valuation', 'Price vs own history'], ['financials', '5-year financials'], ['dividends', 'Dividends'], ['news', 'News'], ['safety', 'Safety checks'], ['owners', 'Owners'], ['details', 'Company details']] as const;
type Tab = (typeof TABS)[number][0];

const ANSWER_UI: Record<string, [string, string, IconName]> = {
  yes: ['Yes', 't-good', 'research'], partly: ['Partly', 't-warn', 'caution'], no: ['No', 't-bad', 'avoid'], unknown: ['Unknown', 't-neutral', 'neutral'],
};
const NO_DIVIDEND_UI: [string, string, IconName] = ['No', 't-neutral', 'calendar'];
// The fraud answer uses the same Clean / Suspicious / High risk words as every other screen.
const FRAUD_QUESTION = 'Any warning signs?';
const NOT_RATED = 'Not rated — no EPS published';
const NOTE_TONE: Record<Signal, string> = { research: 'good', avoid: 'bad', caution: 'warn', neutral: '' };

export function CompanyView({ code }: { code: string }) {
  const { t, lang } = useLang();
  const { data: d, error } = useApi<CompanyDetail>(code ? '/api/company/' + encodeURIComponent(code) : null);
  // Market reference points for the score, from the cached company list (no new endpoint).
  const { data: list } = useApi<{ rows: CompanyRow[]; session: MarketSession | null }>('/api/companies');
  // Only companies with earnings data (notRated = no EPS), so the median compares like with like.
  const refs = scoreRefs(list?.rows.filter((r) => !r.notRated).map((r) => r.score) ?? []);
  const [tab, setTab] = useState<Tab>('overview');
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const tablist = useRef<HTMLDivElement>(null);
  const ready = !!d;
  // A link such as /c/CODE#safety (from a list pill) opens that tab.
  useEffect(() => {
    const h = window.location.hash.slice(1);
    if (TABS.some(([k]) => k === h)) setTab(h as Tab); // eslint-disable-line react-hooks/set-state-in-effect -- the hash exists only in the browser
  }, [code]);
  // Keep the active tab in view inside the horizontal strip, without scrolling the page.
  useEffect(() => {
    const el = tabRefs.current[tab], bar = tablist.current;
    if (el && bar) bar.scrollTo({ left: el.offsetLeft - (bar.clientWidth - el.offsetWidth) / 2 });
  }, [tab, ready]);
  useEffect(() => scrollFade(tablist.current), [ready]);

  if (error && !d) {
    const missing = /no company/i.test(error);
    return <div className="note bad">{t('Could not load')} {code}: {error.replace(/\.$/, '')}. {t(missing ? 'Check the trade code.' : 'Check the code, or try again in a minute.')}</div>;
  }
  if (!d) {
    return (
      <div aria-busy="true" aria-label={t('Loading company')}><div className="skel" style={{ height: 170 }} />
        <div className="grid g4" style={{ marginTop: 14 }}>{Array.from({ length: 8 }, (_, i) => <div key={i} className="skel" style={{ height: 64 }} />)}</div></div>
    );
  }

  const c = d.company, a = d.analysis, signal = a.signal as Signal;
  const catText = categoryText(c.category, d.dividendRecord[0]), illiquid = !!a.metrics.illiquid;
  const show = (k: Tab, focus = true) => { setTab(k); if (focus) requestAnimationFrame(() => tabRefs.current[k]?.focus()); };
  const onKey = (e: KeyboardEvent) => {
    const i = TABS.findIndex(([k]) => k === tab), n = TABS.length;
    const to = ({ ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 } as Record<string, number>)[e.key];
    if (to != null) { e.preventDefault(); show(TABS[to][0]); }
  };

  return (
    <>
      <div className="panel hero">
        <div className="hero-top">
          <div className="hero-name"><h1 title={c.name}>{c.name}</h1><div className="muted mono small"><CompanyCode code={c.code} category={c.category} board={list?.rows.find((r) => r.code === c.code)?.board} /> · {t(sectorName(c.sector))} · {t('Listed')} {c.listingYear}</div>
            {catText ? <div className={`small ${c.category === 'Z' ? 't-bad' : 'muted'}`}>{t(catText)}</div> : null}
            <CategoryChangeLine code={c.code} />
            <div className="hero-actions"><WatchButton code={c.code} withText /><Link className="btn" href={'/compare?codes=' + encodeURIComponent(c.code)}>{t('Compare with others')}</Link></div></div>
          <div className="hero-price"><div className="mono" style={{ fontSize: 28, fontWeight: 600 }}>৳{fmt(c.price)}</div><div className="mono small">{illiquid ? <span className="muted"><Tr text="No trades in 52 weeks" /></span> : <ChangeText pct={c.changePct} suffix={' ' + t(d.today?.live ? 'today' : 'last session')} />}</div>
            <div className="small muted">{t('DSE data')}: {d.session?.dataTime ? t(d.session.dataTime) : fmtDateLang(d.session?.sessionDate, lang)} · {t('source')} dse.com.bd</div>
            {d.freshSkipped ? <div className="small t-warn" role="status">{t('DSE is busy, so this is the saved copy. Try Refresh in a minute.')}</div> : null}
            <RangeBar52 c={c} compact illiquid={illiquid} /><HeaderStats d={d} /></div>
        </div>
        <div className="verdict">
          {a.notRated ? <Link href="/learn#signals" className="signal-link" aria-label={`${t(NOT_RATED)}: ${t('what the signals mean')}`}>
            <span className="pill s-neutral big-pill"><Icon name="neutral" /> {t(NOT_RATED)}</span></Link>
            : <SignalPill signal={signal} big href="/learn#signals" missed={a.checks.filter((x) => !x.ok).map((x) => x.label).slice(0, 3)} />}{' '}
{a.notRated ? null : (
          <span className="mono small muted">{t('Score')} {lang === 'bn' ? bnDigits(String(a.score)) : a.score}/{lang === 'bn' ? bnDigits('100') : 100} <Info text="Each signal has its own range. High risk 0–30, Caution 31–60, No strong signal 61–75, Passes the checks 76–100." />{refs ? <span className="score-ref">{t('market median {m} · top 25% {p}').replace('{m}', lang === 'bn' ? bnDigits(String(refs.median)) : String(refs.median)).replace('{p}', lang === 'bn' ? bnDigits(String(refs.top25)) : String(refs.top25))}</span> : null}</span>)}
        </div>
        {(() => {
          const openNews = () => { show('news', false); tablist.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
          // "disclosures" (or its Bangla word) is a button that opens the News tab, in both parts of the note.
          const word = t('disclosures');
          const withLink = (text: string) => text.split(word).flatMap((part, i) => (i === 0 ? [part] : [<button key={i} type="button" className="link-btn" onClick={openNews}>{word}</button>, part]));
          return (
            <div className={`note ${NOTE_TONE[signal]}`}><b>{t('What the rules show')}:</b> {withLink(t(a.suggestionParts.buyLine))}{' '}{withLink(t(a.suggestionParts.holder))} <span className="small muted">{t('Automatic rule results, not advice.')}</span></div>
          );
        })()}
      </div>

      <h2 className="sr-title">{t('Four questions before you buy')}</h2>
      <div className="grid g4 questions">
        {d.questions.map((q) => {
          // No dividend soon is not bad news, so it is grey with a calendar, not a red cross.
          const [label, cls, icon] = q.tab === 'dividends' && q.answer === 'no' ? NO_DIVIDEND_UI : ANSWER_UI[q.answer] ?? ANSWER_UI.unknown;
          return (
            <button key={q.q} type="button" className="panel qcard" onClick={() => { show(q.tab as Tab, false); tablist.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
              <div className="small muted">{t(q.q)}</div>
              <div className={`qans ${cls}`}><Icon name={icon} /> {q.q === FRAUD_QUESTION ? <Tr text={flagCountText(a.fraud.flags.length)} n={a.fraud.flags.length > 1 ? a.fraud.flags.length : undefined} /> : t(q.label || label)}</div>
              <div className="small">{t(q.text)}</div><div className="small more">{t('See details →')}</div>
            </button>
          );
        })}
      </div>

      <StockFacts facts={d.facts} />

      <div className="tabs" role="tablist" aria-label={t('Company details')} ref={tablist} onKeyDown={onKey}>
        {TABS.map(([k, label]) => (
          <button key={k} type="button" role="tab" id={'tab-' + k} aria-controls="pane" aria-selected={k === tab} tabIndex={k === tab ? 0 : -1}
            ref={(el) => { tabRefs.current[k] = el; }} onClick={() => show(k)}>{t(label)}</button>
        ))}
      </div>
      {d.dataStale ? <div className="note warn" role="status">{t("Full company details (company facts, P/E trend, daily high and low) arrive after the next data refresh, usually within a day.")}</div> : null}
      <div id="pane" role="tabpanel" tabIndex={0} aria-labelledby={'tab-' + tab}>
        {tab === 'overview' ? <Overview d={d} /> : null}
        {tab === 'history' ? <PriceHistory h={d.priceHistory} series={c.series} /> : null}
        {tab === 'valuation' ? <Valuation p={d.position} peTrend={c.peTrend ?? []} /> : null}
        {tab === 'financials' ? <Financials s={d.summary} years={c.years} dividends={c.dividends} face={c.faceValue || 10} interim={c.interim} lastYearEps={a.metrics.epsNow ?? null} /> : null}
        {tab === 'dividends' ? <Dividends d={d} /> : null}
        {tab === 'news' ? <News news={c.news} code={c.code} /> : null}
        {tab === 'safety' ? <Safety a={a} /> : null}
        {tab === 'owners' ? <Owners c={c} /> : null}
        {tab === 'details' ? <Details details={c.details} /> : null}
      </div>
      <p className="why">{t('Data as of')} {d.session?.dataTime ? t(d.session.dataTime) : fmtDateLang(d.session?.sessionDate, lang)} · {t('Source: DSE public website')}.{' '}<a className="link-btn" href={'https://www.dse.com.bd/company/' + encodeURIComponent(c.code)} target="_blank" rel="noopener noreferrer">{t('Open on DSE ↗')}</a></p>
    </>
  );
}
