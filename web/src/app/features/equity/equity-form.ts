import type { Database } from '../../core/db.types';
import type {
  EquityEvent,
  EquityGrant,
  EquityRecord,
  EquitySale,
  EquitySaleDetail,
  EquitySchedule,
  EquitySecurity,
} from '../../core/data/equity.service';
import { vestPayroll } from '../../core/calc/equity';
import { numberInputText, parseDecimal } from '../../shared/format/number';

export type DraftKind = 'company' | 'grant' | 'schedule' | 'vest' | 'exercise' | 'sale';
export type EquityEntity = EquitySecurity | EquityGrant | EquitySchedule | EquityEvent | EquitySale;

export type FieldKey =
  | 'name'
  | 'market'
  | 'symbol'
  | 'currency'
  | 'portfolio'
  | 'security'
  | 'grant'
  | 'schedule'
  | 'award'
  | 'date'
  | 'allotment'
  | 'quantity'
  | 'price'
  | 'fmv'
  | 'fees'
  | 'perquisite'
  | 'taxRate'
  | 'taxUnits'
  | 'taxPaid'
  | 'fx'
  | 'bank'
  | 'bankDate'
  | 'expiry'
  | 'notes'
  | 'countryName'
  | 'countryCode'
  | 'address'
  | 'zipCode'
  | 'nature';

export type Fields = Partial<Record<FieldKey, string>>;
export interface AllocationInput {
  key: string;
  lot: string;
  quantity: string;
  exercise: string;
  tax: string;
}

export interface Draft {
  kind: DraftKind;
  id: string;
  editing: boolean;
  fields: Fields;
  allocations: AllocationInput[];
}

export const titles: Record<DraftKind, string> = {
  company: 'company',
  grant: 'grant',
  schedule: 'vesting tranche',
  vest: 'vesting',
  exercise: 'exercise',
  sale: 'sale',
};

export function emptyAllocation(): AllocationInput {
  return { key: crypto.randomUUID(), lot: '', quantity: '', exercise: '', tax: '' };
}

export function newDraft(kind: DraftKind, fields: Fields): Draft {
  return {
    kind,
    id: crypto.randomUUID(),
    editing: false,
    fields,
    allocations: kind === 'sale' ? [emptyAllocation()] : [],
  };
}

export function editDraft(row: EquityEntity, details: readonly EquitySaleDetail[] = []): Draft {
  let draft: Draft;
  if ('sold_on' in row) {
    draft = newDraft('sale', {
      date: row.sold_on,
      security: row.security_id,
      portfolio: row.portfolio_id,
      price: numberInputText(row.price),
      fees: numberInputText(row.other_fees),
      fmv: numberInputText(row.brokerage),
      currency: row.currency,
      fx: numberInputText(row.fx),
      bank: numberInputText(row.bank_inr),
      bankDate: row.bank_on ?? '',
      notes: row.notes ?? '',
    });
    draft.allocations = details.map((a) => ({
      key: a.id,
      lot: a.espp_purchase_id ? 'espp:' + a.espp_purchase_id : (a.event_id ?? ''),
      quantity: numberInputText(a.quantity),
      exercise: numberInputText(a.exercise_deduction),
      tax: numberInputText(a.tax_deduction),
    }));
  } else if ('market' in row) {
    draft = newDraft('company', {
      name: row.name,
      market: row.market,
      symbol: row.symbol ?? '',
      currency: row.currency,
      price: numberInputText(row.private_price),
      date: row.private_price_date ?? '',
      countryName: row.country_name ?? '',
      countryCode: row.country_code ?? '',
      address: row.address ?? '',
      zipCode: row.zip_code ?? '',
      nature: row.entity_nature ?? '',
    });
  } else if ('granted_on' in row) {
    draft = newDraft('grant', {
      name: row.label,
      award: row.kind,
      date: row.granted_on,
      expiry: row.expires_on ?? '',
      quantity: numberInputText(row.quantity),
      price: numberInputText(row.grant_price),
      portfolio: row.portfolio_id,
      security: row.security_id,
    });
  } else if ('scheduled_on' in row) {
    draft = newDraft('schedule', {
      grant: row.grant_id,
      date: row.scheduled_on,
      quantity: numberInputText(row.quantity),
      portfolio: row.portfolio_id,
    });
  } else {
    draft = newDraft(row.kind === 'exercise' ? 'exercise' : 'vest', {
      grant: row.grant_id,
      date: row.occurred_on,
      allotment: row.allotted_on ?? '',
      quantity: numberInputText(row.quantity),
      schedule: row.schedule_id ?? '',
      currency: row.currency ?? 'USD',
      fx: numberInputText(row.fx),
      fmv: numberInputText(row.fmv),
      price: numberInputText(row.purchase_price),
      fees: numberInputText(row.fees),
      taxUnits: numberInputText(row.tax_units),
      taxPaid: numberInputText(row.tax_paid_inr),
      perquisite: numberInputText(row.perquisite_inr),
      taxRate: numberInputText(row.tax_rate),
      portfolio: row.portfolio_id,
    });
  }
  return { ...draft, id: row.id, editing: true };
}

