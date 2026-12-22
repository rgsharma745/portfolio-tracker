import { formatDate } from '@angular/common';

const LOCALE = 'en-US';

function dayKey(date: Date): string {
  return formatDate(date, 'y-MM-dd', LOCALE);
}

/**
 * A recent moment in short, friendly words, in local time: "Today, 11:04 AM",
 * "Yesterday, 9:12 PM", "2 Dec, 11:04 AM", or "2 Dec 2025, 11:04 AM" in another year.
 * '' when the text is not a time.
 */
export function formatRecentTime(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const time = formatDate(date, 'h:mm a', LOCALE);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  let day: string;
  if (dayKey(date) === dayKey(now)) {
    day = 'Today';
  } else if (dayKey(date) === dayKey(yesterday)) {
    day = 'Yesterday';
  } else if (date.getFullYear() === now.getFullYear()) {
    day = formatDate(date, 'd MMM', LOCALE);
  } else {
    day = formatDate(date, 'd MMM y', LOCALE);
  }
  return `${day}, ${time}`;
}

/** The full local date and time, for a tooltip: "Tuesday, 22 Dec 2026, 11:04 AM". */
export function formatFullTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : formatDate(date, 'EEEE, d MMM y, h:mm a', LOCALE);
}
