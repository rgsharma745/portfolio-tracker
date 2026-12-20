import type { MfCashFlowInput } from './mf-cash-flows';

export interface MfRealizedExit {
  cost: number;
  profit: number;
}

const purchases = new Set(['PURCHASE', 'PURCHASE_SIP', 'SWITCH_IN', 'DIVIDEND_REINVEST']);
const disposals = new Set(['REDEMPTION', 'SWITCH_OUT']);
const nonUnitTypes = new Set(['DIVIDEND_PAYOUT', 'STT_TAX', 'STAMP_DUTY_TAX', 'TDS_TAX', 'MISC']);

interface Lot {
  units: number;
  costPerUnit: number | null;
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

/** Replay one fund/folio's full history before grouping any exits by report period. */
export function realizedMfExits(
  rows: readonly MfCashFlowInput[],
): Map<MfCashFlowInput, MfRealizedExit> {
  const days = new Map<string, Entry[]>();
  for (const row of rows) {
    if (row.units === 0 || (row.units === null && nonUnitTypes.has(row.transaction_type))) continue;
    const entries = days.get(row.transaction_date) ?? [];
    entries.push(toEntry(row));
    days.set(row.transaction_date, entries);
  }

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
    for (const { row, units, balance, before } of ordered) {
      // Re-anchor the inventory after a statement gap, preserving unknown opening units as lots.
      if (before !== null && before !== lastBalance) {
        lots = before > 0 ? [{ units: before, costPerUnit: null }] : [];
      }
      const { transaction_type: type, amount } = row;
      if (units !== null && units > 0) {
        const costPerUnit =
          purchases.has(type) && amount !== null && amount !== 0 ? Math.abs(amount) / units : null;
        lots.push({ units, costPerUnit });
      } else if (units !== null && units < 0 && disposals.has(type)) {
        const cost = consume(lots, -units);
        if (cost !== null && amount !== null) {
          exits.set(row, { cost, profit: Math.abs(amount) - cost });
        }
      } else {
        // A reversal or an unsupported disposal can change which acquisition lots remain.
        lots = balance !== null && balance > 0 ? [{ units: balance, costPerUnit: null }] : [];
      }

      const opening: number | null = before ?? lastBalance;
      lastBalance = balance ?? (units === null || opening === null ? null : opening + units);
      if (lastBalance === null || lastBalance <= 0) lots = [];
    }
  }
  return exits;
}
