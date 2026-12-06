import type { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { emailContent, escapeHtml, type ReservationNotice, reservationIcs, smsContent } from './notification-content.js';
import { NotificationsService } from './notifications.service.js';
import { BrevoEmailSender, type EmailSender, maskEmail, maskPhone, parseSender, ResendEmailSender, type SmsSender } from './senders.js';

const now = new Date('2026-12-04T09:00:00Z');
const notice = (kind: ReservationNotice['kind'] = 'CREATED', contact: ReservationNotice['contact'] = { email: null, phone: null }) =>
  ({
    kind,
    reservation: {
      id: 'b1d2c3e4-0000-4000-8000-000000000001',
      startsAt: new Date('2026-12-05T10:00:00Z'),
      endsAt: new Date('2026-12-05T12:00:00Z'),
      charger: { code: 'LDN-01', name: 'King\'s Cross <Fast>', address: '1 Pancras Sq, N1', city: 'London' },
    },
    contact,
  }) satisfies ReservationNotice;

describe('notification content', () => {
  it('writes an email with the time in UK time and a link to the app', () => {
    const content = emailContent(notice(), 'https://ev.example', now);
    expect(content.subject).toContain('Your charger is booked: LDN-01');
    expect(content.text).toContain('Sat 5 Dec, 10:00 GMT – 12:00');
    expect(content.text).toContain('https://ev.example/#/reservations');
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
    expect(ics).toContain('LOCATION:1 Pancras Sq\\, N1\\, London');
    expect(ics.split('\r\n').every((line) => !line.includes('\n'))).toBe(true);
  });

  it('cancels the same event in the calendar when the booking is cancelled', () => {
    const ics = reservationIcs(notice('CANCELLED'), now);
    expect(ics).toContain('METHOD:CANCEL');
    expect(ics).toContain('STATUS:CANCELLED');
    expect(ics).not.toContain('VALARM');
  });

  it('keeps the SMS short', () => {
    const sms = smsContent(notice('RESCHEDULED'));
    expect(sms).toBe('Clean Charge: booking has been changed – LDN-01, Sat 5 Dec, 10:00 GMT – 12:00');
    expect(sms.length).toBeLessThanOrEqual(160);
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
    expect(sms.send).toHaveBeenCalledWith('+48600700800', expect.stringContaining('LDN-01'));
  });

  it('never fails because of a delivery error', async () => {
    const { email, sms, service } = setup();
    email.send.mockRejectedValue(new Error('down'));
    await expect(service.notify(notice('CREATED', { email: 'a@b.io', phone: '+48600700800' }))).resolves.toBeUndefined();
    expect(sms.send).toHaveBeenCalled();
  });
});
