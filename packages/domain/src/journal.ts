import { createMoney, type Money } from './money.js';

export type PostingDirection = 'debit' | 'credit';

export type PostingLine = {
  accountId: string;
  direction: PostingDirection;
  amount: Money;
};

export type JournalDraft = {
  date: string;
  memo: string;
  lines: PostingLine[];
};

export function createPostingLine(
  accountId: string,
  direction: PostingDirection,
  amountMinor: number,
  currency: string,
): PostingLine {
  if (!accountId.trim()) {
    throw new Error('Posting account is required');
  }
  if (direction !== 'debit' && direction !== 'credit') {
    throw new Error('Posting direction must be debit or credit');
  }
  if (!Number.isInteger(amountMinor)) {
    throw new Error('Money must use integer minor units');
  }
  if (amountMinor <= 0) {
    throw new Error('Posting amount must be a positive integer');
  }

  return {
    accountId,
    direction,
    amount: createMoney(amountMinor, currency),
  };
}

export function assertBalancedJournal(journal: JournalDraft): void {
  if (journal.lines.length < 2) {
    throw new Error('Posted journal must have at least two postings');
  }

  const totals = new Map<string, { debit: number; credit: number }>();

  for (const line of journal.lines) {
    if (
      !Number.isInteger(line.amount.amountMinor) ||
      line.amount.amountMinor <= 0
    ) {
      throw new Error('Posting amount must be a positive integer');
    }
    if (line.direction !== 'debit' && line.direction !== 'credit') {
      throw new Error('Posting direction must be debit or credit');
    }

    const current = totals.get(line.amount.currency) ?? { debit: 0, credit: 0 };
    if (line.direction === 'debit') {
      current.debit += line.amount.amountMinor;
    } else {
      current.credit += line.amount.amountMinor;
    }
    totals.set(line.amount.currency, current);
  }

  for (const total of totals.values()) {
    if (total.debit !== total.credit) {
      throw new Error('Journal debits must equal credits');
    }
  }
}
