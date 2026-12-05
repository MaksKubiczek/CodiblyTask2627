import {
  checkCancellation,
  checkNewReservation,
  checkReschedule,
  reservationEnd,
  reservationState,
} from './reservation-rules.js';

const now = new Date('2026-12-03T18:44:00Z');
const at = (iso: string) => new Date(iso);

describe('checkNewReservation', () => {
  it('accepts a valid reservation', () => {
    expect(checkNewReservation(at('2026-12-04T10:30:00Z'), 3, now)).toBeNull();
  });

  it.each([0, 7, 2.5, -1])('rejects a duration of %s hours', (hours) => {
    expect(checkNewReservation(at('2026-12-04T10:00:00Z'), hours, now)?.code).toBe('INVALID_DURATION');
  });

  it('rejects a start in the past, even by a minute', () => {
    expect(checkNewReservation(at('2026-12-03T18:30:00Z'), 1, now)?.code).toBe('START_IN_PAST');
  });

  it('accepts a start exactly now when it is on a boundary', () => {
    const boundary = at('2026-12-03T18:30:00Z');
    expect(checkNewReservation(boundary, 1, boundary)).toBeNull();
  });

  it.each(['2026-12-04T10:15:00Z', '2026-12-04T10:45:00Z', '2026-12-04T10:10:00Z', '2026-12-04T10:00:30Z'])(
    'rejects a start not on a half hour (%s)',
    (iso) => {
      expect(checkNewReservation(at(iso), 1, now)?.code).toBe('START_NOT_ALIGNED');
    },
  );

  it('accepts 30 days ahead and rejects more', () => {
    expect(checkNewReservation(at('2027-01-02T18:30:00Z'), 1, now)).toBeNull();
    expect(checkNewReservation(at('2027-01-02T19:00:00Z'), 1, now)?.code).toBe('TOO_FAR_AHEAD');
  });
});

describe('reservationEnd', () => {
  it('adds full hours, crossing midnight', () => {
    expect(reservationEnd(at('2026-12-04T22:00:00Z'), 6).toISOString()).toBe('2026-12-05T04:00:00.000Z');
  });
});

describe('reservationState', () => {
  const active = { status: 'ACTIVE' as const, startsAt: at('2026-12-04T10:00:00Z'), endsAt: at('2026-12-04T12:00:00Z') };

  it.each([
    ['2026-12-04T09:59:00Z', 'UPCOMING'],
    ['2026-12-04T10:00:00Z', 'ONGOING'],
    ['2026-12-04T11:59:00Z', 'ONGOING'],
    ['2026-12-04T12:00:00Z', 'COMPLETED'],
  ])('at %s an active reservation is %s', (iso, state) => {
    expect(reservationState(active, at(iso))).toBe(state);
  });

  it('is CANCELLED regardless of time', () => {
    expect(reservationState({ ...active, status: 'CANCELLED' }, at('2026-12-04T09:00:00Z'))).toBe('CANCELLED');
  });
});

describe('checkCancellation', () => {
  const active = { status: 'ACTIVE' as const, startsAt: at('2026-12-04T10:00:00Z'), endsAt: at('2026-12-04T12:00:00Z') };

  it('allows cancelling upcoming and ongoing reservations', () => {
    expect(checkCancellation(active, at('2026-12-04T09:00:00Z'))).toBeNull();
    expect(checkCancellation(active, at('2026-12-04T11:00:00Z'))).toBeNull();
  });

  it('rejects cancelling a finished reservation', () => {
    expect(checkCancellation(active, at('2026-12-04T12:00:00Z'))?.code).toBe('RESERVATION_ENDED');
  });

  it('treats cancelling a cancelled reservation as allowed (idempotent)', () => {
    expect(checkCancellation({ ...active, status: 'CANCELLED' }, at('2026-12-04T09:00:00Z'))).toBeNull();
  });
});

describe('checkReschedule', () => {
  const active = { status: 'ACTIVE' as const, startsAt: at('2026-12-04T10:00:00Z'), endsAt: at('2026-12-04T12:00:00Z') };

  it('allows moving an upcoming reservation', () => {
    expect(checkReschedule(active, at('2026-12-04T09:59:00Z'))).toBeNull();
  });

  it.each([
    ['ongoing', active, '2026-12-04T10:30:00Z'],
    ['finished', active, '2026-12-04T12:00:00Z'],
    ['cancelled', { ...active, status: 'CANCELLED' as const }, '2026-12-04T09:00:00Z'],
  ])('rejects moving a %s reservation', (_, reservation, iso) => {
    expect(checkReschedule(reservation, at(iso))?.code).toBe('RESERVATION_NOT_EDITABLE');
  });
});
