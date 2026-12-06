import { screen } from '@testing-library/react';
import { ApiError, api } from '../../api/client';
import type { Reservation } from '../../api/types';
import { renderWithI18n } from '../../test/render';
import { ReservationsPage } from './ReservationsPage';

const base: Reservation = {
  id: 'r1',
  charger: { id: 'c1', code: 'LDN-01-2', number: 2, stationCode: 'LDN-01', name: "King's Cross", city: 'London' },
  startsAt: '2026-12-05T04:00:00.000Z',
  endsAt: '2026-12-05T07:00:00.000Z',
  hours: 3,
  status: 'ACTIVE',
  state: 'UPCOMING',
  createdAt: '2026-12-04T10:00:00.000Z',
  cancelledAt: null,
  contact: { email: null, phone: null },
};

describe('ReservationsPage', () => {
  it('lists upcoming reservations and history separately', async () => {
    vi.spyOn(api, 'getMyReservations').mockResolvedValue([
      { ...base, id: 'old', state: 'COMPLETED', startsAt: '2026-12-01T10:00:00.000Z', endsAt: '2026-12-01T11:00:00.000Z' },
      base,
    ]);
    renderWithI18n(<ReservationsPage onBook={vi.fn()} onChange={vi.fn()} />);

    const [upcoming, history] = await screen.findAllByRole('list');
    expect(upcoming).toHaveTextContent('Upcoming');
    expect(upcoming).toHaveTextContent('Sat 5 Dec, 04:00 – 07:00');
    expect(history).toHaveTextContent('Completed');
    expect(screen.getAllByRole('button', { name: 'Cancel' })).toHaveLength(1);
  });

  it('cancels after confirmation and reloads the list', async () => {
    const list = vi
      .spyOn(api, 'getMyReservations')
      .mockResolvedValueOnce([base])
      .mockResolvedValueOnce([{ ...base, status: 'CANCELLED', state: 'CANCELLED' }]);
    const cancel = vi.spyOn(api, 'cancelReservation').mockResolvedValue({ ...base, status: 'CANCELLED', state: 'CANCELLED' });
    const { user } = renderWithI18n(<ReservationsPage onBook={vi.fn()} onChange={vi.fn()} />);

    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Cancel this reservation?' });
    expect(dialog).toHaveTextContent("King's Cross · Point 2, London");
    expect(dialog).toHaveTextContent('Sat 5 Dec, 04:00 – 07:00');
    // The safe choice has the focus: Enter does not cancel by accident.
    expect(screen.getByRole('button', { name: 'Keep it' })).toHaveFocus();
    expect(cancel).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Yes, cancel it' }));

    expect(cancel).toHaveBeenCalledWith('r1');
    expect(await screen.findByText('Cancelled')).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('does nothing when the user does not confirm', async () => {
    vi.spyOn(api, 'getMyReservations').mockResolvedValue([base]);
    const cancel = vi.spyOn(api, 'cancelReservation');
    const { user } = renderWithI18n(<ReservationsPage onBook={vi.fn()} onChange={vi.fn()} />);

    const cancelButton = await screen.findByRole('button', { name: 'Cancel' });
    await user.click(cancelButton);
    await user.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    // Focus goes back to where the user was.
    expect(cancelButton).toHaveFocus();

    await user.click(cancelButton);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(cancel).not.toHaveBeenCalled();
  });

  it('warns that cancelling an ongoing reservation ends it now', async () => {
    vi.spyOn(api, 'getMyReservations').mockResolvedValue([{ ...base, state: 'ONGOING' }]);
    const { user } = renderWithI18n(<ReservationsPage onBook={vi.fn()} onChange={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Charging is in progress');
  });

  it('refreshes the list when the reservation ended in the meantime', async () => {
    const list = vi
      .spyOn(api, 'getMyReservations')
      .mockResolvedValueOnce([base])
      .mockResolvedValueOnce([{ ...base, state: 'COMPLETED' }]);
    vi.spyOn(api, 'cancelReservation').mockRejectedValue(new ApiError(409, 'RESERVATION_ENDED', 'ended'));
    const { user } = renderWithI18n(<ReservationsPage onBook={vi.fn()} onChange={vi.fn()} />);

    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Yes, cancel it' }));

    expect(await screen.findByText(/already ended/)).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('shows placeholder rows under the page title while loading', async () => {
    let finish: (value: Reservation[]) => void = () => {};
    vi.spyOn(api, 'getMyReservations').mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderWithI18n(<ReservationsPage onBook={vi.fn()} onChange={vi.fn()} />);

    expect(screen.getByRole('heading', { name: 'My reservations' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');

    finish([base]);
    expect(await screen.findByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('invites to book when there are no reservations', async () => {
    vi.spyOn(api, 'getMyReservations').mockResolvedValue([]);
    const onBook = vi.fn();
    const { user } = renderWithI18n(<ReservationsPage onBook={onBook} onChange={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'Book a charger' }));
    expect(onBook).toHaveBeenCalled();
  });

  it('offers to change an upcoming reservation and shows its contact details', async () => {
    const withContact = { ...base, contact: { email: 'maks@example.com', phone: '+447700900123' } };
    vi.spyOn(api, 'getMyReservations').mockResolvedValue([withContact]);
    const onChange = vi.fn();
    const { user } = renderWithI18n(<ReservationsPage onBook={vi.fn()} onChange={onChange} />);

    expect(await screen.findByText('✉ maks@example.com · ☎ +447700900123')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Change' }));
    expect(onChange).toHaveBeenCalledWith(withContact);
  });

  it('does not offer to change a reservation in progress', async () => {
    vi.spyOn(api, 'getMyReservations').mockResolvedValue([{ ...base, state: 'ONGOING' }]);
    renderWithI18n(<ReservationsPage onBook={vi.fn()} onChange={vi.fn()} />);
    expect(await screen.findByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change' })).not.toBeInTheDocument();
  });
});
