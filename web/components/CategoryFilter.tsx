'use client';

import { useId } from 'react';
import { useLang } from '@/components/i18n';
import { scrollFade } from '@/components/scroll-fade';

export const CATEGORIES = ['A', 'B', 'N', 'Z'] as const;

// One chip row, "" = all categories; shared by the company list, the 52-week range and dividends.
export function CategoryFilter({ value, onChange }: { value: string; onChange: (cat: string) => void }) {
  const { t } = useLang();
  const labelId = useId();
  const chip = (cat: string, label: string) => (
    <button key={cat || 'all'} type="button" className={`btn chip ${cat === 'Z' ? 'chip-down' : 'chip-accent'}${value === cat ? ' active' : ''}`}
      aria-pressed={value === cat} onClick={() => onChange(cat)}>{label}</button>
  );
  return (
    <div role="group" aria-labelledby={labelId} className="presets chip-row" ref={scrollFade}>
      <span id={labelId} className="small muted">{t('Category')}:</span>
      {chip('', t('All'))}
      {CATEGORIES.map((c) => chip(c, c))}
    </div>
  );
}
