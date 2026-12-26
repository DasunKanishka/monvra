import type { OccurrenceStatus } from './bill-occurrence.js';
import { parsePlanningDate } from './recurrence.js';

export type ReminderKind = 'due_soon' | 'overdue';

function addDays(dateOn: string, days: number): string {
  const year = Number(dateOn.slice(0, 4));
  const month = Number(dateOn.slice(5, 7));
  const day = Number(dateOn.slice(8, 10));
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  return utc.toISOString().slice(0, 10);
}

export function classifyReminder(input: {
  dueOn: string;
  status: OccurrenceStatus;
  todayOn: string;
}): ReminderKind | null {
  if (input.status !== 'unpaid') {
    return null;
  }
  const dueOn = parsePlanningDate(input.dueOn);
  const todayOn = parsePlanningDate(input.todayOn);
  if (dueOn < todayOn) {
    return 'overdue';
  }
  if (dueOn <= addDays(todayOn, 7)) {
    return 'due_soon';
  }
  return null;
}
