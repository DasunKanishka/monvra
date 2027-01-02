import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test } from 'vitest';
import { ToastProvider, useToast } from './toast';

afterEach(cleanup);

function Example() {
  const showToast = useToast();
  return (
    <>
      <button type="button" onClick={() => showToast('Entry saved', 'success')}>
        Save
      </button>
      <button type="button" onClick={() => showToast('Near limit', 'warning')}>
        Warn
      </button>
      <button type="button" onClick={() => showToast('Not saved', 'error')}>
        Fail
      </button>
      <button type="button" onClick={() => showToast('Copied')}>
        Copy
      </button>
    </>
  );
}

test('a toast is announced from a live region that was already there', async () => {
  render(
    <ToastProvider>
      <Example />
    </ToastProvider>,
  );
  const region = screen.getByRole('status');
  expect(region).toBeEmptyDOMElement();

  const save = screen.getByRole('button', { name: 'Save' });
  await userEvent.click(save);

  expect(region).toHaveTextContent('Entry saved');
  expect(save).toHaveFocus();
});

test.each([
  ['Save', 'Entry saved', 'bg-success-container'],
  ['Warn', 'Near limit', 'bg-warning-container'],
  ['Fail', 'Not saved', 'bg-error-container'],
  ['Copy', 'Copied', 'bg-surface-container-high'],
])('%s uses its status colours', async (button, message, fill) => {
  render(
    <ToastProvider>
      <Example />
    </ToastProvider>,
  );

  await userEvent.click(screen.getByRole('button', { name: button }));

  expect(screen.getByText(message).parentElement).toHaveClass(fill);
});

test('each toast is dismissed on its own', async () => {
  render(
    <ToastProvider>
      <Example />
    </ToastProvider>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await userEvent.click(screen.getByRole('button', { name: 'Fail' }));

  await userEvent.click(
    screen.getByRole('button', { name: 'Dismiss: Entry saved' }),
  );

  expect(screen.queryByText('Entry saved')).toBeNull();
  expect(screen.getByText('Not saved')).toBeInTheDocument();
});
