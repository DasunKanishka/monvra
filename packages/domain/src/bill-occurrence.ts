export type OccurrenceStatus = 'unpaid' | 'paid' | 'skipped';

export type LinkedTransactionStatus = 'draft' | 'posted' | 'reversed';

export type LinkedTransaction = {
  id: string;
  status: LinkedTransactionStatus;
};

export type OccurrenceLinkInput = {
  skipped: boolean;
  linkedTransaction: LinkedTransaction | null;
};

export type OccurrenceMutation = {
  status: OccurrenceStatus;
  journal: null;
  balanceDeltaMinor: 0;
};

export function occurrenceStatus(input: OccurrenceLinkInput): OccurrenceStatus {
  if (input.skipped) {
    return 'skipped';
  }
  if (input.linkedTransaction?.status === 'posted') {
    return 'paid';
  }
  return 'unpaid';
}

export function linkOccurrence(input: OccurrenceLinkInput): OccurrenceMutation {
  if (!input.linkedTransaction || input.linkedTransaction.status !== 'posted') {
    throw new Error('Occurrence can link only to a posted transaction');
  }
  return {
    status: 'paid',
    journal: null,
    balanceDeltaMinor: 0,
  };
}

export function skipOccurrence(): OccurrenceMutation {
  return {
    status: 'skipped',
    journal: null,
    balanceDeltaMinor: 0,
  };
}
