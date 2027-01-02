import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { AllocationChart, BarChart, LineChart, niceScale } from './chart';

afterEach(cleanup);

const format = (value: number) => `${value} units`;
const points = [
  { label: 'Jan', value: 40 },
  { label: 'Feb', value: -10 },
  { label: 'Mar', value: 30 },
];

test.each([
  ['bar', BarChart],
  ['line', LineChart],
] as const)(
  'the %s chart has a summary and a table of its values',
  (_, Chart) => {
    render(<Chart title="Net flow" points={points} format={format} />);

    expect(
      screen.getByRole('img', {
        name: 'Net flow. 3 values from Jan to Mar. Lowest -10 units in Feb, highest 40 units in Jan.',
      }),
    ).toBeInTheDocument();
    const table = screen.getByRole('table', { hidden: true });
    expect(within(table).getAllByRole('row', { hidden: true })).toHaveLength(4);
    expect(table).toHaveTextContent('-10 units');
  },
);

test.each([
  ['bar', BarChart],
  ['line', LineChart],
  ['allocation', AllocationChart],
] as const)('the %s chart draws nothing without data', (_, Chart) => {
  const { rerender } = render(
    <Chart title="Net flow" points={[]} format={format} />,
  );
  expect(screen.getByText('Nothing to show yet.')).toBeInTheDocument();
  expect(screen.queryByRole('img')).toBeNull();

  rerender(<Chart title="Net flow" points={null} format={format} />);
  expect(screen.getByText('This data is unavailable.')).toBeInTheDocument();
  expect(screen.queryByRole('img')).toBeNull();
});

test('an allocation names every part with its value and share', () => {
  render(
    <AllocationChart
      title="Mix"
      points={[
        { label: 'Cash', value: 25 },
        { label: 'Funds', value: 75 },
      ]}
      format={format}
    />,
  );

  expect(
    screen.getByRole('img', { name: 'Mix. Cash 25%, Funds 75%.' }),
  ).toBeInTheDocument();
  const [cash, funds] = screen.getAllByRole('listitem');
  expect(cash).toHaveTextContent('Cash25 units25%');
  expect(funds).toHaveTextContent('Funds75 units75%');
});

test('an allocation folds parts after the fifth into Other', () => {
  render(
    <AllocationChart
      title="Mix"
      points={['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((label) => ({
        label,
        value: 10,
      }))}
      format={format}
    />,
  );

  const items = screen.getAllByRole('listitem');
  expect(items).toHaveLength(6);
  expect(items[5]).toHaveTextContent('Other20 units');
});

test('an allocation has no shares for a negative part or a zero total', () => {
  const { rerender } = render(
    <AllocationChart title="Mix" points={points} format={format} />,
  );
  expect(screen.getByText('This data is unavailable.')).toBeInTheDocument();

  rerender(
    <AllocationChart
      title="Mix"
      points={[{ label: 'Cash', value: 0 }]}
      format={format}
    />,
  );
  expect(screen.getByText('Nothing to show yet.')).toBeInTheDocument();
});

test.each([
  [0, 93, [0, 50, 100]],
  [-10, 40, [-20, 0, 20, 40]],
  [0, 0, [0]],
  [7, 7, [0, 2, 4, 6, 8]],
])('the scale for %i to %i uses round steps', (min, max, ticks) => {
  const scale = niceScale(min, max);
  expect(scale.ticks).toEqual(ticks);
  expect(scale.high).toBeGreaterThan(scale.low);
});
