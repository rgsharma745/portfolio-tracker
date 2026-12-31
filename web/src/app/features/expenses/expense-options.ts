import { computed, inject } from '@angular/core';
import { EntryKind, entryKind } from '../../core/calc/expenses';
import { CardsService } from '../../core/data/cards.service';
import { ExpensesService } from '../../core/data/expenses.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { PaidBy, paidByOptions } from './expense-forms';

/** Names and select options shared by the entry and recurring forms. Call in an injection context. */
export function injectExpenseOptions() {
  const cards = inject(CardsService);
  const expenses = inject(ExpensesService);
  const portfolios = inject(PortfolioService);

  const portfolioNames = computed(
    () => new Map(portfolios.portfolios().map((p) => [p.id, p.name])),
  );
  /** With the portfolio when there are several: both may have a card of the same bank. */
  const cardNames = computed(() => {
    const several = portfolios.active().length > 1;
    return new Map(
      cards.cards().map((card) => {
        const portfolio = several ? portfolioNames().get(card.portfolio_id) : undefined;
        return [card.id, portfolio ? `${card.name} · ${portfolio}` : card.name];
      }),
    );
  });

  return {
    portfolioNames,
    cardNames,
    showPortfolio: computed(() => portfolios.scopeIds().length > 1),
    portfolioOptions: computed(() =>
      portfolios.active().map((p) => ({ label: p.name, value: p.id })),
    ),
    defaultPortfolio: () => portfolios.scope() ?? portfolios.active()[0]?.id ?? '',
    paidBy: (chosen: PaidBy) => paidByOptions(cards.cards(), cardNames(), chosen),
    /** Active categories of a kind, and the chosen one also when it was retired. */
    categories: (kind: EntryKind, chosen: string) =>
      expenses
        .categories()
        .filter((c) => entryKind(c.kind) === kind && (c.is_active || c.id === chosen))
        .map((c) => ({ label: c.name, value: c.id })),
  };
}
