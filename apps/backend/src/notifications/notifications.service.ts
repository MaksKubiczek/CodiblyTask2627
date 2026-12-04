import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CLOCK, type Clock } from '../common/clock.js';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { emailContent, type ReservationNotice, smsContent } from './notification-content.js';
import { EMAIL_SENDER, type EmailSender, SMS_SENDER, type SmsSender } from './senders.js';

/**
 * Tells the user about their reservation on the channels they gave (email,
 * phone). Delivery is best effort: it never fails or delays the booking, a
 * failure is only logged. The caller does not await it.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @Inject(EMAIL_SENDER) private readonly email: EmailSender,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  async notify(notice: ReservationNotice): Promise<void> {
    const deliveries: Promise<void>[] = [];
    const { email, phone } = notice.contact;
    if (email) {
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
