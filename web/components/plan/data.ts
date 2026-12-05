// The user's own investment plan (written by them); kept as data so the page logic stays generic.
export interface PlanCompany {
  code: string; name: string; sector: string; verdict: string; good: boolean; why: string;
  periods: string[]; series: Record<string, number[]>; positive: string; warning: string; final: string; trend: string; link: string;
}

export const PLAN_COMPANIES: PlanCompany[] = [
  {
    code: 'COMPANY-A', name: 'Company A (example)', sector: 'Pharmaceuticals', verdict: 'Included in this example', good: true,
    why: 'Large pharmaceutical company with consistent domestic operations and a long dividend history.',
    periods: ['2020–21', '2021–22', '2022–23', '2023–24', '2024–25'],
    series: { 'EPS (৳)': [17.99, 20.51, 21.41, 23.61, 27.04], 'NAV/share (৳)': [102.54, 116.70, 129.95, 142.05, 157.88] },
    positive: 'EPS rose about 50% in four years. NAV also grew steadily.',
    warning: 'Monitor margins and cost growth alongside EPS.',
    final: 'In this worked example, the figures showed consistent profit growth.',
    trend: 'Growing', link: 'https://www.dse.com.bd/company/list',
  },
  {
    code: 'COMPANY-B', name: 'Company B (example)', sector: 'Banking', verdict: 'Included in this example', good: true,
    why: 'Consumer and commercial banking with steady profit growth.',
    periods: ['2021', '2022', '2023', '2024', '2025'],
    series: { 'EPS (৳)': [3.93, 4.02, 4.73, 6.95, 9.12], 'NAV/share (৳)': [41.08, 40.86, 41.36, 44.11, 51.56] },
    positive: 'EPS roughly doubled over five years.',
    warning: 'Check non-performing loans, provisions, capital adequacy and deposit costs.',
    final: 'In this worked example, profit roughly doubled over five years.',
    trend: 'Growing', link: 'https://www.dse.com.bd/company/list',
  },
  {
    code: 'COMPANY-C', name: 'Company C (example)', sector: 'Telecommunications', verdict: 'Not included in this example', good: false,
    why: 'Large telecom operation with positive operating cash flow.',
    periods: ['2021', '2022', '2023', '2024', '2025'],
    series: { 'EPS (৳)': [25.28, 22.29, 24.49, 26.89, 21.90], 'Dividend/share (৳)': [25.00, 22.00, 12.50, 33.00, 21.50] },
    positive: 'Useful as a dividend company.',
    warning: 'Net profit fell in one year of the period shown.',
    final: 'In this worked example, earnings fell in one year of the period.',
    trend: 'Falling', link: 'https://www.dse.com.bd/company/list',
  },
  {
    code: 'COMPANY-D', name: 'Company D (example)', sector: 'Consumer goods', verdict: 'Not included in this example', good: false,
    why: 'Consumer goods company with strong revenue growth.',
    periods: ['2021–22', '2022–23', '2023–24', '2024–25', '2025–26'],
    series: { 'Revenue (৳ crore)': [1303, 1414, 1452, 1631, 2071] },
    positive: 'Strong revenue growth.',
    warning: 'The share price is high. One share takes a large part of a small monthly budget.',
    final: 'In this worked example, one share was priced above a small monthly budget.',
    trend: 'Rising', link: 'https://www.dse.com.bd/company/list',
  },
];

export const ALLOCATION = [
  { code: 'COMPANY-A', label: 'Company A (example)', note: 'Core long-term holding', pct: 45, color: '--accent' },
  { code: 'COMPANY-B', label: 'Company B (example)', note: 'Sector diversification', pct: 35, color: '--up' },
  { code: null, label: 'Cash', note: 'Future chances and risk buffer', pct: 20, color: '--muted' },
] as const;

export const MONTHLY_SPLIT: [string, number][] = [['Company A (example)', 0.4], ['Company B (example)', 0.3], ['Cash', 0.2], ['Extra opportunity', 0.1]];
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
