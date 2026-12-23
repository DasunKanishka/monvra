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

  const currency = journal.lines[0]?.amount.currency;
  let debitTotal = 0;
  let creditTotal = 0;

  for (const line of journal.lines) {
    if (line.amount.currency !== currency) {
      throw new Error('Same-currency journal cannot mix currencies');
    }
    if (
      !Number.isInteger(line.amount.amountMinor) ||
      line.amount.amountMinor <= 0
    ) {
      throw new Error('Posting amount must be a positive integer');
    }
    if (line.direction === 'debit') {
      debitTotal += line.amount.amountMinor;
    } else if (line.direction === 'credit') {
      creditTotal += line.amount.amountMinor;
    } else {
      throw new Error('Posting direction must be debit or credit');
    }
  }

  if (debitTotal !== creditTotal) {
    throw new Error('Journal debits must equal credits');
  }
}
