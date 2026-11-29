import type { EsppActivity, EsppLot, EsppPurchase, EsppWalletValue } from '../data/equity.service';

export function walletActivity(rows: readonly EsppActivity[], wallet: string, offering = '') {
  const ordered = rows
    .filter((row) => row.wallet_id === wallet && (!offering || row.offering_id === offering))
    .sort((a, b) => {
      // Date-only statements reconcile at end of day. Show credits before debits.
      return (
        (a.posted_on ?? '').localeCompare(b.posted_on ?? '') ||
        (b.amount ?? 0) - (a.amount ?? 0) ||
        (a.id ?? '').localeCompare(b.id ?? '')
      );
    });
  let running = 0;
  return ordered.map((row) => ({ ...row, balance: (running += row.amount ?? 0) }));
}

export function purchaseReconciliation(purchase: EsppPurchase, walletCurrency: string) {
  const brokerCost = purchase.quantity * purchase.price;
  const impliedFundingFx =
    walletCurrency === 'INR' &&
    purchase.currency === 'USD' &&
    purchase.wallet_amount !== null &&
    purchase.fees === 0
      ? purchase.wallet_amount / brokerCost
      : null;
  const fx = purchase.currency === 'INR' ? 1 : purchase.payroll_fx;
  const calculatedGain =
    fx !== null && purchase.payroll_fmv !== null && purchase.payroll_cost_inr !== null
      ? purchase.quantity * purchase.payroll_fmv * fx - purchase.payroll_cost_inr
      : null;
  const difference =
    calculatedGain !== null && purchase.reported_gain_inr !== null
      ? calculatedGain - purchase.reported_gain_inr
      : null;
  const estimatedFmv =
    fx !== null && purchase.reported_gain_inr !== null && purchase.payroll_fmv === null
      ? (purchase.reported_gain_inr + (purchase.payroll_cost_inr ?? brokerCost * fx)) /
        (fx * purchase.quantity)
      : null;
  return { brokerCost, impliedFundingFx, calculatedGain, difference, estimatedFmv };
}

export function esppShareValues(
  lots: readonly Pick<EsppLot, 'held_units' | 'held_basis_inr' | 'cost_inr' | 'value_inr'>[],
) {
  const held = lots.filter((lot) => (lot.held_units ?? 0) > 0);
  const priced = held.filter((lot) => lot.value_inr !== null);
  const withBasis = priced.filter((lot) => lot.held_basis_inr !== null);
  return {
    count: held.length,
    held: held.reduce((sum, lot) => sum + (lot.held_units ?? 0), 0),
    purchase: lots.reduce((sum, lot) => sum + (lot.cost_inr ?? 0), 0),
    priced: priced.length,
    unpriced: held.length - priced.length,
    value: priced.reduce((sum, lot) => sum + (lot.value_inr ?? 0), 0),
    comparableValue: withBasis.reduce((sum, lot) => sum + (lot.value_inr ?? 0), 0),
    basis: withBasis.reduce((sum, lot) => sum + (lot.held_basis_inr ?? 0), 0),
    missingBasis: priced.length - withBasis.length,
  };
}

export function esppValues(
  lots: readonly Pick<
    EsppLot,
    'portfolio_id' | 'allotted_on' | 'held_units' | 'held_basis_inr' | 'cost_inr' | 'value_inr'
  >[],
  wallets: readonly Pick<EsppWalletValue, 'portfolio_id' | 'value_inr'>[],
  ids: readonly string[],
) {
  const scope = new Set(ids);
  const owned = lots.filter((lot) => lot.portfolio_id && scope.has(lot.portfolio_id));
  const pending = owned.filter((lot) => lot.allotted_on === null);
  const activeWallets = wallets.filter(
    (wallet) => wallet.portfolio_id && scope.has(wallet.portfolio_id),
  );
  return {
    ...esppShareValues(owned),
    pending: pending.reduce((sum, lot) => sum + (lot.cost_inr ?? 0), 0),
    pendingCount: pending.length,
    pendingUnpriced: pending.filter((lot) => lot.cost_inr === null).length,
    wallet: activeWallets.reduce((sum, row) => sum + (row.value_inr ?? 0), 0),
    walletCount: activeWallets.length,
    walletUnpriced: activeWallets.filter((row) => row.value_inr === null).length,
  };
}
