import { screen, within } from '@testing-library/react';
import { ApiError, api } from '../../api/client';
import type { Charger, Reservation } from '../../api/types';
import { renderWithI18n } from '../../test/render';
import { ReservePage } from './ReservePage';

const chargers: Charger[] = [
  { id: 'c0', code: 'LDN-00', name: 'Closed', address: 'Somewhere', city: 'London', latitude: 0, longitude: 0, powerKw: 50, connectorType: 'CCS', status: 'OUT_OF_SERVICE' },
  { id: 'c1', code: 'LDN-01', name: "King's Cross", address: 'York Way', city: 'London', latitude: 0, longitude: 0, powerKw: 150, connectorType: 'CCS', status: 'AVAILABLE' },
  { id: 'c2', code: 'MAN-01', name: 'Piccadilly', address: 'Store Street', city: 'Manchester', latitude: 0, longitude: 0, powerKw: 22, connectorType: 'TYPE2', status: 'AVAILABLE' },
];

// 10:00 two days from now: always in the future and never crossing midnight, whenever the test runs.
const start = new Date();
start.setDate(start.getDate() + 2);
start.setHours(10, 0, 0, 0);
const draft = { startsAt: start.toISOString(), hours: 2 };
const params = { start: draft.startsAt, hours: draft.hours };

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
    const { user } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

    await user.click(await screen.findByRole('radio', { name: /MAN-01/ }));
    await user.click(screen.getByRole('button', { name: 'Book' }));
    await user.click(await screen.findByRole('button', { name: 'Confirm booking' }));

    expect(create).toHaveBeenCalledWith({ chargerId: 'c2', startsAt: draft.startsAt, hours: 2 }, expect.any(String));
    expect(await screen.findByText(/Booked MAN-01 Piccadilly/)).toBeInTheDocument();
  });

  it('does not offer an out-of-service charger', async () => {
    mockApi();
    renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);
    const closed = await screen.findByRole('radio', { name: /LDN-00/ });
    expect(closed).toBeDisabled();
    expect(screen.getByRole('radio', { name: /LDN-01/ })).toBeChecked();
    expect(within(closed.closest('label')!).getByText('Out of service')).toBeInTheDocument();
  });

  it('sends one booking for a double click', async () => {
    mockApi();
    let finish: (value: Reservation) => void = () => {};
    const create = vi.spyOn(api, 'createReservation').mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const { user } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

    const book = await screen.findByRole('button', { name: 'Book' });
    await user.dblClick(book);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    await user.dblClick(screen.getByRole('button', { name: 'Confirm booking' }));
    finish({ ...({} as Reservation), charger: { id: 'c1', code: 'LDN-01', name: '', city: '' }, startsAt: draft.startsAt, endsAt: draft.startsAt });

    expect(create).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Booked LDN-01/)).toBeInTheDocument();
  });

  it('repeats a failed attempt with the same idempotency key and uses a new one after a change', async () => {
    mockApi();
    const create = vi.spyOn(api, 'createReservation').mockRejectedValue(new ApiError(0, 'NETWORK_ERROR', 'offline'));
    const { user } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

    const book = await screen.findByRole('button', { name: 'Book' });
    await user.click(book);
    await user.click(await screen.findByRole('button', { name: 'Confirm booking' }));
    await screen.findByText(/Cannot reach the server/);
    await user.click(book);
    await user.click(await screen.findByRole('button', { name: 'Confirm booking' }));
    expect(create.mock.calls[1][1]).toBe(create.mock.calls[0][1]);

    await user.selectOptions(screen.getByLabelText('Duration'), '3');
    await user.click(book);
    await user.click(await screen.findByRole('button', { name: 'Confirm booking' }));
    expect(create.mock.calls[2][1]).not.toBe(create.mock.calls[0][1]);
  });

  it('suggests free chargers when the slot is taken and switches to one', async () => {
    mockApi();
    vi.spyOn(api, 'createReservation').mockRejectedValue(new ApiError(409, 'SLOT_TAKEN', 'taken', { conflicts: [] }));
    const availability = vi.spyOn(api, 'getAvailability').mockResolvedValue({
      startsAt: draft.startsAt,
      endsAt: draft.startsAt,
      chargers: [
        { chargerId: 'c0', code: 'LDN-00', available: false, reason: 'OUT_OF_SERVICE' },
        { chargerId: 'c1', code: 'LDN-01', available: false, reason: 'RESERVED' },
        { chargerId: 'c2', code: 'MAN-01', available: true, reason: null },
      ],
    });
    const { user } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

    await user.click(await screen.findByRole('button', { name: 'Book' }));
    await user.click(await screen.findByRole('button', { name: 'Confirm booking' }));

    expect(availability).toHaveBeenCalledWith(draft.startsAt, 2);
    await user.click(await screen.findByRole('button', { name: 'MAN-01' }));
    expect(screen.getByRole('radio', { name: /MAN-01/ })).toBeChecked();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('explains a taken slot and lists the conflicting bookings', async () => {
    mockApi();
    vi.spyOn(api, 'getAvailability').mockResolvedValue({ startsAt: '', endsAt: '', chargers: [] });
    vi.spyOn(api, 'createReservation').mockRejectedValue(
      new ApiError(409, 'SLOT_TAKEN', 'taken', { conflicts: [{ startsAt: draft.startsAt, endsAt: new Date(start.getTime() + 3_600_000).toISOString() }] }),
    );
    const { user } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

    await user.click(await screen.findByRole('button', { name: 'Book' }));
    await user.click(await screen.findByRole('button', { name: 'Confirm booking' }));

    expect(await screen.findByText('This charger is already booked at that time. Choose another time or charger.')).toBeInTheDocument();
    expect(screen.getByText('Already booked:').nextElementSibling?.children).toHaveLength(1);
  });

  it('rejects a start in the past without calling the API', async () => {
    mockApi();
    const create = vi.spyOn(api, 'createReservation');
    const past = new Date(Math.floor((Date.now() - 3_600_000) / 900_000) * 900_000).toISOString();
    const { user } = renderWithI18n(<ReservePage params={{ start: past, hours: 1 }} onShowReservations={vi.fn()} />);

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
      { id: 'r1', charger: { id: 'c1', code: 'LDN-01', name: '', city: '' }, ...mineRange, hours: 1, status: 'ACTIVE', state: 'UPCOMING', createdAt: '', cancelledAt: null, contact: { email: null, phone: null } },
    ]);
    const { container } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

    await screen.findByRole('radio', { name: /LDN-01/ });
    await vi.waitFor(() => expect(container.querySelectorAll('.calendar-block.block-mine')).toHaveLength(1));
    expect(container.querySelectorAll('.calendar-block.block-booked')).toHaveLength(1);
    expect(container.querySelectorAll('.calendar-block.block-selection')).toHaveLength(1);
  });

  describe('contact details', () => {
    afterEach(() => localStorage.clear());

    it('sends the email and the normalised phone number and remembers them when asked', async () => {
      mockApi();
      const create = vi.spyOn(api, 'createReservation').mockResolvedValue({
        id: 'r1',
        charger: { id: 'c1', code: 'LDN-01', name: '', city: '' },
        startsAt: draft.startsAt,
        endsAt: draft.startsAt,
      } as Reservation);
      const { user } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

      await user.type(await screen.findByLabelText('Email'), ' maks@example.com ');
      await user.type(screen.getByLabelText('Mobile phone'), '0044 7700 900-123');
      await user.click(screen.getByRole('checkbox', { name: 'Remember on this device' }));
      await user.click(screen.getByRole('button', { name: 'Book' }));
      await user.click(await screen.findByRole('button', { name: 'Confirm booking' }));

      expect(create).toHaveBeenCalledWith(
        { chargerId: 'c1', startsAt: draft.startsAt, hours: 2, contactEmail: 'maks@example.com', contactPhone: '+447700900123' },
        expect.any(String),
      );
      await screen.findByText(/Booked LDN-01/);
      expect(JSON.parse(localStorage.getItem('codibly.contact')!)).toMatchObject({ email: 'maks@example.com', phone: '0044 7700 900-123' });
    });

    it('rejects a phone number without a country code before sending', async () => {
      mockApi();
      const create = vi.spyOn(api, 'createReservation');
      const { user } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

      await user.type(await screen.findByLabelText('Mobile phone'), '600 700 800');
      await user.click(screen.getByRole('button', { name: 'Book' }));

      expect(screen.getByRole('alert')).toHaveTextContent('Enter the phone number with the country code');
      expect(screen.getByLabelText('Mobile phone')).toHaveAttribute('aria-invalid', 'true');
      expect(create).not.toHaveBeenCalled();
    });
  });

  it('fills in the charger from a shared link', async () => {
    mockApi();
    renderWithI18n(<ReservePage params={{ ...params, charger: 'MAN-01' }} source="link" onShowReservations={vi.fn()} />);
    expect(await screen.findByRole('radio', { name: /MAN-01/ })).toBeChecked();
    expect(screen.getByText('Filled in from a shared link.')).toBeInTheDocument();
  });

  describe('changing a reservation', () => {
    const range = { startsAt: draft.startsAt, endsAt: new Date(start.getTime() + 2 * 3_600_000).toISOString() };
    const existing: Reservation = {
      id: '7d0c6a43-1f2e-4b5a-9c8d-0e1f2a3b4c5d',
      charger: { id: 'c1', code: 'LDN-01', name: "King's Cross", city: 'London' },
      ...range,
      hours: 2,
      status: 'ACTIVE',
      state: 'UPCOMING',
      createdAt: '',
      cancelledAt: null,
      contact: { email: null, phone: null },
    };
    const editParams = { edit: existing.id, charger: 'LDN-01', start: existing.startsAt, hours: 2 };

    it('moves the reservation with PATCH and does not block its own old time', async () => {
      mockApi();
      vi.spyOn(api, 'getMyReservations').mockResolvedValue([existing]);
      vi.spyOn(api, 'getOccupancy').mockResolvedValue({ chargerId: 'c1', from: '', to: '', reserved: [range] });
      const later = new Date(start.getTime() + 3_600_000).toISOString();
      const reschedule = vi.spyOn(api, 'rescheduleReservation').mockResolvedValue({ ...existing, startsAt: later, endsAt: later });
      const create = vi.spyOn(api, 'createReservation');
      const { user, container } = renderWithI18n(<ReservePage params={editParams} onShowReservations={vi.fn()} />);

      expect(await screen.findByText(/Changing your reservation of LDN-01/)).toBeInTheDocument();
      expect(screen.queryByLabelText('Email')).not.toBeInTheDocument();
      await vi.waitFor(() => expect(container.querySelectorAll('.calendar-block.block-selection')).toHaveLength(1));
      expect(container.querySelectorAll('.calendar-block.block-mine, .calendar-block.block-booked')).toHaveLength(0);

      await user.selectOptions(screen.getByLabelText('Duration'), '3');
      await user.click(screen.getByRole('button', { name: 'Save changes' }));
      await user.click(await screen.findByRole('button', { name: 'Save the change' }));

      expect(reschedule).toHaveBeenCalledWith(existing.id, { chargerId: 'c1', startsAt: draft.startsAt, hours: 3 });
      expect(create).not.toHaveBeenCalled();
      expect(await screen.findByText(/Changed: LDN-01/)).toBeInTheDocument();
    });

    it('keeps the time of a reservation booked under the earlier 15-minute rule', async () => {
      mockApi();
      const legacyStart = new Date(start.getTime() + 15 * 60_000).toISOString();
      const legacy = { ...existing, startsAt: legacyStart, endsAt: new Date(start.getTime() + 135 * 60_000).toISOString() };
      vi.spyOn(api, 'getMyReservations').mockResolvedValue([legacy]);
      renderWithI18n(<ReservePage params={{ ...editParams, start: legacyStart }} onShowReservations={vi.fn()} />);

      const time = await screen.findByLabelText('Time (every 30 minutes)');
      expect(time).toHaveValue('10:15');
      // Its own time is listed once, among the half hours; nothing changed yet, so nothing to save.
      expect(within(time).getAllByRole('option')).toHaveLength(49);
      expect(await screen.findByText('Change the time, duration or charger to save.')).toBeInTheDocument();
    });

    it('offers a new booking when the reservation can no longer be changed', async () => {
      mockApi();
      vi.spyOn(api, 'getMyReservations').mockResolvedValue([{ ...existing, status: 'CANCELLED', state: 'CANCELLED' }]);
      const onNavigate = vi.fn();
      const { user } = renderWithI18n(<ReservePage params={editParams} onShowReservations={vi.fn()} onNavigate={onNavigate} />);

      expect(await screen.findByText('This reservation can no longer be changed.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Book' })).toBeDisabled();
      await user.click(screen.getByRole('button', { name: 'Book a new one instead' }));
      expect(onNavigate).toHaveBeenCalledWith({ charger: 'LDN-01', start: existing.startsAt, hours: 2 });
    });
  });

  describe('start time', () => {
    it('offers only half hours and greys out the ones already past today', async () => {
      mockApi();
      renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);
      const time = await screen.findByLabelText('Time (every 30 minutes)');
      const options = within(time).getAllByRole('option') as HTMLOptionElement[];
      expect(options).toHaveLength(48);
      expect(options.every((o) => /^\d{2}:(00|30)$/.test(o.value))).toBe(true);
      // The pre-filled day is in the future: nothing is disabled.
      expect(options.filter((o) => o.disabled)).toHaveLength(0);
    });

    it('moves a start from a link to the next half hour', async () => {
      mockApi();
      const create = vi.spyOn(api, 'createReservation').mockResolvedValue({
        id: 'r1',
        charger: { id: 'c1', code: 'LDN-01', name: '', city: '' },
        startsAt: draft.startsAt,
        endsAt: draft.startsAt,
      } as Reservation);
      const odd = new Date(start.getTime() + 7 * 60_000).toISOString();
      const { user } = renderWithI18n(<ReservePage params={{ start: odd, hours: 1 }} onShowReservations={vi.fn()} />);

      expect(await screen.findByLabelText('Time (every 30 minutes)')).toHaveValue('10:30');
      await user.click(screen.getByRole('button', { name: 'Book' }));
      await user.click(await screen.findByRole('button', { name: 'Confirm booking' }));
      expect(create.mock.calls[0][0].startsAt).toBe(new Date(start.getTime() + 30 * 60_000).toISOString());
    });

    it('books the day and half hour picked in the form', async () => {
      mockApi();
      const create = vi.spyOn(api, 'createReservation').mockResolvedValue({
        id: 'r1',
        charger: { id: 'c1', code: 'LDN-01', name: '', city: '' },
        startsAt: draft.startsAt,
        endsAt: draft.startsAt,
      } as Reservation);
      const { user } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

      await user.selectOptions(await screen.findByLabelText('Time (every 30 minutes)'), '14:30');
      await user.click(screen.getByRole('button', { name: 'Book' }));
      await user.click(await screen.findByRole('button', { name: 'Confirm booking' }));
      const expected = new Date(start);
      expected.setHours(14, 30);
      expect(create.mock.calls[0][0].startsAt).toBe(expected.toISOString());
    });
  });

  describe('confirmation', () => {
    it('shows what will be booked and sends nothing until confirmed', async () => {
      mockApi();
      const create = vi.spyOn(api, 'createReservation');
      const { user } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

      await user.click(await screen.findByRole('button', { name: 'Book' }));
      const dialog = screen.getByRole('dialog', { name: 'Confirm your booking' });
      expect(dialog).toHaveTextContent("LDN-01 King's Cross, York Way, London");
      expect(dialog).toHaveTextContent('Duration2 h');
      expect(dialog).toHaveTextContent('Notificationsnone');
      expect(create).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: 'Go back' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(create).not.toHaveBeenCalled();
    });

    it('does not swap a chosen charger that went out of service for another one', async () => {
      mockApi();
      vi.spyOn(api, 'getChargers').mockResolvedValue(
        chargers.map((c) => (c.code === 'MAN-01' ? { ...c, status: 'OUT_OF_SERVICE' as const } : c)),
      );
      renderWithI18n(<ReservePage params={{ ...params, charger: 'MAN-01' }} source="link" onShowReservations={vi.fn()} />);

      expect(await screen.findByText('The chosen charger MAN-01 is out of service now. Choose another one.')).toBeInTheDocument();
      expect(screen.getAllByRole('radio').filter((r) => (r as HTMLInputElement).checked)).toHaveLength(0);
      expect(screen.getByRole('button', { name: 'Book' })).toBeDisabled();
    });

    it('waits for a change before saving an edited reservation', async () => {
      mockApi();
      const existing: Reservation = {
        id: '7d0c6a43-1f2e-4b5a-9c8d-0e1f2a3b4c5d',
        charger: { id: 'c1', code: 'LDN-01', name: "King's Cross", city: 'London' },
        startsAt: draft.startsAt,
        endsAt: new Date(start.getTime() + 2 * 3_600_000).toISOString(),
        hours: 2,
        status: 'ACTIVE',
        state: 'UPCOMING',
        createdAt: '',
        cancelledAt: null,
        contact: { email: null, phone: null },
      };
      vi.spyOn(api, 'getMyReservations').mockResolvedValue([existing]);
      const { user } = renderWithI18n(
        <ReservePage params={{ edit: existing.id, charger: 'LDN-01', start: existing.startsAt, hours: 2 }} onShowReservations={vi.fn()} />,
      );

      expect(await screen.findByText('Change the time, duration or charger to save.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();

      await user.selectOptions(screen.getByLabelText('Duration'), '3');
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
      await user.click(screen.getByRole('button', { name: 'Save changes' }));
      const dialog = screen.getByRole('dialog', { name: 'Confirm the change' });
      expect(dialog).toHaveTextContent(/Now.*12:00.*After the change.*13:00/);
    });
  });
});
