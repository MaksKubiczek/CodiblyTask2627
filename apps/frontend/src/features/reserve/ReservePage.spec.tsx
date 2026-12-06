import { screen, within } from '@testing-library/react';
import { ApiError, api } from '../../api/client';
import type { AvailabilityResponse, ChargingPoint, Reservation, Station, WindowShareResponse } from '../../api/types';
import { renderWithI18n } from '../../test/render';
import { ReservePage } from './ReservePage';

const point = (id: string, code: string, number: number, extra: Partial<ChargingPoint> = {}): ChargingPoint => ({
  id,
  code,
  number,
  powerKw: 150,
  connectorType: 'CCS',
  status: 'AVAILABLE',
  ...extra,
});

/** LDN-00 is closed, LDN-01 has two points (c1, c3), MAN-01 one (c2). */
const stations: Station[] = [
  { id: 's0', code: 'LDN-00', name: 'Closed', address: 'Somewhere', city: 'London', latitude: 0, longitude: 0, chargers: [point('c0', 'LDN-00-1', 1, { status: 'OUT_OF_SERVICE' })] },
  { id: 's1', code: 'LDN-01', name: "King's Cross", address: 'York Way', city: 'London', latitude: 0, longitude: 0, chargers: [point('c1', 'LDN-01-1', 1), point('c3', 'LDN-01-2', 2, { powerKw: 50, connectorType: 'CHADEMO' })] },
  { id: 's2', code: 'MAN-01', name: 'Piccadilly', address: 'Store Street', city: 'Manchester', latitude: 0, longitude: 0, chargers: [point('c2', 'MAN-01-1', 1, { powerKw: 22, connectorType: 'TYPE2' })] },
];

const booked = (id: string, number: number, name: string) => ({ id, code: `X-${number}`, number, stationCode: 'X', name, city: '' });

// 10:00 two days from now: always in the future and never crossing midnight, whenever the test runs.
const start = new Date();
start.setDate(start.getDate() + 2);
start.setHours(10, 0, 0, 0);
const draft = { startsAt: start.toISOString(), hours: 2 };
const params = { start: draft.startsAt, hours: draft.hours };

/** Availability at the chosen time: the given points are taken, the closed one is out of service. */
function availability(taken: string[] = []): AvailabilityResponse {
  return {
    startsAt: draft.startsAt,
    endsAt: draft.startsAt,
    chargers: stations.flatMap((s) =>
      s.chargers.map((c) => {
        const reason = c.status !== 'AVAILABLE' ? ('OUT_OF_SERVICE' as const) : taken.includes(c.id) ? ('RESERVED' as const) : null;
        return { chargerId: c.id, code: c.code, stationId: s.id, number: c.number, available: reason === null, reason };
      }),
    ),
  };
}

const windowShare = (overrides: Partial<WindowShareResponse> = {}): WindowShareResponse => ({
  startsAt: draft.startsAt,
  endsAt: new Date(start.getTime() + 2 * 3_600_000).toISOString(),
  hours: 2,
  cleanShare: 62,
  coverage: { intervals: 4, expectedIntervals: 4, complete: true },
  slots: [],
  cleanest: null,
  dataFetchedAt: '',
  stale: false,
  ...overrides,
});

function mockApi() {
  vi.spyOn(api, 'getStations').mockResolvedValue(stations);
  vi.spyOn(api, 'getOccupancy').mockResolvedValue({ chargerId: 'c1', from: '', to: '', reserved: [] });
  vi.spyOn(api, 'getMyReservations').mockResolvedValue([]);
  vi.spyOn(api, 'getAvailability').mockResolvedValue(availability());
  // Answers for whatever window is asked, like the server.
  vi.spyOn(api, 'getWindowShare').mockImplementation(async (startsAt, hours) =>
    windowShare({ startsAt, hours, endsAt: new Date(new Date(startsAt).getTime() + hours * 3_600_000).toISOString() }),
  );
}

/** The radio of a charging point in step 2. */
const pointRadio = (number: number) =>
  within(screen.getByRole('group', { name: /Choose a charging point/ })).getByRole('radio', { name: new RegExp(`Point ${number}`) });

