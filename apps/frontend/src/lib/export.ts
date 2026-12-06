import type { Reservation } from '../api/types';

/** RFC 4180 field: quoted when it contains a comma, quote or line break. */
function csvField(value: string | number | null): string {
  const text = value === null ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function reservationsToCsv(reservations: Reservation[]): string {
  const header = ['id', 'charger_code', 'point_number', 'station_name', 'city', 'starts_at', 'ends_at', 'hours', 'status', 'state'];
  const rows = reservations.map((r) => [
    r.id,
    r.charger.code,
    r.charger.number,
    r.charger.name,
    r.charger.city,
    r.startsAt,
    r.endsAt,
    r.hours,
    r.status,
    r.state,
  ]);
  return [header, ...rows].map((row) => row.map(csvField).join(',')).join('\r\n') + '\r\n';
}

/** UTC timestamp in iCalendar basic format, e.g. 20261204T183000Z. */
function icsDate(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function icsText(value: string): string {
  return value.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');
}

/** iCalendar (RFC 5545) file with one event (and a reminder) per active reservation. */
export function reservationsToIcs(reservations: Reservation[], now: Date = new Date()): string {
  const events = reservations
    .filter((r) => r.status === 'ACTIVE')
    .flatMap((r) => [
      'BEGIN:VEVENT',
      `UID:${r.id}@codibly-ev-charging`,
      `DTSTAMP:${icsDate(now.toISOString())}`,
      `DTSTART:${icsDate(r.startsAt)}`,
      `DTEND:${icsDate(r.endsAt)}`,
      `SUMMARY:${icsText(`EV charging · ${r.charger.name}, point ${r.charger.number}`)}`,
      `LOCATION:${icsText(`${r.charger.name}, ${r.charger.city}`)}`,
      // A reminder 30 minutes before, so the slot is not missed.
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'DESCRIPTION:EV charging starts in 30 minutes',
      'TRIGGER:-PT30M',
      'END:VALARM',
      'END:VEVENT',
    ]);
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Codibly Task 2627//EV charging//EN', 'CALSCALE:GREGORIAN', ...events, 'END:VCALENDAR', ''].join('\r\n');
}

export function downloadFile(fileName: string, content: string, mimeType: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
