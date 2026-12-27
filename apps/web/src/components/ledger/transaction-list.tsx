import { useState } from 'react';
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
  excludedFromBudget?: boolean;
  tagIds?: string[];
};

export type TransactionTag = {
  id: string;
  name: string;
};

const selectClass =
  'min-h-11 rounded-[var(--radius-control)] border border-line bg-surface px-3 text-ink';

export function TransactionList({
  transactions,
  minorUnits,
  onReverse,
  tags = [],
  onAssignTag,
  onToggleBudget,
  readOnly = false,
}: {
  transactions: ListedTransaction[];
  minorUnits: Map<string, number>;
  onReverse: (id: string) => void;
  tags?: TransactionTag[];
  onAssignTag?: (transactionId: string, tagId: string) => void;
  onToggleBudget?: (transactionId: string, excludedFromBudget: boolean) => void;
  readOnly?: boolean;
}) {
  const [selectedTags, setSelectedTags] = useState<Record<string, string>>({});

  if (transactions.length === 0) {
    return <p className="mt-6 text-sm text-muted">No transactions yet.</p>;
  }

  return (
    <ul className="mt-6 flex flex-col gap-3">
      {transactions.map((transaction) => {
        const label = transaction.payee || transaction.kind.replace('_', ' ');
        const assigned = tags.filter((tag) =>
          transaction.tagIds?.includes(tag.id),
        );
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
              {transaction.excludedFromBudget ? ' · excluded from budget' : ''}
            </p>
            {assigned.length > 0 ? (
              <p className="text-muted">
                Tags: {assigned.map((tag) => tag.name).join(', ')}
              </p>
            ) : null}
            {transaction.reversed || readOnly ? null : (
              <div className="mt-2 flex flex-col gap-2">
                <Button
                  variant="outline"
                  onClick={() => onReverse(transaction.id)}
                >
                  Reverse {label}
                </Button>
                {onAssignTag && tags.length > 0 ? (
                  <div className="flex flex-wrap items-end gap-2">
                    <label
                      className="flex flex-col gap-2 text-sm text-ink"
                      htmlFor={`tag-${transaction.id}`}
                    >
                      Tag {label}
                      <select
                        id={`tag-${transaction.id}`}
                        className={selectClass}
                        value={selectedTags[transaction.id] ?? ''}
                        onChange={(event) =>
                          setSelectedTags((current) => ({
                            ...current,
                            [transaction.id]: event.target.value,
                          }))
                        }
                      >
                        <option value="">Choose a tag</option>
                        {tags.map((tag) => (
                          <option key={tag.id} value={tag.id}>
                            {tag.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Button
                      variant="outline"
                      onClick={() => {
                        const tagId = selectedTags[transaction.id];
                        if (tagId) {
                          onAssignTag(transaction.id, tagId);
                        }
                      }}
                    >
                      Assign tag to {label}
                    </Button>
                  </div>
                ) : null}
                {onToggleBudget ? (
                  <Button
                    variant="outline"
                    onClick={() =>
                      onToggleBudget(
                        transaction.id,
                        !transaction.excludedFromBudget,
                      )
                    }
                  >
                    {transaction.excludedFromBudget
                      ? `Include ${label} in budget`
                      : `Exclude ${label} from budget`}
                  </Button>
                ) : null}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
