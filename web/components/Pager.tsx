'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, type ReactNode } from 'react';
import { bnDigits, useLang } from '@/components/i18n';
import { useStoredValue } from '@/components/useStored';
import { Icon } from '@/components/ui';
import { scrollFade } from '@/components/scroll-fade';
import { clampPage, DEFAULT_PAGE_SIZE, PAGE_SIZES, pageCount, pageWindow, parsePageSize } from '@/lib/paging';

interface PagedProps<T> {
  rows: T[];
  children: (rows: T[]) => ReactNode;
  className?: string;
  // Pages whose filters live outside the address pass them here; a change goes back to page 1.
  resetKey?: string;
}

// useSearchParams needs a Suspense boundary for the static build; the fallback is the first page without the pager.
export function Paged<T>(p: PagedProps<T>) {
  return <Suspense fallback={<div className={p.className ? 'paged ' + p.className : 'paged'}><div className="table-wrap">{p.children(p.rows.slice(0, DEFAULT_PAGE_SIZE))}</div></div>}><PagedList {...p} /></Suspense>;
}

function PagedList<T>({ rows, children, className, resetKey = '' }: PagedProps<T>) {
  const { t, lang } = useLang();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [stored, setStored] = useStoredValue('rowsPerPage', String(DEFAULT_PAGE_SIZE));
  const size = parsePageSize(stored);
  const pages = pageCount(rows.length, size);
  const page = clampPage(params.get('page'), pages);
  const box = useRef<HTMLDivElement>(null);

  const go = (n: number) => {
    const q = new URLSearchParams(params.toString());
    if (n > 1) q.set('page', String(n)); else q.delete('page');
    router.replace(pathname + (q.toString() ? '?' + q : '') + location.hash, { scroll: false });
  };
  // Reaching an end disables the button that had focus; the effect below hands focus to the current page instead.
  const refocus = useRef(false);
  const turn = (n: number) => {
    refocus.current = (n === 1 || n === pages) && document.activeElement instanceof HTMLButtonElement;
    go(n); box.current?.scrollIntoView({ block: 'start' });
  };
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    const current = box.current?.querySelector<HTMLElement>('.pager .num[aria-current="page"]');
    (current?.offsetParent ? current : nav.current)?.focus({ preventScroll: true });
  }, [page]);
  const nav = useRef<HTMLElement>(null);
  const seen = useRef(resetKey);
  useEffect(() => {
    if (seen.current === resetKey) return;
    seen.current = resetKey;
    if (params.has('page')) go(1);
  });

  const start = page > 1 ? (page - 1) * size : 0;
  const end = Math.min(start + size, rows.length);
  const num = (n: number) => (lang === 'bn' ? bnDigits(String(n)) : String(n));
  return (
    <div ref={box} className={className ? 'paged ' + className : 'paged'}>
      {/* Only the table scrolls sideways; the pager stays in view below it. */}
      <div className="table-wrap" ref={scrollFade}>{children(rows.slice(start, end))}</div>
      {/* Always shown for a non-empty list; arrows only when there is a second page, the size picker only past the smallest size. */}
      {rows.length ? (
        <nav ref={nav} tabIndex={-1} className="pager" aria-label={t('Pages')}>
          <span className="small muted" aria-live="polite">{t(`Showing ${start + 1}–${end} of ${rows.length}`)}</span>
          {pages > 1 ? <div className="pager-pages">
            {/* Disabled, not removed, at the ends, so the layout does not jump. */}
            <button type="button" className="btn" disabled={page === 1} onClick={() => turn(page - 1)}><Icon name="chevronLeft" />{t('Previous')}</button>
            {pageWindow(page, pages).map((n, i) => (n === 'gap' ? <span key={'gap' + i} className="gap" aria-hidden="true">…</span>
              : <button key={n} type="button" className="btn num" aria-label={t(`Page ${n}`)} aria-current={n === page ? 'page' : undefined} onClick={() => n !== page && turn(n)}>{num(n)}</button>))}
            <span className="pager-mobile small">{t(`Page ${page} of ${pages}`)}</span>
            <button type="button" className="btn" disabled={page === pages} onClick={() => turn(page + 1)}>{t('Next')}<Icon name="chevronRight" /></button>
          </div> : null}
          {rows.length > PAGE_SIZES[0] ? <label className="pager-size small muted">{t('Rows per page')}
            <select value={size === Infinity ? 'all' : String(size)} onChange={(e) => { setStored(e.target.value); if (params.has('page')) go(1); }}>
              {PAGE_SIZES.map((n) => <option key={n} value={n}>{num(n)}</option>)}
              <option value="all">{t('All')}</option>
            </select>
          </label> : null}
        </nav>
      ) : null}
    </div>
  );
}
