import {
  assertBalancedJournal,
  createPostingLine,
  type JournalDraft,
} from './journal.js';

type DatedMemo = {
  date: string;
  memo: string;
};

function finish(journal: JournalDraft): JournalDraft {
  assertBalancedJournal(journal);
  return journal;
}

export function buildInvestmentBuyJournal(
  input: DatedMemo & {
    settlementAccountId: string;
    investmentAccountId: string;
    amountMinor: number;
    currency: string;
  },
): JournalDraft {
  return finish({
    date: input.date,
    memo: input.memo,
    lines: [
      createPostingLine(
        input.investmentAccountId,
        'debit',
        input.amountMinor,
        input.currency,
      ),
      createPostingLine(
        input.settlementAccountId,
        'credit',
        input.amountMinor,
        input.currency,
      ),
    ],
  });
}

export function buildInvestmentSellJournal(
  input: DatedMemo & {
    settlementAccountId: string;
    investmentAccountId: string;
    gainAccountId: string;
    lossAccountId: string;
    proceedsMinor: number;
    consumedCostMinor: number;
    currency: string;
  },
): JournalDraft {
  const lines = [
    createPostingLine(
      input.settlementAccountId,
      'debit',
      input.proceedsMinor,
      input.currency,
    ),
    createPostingLine(
      input.investmentAccountId,
      'credit',
      input.consumedCostMinor,
      input.currency,
    ),
  ];
  const difference = input.proceedsMinor - input.consumedCostMinor;
  if (difference > 0) {
    lines.push(
      createPostingLine(
        input.gainAccountId,
        'credit',
        difference,
        input.currency,
      ),
    );
  } else if (difference < 0) {
    lines.push(
      createPostingLine(
        input.lossAccountId,
        'debit',
        -difference,
        input.currency,
      ),
    );
  }
  return finish({
    date: input.date,
    memo: input.memo,
    lines,
  });
}

export function buildInvestmentDividendJournal(
  input: DatedMemo & {
    settlementAccountId: string;
    incomeAccountId: string;
    amountMinor: number;
    currency: string;
  },
): JournalDraft {
  return finish({
    date: input.date,
    memo: input.memo,
    lines: [
      createPostingLine(
        input.settlementAccountId,
        'debit',
        input.amountMinor,
        input.currency,
      ),
      createPostingLine(
        input.incomeAccountId,
        'credit',
        input.amountMinor,
        input.currency,
      ),
    ],
  });
}

export function buildInvestmentFeeJournal(
  input: DatedMemo & {
    settlementAccountId: string;
    expenseAccountId: string;
    amountMinor: number;
    currency: string;
  },
): JournalDraft {
  return finish({
    date: input.date,
    memo: input.memo,
    lines: [
      createPostingLine(
        input.expenseAccountId,
        'debit',
        input.amountMinor,
        input.currency,
      ),
      createPostingLine(
        input.settlementAccountId,
        'credit',
        input.amountMinor,
        input.currency,
      ),
    ],
  });
}
