import type {
  EquityRecord,
  EsppEntry,
  EsppOffering,
  EsppPurchase,
  EsppWallet,
} from '../../core/data/equity.service';
import { numberInputText, parseDecimal } from '../../shared/format/number';

export type EsppEntity = EsppEntry | EsppOffering | EsppPurchase | EsppWallet;
export type EsppTable = Extract<EquityRecord['table'], `espp_${string}`>;
export interface EsppDraft {
  id: string;
  table: EsppTable;
  editing: boolean;
  values: Record<string, string>;
}

export const esppTitles: Record<EsppTable, string> = {
  espp_wallets: 'ESPP wallet',
  espp_offerings: 'ESPP offering',
  espp_wallet_entries: 'wallet entry',
  espp_purchases: 'ESPP purchase',
};

export const entryLabels: Record<string, string> = {
  opening: 'Opening balance',
  deduction: 'Payroll deduction',
  refund: 'Refund',
  transfer: 'Carry-forward out',
  transfer_in: 'Carry-forward in',
  adjustment: 'Correction',
  purchase: 'Purchase debit',
  purchase_refund: 'Purchase refund',
};

export function esppDraft(table: EsppTable, values: Record<string, string> = {}): EsppDraft {
  if (table === 'espp_purchases') values = { tax_method: 'cover', ...values };
  return { id: crypto.randomUUID(), table, values, editing: false };
}

export function editEspp(table: EsppTable, row: EsppEntity): EsppDraft {
  const values = Object.fromEntries(
    Object.entries(row).map(([key, value]) => [
      key,
      typeof value === 'number' ? numberInputText(value) : (value ?? ''),
    ]),
  );
  if (table === 'espp_purchases') values['tax_method'] = values['tax_units'] ? 'cover' : 'salary';
  return { id: row.id, table, values, editing: true };
}

export interface EsppField {
  key: string;
  label: string;
  type?: 'date' | 'decimal' | 'select';
  required?: boolean;
  frozen?: boolean;
  future?: boolean;
  signed?: boolean;
  positive?: boolean;
  options?: readonly { value: string; label: string }[];
}

type EsppErrors = Record<string, string>;
type EsppValues = EsppDraft['values'];

export function validateEspp(
  draft: EsppDraft,
  fields: readonly EsppField[],
  wallet: EsppWallet | undefined,
  offering: EsppOffering | undefined,
  today: string,
): EsppErrors {
  const errors: EsppErrors = {};
  for (const field of fields) {
    const error = fieldError(field, draft.values[field.key]?.trim(), today);
    if (error) errors[field.key] = error;
  }
  // Checks between fields replace a field's own error.
  return { ...errors, ...tableErrors(draft, wallet, offering) };
}

function fieldError(field: EsppField, value: string | undefined, today: string): string | null {
  if (!value) return field.required ? 'Enter or choose a value.' : null;
  if (field.type === 'date' && !field.future && value > today) {
    return 'Choose today or an earlier date.';
  }
  return field.type === 'decimal' ? decimalError(field, value) : null;
}

function decimalError(field: EsppField, value: string): string | null {
  const n = parseDecimal(value);
  if (n === null || !Number.isFinite(n)) return 'Enter a number.';
  if (field.signed && n === 0) return 'Enter a nonzero amount.';
  if (field.positive && n <= 0) return 'Enter a number greater than zero.';
  if (!field.signed && n < 0) return 'Enter zero or more.';
  return null;
}

function tableErrors(
  { table, values }: EsppDraft,
  wallet: EsppWallet | undefined,
  offering: EsppOffering | undefined,
): EsppErrors {
  if (table === 'espp_offerings') return offeringErrors(values);
  if (table === 'espp_wallet_entries' && wallet) return entryErrors(values, wallet);
  if (table === 'espp_purchases') return purchaseErrors(values, wallet, offering);
  return {};
}

function offeringErrors(v: EsppValues): EsppErrors {
  const errors: EsppErrors = {};
  if (v['starts_on'] && v['ends_on'] && v['ends_on'] < v['starts_on']) {
    errors['ends_on'] = 'Choose the start date or a later date.';
  }
  for (const key of ['first_purchase_on', 'second_purchase_on']) {
    if (v[key] && (v[key] < v['starts_on'] || v[key] > v['ends_on'])) {
      errors[key] = 'Choose a date within this offering.';
    }
  }
  if (
    v['first_purchase_on'] &&
    v['second_purchase_on'] &&
    v['second_purchase_on'] <= v['first_purchase_on']
  ) {
    errors['second_purchase_on'] = 'Choose a date after the first expected purchase.';
  }
  return errors;
}

function entryErrors(v: EsppValues, wallet: EsppWallet): EsppErrors {
  const errors: EsppErrors = {};
  if (v['posted_on'] && v['posted_on'] < wallet.tracked_from) {
    errors['posted_on'] = 'Choose the wallet start date or a later date.';
  }
  if (v['kind'] === 'opening' && v['posted_on'] !== wallet.tracked_from) {
    errors['posted_on'] = 'Use the wallet start date for an opening balance.';
  }
  if (v['kind'] === 'transfer' && v['to_offering_id'] && v['to_offering_id'] === v['offering_id']) {
    errors['to_offering_id'] = 'Choose a different offering.';
  }
  return errors;
}

