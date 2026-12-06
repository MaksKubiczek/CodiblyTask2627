/**
 * Validates environment variables at startup so a misconfigured deploy fails
 * fast with a readable message instead of on the first database query.
 */
export interface EnvironmentVariables {
  DATABASE_URL: string;
  PORT: number;
  /** Comma-separated list of origins allowed by CORS (e.g. the deployed frontend). */
  CORS_ORIGINS: string[];
  /** Base URL of the GB Carbon Intensity API (overridable for tests or a proxy). */
  CARBON_INTENSITY_API_URL: string;
  /** Public URL of the frontend, used in links in emails. Default: the first CORS origin. */
  APP_URL: string;
  /** Brevo API key; used before Resend. Without either key emails are only logged. */
  BREVO_API_KEY: string | undefined;
  /** Resend API key (without a verified domain it delivers only to the account owner). */
  RESEND_API_KEY: string | undefined;
  /** Sender of emails, e.g. "Clean Charge <bookings@example.com>": a sender verified in Brevo, or a domain verified in Resend. */
  MAIL_FROM: string;
}

const DEFAULT_CARBON_INTENSITY_API_URL = 'https://api.carbonintensity.org.uk';

export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
  const errors: string[] = [];

  const databaseUrl = config['DATABASE_URL'];
  if (typeof databaseUrl !== 'string' || !/^postgres(ql)?:\/\//.test(databaseUrl)) {
    errors.push('DATABASE_URL must be a PostgreSQL connection string (postgresql://...)');
  }

  const rawPort = config['PORT'] ?? '3000';
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    errors.push(`PORT must be a valid port number, got ${JSON.stringify(rawPort)}`);
  }

  const rawOrigins = config['CORS_ORIGINS'];
  const corsOrigins =
    typeof rawOrigins === 'string'
      ? rawOrigins
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean)
      : ['http://localhost:5173'];

  const rawApiUrl = config['CARBON_INTENSITY_API_URL'] ?? DEFAULT_CARBON_INTENSITY_API_URL;
  if (typeof rawApiUrl !== 'string' || !/^https?:\/\//.test(rawApiUrl)) {
    errors.push('CARBON_INTENSITY_API_URL must be an http(s) URL');
  }

  // Empty values (e.g. an optional variable left blank in the hosting dashboard) mean "not set".
  const rawAppUrl = config['APP_URL'] || corsOrigins[0] || 'http://localhost:5173';
  if (typeof rawAppUrl !== 'string' || !/^https?:\/\//.test(rawAppUrl)) {
    errors.push('APP_URL must be an http(s) URL');
  }

  const resendApiKey = config['RESEND_API_KEY'];
  if (resendApiKey !== undefined && resendApiKey !== '' && (typeof resendApiKey !== 'string' || !resendApiKey.startsWith('re_'))) {
    errors.push('RESEND_API_KEY must be a Resend API key (re_...)');
  }

  const brevoApiKey = config['BREVO_API_KEY'];
  if (brevoApiKey !== undefined && brevoApiKey !== '' && (typeof brevoApiKey !== 'string' || !brevoApiKey.startsWith('xkeysib-'))) {
    errors.push('BREVO_API_KEY must be a Brevo API key (xkeysib-...)');
  }
  const mailFrom = typeof config['MAIL_FROM'] === 'string' ? config['MAIL_FROM'].trim() : '';
  // Brevo sends only from a verified sender, so there is no shared default address to fall back on.
  if (brevoApiKey && !mailFrom) {
    errors.push('MAIL_FROM must be set to the sender verified in Brevo when BREVO_API_KEY is set');
  }

  if (errors.length > 0) {
    throw new Error(`Invalid environment configuration:\n- ${errors.join('\n- ')}`);
  }

  return {
    DATABASE_URL: databaseUrl as string,
    PORT: port,
    CORS_ORIGINS: corsOrigins,
    CARBON_INTENSITY_API_URL: (rawApiUrl as string).replace(/\/+$/, ''),
    APP_URL: (rawAppUrl as string).replace(/\/+$/, ''),
    BREVO_API_KEY: (brevoApiKey as string | undefined) || undefined,
    RESEND_API_KEY: (resendApiKey as string | undefined) || undefined,
    // Resend's shared test sender works without a verified domain (delivers only to the account owner).
    MAIL_FROM: mailFrom || 'Clean Charge <onboarding@resend.dev>',
  };
}
