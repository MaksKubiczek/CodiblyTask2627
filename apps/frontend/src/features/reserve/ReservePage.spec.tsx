import { screen } from '@testing-library/react';
import { ApiError, api } from '../../api/client';
import type { Charger, Reservation } from '../../api/types';
import { renderWithI18n } from '../../test/render';
import { ReservePage } from './ReservePage';

const chargers: Charger[] = [
  { id: 'c1', code: 'LDN-01', name: "King's Cross", address: 'York Way', city: 'London', latitude: 0, longitude: 0, powerKw: 150, connectorType: 'CCS' },
  { id: 'c2', code: 'MAN-01', name: 'Piccadilly', address: 'Store Street', city: 'Manchester', latitude: 0, longitude: 0, powerKw: 22, connectorType: 'TYPE2' },
];

// 10:00 two days from now: always in the future and never crossing midnight, whenever the test runs.
const start = new Date();
start.setDate(start.getDate() + 2);
start.setHours(10, 0, 0, 0);
const draft = { startsAt: start.toISOString(), hours: 2 };

function mockApi() {
  vi.spyOn(api, 'getChargers').mockResolvedValue(chargers);
  vi.spyOn(api, 'getOccupancy').mockResolvedValue({ chargerId: 'c1', from: '', to: '', reserved: [] });
  vi.spyOn(api, 'getMyReservations').mockResolvedValue([]);
}

describe('ReservePage', () => {
  it('books the selected charger for the pre-filled window', async () => {
    mockApi();
    const created = {
      id: 'r1',
      charger: { id: 'c2', code: 'MAN-01', name: 'Piccadilly', city: 'Manchester' },
      startsAt: draft.startsAt,
      endsAt: new Date(start.getTime() + 2 * 3_600_000).toISOString(),
    } as Reservation;
    const create = vi.spyOn(api, 'createReservation').mockResolvedValue(created);
    const { user } = renderWithI18n(<ReservePage draft={draft} onShowReservations={vi.fn()} />);

    await user.click(await screen.findByRole('radio', { name: /MAN-01/ }));
    await user.click(screen.getByRole('button', { name: 'Book' }));

    expect(create).toHaveBeenCalledWith({ chargerId: 'c2', startsAt: draft.startsAt, hours: 2 });
    expect(await screen.findByText(/Booked MAN-01 Piccadilly/)).toBeInTheDocument();
  });

  it('explains a taken slot and lists the conflicting bookings', async () => {
    mockApi();
    vi.spyOn(api, 'createReservation').mockRejectedValue(
      new ApiError(409, 'SLOT_TAKEN', 'taken', { conflicts: [{ startsAt: draft.startsAt, endsAt: new Date(start.getTime() + 3_600_000).toISOString() }] }),
    );
    const { user } = renderWithI18n(<ReservePage draft={draft} onShowReservations={vi.fn()} />);

    await user.click(await screen.findByRole('button', { name: 'Book' }));

    expect(await screen.findByText('This charger is already booked at that time. Choose another time or charger.')).toBeInTheDocument();
    expect(screen.getByText('Already booked:').nextElementSibling?.children).toHaveLength(1);
  });

  it('rejects a start in the past without calling the API', async () => {
    mockApi();
    const create = vi.spyOn(api, 'createReservation');
    const past = new Date(Math.floor((Date.now() - 3_600_000) / 900_000) * 900_000).toISOString();
    const { user } = renderWithI18n(<ReservePage draft={{ startsAt: past, hours: 1 }} onShowReservations={vi.fn()} />);

    await user.click(await screen.findByRole('button', { name: 'Book' }));

    expect(screen.getByRole('alert')).toHaveTextContent('A reservation cannot start in the past.');
    expect(create).not.toHaveBeenCalled();
  });

  it('shows booked slots and the user’s own booking in the calendar', async () => {
    mockApi();
    const mineRange = { startsAt: draft.startsAt, endsAt: new Date(start.getTime() + 3_600_000).toISOString() };
    const otherRange = { startsAt: new Date(start.getTime() + 3 * 3_600_000).toISOString(), endsAt: new Date(start.getTime() + 4 * 3_600_000).toISOString() };
    vi.spyOn(api, 'getOccupancy').mockResolvedValue({ chargerId: 'c1', from: '', to: '', reserved: [mineRange, otherRange] });
    vi.spyOn(api, 'getMyReservations').mockResolvedValue([
      { id: 'r1', charger: { id: 'c1', code: 'LDN-01', name: '', city: '' }, ...mineRange, hours: 1, status: 'ACTIVE', state: 'UPCOMING', createdAt: '', cancelledAt: null },
    ]);
    const { container } = renderWithI18n(<ReservePage draft={draft} onShowReservations={vi.fn()} />);

    await screen.findByRole('radio', { name: /LDN-01/ });
    await vi.waitFor(() => expect(container.querySelectorAll('.calendar-block.block-mine')).toHaveLength(1));
    expect(container.querySelectorAll('.calendar-block.block-booked')).toHaveLength(1);
    expect(container.querySelectorAll('.calendar-block.block-selection')).toHaveLength(1);
  });
});
