import { Button } from '../ui/button';
import { formatMinor } from './money';

export type ListedTransaction = {
  id: string;
  kind: string;
  accountName: string;
  originalAmountMinor: number;
  originalCurrency: string;
  payee: string;
  reversed: boolean;
};

export function TransactionList({
  transactions,
  minorUnits,
  onReverse,
}: {
  transactions: ListedTransaction[];
  minorUnits: Map<string, number>;
  onReverse: (id: string) => void;
}) {
  if (transactions.length === 0) {
    return <p className="mt-6 text-sm text-muted">No transactions yet.</p>;
  }

  return (
    <ul className="mt-6 flex flex-col gap-3">
      {transactions.map((transaction) => {
        const label = transaction.payee || transaction.kind.replace('_', ' ');
        return (
          <li
            key={transaction.id}
            className="border-t border-line pt-3 text-sm"
          >
            <p className="font-medium text-ink">{label}</p>
            <p className="text-muted">
              {transaction.kind.replace('_', ' ')} · {transaction.accountName} ·{' '}
              {formatMinor(
                transaction.originalAmountMinor,
                minorUnits.get(transaction.originalCurrency) ?? 2,
              )}{' '}
              {transaction.originalCurrency}
              {transaction.reversed ? ' · reversed' : ''}
            </p>
            {transaction.reversed ? null : (
              <Button
                variant="outline"
                className="mt-2"
                onClick={() => onReverse(transaction.id)}
              >
                Reverse {label}
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
