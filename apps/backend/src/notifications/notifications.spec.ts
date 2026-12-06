import type { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { emailContent, escapeHtml, type ReservationNotice, reservationIcs, smsContent } from './notification-content.js';
import { EMAILS_PER_DAY, EMAILS_PER_RECIPIENT_PER_DAY, NotificationsService } from './notifications.service.js';
import { BrevoEmailSender, type EmailSender, maskEmail, maskPhone, parseSender, ResendEmailSender, type SmsSender } from './senders.js';

const now = new Date('2026-12-04T09:00:00Z');
const notice = (
  kind: ReservationNotice['kind'] = 'CREATED',
  contact: ReservationNotice['contact'] = { email: null, phone: null },
  language: ReservationNotice['language'] = 'en',
) =>
  ({
    kind,
    language,
    reservation: {
      id: 'b1d2c3e4-0000-4000-8000-000000000001',
      startsAt: new Date('2026-12-05T10:00:00Z'),
      endsAt: new Date('2026-12-05T12:00:00Z'),
      charger: { code: 'LDN-01-2', stationName: "King's Cross <Fast>", number: 2, address: '1 Pancras Sq, N1', city: 'London' },
    },
    contact,
  }) satisfies ReservationNotice;

describe('notification content', () => {
  it('writes an email with the point, the time in UK time and a link to the app', () => {
    const content = emailContent(notice(), 'https://ev.example', now);
    expect(content.subject).toContain('Your charging point is booked: LDN-01-2');
    expect(content.text).toContain("Charging point: LDN-01-2 King's Cross <Fast>, point 2");
    expect(content.text).toContain('Time (UK): Sat 5 Dec, 10:00 GMT – 12:00');
    expect(content.text).toContain('https://ev.example/#/reservations');
    expect(content.text).not.toContain('Google Calendar');
  });

  it('writes the email in Polish for a booking made in Polish', () => {
    const content = emailContent(notice('CREATED', { email: 'a@b.io', phone: null }, 'pl'), 'https://ev.example', now);
    expect(content.subject).toMatch(/^Stanowisko ładowania zarezerwowane: LDN-01-2, sob\.?,? 5 gru/);
    expect(content.text).toContain("Stanowisko: LDN-01-2 King's Cross <Fast>, stanowisko 2");
    expect(content.text).toContain('Zarządzaj rezerwacjami: https://ev.example/#/reservations');
    expect(content.html).toContain('<html lang="pl">');
  });

  it('asks to delete the event from Google Calendar after a cancellation, in the booking language', () => {
    const en = emailContent(notice('CANCELLED'), 'https://ev.example', now);
    expect(en.subject).toContain('Your booking has been cancelled');
    expect(en.text).toContain('If you added this booking to Google Calendar or another calendar, delete the event there');
    expect(en.html).toContain('delete the event there');
    const pl = emailContent(notice('CANCELLED', { email: 'a@b.io', phone: null }, 'pl'), 'https://ev.example', now);
    expect(pl.subject).toContain('Rezerwacja została anulowana');
    expect(pl.text).toContain('Jeśli ta rezerwacja jest w Twoim Kalendarzu Google lub innym kalendarzu, usuń z niego to wydarzenie');
    expect(emailContent(notice('RESCHEDULED'), 'https://ev.example', now).text).not.toContain('Google Calendar');
  });

  it('escapes user-visible values in the HTML part', () => {
    const { html } = emailContent(notice(), 'https://ev.example', now);
    expect(html).toContain('King&#39;s Cross &#60;Fast&#62;');
    expect(html).not.toContain('<Fast>');
    expect(escapeHtml('"a" & b')).toBe('&#34;a&#34; &#38; b');
  });

  it('builds a calendar event with a 30-minute reminder', () => {
    const ics = reservationIcs(notice(), now);
    expect(ics).toContain('METHOD:PUBLISH');
    expect(ics).toContain('DTSTART:20261205T100000Z');
    expect(ics).toContain('DTEND:20261205T120000Z');
    expect(ics).toContain('UID:b1d2c3e4-0000-4000-8000-000000000001@codibly-ev-charging');
    expect(ics).toContain('TRIGGER:-PT30M');
    expect(ics).toContain("SUMMARY:EV charging · LDN-01-2 King's Cross <Fast>\\, point 2");
    expect(ics).toContain('LOCATION:1 Pancras Sq\\, N1\\, London');
    expect(ics.split('\r\n').every((line) => !line.includes('\n'))).toBe(true);
  });

  it('names the calendar event and its reminder in the booking language', () => {
    const ics = reservationIcs(notice('CREATED', { email: null, phone: null }, 'pl'), now);
    expect(ics).toContain("SUMMARY:Ładowanie auta · LDN-01-2 King's Cross <Fast>\\, stanowisko 2");
    expect(ics).toContain('DESCRIPTION:Ładowanie zaczyna się za 30 minut');
  });

  it('cancels the same event in the calendar when the booking is cancelled', () => {
    const ics = reservationIcs(notice('CANCELLED'), now);
    expect(ics).toContain('METHOD:CANCEL');
    expect(ics).toContain('STATUS:CANCELLED');
    expect(ics).not.toContain('VALARM');
  });

  it('keeps the SMS short', () => {
    const sms = smsContent(notice('RESCHEDULED'));
    expect(sms).toBe('Clean Charge: booking changed – LDN-01-2, Sat 5 Dec, 10:00 GMT – 12:00');
    expect(sms.length).toBeLessThanOrEqual(160);
    expect(smsContent(notice('CANCELLED', { email: null, phone: null }, 'pl'))).toMatch(/^Clean Charge: rezerwacja anulowana – LDN-01-2, /);
  });
});

describe('senders', () => {
  it('masks contact details in logs', () => {
    expect(maskEmail('maks@example.com')).toBe('m***@example.com');
    expect(maskPhone('+48600700800')).toBe('+486***00');
  });

  it('sends an email through the Resend API with the attachment in base64', async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response('{"id":"e1"}', { status: 200 }));
    await new ResendEmailSender('re_test', 'Clean Charge <a@b.io>', fetchFn).send({
      to: 'x@y.io',
      subject: 'S',
      text: 'T',
      html: '<p>T</p>',
      attachments: [{ filename: 'a.ics', content: 'BEGIN:VCALENDAR', contentType: 'text/calendar' }],
    });
    const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer re_test' });
    expect(JSON.parse(init.body as string)).toMatchObject({
      from: 'Clean Charge <a@b.io>',
      to: ['x@y.io'],
      attachments: [{ filename: 'a.ics', content: Buffer.from('BEGIN:VCALENDAR').toString('base64') }],
    });
  });

  it('fails when Resend refuses the email', async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response('invalid from', { status: 422 }));
    await expect(new ResendEmailSender('re_test', 'x', fetchFn).send({ to: 'a@b.io', subject: '', text: '', html: '' })).rejects.toThrow(
      'Resend answered 422: invalid from',
    );
  });

  it('reads the sender name and address', () => {
    expect(parseSender('Clean Charge <me@gmail.com>')).toEqual({ name: 'Clean Charge', email: 'me@gmail.com' });
    expect(parseSender('"Clean Charge" <me@gmail.com>')).toEqual({ name: 'Clean Charge', email: 'me@gmail.com' });
    expect(parseSender(' me@gmail.com ')).toEqual({ email: 'me@gmail.com' });
    expect(parseSender('<me@gmail.com>')).toEqual({ email: 'me@gmail.com' });
  });

  it('sends an email through the Brevo API with the attachment in base64', async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response('{"messageId":"m1"}', { status: 201 }));
    await new BrevoEmailSender('xkeysib-test', 'Clean Charge <me@gmail.com>', fetchFn).send({
      to: 'x@y.io',
      subject: 'S',
      text: 'T',
      html: '<p>T</p>',
      attachments: [{ filename: 'a.ics', content: 'BEGIN:VCALENDAR', contentType: 'text/calendar' }],
    });
    const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init.headers).toMatchObject({ 'api-key': 'xkeysib-test' });
    expect(JSON.parse(init.body as string)).toEqual({
      sender: { name: 'Clean Charge', email: 'me@gmail.com' },
      to: [{ email: 'x@y.io' }],
      subject: 'S',
      textContent: 'T',
      htmlContent: '<p>T</p>',
      attachment: [{ name: 'a.ics', content: Buffer.from('BEGIN:VCALENDAR').toString('base64') }],
    });
  });

  it('leaves out an empty attachment list and fails when Brevo refuses the email', async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response('{"code":"unauthorized"}', { status: 401 }));
    const sender = new BrevoEmailSender('xkeysib-test', 'me@gmail.com', fetchFn);
    await expect(sender.send({ to: 'a@b.io', subject: '', text: '', html: '' })).rejects.toThrow('Brevo answered 401: {"code":"unauthorized"}');
    expect(JSON.parse((fetchFn.mock.calls[0] as [string, RequestInit])[1].body as string)).not.toHaveProperty('attachment');
  });
});

