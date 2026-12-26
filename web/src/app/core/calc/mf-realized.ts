import type { MfCashFlowInput } from './mf-cash-flows';
import { mfPaid } from './mf-transactions';

export interface MfRealizedExit {
  cost: number;
  profit: number;
}

const purchases = new Set(['PURCHASE', 'PURCHASE_SIP', 'SWITCH_IN', 'DIVIDEND_REINVEST']);
const disposals = new Set(['REDEMPTION', 'SWITCH_OUT']);
const nonUnitTypes = new Set(['DIVIDEND_PAYOUT', 'STT_TAX', 'STAMP_DUTY_TAX', 'TDS_TAX', 'MISC']);

interface Lot {
  /** Units in millionths. */
  units: number;
  costPerUnit: number | null;
  /** Null when the history does not show when these units were bought. */
  acquiredOn: string | null;
}

/** Units still held from one purchase. */
export interface MfOpenLot {
  units: number;
  cost: number | null;
  acquiredOn: string | null;
}

interface Entry {
  row: MfCashFlowInput;
  units: number | null;
  balance: number | null;
  before: number | null;
}

function toEntry(row: MfCashFlowInput): Entry {
  // CAS units and running balances are stored to six decimal places.
  const units = row.units === null ? null : Math.round(row.units * 1_000_000);
  const balance = row.balance === null ? null : Math.round(row.balance * 1_000_000);
  return {
    row,
    units,
    balance,
    before: units === null || balance === null ? null : balance - units,
  };
}

function orderDay(rows: Entry[], lastBalance: number | null): Entry[] | null {
  if (rows.length < 2) return rows;
  if (rows.some(({ before }) => before === null)) return null;
  const closingBalances = new Set(rows.map(({ balance }) => balance));
  const starts = rows.filter(({ before }) => !closingBalances.has(before));
  let before: number | null = null;
  if (lastBalance !== null && rows.some((entry) => entry.before === lastBalance)) {
    before = lastBalance;
  } else if (starts.length === 1) {
    before = starts[0].before;
  }
  const remaining = [...rows];
  const ordered: Entry[] = [];
  while (remaining.length) {
    const candidates = remaining.filter((entry) => entry.before === before);
    if (candidates.length !== 1) return null;
    const next = candidates[0];
    ordered.push(next);
    remaining.splice(remaining.indexOf(next), 1);
    before = next.balance;
  }
  return ordered;
}

function consume(lots: Lot[], units: number): number | null {
  let cost: number | null = 0;
  while (units > 0 && lots.length) {
    const lot = lots[0];
    const used = Math.min(units, lot.units);
    cost = cost === null || lot.costPerUnit === null ? null : cost + used * lot.costPerUnit;
    lot.units -= used;
    units -= used;
    if (lot.units === 0) lots.shift();
  }
  return units === 0 ? cost : null;
}

function unknownLot(units: number | null): Lot[] {
  return units !== null && units > 0 ? [{ units, costPerUnit: null, acquiredOn: null }] : [];
}

/** Replay one fund/folio's full history before grouping any exits by report period. */
export function realizedMfExits(
  rows: readonly MfCashFlowInput[],
): Map<MfCashFlowInput, MfRealizedExit> {
  return replay(rows).exits;
}

/** The units one fund/folio still holds after its full history, oldest first. */
export function openMfLots(rows: readonly MfCashFlowInput[]): MfOpenLot[] {
  return replay(rows).lots.map(({ units, costPerUnit, acquiredOn }) => ({
    units: units / 1_000_000,
    cost: costPerUnit === null ? null : units * costPerUnit,
    acquiredOn,
  }));
}

/** Rows that move units, by date. */
function entriesByDay(rows: readonly MfCashFlowInput[]): Map<string, Entry[]> {
  const days = new Map<string, Entry[]>();
  for (const row of rows) {
    if (row.units === 0 || (row.units === null && nonUnitTypes.has(row.transaction_type))) continue;
    const entries = days.get(row.transaction_date) ?? [];
    entries.push(toEntry(row));
    days.set(row.transaction_date, entries);
  }
  return days;
}

function purchasedLot(row: MfCashFlowInput, units: number): Lot {
  // Mergers, segregation and gifts can keep an earlier purchase date and cost.
  const bought = purchases.has(row.transaction_type);
  const paid = mfPaid(row);
  return {
    units,
    costPerUnit: bought && paid ? paid / units : null,
    acquiredOn: bought ? row.transaction_date : null,
  };
}

/** The lots left after one entry. A sale with a known cost is added to `exits`. */
function moveUnits(
  lots: Lot[],
  { row, units, balance }: Entry,
  exits: Map<MfCashFlowInput, MfRealizedExit>,
): Lot[] {
  if (units !== null && units > 0) return [...lots, purchasedLot(row, units)];
  if (units !== null && units < 0 && disposals.has(row.transaction_type)) {
    const cost = consume(lots, -units);
    if (cost !== null && row.amount !== null) {
      exits.set(row, { cost, profit: Math.abs(row.amount) - cost });
    }
    return lots;
  }
  // A reversal or an unsupported disposal can change which acquisition lots remain.
  return unknownLot(balance);
}

function balanceAfter(
  { units, balance, before }: Entry,
  lastBalance: number | null,
): number | null {
  if (balance !== null) return balance;
  const opening = before ?? lastBalance;
  return units === null || opening === null ? null : opening + units;
}

function replay(rows: readonly MfCashFlowInput[]): {
  exits: Map<MfCashFlowInput, MfRealizedExit>;
  lots: Lot[];
} {
  const days = entriesByDay(rows);
  const exits = new Map<MfCashFlowInput, MfRealizedExit>();
  let lots: Lot[] = [];
  let lastBalance: number | null = null;
  for (const date of [...days.keys()].sort((a, b) => a.localeCompare(b))) {
    const ordered = orderDay(days.get(date)!, lastBalance);
    if (!ordered) {
      lots = [];
      lastBalance = null;
      continue;
    }
    for (const entry of ordered) {
      // Re-anchor the inventory after a statement gap, preserving unknown opening units as lots.
      if (entry.before !== null && entry.before !== lastBalance) lots = unknownLot(entry.before);
      lots = moveUnits(lots, entry, exits);
      lastBalance = balanceAfter(entry, lastBalance);
      if (lastBalance === null || lastBalance <= 0) lots = [];
    }
  }
  return { exits, lots };
}
