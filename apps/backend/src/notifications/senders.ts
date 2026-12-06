import { Logger } from '@nestjs/common';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  attachments?: { filename: string; content: string; contentType: string }[];
}

/** A channel that delivers emails. Swappable: Brevo or Resend in production, the log locally and in tests. */
export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

/** A channel that delivers SMS. Only the log implementation exists; a provider (e.g. Twilio) plugs in here. */
export interface SmsSender {
  send(to: string, text: string): Promise<void>;
}

export const EMAIL_SENDER = Symbol('EMAIL_SENDER');
export const SMS_SENDER = Symbol('SMS_SENDER');

/** Hides most of an address in logs: "maks@example.com" -> "m***@example.com". */
export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  return `${local.slice(0, 1)}***@${domain}`;
}

export function maskPhone(phone: string): string {
  return `${phone.slice(0, 4)}***${phone.slice(-2)}`;
}

export class LogEmailSender implements EmailSender {
  private readonly logger = new Logger('Email');

  send(message: EmailMessage): Promise<void> {
    this.logger.log(`(not sent, no BREVO_API_KEY or RESEND_API_KEY) to ${maskEmail(message.to)}: ${message.subject}`);
    return Promise.resolve();
  }
}

export class LogSmsSender implements SmsSender {
  private readonly logger = new Logger('Sms');

  send(to: string, text: string): Promise<void> {
    this.logger.log(`(not sent, no SMS provider) to ${maskPhone(to)}: ${text}`);
    return Promise.resolve();
  }
}

/** Sends emails through the Resend HTTP API (https://resend.com/docs/api-reference/emails/send-email). */
export class ResendEmailSender implements EmailSender {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async send(message: EmailMessage): Promise<void> {
    const response = await this.fetchFn('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: this.from,
        to: [message.to],
        subject: message.subject,
        text: message.text,
        html: message.html,
        attachments: message.attachments?.map((a) => ({
          filename: a.filename,
          content: Buffer.from(a.content).toString('base64'),
          content_type: a.contentType,
        })),
      }),
    });
    if (!response.ok) {
      throw new Error(`Resend answered ${response.status}: ${(await response.text()).slice(0, 200)}`);
    }
  }
}

/** "Clean Charge <bookings@example.com>" -> { name, email }; a bare address has no name. */
export function parseSender(from: string): { name?: string; email: string } {
  const match = /^\s*(.*?)\s*<([^<>]+)>\s*$/.exec(from);
  if (!match) return { email: from.trim() };
  const name = match[1].replace(/^"|"$/g, '').trim();
  return name ? { name, email: match[2].trim() } : { email: match[2].trim() };
}

/**
 * Sends emails through the Brevo transactional API (https://developers.brevo.com/reference/sendtransacemail).
 * Unlike Resend without a domain, it delivers to any recipient once the sender address is verified in Brevo.
 */
export class BrevoEmailSender implements EmailSender {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async send(message: EmailMessage): Promise<void> {
    const response = await this.fetchFn('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
      headers: { 'api-key': this.apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        sender: parseSender(this.from),
        to: [{ email: message.to }],
        subject: message.subject,
        textContent: message.text,
        htmlContent: message.html,
        ...(message.attachments?.length
          ? { attachment: message.attachments.map((a) => ({ name: a.filename, content: Buffer.from(a.content).toString('base64') })) }
          : {}),
      }),
    });
    if (!response.ok) {
      throw new Error(`Brevo answered ${response.status}: ${(await response.text()).slice(0, 200)}`);
    }
  }
}
