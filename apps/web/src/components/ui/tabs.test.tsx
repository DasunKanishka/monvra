import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test } from 'vitest';
import { Tabs } from './tabs';

afterEach(cleanup);

const tabs = [
  { id: 'daily', label: 'Daily', content: 'Daily view' },
  { id: 'weekly', label: 'Weekly', content: 'Weekly view' },
  { id: 'monthly', label: 'Monthly', content: 'Monthly view' },
];

const tab = (name: string) => screen.getByRole('tab', { name });

function expectSelected(name: string) {
  expect(tab(name)).toHaveAttribute('aria-selected', 'true');
  expect(screen.getAllByRole('tab', { selected: true })).toHaveLength(1);
  expect(screen.getByRole('tabpanel', { name })).toHaveTextContent(
    `${name} view`,
  );
}

test('the first tab is selected and linked to the only visible panel', () => {
  render(<Tabs label="Horizon" tabs={tabs} />);

  expect(screen.getByRole('tablist', { name: 'Horizon' })).toBeVisible();
  expectSelected('Daily');
  expect(tab('Daily')).toHaveAttribute(
    'aria-controls',
    screen.getByRole('tabpanel').id,
  );
});

test('a click selects a tab', async () => {
  render(<Tabs label="Horizon" tabs={tabs} />);

  await userEvent.click(tab('Weekly'));

  expectSelected('Weekly');
});

test('arrow keys, Home, and End move focus and selection, and wrap', async () => {
  const user = userEvent.setup();
  render(<Tabs label="Horizon" tabs={tabs} />);

  await user.tab();
  expect(tab('Daily')).toHaveFocus();

  for (const [key, name] of [
    ['{ArrowRight}', 'Weekly'],
    ['{End}', 'Monthly'],
    ['{ArrowRight}', 'Daily'],
    ['{ArrowLeft}', 'Monthly'],
    ['{Home}', 'Daily'],
  ] as const) {
    await user.keyboard(key);
    expect(tab(name)).toHaveFocus();
    expectSelected(name);
  }
});

test('a browser shortcut that uses an arrow key does not change the tab', async () => {
  const user = userEvent.setup();
  render(<Tabs label="Horizon" tabs={tabs} />);

  await user.tab();
  await user.keyboard('{Alt>}{ArrowRight}{/Alt}');

  expectSelected('Daily');
});

test('Tab leaves the tab list for the selected panel', async () => {
  const user = userEvent.setup();
  render(<Tabs label="Horizon" tabs={tabs} />);

  await user.tab();
  await user.tab();

  expect(screen.getByRole('tabpanel', { name: 'Daily' })).toHaveFocus();
});

test('two sets of tabs with the same ids stay separate', () => {
  render(
    <>
      <Tabs label="One" tabs={tabs} />
      <Tabs label="Two" tabs={tabs} />
    </>,
  );

  const ids = screen.getAllByRole('tab').map((element) => element.id);
  expect(new Set(ids).size).toBe(6);
});
