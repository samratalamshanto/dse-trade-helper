'use client';

import { useApi } from '@/components/AppProvider';
import { useLang } from '@/components/i18n';
import { boardLabel, codeWithCategory } from '@/components/format';
import type { CompanyRow } from '@/lib/service';

type CodeInfo = { category?: string | null; board?: string | null };

// One lookup per page from the cached company list, for lists that carry only codes.
export function useCodeInfo(): (code: string) => CodeInfo {
  const { data } = useApi<{ rows: CompanyRow[]; session?: null }>('/api/companies');
  return lookupFor(data?.rows ?? NO_ROWS);
}

// One lookup per loaded list, shared by every row that calls the hook, so a long list does not build a map per row.
const NO_ROWS: CompanyRow[] = [];
const lookups = new WeakMap<CompanyRow[], (code: string) => CodeInfo>();
function lookupFor(rows: CompanyRow[]): (code: string) => CodeInfo {
  let fn = lookups.get(rows);
  if (!fn) {
    const byCode = new Map(rows.map((r) => [r.code, r]));
    fn = (code: string) => byCode.get(code) ?? {};
    lookups.set(rows, fn);
  }
  return fn;
}

// "GP[A]", then the board (PUBLIC, SME, ...) in grey.
export function CompanyCode({ code, category, board }: { code: string } & CodeInfo) {
  const { t } = useLang();
  const other = t(boardLabel(board));
  // The space sits inside the inline-block tag, so a link's underline stops at the code instead of running under the gap.
  return <>{codeWithCategory(code, category)}{other ? <span className="board-tag">{'\u00a0' + other}</span> : null}</>;
}