/** The conversion rate, tax and withheld shares that the entered payroll figures give. */
export function payrollFigures(fields: Fields) {
  return vestPayroll({
    quantity: parseDecimal(fields.quantity),
    fmv: parseDecimal(fields.fmv),
    perquisite: parseDecimal(fields.perquisite),
    taxRate: parseDecimal(fields.taxRate),
    taxUnits: parseDecimal(fields.taxUnits),
    currency: fields.currency ?? 'USD',
  });
}

/**
 * Fills the calculated fields after an edit. Withheld shares are only a suggestion, since brokers
 * round them differently: a number the owner typed is kept. The tax paid is never filled in.
 */
export function applyPayroll(before: Fields, after: Fields): Fields {
  const fields = { ...after };
  const { fx, units } = payrollFigures(after);
  const suggested = numberInputText(payrollFigures(before).units);
  if (after.taxUnits === before.taxUnits && (after.taxUnits ?? '') === suggested) {
    fields.taxUnits = numberInputText(units);
  }
  if (fx !== null) fields.fx = numberInputText(fx);
  return fields;
}

export interface FormField {
  key: FieldKey;
  label: string;
  type?: 'date' | 'decimal' | 'select' | 'notes';
  options?: readonly { value: string; label: string }[];
  required?: boolean;
  frozen?: boolean;
  positive?: boolean;
  future?: boolean;
}

export type SavePayload =
  { record: EquityRecord } | { sale: Database['public']['Functions']['save_equity_sale']['Args'] };

export const recordTables: Record<DraftKind, EquityRecord['table'] | 'equity_sales'> = {
  company: 'equity_securities',
  grant: 'equity_grants',
  schedule: 'equity_schedule',
  vest: 'equity_events',
  exercise: 'equity_events',
  sale: 'equity_sales',
};

type FieldErrors = Partial<Record<FieldKey, string>>;

export function validateFields(
  draft: Draft,
  definitions: readonly FormField[],
  today: string,
): FieldErrors {
  const errors: FieldErrors = {};
  for (const field of definitions) {
    const error = fieldError(field, draft.fields[field.key]?.trim(), today);
    if (error) errors[field.key] = error;
  }
  const shown = new Set(definitions.map((field) => field.key));
  if (draft.kind === 'company') Object.assign(errors, companyErrors(draft.fields));
  if (draft.kind === 'sale') Object.assign(errors, bankErrors(draft.fields));
  if (shown.has('taxRate') && (parseDecimal(draft.fields.taxRate) ?? 0) > 100) {
    errors.taxRate = 'Enter a rate from 0 to 100.';
  }
  // A field's own error comes first here.
  return shown.has('allotment') ? { ...allotmentErrors(draft, errors), ...errors } : errors;
}