describe('NotificationsService', () => {
  const config = { get: () => 'https://ev.example' } as unknown as ConfigService<EnvironmentVariables, true>;
  const setup = () => {
    const email = { send: vi.fn<EmailSender['send']>().mockResolvedValue() };
    const sms = { send: vi.fn<SmsSender['send']>().mockResolvedValue() };
    return { email, sms, service: new NotificationsService(email, sms, { now: () => now }, config) };
  };

  it('sends nothing when no contact was given', async () => {
    const { email, sms, service } = setup();
    await service.notify(notice());
    expect(email.send).not.toHaveBeenCalled();
    expect(sms.send).not.toHaveBeenCalled();
  });

  it('uses every channel the user gave, with the calendar file attached to the email', async () => {
    const { email, sms, service } = setup();
    await service.notify(notice('CREATED', { email: 'a@b.io', phone: '+48600700800' }));
    expect(email.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'a@b.io',
        attachments: [expect.objectContaining({ filename: 'ev-charging.ics', contentType: 'text/calendar' })],
      }),
    );
    expect(sms.send).toHaveBeenCalledWith('+48600700800', expect.stringContaining('LDN-01-2'));
  });

  it('stops emailing one address after its daily limit, other addresses still get theirs', async () => {
    const { email, service } = setup();
    for (let i = 0; i < EMAILS_PER_RECIPIENT_PER_DAY; i++) await service.notify(notice('CREATED', { email: 'Victim@b.io', phone: null }));
    await service.notify(notice('CANCELLED', { email: 'victim@b.io', phone: null }));
    expect(email.send).toHaveBeenCalledTimes(EMAILS_PER_RECIPIENT_PER_DAY);
    await service.notify(notice('CREATED', { email: 'other@b.io', phone: null }));
    expect(email.send).toHaveBeenLastCalledWith(expect.objectContaining({ to: 'other@b.io' }));
  });

  it('stops emailing anyone after the daily total', async () => {
    const { email, service } = setup();
    for (let i = 0; i < EMAILS_PER_DAY; i++) await service.notify(notice('CREATED', { email: `user${i}@b.io`, phone: null }));
    await service.notify(notice('CREATED', { email: 'late@b.io', phone: null }));
    expect(email.send).toHaveBeenCalledTimes(EMAILS_PER_DAY);
  });

  it('never fails because of a delivery error', async () => {
    const { email, sms, service } = setup();
    email.send.mockRejectedValue(new Error('down'));
    await expect(service.notify(notice('CREATED', { email: 'a@b.io', phone: '+48600700800' }))).resolves.toBeUndefined();
    expect(sms.send).toHaveBeenCalled();
  });
});
