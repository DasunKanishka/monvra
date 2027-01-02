import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test } from 'vitest';
import { Checkbox, ChoiceGroup, Radio } from './choice';
import { Input } from './input';
import { Select } from './select';
import { Textarea } from './textarea';

afterEach(cleanup);

const fields = [
  ['Input', (props: object) => <Input id="field" label="Amount" {...props} />],
  [
    'Select',
    (props: object) => (
      <Select id="field" label="Amount" {...props}>
        <option value="1">One</option>
      </Select>
    ),
  ],
  [
    'Textarea',
    (props: object) => <Textarea id="field" label="Amount" {...props} />,
  ],
] as const;

describe.each(fields)('%s', (_name, field) => {
  test('has a visible label, a 44px height, and no error by default', () => {
    render(field({}));

    expect(screen.getByText('Amount')).toBeVisible();
    const control = screen.getByLabelText('Amount');
    expect(control).toHaveClass('min-h-11');
    expect(control).not.toHaveAttribute('aria-invalid');
    expect(control).not.toHaveAttribute('aria-describedby');
  });

  test('describes itself with its hint and error', () => {
    render(field({ hint: 'In rupees.', error: 'Enter an amount.' }));

    const control = screen.getByLabelText('Amount');
    expect(control).toBeInvalid();
    expect(control).toHaveAccessibleName('Amount');
    expect(control).toHaveAccessibleDescription('In rupees. Enter an amount.');
  });

  test('keeps a description the caller supplies', () => {
    render(
      <>
        <p id="note">Shared note.</p>
        {field({ 'aria-describedby': 'note', hint: 'In rupees.' })}
      </>,
    );

    expect(screen.getByLabelText('Amount')).toHaveAccessibleDescription(
      'Shared note. In rupees.',
    );
  });
});

describe('Checkbox', () => {
  test('toggles from its label and describes itself', async () => {
    render(
      <Checkbox
        label="Revoke other sessions"
        hint="You stay signed in here."
        error="Choose an option."
      />,
    );

    const box = screen.getByRole('checkbox', { name: 'Revoke other sessions' });
    expect(box).toBeInvalid();
    expect(box).toHaveAccessibleDescription(
      'You stay signed in here. Choose an option.',
    );
    await userEvent.click(screen.getByText('Revoke other sessions'));
    expect(box).toBeChecked();
  });
});

describe('ChoiceGroup', () => {
  test('names and describes its radios, which arrow keys move between', async () => {
    const user = userEvent.setup();
    render(
      <ChoiceGroup
        legend="Payoff order"
        hint="Changes the plan only."
        error="Choose an order."
      >
        <Radio name="order" value="snowball" label="Snowball" defaultChecked />
        <Radio name="order" value="avalanche" label="Avalanche" />
      </ChoiceGroup>,
    );

    expect(
      screen.getByRole('group', { name: 'Payoff order' }),
    ).toHaveAccessibleDescription('Changes the plan only. Choose an order.');
    await user.tab();
    expect(screen.getByRole('radio', { name: 'Snowball' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('radio', { name: 'Avalanche' })).toBeChecked();
  });
});
