import { daysBetween } from '../../core/calc/common';

/** "today", "tomorrow", "in 5 days", "1 day overdue", "3 days overdue". */
export function dueLabel(dueDate: string, today: string): string {
  const days = daysBetween(today, dueDate);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days > 1) return `in ${days} days`;
  return `${-days} ${days === -1 ? 'day' : 'days'} overdue`;
}
