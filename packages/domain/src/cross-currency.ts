import {
  createConversionSnapshot,
  convertMoney,
  type ConversionSnapshot,
} from './convert.js';
import {
  assertBalancedJournal,
  createPostingLine,
  type JournalDraft,
  type PostingLine,
} from './journal.js';
import { createMoney, type Money } from './money.js';
import type { RateRatio, RateSource } from './rate.js';

export type CrossCurrencyTransferInput = {
  date: string;
  memo: string;
  fromAccountId: string;
  toAccountId: string;
  fromAmount: Money;
  toAmount: Money;
  balancingCurrency: string;
  clearingAccountId: string;
  exchangeDifferenceIncomeAccountId: string;
  exchangeDifferenceExpenseAccountId: string;
  rate: RateRatio | null;
  source: RateSource;
  effectiveOn: string;
};

export type CrossCurrencyPosting = {
  journal: JournalDraft;
  snapshot: ConversionSnapshot;
  original: {
    from: Money;
    to: Money;
  };
};

export function buildCrossCurrencyTransferJournal(
  input: CrossCurrencyTransferInput,
): CrossCurrencyPosting {
  const fromAmount = createMoney(
    input.fromAmount.amountMinor,
    input.fromAmount.currency,
  );
  const toAmount = createMoney(
    input.toAmount.amountMinor,
    input.toAmount.currency,
  );

  if (fromAmount.currency === toAmount.currency) {
    throw new Error('Cross-currency transfer must use two currencies');
  }
  if (!input.rate) {
    throw new Error('No usable exchange rate');
  }

  const snapshot = createConversionSnapshot({
    original: fromAmount,
    targetCurrency: toAmount.currency,
    rate: input.rate,
    source: input.source,
    effectiveOn: input.effectiveOn,
  });

  const lines: PostingLine[] = [
    createPostingLine(
      input.clearingAccountId,
      'debit',
      fromAmount.amountMinor,
      fromAmount.currency,
    ),
    createPostingLine(
      input.fromAccountId,
      'credit',
      fromAmount.amountMinor,
      fromAmount.currency,
    ),
    createPostingLine(
      input.toAccountId,
      'debit',
      toAmount.amountMinor,
      toAmount.currency,
    ),
    createPostingLine(
      input.clearingAccountId,
      'credit',
      toAmount.amountMinor,
      toAmount.currency,
    ),
  ];

  const fromValue = convertMoney(
    fromAmount,
    input.balancingCurrency,
    input.rate,
  );
  const toValue = convertMoney(toAmount, input.balancingCurrency, input.rate);
  const difference = fromValue.amountMinor - toValue.amountMinor;

  if (difference > 0) {
    lines.push(
      createPostingLine(
        input.exchangeDifferenceExpenseAccountId,
        'debit',
        difference,
        input.balancingCurrency,
      ),
      createPostingLine(
        input.clearingAccountId,
        'credit',
        difference,
        input.balancingCurrency,
      ),
    );
  } else if (difference < 0) {
    const gain = -difference;
    lines.push(
      createPostingLine(
        input.clearingAccountId,
        'debit',
        gain,
        input.balancingCurrency,
      ),
      createPostingLine(
        input.exchangeDifferenceIncomeAccountId,
        'credit',
        gain,
        input.balancingCurrency,
      ),
    );
  }

  const journal: JournalDraft = {
    date: input.date,
    memo: input.memo,
    lines,
  };
  assertBalancedJournal(journal);

  return {
    journal,
    snapshot,
    original: { from: fromAmount, to: toAmount },
  };
}
