import type { Reservation } from '../api/types';
import { reservationsToCsv, reservationsToIcs } from './export';

const reservation = (overrides: Partial<Reservation> = {}): Reservation => ({
  id: 'r1',
  charger: { id: 'c1', code: 'LDN-01-2', number: 2, stationCode: 'LDN-01', name: "King's Cross, Rapid Hub", city: 'London' },
  startsAt: '2026-12-05T04:00:00.000Z',
  endsAt: '2026-12-05T07:00:00.000Z',
  hours: 3,
  status: 'ACTIVE',
  state: 'UPCOMING',
  createdAt: '2026-12-04T10:00:00.000Z',
  contact: { email: null, phone: null },
  cancelledAt: null,
  ...overrides,
});

describe('reservationsToCsv', () => {
  it('writes a header and quotes fields with commas or quotes', () => {
    const csv = reservationsToCsv([
      reservation({ charger: { id: 'c1', code: 'X-3', number: 3, stationCode: 'X', name: 'Say "hi", now', city: 'Leeds' } }),
    ]);
    const [header, row] = csv.trim().split('\r\n');
    expect(header).toBe('id,charger_code,point_number,station_name,city,starts_at,ends_at,hours,status,state');
    expect(row).toBe('r1,X-3,3,"Say ""hi"", now",Leeds,2026-12-05T04:00:00.000Z,2026-12-05T07:00:00.000Z,3,ACTIVE,UPCOMING');
  });
});

describe('reservationsToIcs', () => {
  it('creates one UTC event per active reservation and escapes text', () => {
    const ics = reservationsToIcs(
      [reservation(), reservation({ id: 'r2', status: 'CANCELLED', state: 'CANCELLED' })],
      new Date('2026-12-04T12:00:00Z'),
    );
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(ics).toContain('UID:r1@codibly-ev-charging');
    expect(ics).toContain('DTSTART:20261205T040000Z');
    expect(ics).toContain('DTEND:20261205T070000Z');
    expect(ics).toContain('TRIGGER:-PT30M');
    expect(ics).toContain("LOCATION:King's Cross\\, Rapid Hub\\, London");
    expect(ics).toContain("SUMMARY:EV charging · King's Cross\\, Rapid Hub\\, point 2");
    expect(ics.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
  });
});
