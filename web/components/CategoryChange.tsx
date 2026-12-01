'use client';

import { useApi } from '@/components/AppProvider';
import { useLang } from '@/components/i18n';
import { fmtDate } from '@/components/format';
import { categoryDown, type CategoryChange } from '@/lib/scorecard';

// One shared source for the per-stock category line: moves in the last 30 days, newest first.
function useCategoryChange(code: string): CategoryChange | null {
  const { data } = useApi<{ changes: CategoryChange[]; session?: null }>('/api/category-changes');
  return data?.changes.find((c) => c.code === code) ?? null;
}

const sentence = (c: CategoryChange) => `Category ${c.from} → ${c.to} on ${fmtDate(c.date)}`;
const pillClass = (c: CategoryChange) => `pill ${categoryDown(c) ? 's-caution' : 's-neutral'}`;

export function CategoryChangeLine({ code }: { code: string }) {
  const { t } = useLang();
  const c = useCategoryChange(code);
  return c ? <div className="cat-change"><span className={pillClass(c)}>{t(sentence(c))}</span></div> : null;
}

export function CategoryChangePill({ code }: { code: string }) {
  const { t, lang } = useLang();
  const c = useCategoryChange(code);
  if (!c) return null;
  const day = new Date(c.date + 'T00:00:00Z').toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return <span className={pillClass(c)} title={t(sentence(c))}><span className="sr-only">{t('Category')} </span>{c.from} → {c.to} · {day}</span>;
}
