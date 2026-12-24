const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export type RecurrenceCadence = 'weekly' | 'monthly' | 'yearly';

type CalendarDate = {
  year: number;
  month: number;
  day: number;
};

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function formatDate(date: CalendarDate): string {
  return `${date.year}-${pad(date.month)}-${pad(date.day)}`;
}

function parseCalendarDate(value: string): CalendarDate {
  const match = ISO_DATE_PATTERN.exec(value.trim());
  if (!match) {
    throw new Error('Planning date is invalid');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new Error('Planning date is invalid');
  }
  return { year, month, day };
}

function addDays(date: CalendarDate, days: number): CalendarDate {
  const utc = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return {
    year: utc.getUTCFullYear(),
    month: utc.getUTCMonth() + 1,
    day: utc.getUTCDate(),
  };
}

function addMonthsClamped(date: CalendarDate, months: number): CalendarDate {
  const totalMonths = date.year * 12 + (date.month - 1) + months;
  const year = Math.floor(totalMonths / 12);
  const month = (totalMonths % 12) + 1;
  return {
    year,
    month,
    day: Math.min(date.day, daysInMonth(year, month)),
  };
}

export function parsePlanningDate(value: string): string {
  return formatDate(parseCalendarDate(value));
}

export function nextDueDate(
  currentDueOn: string,
  cadence: RecurrenceCadence,
): string {
  const current = parseCalendarDate(currentDueOn);
  if (cadence === 'weekly') {
    return formatDate(addDays(current, 7));
  }
  if (cadence === 'monthly') {
    return formatDate(addMonthsClamped(current, 1));
  }
  if (cadence === 'yearly') {
    return formatDate(addMonthsClamped(current, 12));
  }
  throw new Error('Recurrence cadence is invalid');
}

function nextAnchoredDueDate(
  current: CalendarDate,
  cadence: RecurrenceCadence,
  anchorDay: number,
): CalendarDate {
  if (cadence === 'weekly') {
    return addDays(current, 7);
  }
  const stepped =
    cadence === 'monthly'
      ? addMonthsClamped({ ...current, day: 1 }, 1)
      : addMonthsClamped({ ...current, day: 1 }, 12);
  return {
    year: stepped.year,
    month: stepped.month,
    day: Math.min(anchorDay, daysInMonth(stepped.year, stepped.month)),
  };
}

export function occurrenceDatesUntil(input: {
  nextDueOn: string;
  cadence: RecurrenceCadence;
  untilOn: string;
}): string[] {
  const untilOn = parsePlanningDate(input.untilOn);
  const start = parseCalendarDate(input.nextDueOn);
  const dates: string[] = [];
  let cursor = start;
  while (formatDate(cursor) <= untilOn) {
    dates.push(formatDate(cursor));
    cursor = nextAnchoredDueDate(cursor, input.cadence, start.day);
  }
  return dates;
}
