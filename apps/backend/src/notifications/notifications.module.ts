import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { NotificationsService } from './notifications.service.js';
import { EMAIL_SENDER, LogEmailSender, LogSmsSender, ResendEmailSender, SMS_SENDER } from './senders.js';

@Module({
  providers: [
    NotificationsService,
    {
      // Real emails only when a Resend key is configured; otherwise they are logged.
      provide: EMAIL_SENDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>) => {
        const apiKey = config.get('RESEND_API_KEY', { infer: true });
        return apiKey ? new ResendEmailSender(apiKey, config.get('MAIL_FROM', { infer: true })) : new LogEmailSender();
      },
    },
    { provide: SMS_SENDER, useClass: LogSmsSender },
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
