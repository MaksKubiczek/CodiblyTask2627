import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CLOCK, type Clock } from '../common/clock.js';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { FixedWindowLimiter } from '../common/rate-limit.js';
import { emailContent, type ReservationNotice, smsContent } from './notification-content.js';
import { EMAIL_SENDER, type EmailSender, maskEmail, SMS_SENDER, type SmsSender } from './senders.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Emails to one address per day: a booking, a change and a cancellation are three, so this leaves room for real use. */
export const EMAILS_PER_RECIPIENT_PER_DAY = 10;
/** Emails per day in total, under the provider's free quota (Brevo: 300), so the quota is never used up by abuse. */
export const EMAILS_PER_DAY = 250;

/**
 * Tells the user about their reservation on the channels they gave (email,
 * phone). Delivery is best effort: it never fails or delays the booking, a
 * failure is only logged. The caller does not await it.
 *
 * Anyone can type any address into a booking, so emails are capped per
 * recipient and in total per day: the app cannot be used to flood someone's
 * inbox or to burn the sender's quota. Over a cap the email is only logged.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly emailLimiter: FixedWindowLimiter;

  constructor(
    @Inject(EMAIL_SENDER) private readonly email: EmailSender,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {
    this.emailLimiter = new FixedWindowLimiter(clock, DAY_MS);
  }

  /** Counts the email against both caps; false when either is used up. */
  private mayEmail(to: string): boolean {
    const recipient = `to:${to.toLowerCase()}`;
    if (!this.emailLimiter.hasRoom(recipient, EMAILS_PER_RECIPIENT_PER_DAY) || !this.emailLimiter.hasRoom('all', EMAILS_PER_DAY)) {
      return false;
    }
    this.emailLimiter.hit(recipient, EMAILS_PER_RECIPIENT_PER_DAY);
    this.emailLimiter.hit('all', EMAILS_PER_DAY);
    return true;
  }

  async notify(notice: ReservationNotice): Promise<void> {
    const deliveries: Promise<void>[] = [];
    const { email, phone } = notice.contact;
    if (email && !this.mayEmail(email)) {
      this.logger.warn(`Email for reservation ${notice.reservation.id} not sent: daily limit reached for ${maskEmail(email)} or in total`);
    } else if (email) {
      const content = emailContent(notice, this.config.get('APP_URL', { infer: true }), this.clock.now());
      deliveries.push(
        this.email.send({
          to: email,
          subject: content.subject,
          text: content.text,
          html: content.html,
          attachments: [{ filename: 'ev-charging.ics', content: content.ics, contentType: 'text/calendar' }],
        }),
      );
    }
    if (phone) deliveries.push(this.sms.send(phone, smsContent(notice)));

    const results = await Promise.allSettled(deliveries);
    for (const result of results) {
      if (result.status === 'rejected') {
        this.logger.warn(`Notification for reservation ${notice.reservation.id} failed: ${String(result.reason)}`);
      }
    }
  }
}
