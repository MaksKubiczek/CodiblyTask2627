import { screen } from '@testing-library/react';
import { useState } from 'react';
import { renderWithI18n } from '../test/render';
import { ConfirmDialog, DialogDetails } from './ConfirmDialog';

function Harness({ pending = false, onConfirm = vi.fn() }: { pending?: boolean; onConfirm?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      <ConfirmDialog
        open={open}
        title="Book it?"
        confirmLabel="Confirm"
        pendingLabel="Booking…"
        cancelLabel="Back"
        pending={pending}
        onConfirm={onConfirm}
        onCancel={() => setOpen(false)}
      >
        <DialogDetails rows={[['Charger', 'LDN-01']]} />
      </ConfirmDialog>
    </>
  );
}

describe('ConfirmDialog', () => {
  it('is a labelled modal dialog with the details and the focus on the confirm button', async () => {
    const { user } = renderWithI18n(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open' }));

    const dialog = screen.getByRole('dialog', { name: 'Book it?' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleDescription(/LDN-01/);
    expect(screen.getByRole('button', { name: 'Confirm' })).toHaveFocus();
  });

  it('keeps Tab inside the dialog', async () => {
    const { user } = renderWithI18n(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Open' }));

    await user.tab();
    expect(screen.getByRole('button', { name: 'Back' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Confirm' })).toHaveFocus();
  });

  it('closes on Escape and on a click outside, and gives the focus back', async () => {
    const { user } = renderWithI18n(<Harness />);
    const open = screen.getByRole('button', { name: 'Open' });

    await user.click(open);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(open).toHaveFocus();

    await user.click(open);
    await user.click(document.querySelector('.dialog-backdrop')!);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('cannot be dismissed or confirmed again while the action runs', async () => {
    const onConfirm = vi.fn();
    const { user } = renderWithI18n(<Harness pending onConfirm={onConfirm} />);
    await user.click(screen.getByRole('button', { name: 'Open' }));

    expect(screen.getByRole('button', { name: 'Booking…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-busy', 'true');
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
