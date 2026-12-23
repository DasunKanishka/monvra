import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { TransactionList } from './transaction-list';

afterEach(() => {
  cleanup();
});

test('lists posted original amounts and offers reversal', async () => {
  const user = userEvent.setup();
  const onReverse = vi.fn();

  render(
    <TransactionList
      transactions={[
        {
          id: 'txn-1',
          kind: 'expense',
          accountName: 'Cash tin',
          originalAmountMinor: 250000,
          originalCurrency: 'LKR',
          payee: 'Market',
          reversed: false,
        },
      ]}
      minorUnits={new Map([['LKR', 2]])}
      onReverse={onReverse}
    />,
  );

  expect(screen.getByText('Market')).toBeInTheDocument();
  expect(screen.getByText(/2500\.00 LKR/)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Reverse Market' }));
  expect(onReverse).toHaveBeenCalledWith('txn-1');
});
