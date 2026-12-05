// Worked examples with made-up round figures: they teach how to read a trend and name no real company.
export interface PlanCompany {
  code: string; name: string; sector: string; why: string;
  periods: string[]; series: Record<string, number[]>; positive: string; warning: string; final: string; trend: string;
}

const YEARS = ['Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5'];

export const PLAN_COMPANIES: PlanCompany[] = [
  {
    code: 'A', name: 'Company A (example)', sector: 'Pharmaceuticals',
    why: 'Large pharmaceutical company with consistent domestic operations and a long dividend history.',
    periods: YEARS,
    series: { 'EPS (৳)': [10, 11.5, 12, 13.5, 15], 'NAV/share (৳)': [60, 66, 72, 79, 86] },
    positive: 'EPS rose 50% in four years. NAV also grew every year.',
    warning: 'Monitor margins and cost growth alongside EPS.',
    final: 'In this worked example, the figures showed consistent profit growth.',
    trend: 'Growing',
  },
  {
    code: 'B', name: 'Company B (example)', sector: 'Banking',
    why: 'Consumer and commercial banking with steady profit growth.',
    periods: YEARS,
    series: { 'EPS (৳)': [2, 2.1, 2.5, 3.4, 4.1], 'NAV/share (৳)': [25, 25, 26, 28, 31] },
    positive: 'EPS roughly doubled over five years.',
    warning: 'Check non-performing loans, provisions, capital adequacy and deposit costs.',
    final: 'In this worked example, profit roughly doubled over five years.',
    trend: 'Growing',
  },
  {
    code: 'C', name: 'Company C (example)', sector: 'Telecommunications',
    why: 'Large telecom operation with positive operating cash flow.',
    periods: YEARS,
    series: { 'EPS (৳)': [12, 10.5, 11.5, 12.5, 10], 'Dividend/share (৳)': [11, 10, 6, 14, 9] },
    positive: 'Pays a dividend every year.',
    warning: 'Net profit fell in two years of the period shown.',
    final: 'In this worked example, earnings fell in two years of the period.',
    trend: 'Falling',
  },
  {
    code: 'D', name: 'Company D (example)', sector: 'Consumer goods',
    why: 'Consumer goods company with strong revenue growth.',
    periods: YEARS,
    series: { 'Revenue (৳ crore)': [500, 540, 560, 620, 780] },
    positive: 'Strong revenue growth.',
    warning: 'The share price is high. One share takes a large part of a small monthly budget.',
    final: 'In this worked example, one share was priced above a small monthly budget.',
    trend: 'Rising',
  },
];

export const ALLOCATION = [
  { label: 'Company A (example)', note: 'Long-term part', pct: 45, color: '--accent' },
  { label: 'Company B (example)', note: 'Sector diversification', pct: 35, color: '--up' },
  { label: 'Cash', note: 'Future chances and risk buffer', pct: 20, color: '--muted' },
] as const;

export const MONTHLY_SPLIT: [string, number][] = [['Company A (example)', 0.4], ['Company B (example)', 0.3], ['Cash', 0.2], ['Kept for later', 0.1]];
export const RESEARCH = ['SQURPHARMA', 'BRACBANK', 'EBL', 'CITYBANK', 'GP', 'MARICO', 'BERGERPBL', 'WALTONHIL', 'LHB', 'UPGDCL'];
export const INITIAL_CHOICES = [10000, 20000, 30000, 40000, 50000];
export const GROWTH_YEARS = 5;
export const GROWTH_RATES = [0, 4, 8, 12];

// Future value: initial lump sum plus a payment at the end of each month, compounded monthly.
export function futureValue(initial: number, monthly: number, annualPct: number, months: number): number {
  const r = annualPct / 100 / 12;
  if (r === 0) return initial + monthly * months;
  const g = Math.pow(1 + r, months);
  return initial * g + (monthly * (g - 1)) / r;
}
