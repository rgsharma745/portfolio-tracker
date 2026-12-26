import { isStale } from '../../core/calc/common';
import { brokerTaxInr, equityTotals, grantStatus, trancheRemaining } from '../../core/calc/equity';
import type {
  EquityEvent,
  EquityGrant,
  EquityLot,
  EquitySale,
  EquitySaleDetail,
  EquitySchedule,
  EquitySecurity,
} from '../../core/data/equity.service';
import { formatMoney } from '../../shared/format/money';
import { formatDate, formatUnits } from '../../shared/format/number';
import { EntryDetail } from '../../shared/ui/entry-details';
import { EquityEntity } from './equity-form';

export interface EquityRow {
  id: string;
  name: string;
  /** Company, portfolio or grant type, only those that tell the rows on screen apart. */
  tags: string[];
  date: string | null;
  quantity: number | null;
  /** Grants only: where the granted units stand today. */
  vested?: number;
  pending?: number;
  held?: number;
  value: number | null;
  status: string;
  entity: EquityEntity;
  /** Companies only: the manual price, or the currency of the market quote. */
  quote?: string;
  details: EntryDetail[];
}

export function companyLabel(security: EquitySecurity | undefined): string {
  return security?.symbol ? `${security.name} · ${security.symbol}` : (security?.name ?? '');
}

function money(value: number | null, currency: string | null = 'INR'): string {
  return formatMoney(value, currency === 'USD' ? 'USD' : 'INR', { digits: 2 });
}

const units = (value: number | null) => formatUnits(value, 6);
const percent = (value: number | null) => (value === null ? '—' : `${formatUnits(value, 2)}%`);
const item = (label: string, value: string, group?: string): EntryDetail => ({
  label,
  value,
  group,
});
const column = (label: string, value: string): EntryDetail => ({ label, value, column: true });

export function grantRow(
  grant: EquityGrant,
  tags: readonly string[],
  events: readonly EquityEvent[],
  lots: readonly EquityLot[],
  details: readonly EquitySaleDetail[],
  today: string,
): EquityRow {
  const total = equityTotals([grant], events, lots, details);
  return {
    id: grant.id,
    name: grant.label,
    tags: tags.filter(Boolean),
    date: grant.granted_on,
    quantity: grant.quantity,
    vested: total.vested,
    pending: total.pending,
    held: total.held,
    value: total.unpriced && !total.priced ? null : total.value,
    status: grantStatus(grant, total, today),
    entity: grant,
    details: [
      column('Granted', units(grant.quantity)),
      column('Vested', units(total.vested)),
      column('Pending', units(total.pending)),
      item('Withheld or sold for tax', units(total.taxUnits)),
      item('Voluntarily sold', units(total.sold)),
      column('Shares held', units(total.held)),
      ...(grant.kind === 'ESOP'
        ? [
            item('Exercised', units(total.exercised)),
            item('Awaiting allotment', units(total.pendingAllotment)),
            item(
              'Available to exercise',
              units(
                grant.expires_on && grant.expires_on < today ? 0 : total.vested - total.exercised,
              ),
            ),
            item('Expiry', formatDate(grant.expires_on)),
          ]
        : []),
      item('Realized P&L', money(total.realized)),
      item('Unrealized P&L', total.unpriced && !total.priced ? '—' : money(total.unrealized)),
    ],
  };
}

export function scheduleRow(
  tranche: EquitySchedule,
  grantName: string,
  tags: readonly string[],
  events: readonly EquityEvent[],
  today: string,
): EquityRow {
  const remaining = trancheRemaining(tranche, events);
  const complete = remaining === 0;
  let status = 'Scheduled';
  if (complete) {
    status = 'Completed';
  } else if (tranche.scheduled_on < today) {
    status = 'Overdue';
  }
  return {
    id: tranche.id,
    name: grantName,
    tags: tags.filter(Boolean),
    date: tranche.scheduled_on,
    quantity: remaining,
    value: null,
    status,
    entity: tranche,
    details: [
      item('Scheduled quantity', units(tranche.quantity)),
      item('Recorded', units(tranche.quantity - remaining)),
    ],
  };
}

