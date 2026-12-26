import { expect, test } from 'vitest';
import { classifyReminder } from './planning-reminder.js';

test('classifies an unpaid occurrence due within 7 days or already overdue', () => {
  expect(
    classifyReminder({
      dueOn: '2026-12-28',
      status: 'unpaid',
      todayOn: '2026-12-24',
    }),
  ).toBe('due_soon');
  expect(
    classifyReminder({
      dueOn: '2026-12-20',
      status: 'unpaid',
      todayOn: '2026-12-24',
    }),
  ).toBe('overdue');
});

test('does not remind for paid or skipped occurrences or items due later than 7 days', () => {
  expect(
    classifyReminder({
      dueOn: '2026-12-28',
      status: 'paid',
      todayOn: '2026-12-24',
    }),
  ).toBeNull();
  expect(
    classifyReminder({
      dueOn: '2027-01-10',
      status: 'unpaid',
      todayOn: '2026-12-24',
    }),
  ).toBeNull();
});
