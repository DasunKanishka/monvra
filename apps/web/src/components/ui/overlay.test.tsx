import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useState } from 'react';
import { afterEach, beforeAll, expect, test } from 'vitest';
import { Drawer, Modal } from './overlay';

// jsdom has no showModal. The gallery end-to-end test covers what the browser
// adds: the first focus, Escape, and the inert page behind.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
});
afterEach(cleanup);

function Example({ Overlay }: { Overlay: typeof Modal }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <Overlay
        open={open}
        onClose={() => setOpen(false)}
        title="Edit entry"
        actions={<button type="button">Save</button>}
      >
        <input aria-label="Name" />
        <input aria-label="File" type="file" />
        <div hidden>
          <button type="button">Hidden</button>
        </div>
      </Overlay>
    </>
  );
}

test.each([
  ['modal', Modal],
  ['drawer', Drawer],
] as const)(
  'the %s traps Tab, closes, and returns focus',
  async (_, Overlay) => {
    const user = userEvent.setup();
    render(
      <StrictMode>
        <Example Overlay={Overlay} />
      </StrictMode>,
    );
    expect(screen.queryByRole('dialog')).toBeNull();

    const opener = screen.getByRole('button', { name: 'Open' });
    await user.click(opener);
    const dialog = screen.getByRole('dialog', { name: 'Edit entry' });
    expect(dialog).toHaveClass('border-outline-variant', 'bg-surface');

    const close = screen.getByRole('button', { name: 'Close' });
    const save = screen.getByRole('button', { name: 'Save' });
    save.focus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(save).toHaveFocus();

    await user.click(close);
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(opener).toHaveFocus());
  },
);

test('Escape closes the dialog, but cancelling a file picker does not', async () => {
  const user = userEvent.setup();
  render(<Example Overlay={Modal} />);
  await user.click(screen.getByRole('button', { name: 'Open' }));

  fireEvent(
    screen.getByLabelText('File'),
    new Event('cancel', { bubbles: true }),
  );
  expect(screen.getByRole('dialog')).toBeInTheDocument();

  fireEvent(
    screen.getByRole('dialog'),
    new Event('cancel', { cancelable: true }),
  );
  expect(screen.queryByRole('dialog')).toBeNull();
});