/** Tax the broker deducted from the sales; null when it deducted none. */
function brokerTax(sales: readonly EquitySaleDetail[]): number | null {
  if (!sales.some((sale) => sale.tax_deduction > 0)) return null;
  return sales.reduce((sum, sale) => sum + brokerTaxInr(sale), 0);
}

function exerciseDetails(lot: EquityLot, recordedTax: number | null): EntryDetail[] {
  // Tax paid is already part of the lot's expenses; tax the broker deducted is not.
  const additionalTax = lot.tax_paid_inr === null ? (recordedTax ?? 0) : 0;
  const expenses = lot.acquisition_expenses_inr;
  return [
    item('Purchase cost', money(lot.purchase_cost_inr)),
    item('Perquisite', money(lot.perquisite, lot.currency)),
    item('Acquisition expenses', expenses === null ? '—' : money(expenses + additionalTax)),
  ];
}

function payrollDetails(event: EquityEvent): EntryDetail[] {
  const details: EntryDetail[] = [];
  if (event.perquisite_inr !== null) {
    details.push(item('Payroll perquisite', money(event.perquisite_inr)));
    if (event.currency === 'USD') details.push(item('INR per USD', formatUnits(event.fx, 4)));
  }
  if (event.tax_rate !== null) details.push(item('Tax rate', percent(event.tax_rate)));
  return details;
}

export function eventRow(
  event: EquityEvent,
  grantName: string,
  tags: readonly string[],
  lot: EquityLot | undefined,
  sales: readonly EquitySaleDetail[],
  today: string,
  privateCompany: boolean,
): EquityRow {
  const soldBasis = sales.reduce((sum, sale) => sum + (sale.basis_inr ?? 0), 0);
  const realized = sales.reduce((sum, sale) => sum + (sale.realized_inr ?? 0), 0);
  const recordedTax = lot?.tax_paid_inr ?? brokerTax(sales);
  const details: EntryDetail[] = [];
  if (lot) {
    const stale = !privateCompany && !!lot.price_date && isStale(lot.price_date, today);
    if (event.kind === 'exercise') details.push(...exerciseDetails(lot, recordedTax));
    details.push(
      item('Allotment', formatDate(lot.allotted_on)),
      item('Gross FMV', money(lot.gross_fmv, lot.currency)),
      item('FMV basis per share', money(lot.basis_per_share_inr)),
      item('Withheld or sold for tax', units(lot.tax_units)),
      item('Net shares received', units(lot.allotted_on ? lot.quantity - lot.tax_units : 0)),
      item('Voluntarily sold', units(lot.sold_units)),
      item('Shares held', units(lot.held_units)),
      item('Quote as of', `${formatDate(lot.price_date)}${stale ? ' · Stale' : ''}`),
      item('Recorded tax', money(recordedTax)),
      item('Realized P&L', money(realized)),
      item('Realized return', percent(soldBasis ? (realized / soldBasis) * 100 : null)),
      item('Unrealized P&L', money(lot.unrealized_inr)),
      item('Unrealized return', percent(lot.unrealized_return)),
    );
  }
  details.push(...payrollDetails(event));
  let status = 'Vested';
  if (event.kind === 'exercise') {
    status = event.allotted_on ? 'Allotted' : 'Awaiting allotment';
  }
  return {
    id: event.id,
    name: grantName,
    tags: tags.filter(Boolean),
    date: event.occurred_on,
    quantity: event.quantity,
    value: lot?.value_inr ?? null,
    status,
    entity: event,
    details,
  };
}

