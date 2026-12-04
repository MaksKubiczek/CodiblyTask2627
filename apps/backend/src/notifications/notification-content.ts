/**
 * Texts of reservation notifications, as pure functions (easy to test and to
 * reuse for other channels). Times are shown in UK time, where the chargers are.
 */

export type NoticeKind = 'CREATED' | 'RESCHEDULED' | 'CANCELLED';

export interface ReservationNotice {
  kind: NoticeKind;
  reservation: {
    id: string;
    startsAt: Date;
    endsAt: Date;
    charger: { code: string; name: string; address: string; city: string };
  };
  contact: { email: string | null; phone: string | null };
}

export interface EmailContent {
  subject: string;
  text: string;
  html: string;
  /** iCalendar file; for a cancellation it cancels the event in the user's calendar. */
  ics: string;
}

const ukTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/London',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZoneName: 'short',
});
const ukClock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' });

const HEADLINE: Record<NoticeKind, string> = {
  CREATED: 'Your charger is booked',
  RESCHEDULED: 'Your booking has been changed',
  CANCELLED: 'Your booking has been cancelled',
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function when(notice: ReservationNotice): string {
  return `${ukTime.format(notice.reservation.startsAt)} – ${ukClock.format(notice.reservation.endsAt)}`;
}

export function emailContent(notice: ReservationNotice, appUrl: string, now: Date): EmailContent {
  const { charger } = notice.reservation;
  const headline = HEADLINE[notice.kind];
  const lines = [
    headline,
    '',
    `Charger: ${charger.code} ${charger.name}`,
    `Address: ${charger.address}, ${charger.city}`,
    `Time: ${when(notice)}`,
    '',
    `Manage your reservations: ${appUrl}/#/reservations`,
  ];
  const html = `<!doctype html><html><body style="font-family:system-ui,sans-serif;color:#17201c">
<h2 style="color:#0b7d55">${escapeHtml(headline)}</h2>
<p><strong>${escapeHtml(`${charger.code} ${charger.name}`)}</strong><br>${escapeHtml(`${charger.address}, ${charger.city}`)}</p>
<p>${escapeHtml(when(notice))}</p>
<p><a href="${escapeHtml(`${appUrl}/#/reservations`)}">Manage your reservations</a></p>
</body></html>`;
  return { subject: `${headline}: ${charger.code}, ${when(notice)}`, text: lines.join('\n'), html, ics: reservationIcs(notice, now) };
}

/** Short text for an SMS (one segment where possible). */
export function smsContent(notice: ReservationNotice): string {
  return `Clean Charge: ${HEADLINE[notice.kind].replace('Your ', '').toLowerCase()} – ${notice.reservation.charger.code}, ${when(notice)}`;
}

function icsDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function icsText(value: string): string {
  return value.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');
}

/**
 * One-event calendar. The same UID across notices lets calendar apps update
 * a rescheduled event and remove a cancelled one (METHOD:CANCEL).
 */
export function reservationIcs(notice: ReservationNotice, now: Date): string {
  const { reservation } = notice;
  const cancelled = notice.kind === 'CANCELLED';
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Codibly Task 2627//EV charging//EN',
    `METHOD:${cancelled ? 'CANCEL' : 'PUBLISH'}`,
    'BEGIN:VEVENT',
    `UID:${reservation.id}@codibly-ev-charging`,
    `DTSTAMP:${icsDate(now)}`,
    // Later notices must win over earlier ones in calendar apps.
    `SEQUENCE:${Math.floor(now.getTime() / 1000)}`,
    `DTSTART:${icsDate(reservation.startsAt)}`,
    `DTEND:${icsDate(reservation.endsAt)}`,
    `SUMMARY:${icsText(`EV charging · ${reservation.charger.code} ${reservation.charger.name}`)}`,
    `LOCATION:${icsText(`${reservation.charger.address}, ${reservation.charger.city}`)}`,
    `STATUS:${cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
    ...(cancelled ? [] : ['BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:EV charging starts in 30 minutes', 'TRIGGER:-PT30M', 'END:VALARM']),
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
