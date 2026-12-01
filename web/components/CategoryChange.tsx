'use client';

import { useApi } from '@/components/AppProvider';
import { useLang } from '@/components/i18n';
import { fmtDate } from '@/components/format';
import type { CategoryChange } from '@/lib/scorecard';

// One shared source for the per-stock category line: moves in the last 30 days, newest first.
function useCategoryChange(code: string): CategoryChange | null {
  const { data } = useApi<{ changes: CategoryChange[]; session?: null }>('/api/category-changes');
  return data?.changes.find((c) => c.code === code) ?? null;
}

const sentence = (c: CategoryChange) => `Category changed ${c.from} → ${c.to} on ${fmtDate(c.date)}.`;

export function CategoryChangeLine({ code }: { code: string }) {
  const { t } = useLang();
  const c = useCategoryChange(code);
  return c ? <div className={`small ${c.to === 'Z' ? 't-bad' : ''}`}>{t(sentence(c))}</div> : null;
}

export function CategoryChangePill({ code }: { code: string }) {
  const { t, lang } = useLang();
  const c = useCategoryChange(code);
  if (!c) return null;
  const day = new Date(c.date + 'T00:00:00Z').toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return <span className={`pill ${c.to === 'Z' ? 's-avoid' : 's-neutral'} mono`} title={t(sentence(c))}>{c.from} → {c.to} · {day}</span>;
}
