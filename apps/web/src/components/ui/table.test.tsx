import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { Table, TableCell, TableHeader } from './table';

afterEach(cleanup);

function renderTable() {
  render(
    <Table label="Recent entries">
      <thead>
        <tr>
          <TableHeader>Entry</TableHeader>
          <TableHeader numeric>Amount</TableHeader>
        </tr>
      </thead>
      <tbody>
        <tr>
          <TableCell>Groceries</TableCell>
          <TableCell numeric>12.00</TableCell>
        </tr>
      </tbody>
    </Table>,
  );
}

test('amounts are right-aligned with tabular numbers', () => {
  renderTable();

  expect(screen.getByRole('columnheader', { name: 'Amount' })).toHaveClass(
    'text-right',
  );
  expect(screen.getByRole('cell', { name: '12.00' })).toHaveClass(
    'text-right',
    'tabular-nums',
    'whitespace-nowrap',
  );
  expect(screen.getByRole('cell', { name: 'Groceries' })).not.toHaveClass(
    'text-right',
  );
});

test('column headers name their column', () => {
  renderTable();

  for (const header of screen.getAllByRole('columnheader')) {
    expect(header).toHaveAttribute('scope', 'col');
  }
});

test('the table sits in a named scroll area the keyboard can reach', () => {
  renderTable();

  const region = screen.getByRole('region', { name: 'Recent entries' });
  expect(region).toHaveClass('overflow-x-auto');
  expect(region).toHaveAttribute('tabindex', '0');
  expect(region).toContainElement(screen.getByRole('table'));
});