describe('ReservePage', () => {
  it('books a point of the chosen station for the pre-filled window', async () => {
    mockApi();
    const created = {
      id: 'r1',
      charger: { id: 'c2', code: 'MAN-01-1', number: 1, stationCode: 'MAN-01', name: 'Piccadilly', city: 'Manchester' },
      startsAt: draft.startsAt,
      endsAt: new Date(start.getTime() + 2 * 3_600_000).toISOString(),
    } as Reservation;
    const create = vi.spyOn(api, 'createReservation').mockResolvedValue(created);
    const { user } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

    await user.click(await screen.findByRole('radio', { name: /MAN-01/ }));
    await user.click(screen.getByRole('button', { name: 'Book' }));
    await user.click(await screen.findByRole('button', { name: 'Confirm booking' }));

    // The station's only point is selected with it.
    expect(pointRadio(1)).toBeChecked();
    expect(create).toHaveBeenCalledWith({ chargerId: 'c2', startsAt: draft.startsAt, hours: 2, language: 'en' }, expect.any(String));
    expect(await screen.findByText(/Booked Piccadilly · Point 1/)).toBeInTheDocument();
  });

  it('does not offer a station without a working point', async () => {
    mockApi();
    renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);
    const closed = await screen.findByRole('radio', { name: /LDN-00/ });
    expect(closed).toBeDisabled();
    expect(screen.getByRole('radio', { name: /LDN-01/ })).toBeChecked();
    expect(pointRadio(1)).toBeChecked();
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
    finish({ ...({} as Reservation), charger: booked('c1', 1, "King's Cross"), startsAt: draft.startsAt, endsAt: draft.startsAt });

    expect(create).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Booked King's Cross · Point 1/)).toBeInTheDocument();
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

  it('suggests free points when the slot is taken and switches to one at another station', async () => {
    mockApi();
    vi.spyOn(api, 'createReservation').mockRejectedValue(new ApiError(409, 'SLOT_TAKEN', 'taken', { conflicts: [] }));
    // Both points of King's Cross are taken: point 1 stays preselected, the calendar shows when it is free.
    const free = vi.spyOn(api, 'getAvailability').mockResolvedValue(availability(['c1', 'c3']));
    const { user } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

    await user.click(await screen.findByRole('button', { name: 'Book' }));
    await user.click(await screen.findByRole('button', { name: 'Confirm booking' }));

    expect(free).toHaveBeenCalledWith(draft.startsAt, 2);
    await user.click(await screen.findByRole('button', { name: 'MAN-01-1' }));
    expect(screen.getByRole('radio', { name: /MAN-01/ })).toBeChecked();
    expect(pointRadio(1)).toBeChecked();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('suggests another point of the same station first', async () => {
    mockApi();
    vi.spyOn(api, 'createReservation').mockRejectedValue(new ApiError(409, 'SLOT_TAKEN', 'taken', { conflicts: [] }));
    vi.spyOn(api, 'getAvailability').mockResolvedValue(availability(['c1']));
    const { user } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

    // Point 2 is free and preselected; the user insists on the taken point 1.
    await vi.waitFor(() => expect(pointRadio(2)).toBeChecked());
    await user.click(pointRadio(1));
    await user.click(screen.getByRole('button', { name: 'Book' }));
    await user.click(await screen.findByRole('button', { name: 'Confirm booking' }));

    const suggestions = await screen.findByText('Free at this time:');
    expect(within(suggestions.parentElement!).getAllByRole('button').map((b) => b.textContent)).toEqual(['LDN-01-2', 'MAN-01-1']);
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

    expect(await screen.findByText('This charging point is already booked at that time. Choose another time or point.')).toBeInTheDocument();
    expect(screen.getByText('Already booked:').nextElementSibling?.children).toHaveLength(1);
  });

  it('books in the language of the app, so the emails use it too', async () => {
    mockApi();
    const create = vi.spyOn(api, 'createReservation').mockResolvedValue({
      id: 'r1',
      charger: booked('c2', 1, 'Piccadilly'),
      startsAt: draft.startsAt,
      endsAt: draft.startsAt,
    } as Reservation);
    const { user } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />, 'pl');

    await user.click(await screen.findByRole('radio', { name: /MAN-01/ }));
    await user.click(screen.getByRole('button', { name: 'Rezerwuj' }));
    await user.click(await screen.findByRole('button', { name: 'Potwierdzam rezerwację' }));

    expect(create).toHaveBeenCalledWith(expect.objectContaining({ chargerId: 'c2', language: 'pl' }), expect.any(String));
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
      { id: 'r1', charger: booked('c1', 1, "King's Cross"), ...mineRange, hours: 1, status: 'ACTIVE', state: 'UPCOMING', createdAt: '', cancelledAt: null, contact: { email: null, phone: null } },
    ]);
    const { container } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

    await screen.findByRole('radio', { name: /LDN-01/ });
    await vi.waitFor(() => expect(container.querySelectorAll('.calendar-block.block-mine')).toHaveLength(1));
    expect(container.querySelectorAll('.calendar-block.block-booked')).toHaveLength(1);
    expect(container.querySelectorAll('.calendar-block.block-selection')).toHaveLength(1);
  });

  it('draws a booked selection once, as the user’s own booking', async () => {
    mockApi();
    const mineRange = { startsAt: draft.startsAt, endsAt: new Date(start.getTime() + 2 * 3_600_000).toISOString() };
    vi.spyOn(api, 'getOccupancy').mockResolvedValue({ chargerId: 'c1', from: '', to: '', reserved: [mineRange] });
    vi.spyOn(api, 'getMyReservations').mockResolvedValue([
      { id: 'r1', charger: booked('c1', 1, "King's Cross"), ...mineRange, hours: 2, status: 'ACTIVE', state: 'UPCOMING', createdAt: '', cancelledAt: null, contact: { email: null, phone: null } },
    ]);
    const { container } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

    await screen.findByRole('radio', { name: /LDN-01/ });
    await vi.waitFor(() => expect(container.querySelectorAll('.calendar-block.block-mine')).toHaveLength(1));
    expect(container.querySelectorAll('.calendar-block')).toHaveLength(1);
  });

  describe('contact details', () => {
    afterEach(() => localStorage.clear());

    it('sends the email and remembers it when asked; the form has no phone field', async () => {
      mockApi();
      const create = vi.spyOn(api, 'createReservation').mockResolvedValue({
        id: 'r1',
        charger: booked('c1', 1, "King's Cross"),
        startsAt: draft.startsAt,
        endsAt: draft.startsAt,
      } as Reservation);
      const { user } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

      await user.type(await screen.findByLabelText('Email'), ' maks@example.com ');
      expect(screen.queryByRole('textbox', { name: /phone/i })).not.toBeInTheDocument();
      await user.click(screen.getByRole('checkbox', { name: 'Remember on this device' }));
      await user.click(screen.getByRole('button', { name: 'Book' }));
      await user.click(await screen.findByRole('button', { name: 'Confirm booking' }));

      expect(create).toHaveBeenCalledWith({ chargerId: 'c1', startsAt: draft.startsAt, hours: 2, contactEmail: 'maks@example.com', language: 'en' }, expect.any(String));
      await screen.findByText(/Booked King's Cross · Point 1/);
      expect(JSON.parse(localStorage.getItem('codibly.contact')!)).toEqual({ email: 'maks@example.com' });
    });

    it('rejects an invalid email before sending', async () => {
      mockApi();
      const create = vi.spyOn(api, 'createReservation');
      const { user } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

      await user.type(await screen.findByLabelText('Email'), 'maks@');
      await user.click(screen.getByRole('button', { name: 'Book' }));

      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
      expect(create).not.toHaveBeenCalled();
    });
  });

  it('fills in the station from a shared link (older links name only the station)', async () => {
    mockApi();
    renderWithI18n(<ReservePage params={{ ...params, charger: 'MAN-01' }} source="link" onShowReservations={vi.fn()} />);
    expect(await screen.findByRole('radio', { name: /MAN-01/ })).toBeChecked();
    expect(screen.getByText('Filled in from a shared link.')).toBeInTheDocument();
  });

  it('fills in the exact point from a shared link', async () => {
    mockApi();
    renderWithI18n(<ReservePage params={{ ...params, charger: 'LDN-01-2' }} source="link" onShowReservations={vi.fn()} />);
    expect(await screen.findByRole('radio', { name: /LDN-01/ })).toBeChecked();
    await vi.waitFor(() => expect(pointRadio(2)).toBeChecked());
  });

  describe('charging points', () => {
    it('shows which points are taken at the chosen time and preselects a free one', async () => {
      mockApi();
      vi.spyOn(api, 'getAvailability').mockResolvedValue(availability(['c1']));
      const create = vi.spyOn(api, 'createReservation').mockResolvedValue({ charger: booked('c3', 2, "King's Cross"), startsAt: draft.startsAt, endsAt: draft.startsAt } as Reservation);
      const { user } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

      await vi.waitFor(() => expect(pointRadio(2)).toBeChecked());
      expect(pointRadio(1).closest('label')).toHaveTextContent('Taken at this time');
      expect(pointRadio(2).closest('label')).toHaveTextContent('50 kW · CHAdeMO');
      expect(pointRadio(2).closest('label')).toHaveTextContent('Free at this time');

      await user.click(screen.getByRole('button', { name: 'Book' }));
      await user.click(await screen.findByRole('button', { name: 'Confirm booking' }));
      expect(create.mock.calls[0][0].chargerId).toBe('c3');
    });

    it('books exactly the point the user picked', async () => {
      mockApi();
      const create = vi.spyOn(api, 'createReservation').mockResolvedValue({ charger: booked('c3', 2, "King's Cross"), startsAt: draft.startsAt, endsAt: draft.startsAt } as Reservation);
      const { user } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

      await screen.findByRole('group', { name: /Choose a charging point/ });
      await user.click(pointRadio(2));
      await user.click(screen.getByRole('button', { name: 'Book' }));
      await user.click(await screen.findByRole('button', { name: 'Confirm booking' }));
      expect(create.mock.calls[0][0].chargerId).toBe('c3');
      expect(await screen.findByText(/Booked King's Cross · Point 2/)).toBeInTheDocument();
    });

    it('asks for the availability again when the time changes', async () => {
      mockApi();
      const { user } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);
      await user.selectOptions(await screen.findByLabelText('Duration'), '4');
      await vi.waitFor(() => expect(api.getAvailability).toHaveBeenCalledWith(draft.startsAt, 4));
    });
  });

  describe('clean energy of the window', () => {
    it('shows the forecast share of the chosen window and follows changes of the duration', async () => {
      mockApi();
      const { user } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

      expect(await screen.findByText('62%')).toBeInTheDocument();
      expect(api.getWindowShare).toHaveBeenCalledWith(draft.startsAt, 2);
      // Point 1 of King's Cross: 150 kW × 2 h.
      expect(screen.getByText(/up to 300 kWh, about 186 kWh of it clean/)).toBeInTheDocument();

      await user.selectOptions(screen.getByLabelText('Duration'), '3');
      await vi.waitFor(() => expect(api.getWindowShare).toHaveBeenCalledWith(draft.startsAt, 3));
    });

    it('moves the booking to a cleaner window on request', async () => {
      mockApi();
      const cleaner = new Date(start);
      cleaner.setDate(cleaner.getDate() + 1);
      cleaner.setHours(2, 0, 0, 0);
      vi.spyOn(api, 'getWindowShare').mockImplementation(async (startsAt, hours) =>
        windowShare({
          startsAt,
          hours,
          cleanest: { start: cleaner.toISOString(), end: new Date(cleaner.getTime() + 2 * 3_600_000).toISOString(), cleanShare: 90 },
        }),
      );
      const { user } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

      await user.click(await screen.findByRole('button', { name: 'Use this time' }));
      expect(screen.getByLabelText('Time (every 30 minutes)')).toHaveValue('02:00');
      await vi.waitFor(() => expect(api.getWindowShare).toHaveBeenCalledWith(cleaner.toISOString(), 2));
    });

    it('says when the window is beyond the forecast, and the booking still works', async () => {
      mockApi();
      vi.spyOn(api, 'getWindowShare').mockResolvedValue(
        windowShare({ cleanShare: null, coverage: { intervals: 0, expectedIntervals: 4, complete: false } }),
      );
      const { user } = renderWithI18n(<ReservePage params={params} onShowReservations={vi.fn()} />);

      expect(await screen.findByText(/covers about the next two days/)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Book' }));
      expect(screen.getByRole('dialog', { name: 'Confirm your booking' })).toHaveTextContent('Clean energy (forecast)no forecast yet');
    });
  });

  describe('changing a reservation', () => {
    const range = { startsAt: draft.startsAt, endsAt: new Date(start.getTime() + 2 * 3_600_000).toISOString() };
    const existing: Reservation = {
      id: '7d0c6a43-1f2e-4b5a-9c8d-0e1f2a3b4c5d',
      charger: { id: 'c1', code: 'LDN-01-1', number: 1, stationCode: 'LDN-01', name: "King's Cross", city: 'London' },
      ...range,
      hours: 2,
      status: 'ACTIVE',
      state: 'UPCOMING',
      createdAt: '',
      cancelledAt: null,
      contact: { email: null, phone: null },
    };
    const editParams = { edit: existing.id, charger: 'LDN-01-1', start: existing.startsAt, hours: 2 };

    it('moves the reservation with PATCH and does not block its own old time', async () => {
      mockApi();
      vi.spyOn(api, 'getMyReservations').mockResolvedValue([existing]);
      vi.spyOn(api, 'getOccupancy').mockResolvedValue({ chargerId: 'c1', from: '', to: '', reserved: [range] });
      const later = new Date(start.getTime() + 3_600_000).toISOString();
      const reschedule = vi.spyOn(api, 'rescheduleReservation').mockResolvedValue({ ...existing, startsAt: later, endsAt: later });
      const create = vi.spyOn(api, 'createReservation');
      const { user, container } = renderWithI18n(<ReservePage params={editParams} onShowReservations={vi.fn()} />);

      expect(await screen.findByText(/Changing your reservation of King's Cross · Point 1/)).toBeInTheDocument();
      expect(screen.queryByLabelText('Email')).not.toBeInTheDocument();
      await vi.waitFor(() => expect(container.querySelectorAll('.calendar-block.block-selection')).toHaveLength(1));
      expect(container.querySelectorAll('.calendar-block.block-mine, .calendar-block.block-booked')).toHaveLength(0);

      await user.selectOptions(screen.getByLabelText('Duration'), '3');
      await user.click(screen.getByRole('button', { name: 'Save changes' }));
      await user.click(await screen.findByRole('button', { name: 'Save the change' }));

      expect(reschedule).toHaveBeenCalledWith(existing.id, { chargerId: 'c1', startsAt: draft.startsAt, hours: 3 });
      expect(create).not.toHaveBeenCalled();
      expect(await screen.findByText(/Changed: King's Cross · Point 1/)).toBeInTheDocument();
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
      expect(onNavigate).toHaveBeenCalledWith({ charger: 'LDN-01-1', start: existing.startsAt, hours: 2 });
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
        charger: booked('c1', 1, "King's Cross"),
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
        charger: booked('c1', 1, "King's Cross"),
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
      expect(dialog).toHaveTextContent("King's Cross · Point 1, York Way, London");
      expect(dialog).toHaveTextContent('Duration2 h');
      expect(dialog).toHaveTextContent('Clean energy (forecast)62%');
      expect(dialog).toHaveTextContent('Notificationsnone');
      expect(create).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: 'Go back' }));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(create).not.toHaveBeenCalled();
    });

    it('does not swap a chosen point that went out of service for another one', async () => {
      mockApi();
      const broken = stations.map((s) => ({
        ...s,
        chargers: s.chargers.map((c) => (c.id === 'c3' ? { ...c, status: 'OUT_OF_SERVICE' as const } : c)),
      }));
      vi.spyOn(api, 'getStations').mockResolvedValue(broken);
      renderWithI18n(<ReservePage params={{ ...params, charger: 'LDN-01-2' }} source="link" onShowReservations={vi.fn()} />);

      // Point 1 of the same station works, but the user asked for point 2: nothing is picked for them.
      expect(await screen.findByText("Out of service now: King's Cross · Point 2. Choose another one.")).toBeInTheDocument();
      expect(pointRadio(1)).not.toBeChecked();
      expect(pointRadio(2)).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Book' })).toBeDisabled();
    });

    it('says so when a linked station has no working point', async () => {
      mockApi();
      renderWithI18n(<ReservePage params={{ ...params, charger: 'LDN-00' }} source="link" onShowReservations={vi.fn()} />);
      expect(await screen.findByText('Out of service now: LDN-00 Closed. Choose another one.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Book' })).toBeDisabled();
    });

    it('waits for a change before saving an edited reservation', async () => {
      mockApi();
      const existing: Reservation = {
        id: '7d0c6a43-1f2e-4b5a-9c8d-0e1f2a3b4c5d',
        charger: { id: 'c1', code: 'LDN-01-1', number: 1, stationCode: 'LDN-01', name: "King's Cross", city: 'London' },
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
        <ReservePage params={{ edit: existing.id, charger: 'LDN-01-1', start: existing.startsAt, hours: 2 }} onShowReservations={vi.fn()} />,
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