function purchaseErrors(
  v: EsppValues,
  wallet: EsppWallet | undefined,
  offering: EsppOffering | undefined,
): EsppErrors {
  const errors: EsppErrors = {};
  if (
    v['tax_method'] === 'cover' &&
    (parseDecimal(v['tax_units'] ?? '') ?? 0) > (parseDecimal(v['quantity'] ?? '') ?? 0)
  )
    errors['tax_units'] = 'Cannot exceed shares bought.';
  if (
    offering &&
    v['purchased_on'] &&
    (v['purchased_on'] < offering.starts_on || v['purchased_on'] > offering.ends_on)
  ) {
    errors['purchased_on'] = 'Choose a date within this offering.';
  }
  if (v['delivered_on'] && v['delivered_on'] < v['purchased_on']) {
    errors['delivered_on'] = 'Choose the purchase date or a later date.';
  }
  if (wallet && isTracked(v, wallet)) {
    Object.assign(errors, trackedPurchaseErrors(v, wallet.tracked_from));
  }
  if (v['currency'] === 'USD' && v['payroll_fx_on'] && !v['payroll_fx']) {
    errors['payroll_fx'] = 'Enter the rate for this date.';
  }
  return errors;
}

/** Whether the purchase is recent enough to be paid from the tracked wallet balance. */
function isTracked(v: EsppValues, wallet: EsppWallet | undefined): boolean {
  return !!wallet && v['purchased_on'] >= wallet.tracked_from;
}

function trackedPurchaseErrors(v: EsppValues, trackedFrom: string): EsppErrors {
  const errors: EsppErrors = {};
  if (v['funded_on'] && v['funded_on'] < trackedFrom) {
    errors['funded_on'] = 'Choose the wallet start date or a later date.';
  }
  if (v['refund_on'] && v['refund_on'] < trackedFrom) {
    errors['refund_on'] = 'Choose the wallet start date or a later date.';
  }
  if (!!v['refund_on'] !== !!v['refund_amount']) {
    errors[v['refund_on'] ? 'refund_amount' : 'refund_on'] =
      'Enter both the refund date and amount.';
  }
  return errors;
}

export function esppRecord(draft: EsppDraft, wallet?: EsppWallet): EquityRecord {
  const v = draft.values;
  const { get, amount } = reader(v);
  const portfolio_id = wallet?.portfolio_id ?? v['portfolio_id'];
  const wallet_id = wallet?.id ?? v['wallet_id'];
  const reference = get('reference');

  switch (draft.table) {
    case 'espp_wallets':
      return {
        table: draft.table,
        row: {
          portfolio_id,
          security_id: v['security_id'],
          currency: v['currency'],
          mode: v['mode'],
          tracked_from: v['tracked_from'],
        },
      };
    case 'espp_offerings':
      return {
        table: draft.table,
        row: {
          portfolio_id,
          wallet_id,
          label: v['label'].trim(),
          starts_on: v['starts_on'],
          ends_on: v['ends_on'],
          first_purchase_on: get('first_purchase_on'),
          second_purchase_on: get('second_purchase_on'),
          reference,
        },
      };
    case 'espp_wallet_entries':
      return {
        table: draft.table,
        row: {
          portfolio_id,
          wallet_id,
          offering_id: get('offering_id'),
          to_offering_id: v['kind'] === 'transfer' ? get('to_offering_id') : null,
          kind: v['kind'],
          posted_on: v['posted_on'],
          amount: amount('amount') ?? 0,
          reference,
        },
      };
    case 'espp_purchases':
      return purchaseRecord(v, portfolio_id, wallet_id, wallet);
  }
}

/** Reads the trimmed text or the number of a field; null when it is empty. */
function reader(v: EsppValues) {
  const get = (key: string) => v[key]?.trim() || null;
  return { get, amount: (key: string) => parseDecimal(get(key) ?? '') };
}

function purchaseRecord(
  v: EsppValues,
  portfolio_id: string,
  wallet_id: string,
  wallet: EsppWallet | undefined,
): EquityRecord {
  const { get, amount } = reader(v);
  const tracked = isTracked(v, wallet);
  return {
    table: 'espp_purchases',
    row: {
      portfolio_id,
      wallet_id,
      offering_id: v['offering_id'],
      scheduled_on: get('scheduled_on'),
      purchased_on: v['purchased_on'],
      delivered_on: get('delivered_on'),
      tax_units: v['tax_method'] === 'cover' ? amount('tax_units') : null,
      tax_paid_inr: amount('tax_paid_inr'),
      quantity: amount('quantity') ?? 0,
      price: amount('price') ?? 0,
      fees: amount('fees') ?? 0,
      currency: v['currency'],
      funded_on: tracked ? get('funded_on') : null,
      wallet_amount: tracked ? amount('wallet_amount') : null,
      refund_on: tracked ? get('refund_on') : null,
      refund_amount: tracked ? amount('refund_amount') : null,
      actual_cost_inr: tracked && wallet?.currency === 'INR' ? null : amount('actual_cost_inr'),
      reference: get('reference'),
      reported_gain_inr: amount('reported_gain_inr'),
      payroll_fmv: amount('payroll_fmv'),
      payroll_fx: v['currency'] === 'USD' ? amount('payroll_fx') : null,
      payroll_fx_on: v['currency'] === 'USD' ? get('payroll_fx_on') : null,
      payroll_cost_inr: amount('payroll_cost_inr'),
      tax_basis_inr: amount('tax_basis_inr'),
    },
  };
}
