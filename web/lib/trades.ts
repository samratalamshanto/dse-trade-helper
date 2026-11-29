import { CODE_RE, dhakaToday } from './dhaka.ts';

export const TRADE_COLUMNS = ['id', 'date', 'code', 'side', 'quantity', 'price', 'commission', 'note', 'source', 'created_at', 'account'] as const;
export const MAX_QUANTITY = 10_000_000;
export const MAX_PRICE = 1_000_000;
export const NOTE_MAX = 200;
export const MAX_COMMISSION_PCT = 5;

// Broker commission in taka at pct % of the trade value; '' until quantity and price are positive numbers.
export function commissionFor(quantity: string, price: string, pct: string): string {
  // Same reading as the save (commas, ৳, Bangla digits), so the fee is never missing for a number the save accepts.
  const q = parseAmount(quantity) ?? NaN, p = parseAmount(price) ?? NaN, r = pct.trim() ? Number(pct) : NaN;
  if (!(q > 0) || !(p > 0) || !(r >= 0) || r > MAX_COMMISSION_PCT) return '';
  return (Math.round(q * p * r) / 100).toFixed(2);
}
// Browser mode keeps everything in localStorage and sends it in one request; this keeps both small.
export const MAX_BROWSER_TRADES = 5000;

// A plain-message input error (400). Here, not in the service, so browser code can share the pure checks.
export class TradeInputError extends Error {}
export const TRADE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type Side = 'BUY' | 'SELL';
// 'paper' is the practice account; an empty sheet cell (rows from before the column existed) is 'real'.
export type Account = 'real' | 'paper';

export interface TradeInput {
  date: string;
  code: string;
  side: Side;
  quantity: number;
  price: number;
  commission: number | null;
  note: string;
  account?: Account;
}

export interface Trade extends TradeInput {
  id: string;
  source: string;
  createdAt: string;
}

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const NUMBER_RE = /^\d+(\.\d+)?$/;

export function parseAmount(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw >= 0 ? raw : null;
  if (typeof raw !== 'string') return null;
  // Bangla digits (from a Bangla phone keyboard) read as the same numbers.
  const s = raw.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6)).replace(/[,৳\s]/g, '');
  return NUMBER_RE.test(s) ? Number(s) : null;
}

const isRealDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

// Notes are stored as plain text; a leading = + - @ would become a formula when the sheet is exported to Excel.
const cleanNote = (raw: unknown) => (typeof raw === 'string' ? raw : '').replace(/[\r\n\t]+/g, ' ').trim().replace(/^[=+\-@]+/, '').slice(0, NOTE_MAX);

export function validateTrade(input: unknown, today = dhakaToday()): Result<TradeInput> {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Send a trade with date, code, side, quantity and price.' };
  const t = input as Record<string, unknown>;
  const date = typeof t.date === 'string' ? t.date.trim() : '';
  if (!isRealDate(date)) return { ok: false, error: 'Date must be a real date like 2026-11-19.' };
  if (date > today) return { ok: false, error: 'The trade date cannot be in the future.' };
  const code = typeof t.code === 'string' ? t.code.trim().toUpperCase() : '';
  if (!CODE_RE.test(code)) return { ok: false, error: 'Trade code is not valid.' };
  const side = typeof t.side === 'string' ? t.side.trim().toUpperCase() : '';
  if (side !== 'BUY' && side !== 'SELL') return { ok: false, error: 'Side must be BUY or SELL.' };
  const quantity = parseAmount(t.quantity);
  if (quantity == null || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) return { ok: false, error: 'Quantity must be a whole number of shares, from 1 to 10,000,000.' };
  const price = parseAmount(t.price);
  if (price == null || price <= 0 || price > MAX_PRICE) return { ok: false, error: 'Price must be a positive amount in taka.' };
  const commissionRaw = t.commission;
  const commission = commissionRaw == null || commissionRaw === '' ? null : parseAmount(commissionRaw);
  if (commissionRaw != null && commissionRaw !== '' && commission == null) return { ok: false, error: 'Commission must be an amount in taka, or empty.' };
  const account = t.account == null || t.account === '' ? 'real' : t.account;
  if (account !== 'real' && account !== 'paper') return { ok: false, error: 'Account must be real or paper.' };
  return { ok: true, value: { date, code, side, quantity, price, commission, note: cleanNote(t.note), account } };
}

