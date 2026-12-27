import { expect, test } from 'vitest';
import { createMoney } from './money.js';
import {
  assertBalancedJournal,
  createPostingLine,
  type JournalDraft,
} from './journal.js';

function journal(lines: JournalDraft['lines']): JournalDraft {
  return {
    date: '2026-12-23',
    memo: 'Cash sale',
    lines,
  };
}

test('accepts a same-currency journal whose debits equal credits', () => {
  const draft = journal([
    createPostingLine('cash', 'debit', 150000, 'LKR'),
    createPostingLine('sales', 'credit', 150000, 'LKR'),
  ]);

  expect(() => assertBalancedJournal(draft)).not.toThrow();
  expect(draft.lines[0]?.amount).toEqual(createMoney(150000, 'LKR'));
});

test('rejects an unbalanced same-currency journal', () => {
  const draft = journal([
    createPostingLine('cash', 'debit', 150000, 'LKR'),
    createPostingLine('sales', 'credit', 140000, 'LKR'),
  ]);

  expect(() => assertBalancedJournal(draft)).toThrow(
    'Journal debits must equal credits',
  );
});

test('rejects a journal with fewer than two postings', () => {
  const draft = journal([createPostingLine('cash', 'debit', 150000, 'LKR')]);

  expect(() => assertBalancedJournal(draft)).toThrow(
    'Posted journal must have at least two postings',
  );
});

test('rejects a zero or negative posting amount', () => {
  expect(() => createPostingLine('cash', 'debit', 0, 'LKR')).toThrow(
    'Posting amount must be a positive integer',
  );
  expect(() => createPostingLine('cash', 'credit', -1, 'LKR')).toThrow(
    'Posting amount must be a positive integer',
  );
});

test('rejects a non-integer posting amount', () => {
  expect(() => createPostingLine('cash', 'debit', 10.5, 'LKR')).toThrow(
    'Money must use integer minor units',
  );
});
