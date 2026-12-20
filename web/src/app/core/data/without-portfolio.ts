/** The portfolio is set on insert. Editing an entry must never move it. */
export function withoutPortfolio<T extends { portfolio_id: string }>(
  row: T,
): Omit<T, 'portfolio_id'> {
  const changes = { ...row };
  Reflect.deleteProperty(changes, 'portfolio_id');
  return changes;
}