function fieldError(field: FormField, value: string | undefined, today: string): string | null {
  if (!value) return field.required ? 'Enter or select a value.' : null;
  if (field.type === 'decimal') {
    const amount = parseDecimal(value);
    if (amount === null || !Number.isFinite(amount) || amount < 0) {
      return 'Enter a number of zero or more.';
    }
    return field.positive && amount === 0 ? 'Enter a number greater than zero.' : null;
  }
  if (field.type === 'date' && !field.future && value > today) {
    return 'Choose today or an earlier date.';
  }
  return null;
}

/** Listed companies need a valid symbol; a private price and its date go together. */
function companyErrors({ market, symbol, price, date }: Fields): FieldErrors {
  if (market !== 'PRIVATE') {
    const valid = /^[A-Z0-9^][A-Z0-9.^&_-]{0,29}$/.test((symbol ?? '').trim().toUpperCase());
    return valid ? {} : { symbol: 'Enter a valid listed symbol.' };
  }
  if (!!price === !!date) return {};
  return price
    ? { date: 'Enter the date for this price.' }
    : { price: 'Enter the share price for this date.' };
}

function bankErrors({ bank, bankDate }: Fields): FieldErrors {
  if (!!bank === !!bankDate) return {};
  return bank ? { bankDate: 'Enter the bank credit date.' } : { bank: 'Enter the INR credited.' };
}

function allotmentErrors(draft: Draft, found: FieldErrors): FieldErrors {
  const errors: FieldErrors = {};
  const { allotment, date, quantity, taxUnits } = draft.fields;
  if (allotment && date && allotment < date) {
    const event = draft.kind === 'exercise' ? 'exercise' : 'vesting';
    errors.allotment = `Allotment date must be on or after the ${event} date.`;
  }
  const gross = parseDecimal(quantity);
  const withheld = parseDecimal(taxUnits);
  if (!found.quantity && gross !== null && withheld !== null && withheld > gross) {
    errors.taxUnits = 'Shares withheld for tax cannot exceed the quantity before tax.';
  }
  return errors;
}

/** The draft's fields as the database needs them. */
function payloadValues(draft: Draft, grant: EquityGrant | undefined) {
  const get = (key: FieldKey) => draft.fields[key]?.trim() || '';
  const optional = (key: FieldKey) => get(key) || null;
  const number = (key: FieldKey) => parseDecimal(get(key));
  const currency = get('currency');
  return {
    get,
    optional,
    number,
    currency,
    fx: currency === 'INR' ? 1 : (number('fx') ?? 0),
    portfolio: grant?.portfolio_id ?? get('portfolio'),
    date: get('date'),
    quantity: number('quantity') ?? 0,
  };
}

type PayloadValues = ReturnType<typeof payloadValues>;

export function buildPayload(draft: Draft, grant: EquityGrant | undefined): SavePayload | null {
  const values = payloadValues(draft, grant);
  switch (draft.kind) {
    case 'company':
      return companyPayload(values);
    case 'grant':
      return grantPayload(values);
    case 'schedule':
      return schedulePayload(values);
    case 'vest':
    case 'exercise':
      return eventPayload(draft.kind, values, grant);
    case 'sale':
      return salePayload(draft, values);
  }
}

function companyPayload({ get, optional, number, currency }: PayloadValues): SavePayload {
  const market = get('market');
  let marketCurrency = currency;
  if (market === 'IN') marketCurrency = 'INR';
  if (market === 'US') marketCurrency = 'USD';
  return {
    record: {
      table: 'equity_securities',
      row: {
        name: get('name'),
        market,
        currency: marketCurrency,
        symbol: market === 'PRIVATE' ? null : get('symbol').toUpperCase(),
        private_price: market === 'PRIVATE' ? number('price') : null,
        private_price_date: market === 'PRIVATE' ? optional('date') : null,
        country_name: optional('countryName'),
        country_code: optional('countryCode'),
        address: optional('address'),
        zip_code: optional('zipCode'),
        entity_nature: optional('nature'),
      },
    },
  };
}

