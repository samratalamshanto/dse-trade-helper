// Client-side paging of long lists: page sizes, the ?page= value and which page buttons to show.
export const PAGE_SIZES = [25, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = PAGE_SIZES[0];

// Stored value: '25', '50', '100' or 'all' (Infinity); anything else is the default.
export const parsePageSize = (v: string | null): number => (v === 'all' ? Infinity : PAGE_SIZES.find((n) => String(n) === v) ?? DEFAULT_PAGE_SIZE);

export const pageCount = (total: number, size: number): number => Math.max(1, Math.ceil(total / size));

// Junk, 0 or a negative ?page= is page 1; a page past the end is the last page.
export function clampPage(raw: string | null, pages: number): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? Math.min(n, pages) : 1;
}

// First, last, the current page and its neighbours (at least three at either end); a gap of one page shows that page.
export function pageWindow(page: number, pages: number): (number | 'gap')[] {
  const lo = Math.max(1, Math.min(page - 1, pages - 2)), hi = Math.min(pages, Math.max(page + 1, 3));
  const nums = [...new Set([1, ...Array.from({ length: hi - lo + 1 }, (_, i) => lo + i), pages])];
  const out: (number | 'gap')[] = [];
  for (const n of nums) {
    const prev = out.length ? (out[out.length - 1] as number) : n;
    if (n - prev === 2) out.push(n - 1);
    else if (n - prev > 2) out.push('gap');
    out.push(n);
  }
  return out;
}