export function saleRow(
  sale: EquitySale,
  company: string,
  portfolio: string,
  details: readonly EquitySaleDetail[],
  grantNames: ReadonlyMap<string, string>,
  offeringNames: ReadonlyMap<string, string>,
  purchaseOfferings: ReadonlyMap<string, string>,
): EquityRow {
  const gross = details.reduce((sum, a) => sum + (a.gross ?? 0), 0);
  const net = details.reduce((sum, a) => sum + (a.net ?? 0), 0);
  const basis = details.reduce((sum, a) => sum + (a.basis_inr ?? 0), 0);
  const credit = details.reduce((sum, a) => sum + (a.bank_inr ?? 0), 0);
  const realized = details.reduce((sum, a) => sum + (a.realized_inr ?? 0), 0);
  const missingBasis = details.some((a) => a.realized_inr === null);
  let status = 'Trade FX estimate';
  if (missingBasis) {
    status = 'Cash cost unavailable';
  } else if (sale.bank_on) {
    status = 'Reconciled';
  }
  return {
    id: sale.id,
    name: company,
    tags: portfolio ? [portfolio] : [],
    date: sale.sold_on,
    quantity: details.reduce((sum, a) => sum + a.quantity, 0),
    value: missingBasis ? null : realized,
    status,
    entity: sale,
    details: [
      item('Gross proceeds', money(gross, sale.currency)),
      item('Net after fees', money(net, sale.currency)),
      item('Allocated basis', money(missingBasis ? null : basis)),
      item('Return', percent(!missingBasis && basis ? (realized / basis) * 100 : null)),
      item('INR credited', sale.bank_on ? money(credit) : 'Pending'),
      item('Bank credit date', formatDate(sale.bank_on)),
      ...(sale.currency === 'USD'
        ? [item('Effective INR per USD', units(details[0]?.effective_fx ?? null))]
        : []),
      ...details.flatMap((a, index) => {
        const grant = a.grant_id ? grantNames.get(a.grant_id) : null;
        const offering = a.espp_purchase_id
          ? offeringNames.get(purchaseOfferings.get(a.espp_purchase_id) ?? '')
          : null;
        const name = offering ? 'ESPP · ' + offering : (grant ?? 'Acquisition lot');
        const lot = details.length > 1 ? `Lot ${index + 1}: ${name}` : name;
        return [
          item(
            'Acquired',
            `${formatDate(a.allotted_on)} · ${units(a.quantity)} shares · ${a.holding_days ?? 0} days${a.classification ? ' · ' + a.classification : ''}`,
            lot,
          ),
          ...(a.exercise_deduction || a.tax_deduction
            ? [
                item('Exercise cost deducted', money(a.exercise_deduction, sale.currency), lot),
                item('Tax deducted', money(a.tax_deduction, sale.currency), lot),
                item('Payout after deductions', money(a.payout, sale.currency), lot),
              ]
            : []),
          item('Lot basis', money(a.basis_inr), lot),
          item('Lot realized P&L', money(a.realized_inr), lot),
          item('Lot return', percent(a.return_percent), lot),
          ...(a.tax_basis_inr !== null
            ? [
                item('Reported tax basis', money(a.tax_basis_inr), lot),
                item('Gain using reported tax basis', money(a.tax_realized_inr), lot),
              ]
            : []),
        ];
      }),
    ],
  };
}

/** The latest market close for a listed company, as `stock_price_latest` holds it. */
export interface CompanyQuote {
  close: number;
  price_date: string;
}

export function companyRow(
  security: EquitySecurity,
  quote: CompanyQuote | null = null,
  today = '',
): EquityRow {
  const isPrivate = security.market === 'PRIVATE';
  let status = isPrivate ? 'Private' : `${security.market} listed`;
  let price: string;
  if (isPrivate) {
    price = money(security.private_price, security.currency);
  } else if (quote) {
    price = money(quote.close, security.currency);
    if (today && isStale(quote.price_date, today)) status = 'Stale quote';
  } else {
    price = 'No quote yet';
  }
  return {
    id: security.id,
    name: security.name,
    tags: [],
    date: isPrivate ? security.private_price_date : (quote?.price_date ?? null),
    quantity: null,
    value: null,
    status,
    entity: security,
    quote: price,
    details: [],
  };
}
