import type {
  EquityEvent,
  EquityGrant,
  EquityLot,
  EquitySaleDetail,
  EquitySchedule,
  EsppLot,
} from '../data/equity.service';
import { esppShareValues } from './espp';

export function equityValue(
  lots: readonly Pick<
    EquityLot,
    'portfolio_id' | 'grant_id' | 'held_units' | 'value_inr' | 'held_basis_inr'
  >[],
  portfolioIds: readonly string[],
) {
  const ids = new Set(portfolioIds);
  const held = lots.filter((lot) => ids.has(lot.portfolio_id) && (lot.held_units ?? 0) > 0);
  const priced = held.filter((lot) => lot.value_inr !== null);
  return {
    count: new Set(held.map((lot) => lot.grant_id)).size,
    unpriced: held.length - priced.length,
    priced: priced.length,
    value: priced.reduce((sum, lot) => sum + (lot.value_inr ?? 0), 0),
    basis: priced.reduce((sum, lot) => sum + (lot.held_basis_inr ?? 0), 0),
  };
}

export function brokerTaxInr(sale: EquitySaleDetail): number {
  return sale.tax_deduction * (sale.effective_fx ?? sale.fx ?? 0);
}

/**
 * What an RSU vest's payroll figures imply. Null where an input is missing. Postgres derives the
 * stored rate the same way (`equity_payroll_values`). Tax and units are only for reference: the
 * owner enters the actual figures.
 */
export function vestPayroll(vest: {
  quantity: number | null;
  fmv: number | null;
  perquisite: number | null;
  taxRate: number | null;
  taxUnits: number | null;
  currency: string;
}) {
  const { quantity, fmv, perquisite, taxRate, taxUnits } = vest;
  const gross = (quantity ?? 0) * (fmv ?? 0);
  const fx =
    vest.currency === 'USD' && perquisite && gross > 0 ? round(perquisite / gross, 8) : null;
  const rate = vest.currency === 'INR' ? 1 : fx;
  return {
    fx,
    tax: perquisite && taxUnits && fmv && rate ? round(taxUnits * fmv * rate, 2) : null,
    units: quantity && taxRate !== null ? round((quantity * taxRate) / 100, 6) : null,
  };
}

function round(value: number, digits: number): number | null {
  return Number.isFinite(value) ? Number(value.toFixed(digits)) : null;
}

export function equityTotals(
  grants: readonly EquityGrant[],
  events: readonly EquityEvent[],
  lots: readonly EquityLot[],
  details: readonly EquitySaleDetail[],
  esppLots: readonly EsppLot[] = [],
) {
  const espp = esppShareValues(esppLots);
  const granted = grants.reduce((sum, g) => sum + g.quantity, 0);
  const vested = events.reduce((sum, e) => sum + (e.kind === 'vest' ? e.quantity : 0), 0);
  const priced = lots.filter((lot) => (lot.held_units ?? 0) > 0 && lot.value_inr !== null);
  const reportedTax = events.reduce((sum, event) => sum + (event.tax_paid_inr ?? 0), 0);
  const reportedEvents = new Set(
    events.filter((event) => event.tax_paid_inr !== null).map((event) => event.id),
  );
  const brokerTaxed = new Set(
    details.filter((sale) => sale.tax_deduction > 0).map((sale) => sale.event_id),
  );
  const untaxed = events.filter((event) => event.tax_units > 0 && !brokerTaxed.has(event.id));
  const brokerTax = details.reduce(
    (sum, sale) =>
      sale.event_id && reportedEvents.has(sale.event_id) ? sum : sum + brokerTaxInr(sale),
    0,
  );
  return {
    granted,
    vested,
    pending: granted - vested,
    taxUnits: events.reduce((sum, event) => sum + event.tax_units, 0),
    exercised: events.reduce((sum, e) => sum + (e.kind === 'exercise' ? e.quantity : 0), 0),
    pendingAllotment: events.reduce(
      (sum, event) => sum + (event.kind === 'exercise' && !event.allotted_on ? event.quantity : 0),
      0,
    ),
    sold: details.reduce((sum, sale) => sum + sale.quantity, 0),
    held: lots.reduce((sum, lot) => sum + (lot.held_units ?? 0), espp.held),
    purchase: lots.reduce((sum, lot) => sum + (lot.purchase_cost_inr ?? 0), espp.purchase),
    taxes: reportedTax + brokerTax,
    /** Entries that gave up shares for tax with no tax amount, or with one entered as zero. */
    missingTax: untaxed.filter((event) => event.tax_paid_inr === null).length,
    zeroTax: untaxed.filter((event) => event.tax_paid_inr === 0).length,
    value: priced.reduce((sum, lot) => sum + (lot.value_inr ?? 0), espp.value),
    esppHeldBasis: espp.basis,
    unrealized: priced.reduce(
      (sum, lot) => sum + (lot.unrealized_inr ?? 0),
      espp.comparableValue - espp.basis,
    ),
    realized: details.reduce((sum, sale) => sum + (sale.realized_inr ?? 0), 0),
    received: details.reduce((sum, sale) => sum + (sale.bank_inr ?? 0), 0),
    priced: priced.length + espp.priced,
    unpriced:
      lots.filter((lot) => (lot.held_units ?? 0) > 0 && lot.value_inr === null).length +
      espp.unpriced,
    missingBasis: espp.missingBasis,
  };
}

export function trancheRemaining(tranche: EquitySchedule, events: readonly EquityEvent[]): number {
  return Math.max(
    0,
    tranche.quantity -
      events
        .filter((event) => event.schedule_id === tranche.id)
        .reduce((sum, event) => sum + event.quantity, 0),
  );
}

/** Unvested units of live grants that no vesting tranche covers. */
export function unscheduledUnits(
  grants: readonly EquityGrant[],
  schedule: readonly EquitySchedule[],
  events: readonly EquityEvent[],
  today: string,
): number {
  return grants
    .filter((grant) => !grant.expires_on || grant.expires_on >= today)
    .reduce((sum, grant) => {
      const vested = events
        .filter((event) => event.grant_id === grant.id && event.kind === 'vest')
        .reduce((total, event) => total + event.quantity, 0);
      const scheduled = schedule
        .filter((tranche) => tranche.grant_id === grant.id)
        .reduce((total, tranche) => total + trancheRemaining(tranche, events), 0);
      return sum + Math.max(0, grant.quantity - vested - scheduled);
    }, 0);
}

export function grantStatus(
  grant: EquityGrant,
  quantities: {
    pending: number;
    vested: number;
    held: number;
    exercised: number;
    pendingAllotment: number;
  },
  today: string,
): string {
  if (quantities.pendingAllotment > 0) return 'Awaiting allotment';
  if (quantities.pending <= 0 && quantities.held <= 0) {
    if (grant.kind === 'RSU' || quantities.exercised >= quantities.vested) return 'Closed';
  }
  if (grant.expires_on && grant.expires_on < today) return 'Expired';
  if (quantities.pending <= 0) return 'Fully vested';
  return quantities.vested > 0 ? 'Partially vested' : 'Unvested';
}