export const dedupeKey = (t: Pick<TradeInput, 'date' | 'code' | 'side' | 'quantity' | 'price'>) => `${t.date}|${t.code}|${t.side}|${t.quantity}|${t.price.toFixed(4)}`;

// Each trade already in the sheet cancels one identical incoming row, so two real identical trades in one file both count.
export function splitNew(incoming: readonly TradeInput[], existing: readonly TradeInput[]): { added: TradeInput[]; skipped: TradeInput[] } {
  const left = new Map<string, number>();
  for (const t of existing) left.set(dedupeKey(t), (left.get(dedupeKey(t)) ?? 0) + 1);
  const added: TradeInput[] = [];
  const skipped: TradeInput[] = [];
  for (const t of incoming) {
    const n = left.get(dedupeKey(t)) ?? 0;
    if (n > 0) { skipped.push(t); left.set(dedupeKey(t), n - 1); } else added.push(t);
  }
  return { added, skipped };
}

export function toRow(t: Trade): string[] {
  return [t.id, t.date, t.code, t.side, String(t.quantity), String(t.price), t.commission == null ? '' : String(t.commission), t.note, t.source, t.createdAt, t.account ?? 'real'];
}

// A leading = + - @ tab or CR would run as a formula in Excel, so it gets a ' first.
const csvCell = (raw: string) => {
  const s = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function tradesCsv(trades: readonly Trade[]): string {
  return [TRADE_COLUMNS.join(','), ...trades.map((t) => toRow(t).map(csvCell).join(','))].join('\n');
}

// Only one account's trades are returned (real by default); bad rows are reported whatever their account.
export function fromRows(rows: string[][], account: Account | 'all' = 'real'): { trades: (Trade & { row: number })[]; badRows: number[] } {
  const trades: (Trade & { row: number })[] = [];
  const badRows: number[] = [];
  rows.forEach((r, i) => {
    const row = i + 2;
    if (!r.some((c) => c?.trim())) return;
    const [id, date, code, side, quantity, price, commission, note, source, createdAt, acc] = r.map((c) => c ?? '');
    const v = validateTrade({ date, code, side, quantity, price, commission, note, account: acc?.trim().toLowerCase() }, '9999-12-31');
    if (!id || !v.ok) badRows.push(row);
    else if (account === 'all' || v.value.account === account) trades.push({ ...v.value, id, source, createdAt, row });
  });
  return { trades, badRows };
}

export interface Holding {
  code: string;
  shares: number;
  avgCost: number;
  invested: number;
  realised: number;
  trades: number;
}

// Average-cost method: commission is added to the cost of buys and taken from the proceeds of sells.
// shorts: sell id → shares sold beyond what was held. realisedBy: sell id → profit or loss of that sell.
export function holdingsFrom(trades: readonly Trade[]): { holdings: Holding[]; warnings: string[]; shorts: Map<string, number>; realisedBy: Map<string, number> } {
  const sideOrder = (t: Trade) => (t.side === 'BUY' ? 0 : 1);
  // On the same day a buy is counted before a sell, whatever order they were typed in.
  const ordered = [...trades].sort((a, b) => a.date.localeCompare(b.date) || sideOrder(a) - sideOrder(b) || a.createdAt.localeCompare(b.createdAt));
  const by = new Map<string, Holding>();
  const warnings: string[] = [];
  const shorts = new Map<string, number>();
  const realisedBy = new Map<string, number>();
  for (const t of ordered) {
    const h = by.get(t.code) ?? { code: t.code, shares: 0, avgCost: 0, invested: 0, realised: 0, trades: 0 };
    const fee = t.commission ?? 0;
    h.trades += 1;
    if (t.side === 'BUY') {
      h.invested += t.quantity * t.price + fee;
      h.shares += t.quantity;
    } else {
      const sold = Math.min(t.quantity, h.shares);
      if (sold < t.quantity) {
        warnings.push(`${t.date} ${t.code}: sold ${t.quantity} but only ${h.shares} were bought before. Add the missing buy.`);
        shorts.set(t.id, t.quantity - sold);
      }
      const avg = h.shares ? h.invested / h.shares : 0;
      const gain = sold * t.price - fee - sold * avg;
      realisedBy.set(t.id, gain);
      h.realised += gain;
      h.invested -= sold * avg;
      h.shares -= sold;
    }
    h.avgCost = h.shares ? h.invested / h.shares : 0;
    by.set(t.code, h);
  }
  return { holdings: [...by.values()].sort((a, b) => a.code.localeCompare(b.code)), warnings, shorts, realisedBy };
}

const accountOf = (t: Pick<Trade, 'account'>): Account => t.account ?? 'real';

function shortfalls(trades: readonly Trade[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const acc of ['real', 'paper'] as const) for (const [id, n] of holdingsFrom(trades.filter((t) => accountOf(t) === acc)).shorts) out.set(id, n);
  return out;
}

// The first sell whose shortfall grew; an old short sell that keeps its code and account keeps its old shortfall.
// prefer: the trade just changed; when it is one of the new short sells, the message names it and not a later one.
function newShort(before: readonly Trade[], after: readonly Trade[], prefer?: string): { sell: Trade; held: number } | null {
  const was = shortfalls(before);
  const old = new Map(before.map((t) => [t.id, t]));
  const found: { sell: Trade; held: number }[] = [];
  for (const [id, n] of shortfalls(after)) {
    const sell = after.find((x) => x.id === id);
    if (!sell) continue;
    const prev = old.get(id);
    const allowed = prev && prev.code === sell.code && accountOf(prev) === accountOf(sell) ? was.get(id) ?? 0 : 0;
    if (n > allowed) found.push({ sell, held: sell.quantity - n });
  }
  return found.find((f) => f.sell.id === prefer) ?? found[0] ?? null;
}

// Same "4 Jan 2026" form as fmtDate in components/format.ts; lib code (server and tests) does not import from components.
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayText = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTH_NAMES[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const shortText = ({ sell, held }: { sell: Trade; held: number }) => `you held only ${held} ${sell.code} on ${dayText(sell.date)}, so you cannot sell ${sell.quantity}.`;

// A change (add, edit, delete) is refused when it makes any sell sell more shares than were held.
// changed: the trade added, edited or deleted, so the message can say which trade is the problem.
export function oversellError(before: readonly Trade[], after: readonly Trade[], changed?: { id: string; deleted?: boolean }): string | null {
  const short = newShort(before, after, changed && !changed.deleted ? changed.id : undefined);
  if (!short) return null;
  if (!changed || (!changed.deleted && short.sell.id === changed.id)) return `Not saved: ${shortText(short)} Check the quantity and date, or add the missing buy first.`;
  const { sell, held } = short;
  return `${changed.deleted ? 'Not deleted' : 'Not saved'}: your sell of ${sell.quantity} ${sell.code} on ${dayText(sell.date)} needs these shares; only ${held} would be held then. Change or delete that sell first.`;
}

// Import: each sell is checked against the trades before it; a sell with too few shares is left out and named in errors.
export function dropOversold<T extends TradeInput>(existing: readonly Trade[], incoming: readonly T[]): { kept: T[]; errors: string[] } {
  const list: Trade[] = [...existing];
  const kept: T[] = [];
  const errors: string[] = [];
  // Buys go in first, so a sell is never refused for a buy that comes later in the same file.
  const ordered = [...incoming].sort((a, b) => a.date.localeCompare(b.date) || (a.side === 'BUY' ? 0 : 1) - (b.side === 'BUY' ? 0 : 1));
  ordered.forEach((t, i) => {
    const trial: Trade = { ...t, id: `import-${i}`, source: 'import', createdAt: '9999' };
    const short = newShort(list, [...list, trial]);
    if (short) { errors.push(`Skipped ${t.side} ${t.quantity} ${t.code} on ${dayText(t.date)}: ${shortText(short)}`); return; }
    list.push(trial);
    kept.push(t);
  });
  return { kept, errors };
}

// Money paid for all buys and received from all sells, commission included (Portfolio summary and My trades).
export function boughtAndSold(trades: readonly Trade[]): { bought: number; sold: number } {
  return trades.reduce((a, t) => (t.side === 'BUY' ? { ...a, bought: a.bought + tradeAmount(t) } : { ...a, sold: a.sold + tradeAmount(t) }), { bought: 0, sold: 0 });
}

// What a buy cost, or what a sell brought in, after commission.
export const tradeAmount = (t: Pick<Trade, 'side' | 'quantity' | 'price' | 'commission'>): number =>
  t.side === 'BUY' ? t.quantity * t.price + (t.commission ?? 0) : t.quantity * t.price - (t.commission ?? 0);

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function dateFromFileName(name: string): string | null {
  const m = /(\d{1,2})[-_ ]([A-Za-z]{3})[A-Za-z]*[-_ ](\d{4})/.exec(name);
  const month = m ? MONTHS.indexOf(m[2].toLowerCase()) : -1;
  if (!m || month < 0) return null;
  const iso = `${m[3]}-${String(month + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return isRealDate(iso) ? iso : null;
}

const MAX_IMPORT_ERRORS = 200;
const BROKER_COLUMNS = { code: 'trade code', buyQty: 'bexecqty', buyPrice: 'bavgprice', sellQty: 'sexecqty', sellPrice: 'savgprice' } as const;

// Reads a broker "order summary" sheet: one row per company with executed buy/sell quantity and average price. The BO code column is never read.
// The file has no commission column; commissionPct ('' for none) adds the broker rate to every trade.
export function parseOrderSummary(rows: string[][], date: string, today = dhakaToday(), commissionPct = ''): { trades: TradeInput[]; errors: string[] } {
  const headerAt = rows.findIndex((r) => r.some((c) => c.toLowerCase() === BROKER_COLUMNS.code) && r.some((c) => c.toLowerCase() === BROKER_COLUMNS.buyQty));
  if (headerAt < 0) return { trades: [], errors: ['This is not a broker order summary: the "Trade Code" and "BExecQty" columns were not found.'] };
  const header = rows[headerAt].map((c) => c.toLowerCase());
  const col = Object.fromEntries(Object.entries(BROKER_COLUMNS).map(([k, name]) => [k, header.indexOf(name)])) as Record<keyof typeof BROKER_COLUMNS, number>;
  const trades: TradeInput[] = [];
  const errors: string[] = [];
  const note = `from order summary ${date}`;
  rows.slice(headerAt + 1).forEach((r, i) => {
    const code = (r[col.code] ?? '').trim().toUpperCase();
    if (!code || code === 'TOTAL') return;
    for (const [side, q, p] of [['BUY', col.buyQty, col.buyPrice], ['SELL', col.sellQty, col.sellPrice]] as const) {
      if (q < 0) continue;
      const quantity = parseAmount(r[q] ?? '');
      if (!quantity) continue;
      const v = validateTrade({ date, code, side, quantity, price: p < 0 ? null : r[p], commission: null, note }, today);
      if (v.ok) {
        const fee = commissionFor(String(v.value.quantity), String(v.value.price), commissionPct);
        trades.push(fee ? { ...v.value, commission: Number(fee) } : v.value);
      }
      else if (errors.length < MAX_IMPORT_ERRORS) errors.push(`Row ${headerAt + i + 2} (${code} ${side}): ${v.error}`);
    }
  });
  return { trades, errors };
}
