import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { NotificationsService } from './notifications.service.js';
import { BrevoEmailSender, EMAIL_SENDER, LogEmailSender, LogSmsSender, ResendEmailSender, SMS_SENDER } from './senders.js';

@Module({
  providers: [
    NotificationsService,
    {
      // Real emails only when a provider key is configured (Brevo first); otherwise they are logged.
      provide: EMAIL_SENDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>) => {
        const from = config.get('MAIL_FROM', { infer: true });
        const brevoKey = config.get('BREVO_API_KEY', { infer: true });
        if (brevoKey) return new BrevoEmailSender(brevoKey, from);
        const resendKey = config.get('RESEND_API_KEY', { infer: true });
        return resendKey ? new ResendEmailSender(resendKey, from) : new LogEmailSender();
      },
    },
    { provide: SMS_SENDER, useClass: LogSmsSender },
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
