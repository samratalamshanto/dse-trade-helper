// The 8 quality checks: a stable key for stored data, and the label people read. Kept apart from analysis.ts so client pages stay small.
export const SPONSOR_MIN_PCT = 30;
export const CHECK_LABELS = {
  catA: 'Category A', profit: 'Profit every year (5 years)', growth: 'Earnings growing', dividend: 'Dividend in 3+ of last 5 years',
  sponsor: `Sponsors hold ${SPONSOR_MIN_PCT}%+`, notStretched: 'Price not stretched', liquid: 'Easy to buy and sell', clean: 'No warning signs',
} as const;
export type CheckKey = keyof typeof CHECK_LABELS;
export const CHECK_KEYS = Object.keys(CHECK_LABELS) as CheckKey[];
