/**
 * Texts of reservation notifications, as pure functions (easy to test and to
 * reuse for other channels). Written in the language the booking was made in;
 * times are shown in UK time, where the chargers are.
 */

export type NoticeKind = 'CREATED' | 'RESCHEDULED' | 'CANCELLED';

/** Languages of the web app; a reservation remembers the one it was booked in. */
export const NOTICE_LANGUAGES = ['en', 'pl'] as const;
export type NoticeLanguage = (typeof NOTICE_LANGUAGES)[number];

export interface ReservationNotice {
  kind: NoticeKind;
  language: NoticeLanguage;
  reservation: {
    id: string;
    startsAt: Date;
    endsAt: Date;
    charger: { code: string; stationName: string; number: number; address: string; city: string };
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

interface Texts {
  dateLocale: string;
  headline: Record<NoticeKind, string>;
  /** Short form for an SMS. */
  smsHeadline: Record<NoticeKind, string>;
  point: (stationName: string, number: number) => string;
  chargerLabel: string;
  addressLabel: string;
  timeLabel: string;
  manage: string;
  /** Calendar apps do not always apply METHOD:CANCEL from an attachment (Google Calendar ignores it). */
  removeFromCalendar: string;
  eventTitle: string;
  reminder: string;
}

const TEXTS: Record<NoticeLanguage, Texts> = {
  en: {
    dateLocale: 'en-GB',
    headline: {
      CREATED: 'Your charging point is booked',
      RESCHEDULED: 'Your booking has been changed',
      CANCELLED: 'Your booking has been cancelled',
    },
    smsHeadline: { CREATED: 'booked', RESCHEDULED: 'booking changed', CANCELLED: 'booking cancelled' },
    point: (stationName, number) => `${stationName}, point ${number}`,
    chargerLabel: 'Charging point',
    addressLabel: 'Address',
    timeLabel: 'Time (UK)',
    manage: 'Manage your reservations',
    removeFromCalendar:
      'If you added this booking to Google Calendar or another calendar, delete the event there: calendars do not always remove it on their own.',
    eventTitle: 'EV charging',
    reminder: 'EV charging starts in 30 minutes',
  },
  pl: {
    dateLocale: 'pl-PL',
    headline: {
      CREATED: 'Stanowisko ładowania zarezerwowane',
      RESCHEDULED: 'Rezerwacja została zmieniona',
      CANCELLED: 'Rezerwacja została anulowana',
    },
    smsHeadline: { CREATED: 'rezerwacja potwierdzona', RESCHEDULED: 'rezerwacja zmieniona', CANCELLED: 'rezerwacja anulowana' },
    point: (stationName, number) => `${stationName}, stanowisko ${number}`,
    chargerLabel: 'Stanowisko',
    addressLabel: 'Adres',
    timeLabel: 'Termin (czas UK)',
    manage: 'Zarządzaj rezerwacjami',
    removeFromCalendar:
      'Jeśli ta rezerwacja jest w Twoim Kalendarzu Google lub innym kalendarzu, usuń z niego to wydarzenie: kalendarze nie zawsze usuwają je same.',
    eventTitle: 'Ładowanie auta',
    reminder: 'Ładowanie zaczyna się za 30 minut',
  },
};

const formatters = new Map<NoticeLanguage, { day: Intl.DateTimeFormat; clock: Intl.DateTimeFormat }>(
  NOTICE_LANGUAGES.map((language) => {
    const locale = TEXTS[language].dateLocale;
    return [
      language,
      {
        day: new Intl.DateTimeFormat(locale, {
          timeZone: 'Europe/London',
          weekday: 'short',
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
          timeZoneName: 'short',
        }),
        clock: new Intl.DateTimeFormat(locale, { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' }),
      },
    ];
  }),
);

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

function when(notice: ReservationNotice): string {
  const { day, clock } = formatters.get(notice.language)!;
  return `${day.format(notice.reservation.startsAt)} – ${clock.format(notice.reservation.endsAt)}`;
}

function pointName(notice: ReservationNotice): string {
  const { charger } = notice.reservation;
  return TEXTS[notice.language].point(charger.stationName, charger.number);
}

export function emailContent(notice: ReservationNotice, appUrl: string, now: Date): EmailContent {
  const texts = TEXTS[notice.language];
  const { charger } = notice.reservation;
  const headline = texts.headline[notice.kind];
  const point = `${charger.code} ${pointName(notice)}`;
  const address = `${charger.address}, ${charger.city}`;
  const manageUrl = `${appUrl}/#/reservations`;
  const cancelled = notice.kind === 'CANCELLED';
  const lines = [
    headline,
    '',
    `${texts.chargerLabel}: ${point}`,
    `${texts.addressLabel}: ${address}`,
    `${texts.timeLabel}: ${when(notice)}`,
    ...(cancelled ? ['', texts.removeFromCalendar] : []),
    '',
    `${texts.manage}: ${manageUrl}`,
  ];
  const html = `<!doctype html><html lang="${notice.language}"><body style="font-family:system-ui,sans-serif;color:#17201c">
<h2 style="color:#0b7d55">${escapeHtml(headline)}</h2>
<p><strong>${escapeHtml(point)}</strong><br>${escapeHtml(address)}</p>
<p>${escapeHtml(`${texts.timeLabel}: ${when(notice)}`)}</p>
${cancelled ? `<p style="background:#fff4e5;border-left:4px solid #e8a33d;padding:8px 12px">${escapeHtml(texts.removeFromCalendar)}</p>\n` : ''}<p><a href="${escapeHtml(manageUrl)}">${escapeHtml(texts.manage)}</a></p>
</body></html>`;
  return { subject: `${headline}: ${charger.code}, ${when(notice)}`, text: lines.join('\n'), html, ics: reservationIcs(notice, now) };
}

/** Short text for an SMS (one segment where possible). */
export function smsContent(notice: ReservationNotice): string {
  return `Clean Charge: ${TEXTS[notice.language].smsHeadline[notice.kind]} – ${notice.reservation.charger.code}, ${when(notice)}`;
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
  const texts = TEXTS[notice.language];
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
    `SUMMARY:${icsText(`${texts.eventTitle} · ${reservation.charger.code} ${pointName(notice)}`)}`,
    `LOCATION:${icsText(`${reservation.charger.address}, ${reservation.charger.city}`)}`,
    `STATUS:${cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
    ...(cancelled ? [] : ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(texts.reminder)}`, 'TRIGGER:-PT30M', 'END:VALARM']),
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
