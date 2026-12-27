import {
  assertBalancedJournal,
  createPostingLine,
  type JournalDraft,
} from './journal.js';

export type ReclassificationKind = 'income' | 'expense' | 'refund';

export function canReclassifyCategory(input: {
  kind: string;
  reversed: boolean;
}): boolean {
  return (
    !input.reversed &&
    (input.kind === 'income' ||
      input.kind === 'expense' ||
      input.kind === 'refund')
  );
}

export function buildReclassificationJournal(input: {
  date: string;
  memo: string;
  kind: ReclassificationKind;
  fromCategoryAccountId: string;
  toCategoryAccountId: string;
  amountMinor: number;
  currency: string;
}): JournalDraft {
  if (input.fromCategoryAccountId === input.toCategoryAccountId) {
    throw new Error('Reclassification requires a different category');
  }
  const expenseLike = input.kind === 'expense';
  const journal: JournalDraft = {
    date: input.date,
    memo: input.memo,
    lines: expenseLike
      ? [
          createPostingLine(
            input.toCategoryAccountId,
            'debit',
            input.amountMinor,
            input.currency,
          ),
          createPostingLine(
            input.fromCategoryAccountId,
            'credit',
            input.amountMinor,
            input.currency,
          ),
        ]
      : [
          createPostingLine(
            input.fromCategoryAccountId,
            'debit',
            input.amountMinor,
            input.currency,
          ),
          createPostingLine(
            input.toCategoryAccountId,
            'credit',
            input.amountMinor,
            input.currency,
          ),
        ],
  };
  assertBalancedJournal(journal);
  return journal;
}