function grantPayload(values: PayloadValues): SavePayload {
  const { get, optional, number, portfolio, date, quantity } = values;
  return {
    record: {
      table: 'equity_grants',
      row: {
        portfolio_id: portfolio,
        security_id: get('security'),
        label: get('name'),
        kind: get('award'),
        granted_on: date,
        quantity,
        grant_price: number('price'),
        expires_on: get('award') === 'ESOP' ? optional('expiry') : null,
      },
    },
  };
}

function schedulePayload({ get, portfolio, date, quantity }: PayloadValues): SavePayload {
  return {
    record: {
      table: 'equity_schedule',
      row: {
        portfolio_id: portfolio,
        grant_id: get('grant'),
        scheduled_on: date,
        quantity,
      },
    },
  };
}

function eventPayload(
  kind: 'vest' | 'exercise',
  values: PayloadValues,
  grant: EquityGrant | undefined,
): SavePayload {
  const { get, optional, number, currency, fx, portfolio, date, quantity } = values;
  const exercise = kind === 'exercise';
  const acquired = exercise || grant?.kind === 'RSU';
  const payroll = !exercise && acquired;
  let allottedOn: string | null = null;
  if (acquired) {
    allottedOn = get('allotment') || (exercise ? null : date);
  }
  return {
    record: {
      table: 'equity_events',
      row: {
        portfolio_id: portfolio,
        grant_id: get('grant'),
        kind,
        occurred_on: date,
        quantity,
        schedule_id: exercise ? null : optional('schedule'),
        allotted_on: allottedOn,
        fmv: acquired ? number('fmv') : null,
        currency: acquired ? currency : null,
        fx: acquired ? fx : null,
        purchase_price: exercise ? number('price') : null,
        fees: exercise ? (number('fees') ?? 0) : 0,
        tax_units: acquired ? (number('taxUnits') ?? 0) : 0,
        tax_paid_inr: acquired ? number('taxPaid') : null,
        perquisite_inr: payroll ? number('perquisite') : null,
        tax_rate: payroll ? number('taxRate') : null,
      },
    },
  };
}

type SaleAllocation = ReturnType<typeof toAllocation>;

function toAllocation(a: AllocationInput) {
  const espp = a.lot.startsWith('espp:');
  return {
    event_id: espp ? null : a.lot,
    espp_purchase_id: espp ? a.lot.slice(5) : null,
    quantity: parseDecimal(a.quantity) ?? 0,
    exercise_deduction: parseDecimal(a.exercise) ?? 0,
    tax_deduction: parseDecimal(a.tax) ?? 0,
  };
}

/** A chosen lot, some shares, and deductions of zero or more. */
function isCompleteAllocation(a: SaleAllocation): boolean {
  const deductions = [a.exercise_deduction, a.tax_deduction];
  return (
    !!(a.event_id || a.espp_purchase_id) &&
    Number.isFinite(a.quantity) &&
    a.quantity > 0 &&
    deductions.every((n) => Number.isFinite(n) && n >= 0)
  );
}

function salePayload(draft: Draft, values: PayloadValues): SavePayload | null {
  const { get, number, currency, fx, portfolio, date } = values;
  const allocations = draft.allocations.map(toAllocation);
  const lots = new Set(draft.allocations.map((a) => a.lot));
  if (!allocations.length || lots.size !== allocations.length) return null;
  if (!allocations.every(isCompleteAllocation)) return null;
  return {
    sale: {
      p_id: draft.id,
      p_portfolio: portfolio,
      p_security: get('security'),
      p_sold_on: date,
      p_currency: currency,
      p_fx: fx,
      p_price: number('price') ?? 0,
      p_brokerage: number('fmv') ?? 0,
      p_other_fees: number('fees') ?? 0,
      p_bank_inr: number('bank') ?? undefined,
      p_bank_on: get('bankDate') || undefined,
      p_notes: get('notes') || undefined,
      p_lots: allocations,
    },
  };
}
