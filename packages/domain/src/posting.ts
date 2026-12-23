import {
  assertBalancedJournal,
  createPostingLine,
  type JournalDraft,
} from './journal.js';
import { createMoney, type Money } from './money.js';

type DatedMemo = {
  date: string;
  memo: string;
};

export function buildIncomeExpenseJournal(
  input: DatedMemo & {
    kind: 'income' | 'expense';
    accountId: string;
    categoryAccountId: string;
    amountMinor: number;
    currency: string;
  },
): JournalDraft {
  const journal: JournalDraft = {
    date: input.date,
    memo: input.memo,
    lines:
      input.kind === 'expense'
        ? [
            createPostingLine(
              input.categoryAccountId,
              'debit',
              input.amountMinor,
              input.currency,
            ),
            createPostingLine(
              input.accountId,
              'credit',
              input.amountMinor,
              input.currency,
            ),
          ]
        : [
            createPostingLine(
              input.accountId,
              'debit',
              input.amountMinor,
              input.currency,
            ),
            createPostingLine(
              input.categoryAccountId,
              'credit',
              input.amountMinor,
              input.currency,
            ),
          ],
  };
  assertBalancedJournal(journal);
  return journal;
}

export function buildRefundJournal(
  input: DatedMemo & {
    accountId: string;
    categoryAccountId: string;
    amountMinor: number;
    currency: string;
  },
): JournalDraft {
  const journal: JournalDraft = {
    date: input.date,
    memo: input.memo,
    lines: [
      createPostingLine(
        input.accountId,
        'debit',
        input.amountMinor,
        input.currency,
      ),
      createPostingLine(
        input.categoryAccountId,
        'credit',
        input.amountMinor,
        input.currency,
      ),
    ],
  };
  assertBalancedJournal(journal);
  return journal;
}

export function buildTransferJournal(
  input: DatedMemo & {
    fromAccountId: string;
    toAccountId: string;
    amountMinor: number;
    currency: string;
  },
): JournalDraft {
  const journal: JournalDraft = {
    date: input.date,
    memo: input.memo,
    lines: [
      createPostingLine(
        input.toAccountId,
        'debit',
        input.amountMinor,
        input.currency,
      ),
      createPostingLine(
        input.fromAccountId,
        'credit',
        input.amountMinor,
        input.currency,
      ),
    ],
  };
  assertBalancedJournal(journal);
  return journal;
}

export function buildCardPaymentJournal(
  input: DatedMemo & {
    fromAccountId: string;
    cardAccountId: string;
    amountMinor: number;
    currency: string;
  },
): JournalDraft {
  return buildTransferJournal({
    date: input.date,
    memo: input.memo,
    fromAccountId: input.fromAccountId,
    toAccountId: input.cardAccountId,
    amountMinor: input.amountMinor,
    currency: input.currency,
  });
}

export function assertSplitTotal(
  originalAmountMinor: number,
  lines: Array<Pick<Money, 'amountMinor' | 'currency'>>,
): void {
  if (!Number.isInteger(originalAmountMinor) || originalAmountMinor <= 0) {
    throw new Error('Posting amount must be a positive integer');
  }
  if (lines.length === 0) {
    throw new Error('Split lines must sum to the original amount');
  }

  const currency = lines[0]?.currency;
  const total = lines.reduce((sum, line) => {
    const amount = createMoney(line.amountMinor, line.currency);
    if (amount.currency !== currency) {
      throw new Error('Split lines must use the original currency');
    }
    if (amount.amountMinor <= 0) {
      throw new Error('Posting amount must be a positive integer');
    }
    return sum + amount.amountMinor;
  }, 0);

  if (total !== originalAmountMinor) {
    throw new Error('Split lines must sum to the original amount');
  }
}

export function buildOpeningBalanceJournal(
  input: DatedMemo & {
    accountId: string;
    equityAccountId: string;
    amountMinor: number;
    currency: string;
    accountKind: 'asset' | 'liability';
  },
): JournalDraft {
  const journal: JournalDraft = {
    date: input.date,
    memo: input.memo,
    lines:
      input.accountKind === 'asset'
        ? [
            createPostingLine(
              input.accountId,
              'debit',
              input.amountMinor,
              input.currency,
            ),
            createPostingLine(
              input.equityAccountId,
              'credit',
              input.amountMinor,
              input.currency,
            ),
          ]
        : [
            createPostingLine(
              input.equityAccountId,
              'debit',
              input.amountMinor,
              input.currency,
            ),
            createPostingLine(
              input.accountId,
              'credit',
              input.amountMinor,
              input.currency,
            ),
          ],
  };
  assertBalancedJournal(journal);
  return journal;
}

export function reverseJournal(
  journal: JournalDraft,
  date: string,
  memo: string,
): JournalDraft {
  const reversed: JournalDraft = {
    date,
    memo,
    lines: journal.lines.map((line) =>
      createPostingLine(
        line.accountId,
        line.direction === 'debit' ? 'credit' : 'debit',
        line.amount.amountMinor,
        line.amount.currency,
      ),
    ),
  };
  assertBalancedJournal(reversed);
  return reversed;
}
