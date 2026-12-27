export type InvoiceLine = {
  amountMinor: number;
};

export type InvoicePaymentMatchInput = {
  invoiceTotalMinor: number;
  invoiceCurrency: string;
  postedAmountMinor: number;
  postedCurrency: string;
  postedKind: 'income' | 'expense' | 'transfer' | 'refund' | 'opening_balance';
  reversed: boolean;
};

export function invoiceTotalMinor(lines: InvoiceLine[]): number {
  if (lines.length === 0) {
    throw new Error('Invoice must have at least one line');
  }
  let total = 0;
  for (const line of lines) {
    if (!Number.isInteger(line.amountMinor) || line.amountMinor <= 0) {
      throw new Error('Invoice lines must use integer minor units');
    }
    total += line.amountMinor;
    if (!Number.isSafeInteger(total)) {
      throw new Error('Invoice total exceeds safe integer range');
    }
  }
  return total;
}

export function invoicePaymentMatches(
  input: InvoicePaymentMatchInput,
): boolean {
  return (
    !input.reversed &&
    input.postedKind === 'income' &&
    input.postedAmountMinor === input.invoiceTotalMinor &&
    input.postedCurrency === input.invoiceCurrency
  );
}
