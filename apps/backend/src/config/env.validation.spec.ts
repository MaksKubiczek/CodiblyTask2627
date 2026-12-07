import { validateEnv } from './env.validation.js';

describe('validateEnv', () => {
  const databaseUrl = 'postgresql://user:pass@localhost:5432/db';

  it('applies defaults for optional variables', () => {
    expect(validateEnv({ DATABASE_URL: databaseUrl })).toEqual({
      DATABASE_URL: databaseUrl,
      PORT: 3000,
      CORS_ORIGINS: ['http://localhost:5173'],
      CARBON_INTENSITY_API_URL: 'https://api.carbonintensity.org.uk',
      APP_URL: 'http://localhost:5173',
      BREVO_API_KEY: undefined,
      RESEND_API_KEY: undefined,
      MAIL_FROM: 'Clean Charge <onboarding@resend.dev>',
      TRUST_PROXY_HOPS: 0,
      RATE_LIMIT_WRITES_PER_MINUTE: 20,
      RATE_LIMIT_READS_PER_MINUTE: 300,
      MAX_ACTIVE_RESERVATIONS: 5,
    });
  });

  it('configures email delivery', () => {
    const env = validateEnv({ DATABASE_URL: databaseUrl, CORS_ORIGINS: 'https://ev.example/', RESEND_API_KEY: 're_123' });
    expect(env).toMatchObject({ APP_URL: 'https://ev.example', RESEND_API_KEY: 're_123' });
    const blank = validateEnv({ DATABASE_URL: databaseUrl, RESEND_API_KEY: '', MAIL_FROM: ' ', APP_URL: '' });
    expect(blank).toMatchObject({ RESEND_API_KEY: undefined, MAIL_FROM: 'Clean Charge <onboarding@resend.dev>', APP_URL: 'http://localhost:5173' });
    expect(() => validateEnv({ DATABASE_URL: databaseUrl, RESEND_API_KEY: 'sk_live' })).toThrow('RESEND_API_KEY');
    expect(() => validateEnv({ DATABASE_URL: databaseUrl, APP_URL: 'ev.example' })).toThrow('APP_URL');
  });

  it('configures Brevo, which needs its verified sender', () => {
    const env = validateEnv({ DATABASE_URL: databaseUrl, BREVO_API_KEY: 'xkeysib-123', MAIL_FROM: ' Clean Charge <me@gmail.com> ' });
    expect(env).toMatchObject({ BREVO_API_KEY: 'xkeysib-123', MAIL_FROM: 'Clean Charge <me@gmail.com>' });
    expect(validateEnv({ DATABASE_URL: databaseUrl, BREVO_API_KEY: '' }).BREVO_API_KEY).toBeUndefined();
    expect(() => validateEnv({ DATABASE_URL: databaseUrl, BREVO_API_KEY: 'xkeysib-123' })).toThrow('MAIL_FROM');
    expect(() => validateEnv({ DATABASE_URL: databaseUrl, BREVO_API_KEY: 're_123', MAIL_FROM: 'a@b.io' })).toThrow('BREVO_API_KEY');
  });

  it('reads the proxy hops and the rate limits', () => {
    const env = validateEnv({ DATABASE_URL: databaseUrl, TRUST_PROXY_HOPS: '1', RATE_LIMIT_WRITES_PER_MINUTE: '5', RATE_LIMIT_READS_PER_MINUTE: '' });
    expect(env).toMatchObject({ TRUST_PROXY_HOPS: 1, RATE_LIMIT_WRITES_PER_MINUTE: 5, RATE_LIMIT_READS_PER_MINUTE: 300 });
    expect(() => validateEnv({ DATABASE_URL: databaseUrl, TRUST_PROXY_HOPS: '-1' })).toThrow('TRUST_PROXY_HOPS');
  });

  it('reads the client address header in lower case and rejects what is not a header name', () => {
    expect(validateEnv({ DATABASE_URL: databaseUrl, CLIENT_IP_HEADER: ' CF-Connecting-IP ' }).CLIENT_IP_HEADER).toBe('cf-connecting-ip');
    expect(validateEnv({ DATABASE_URL: databaseUrl, CLIENT_IP_HEADER: '' }).CLIENT_IP_HEADER).toBeUndefined();
    expect(() => validateEnv({ DATABASE_URL: databaseUrl, CLIENT_IP_HEADER: 'x-ip: 1' })).toThrow('CLIENT_IP_HEADER');
    expect(() => validateEnv({ DATABASE_URL: databaseUrl, RATE_LIMIT_WRITES_PER_MINUTE: '0' })).toThrow('RATE_LIMIT_WRITES_PER_MINUTE');
    expect(validateEnv({ DATABASE_URL: databaseUrl, MAX_ACTIVE_RESERVATIONS: '50' }).MAX_ACTIVE_RESERVATIONS).toBe(50);
  });

  it('parses a comma-separated CORS origin list', () => {
    const env = validateEnv({
      DATABASE_URL: databaseUrl,
      CORS_ORIGINS: 'https://a.example.com, https://b.example.com',
    });
    expect(env.CORS_ORIGINS).toEqual(['https://a.example.com', 'https://b.example.com']);
  });

  it('rejects a missing database URL and an invalid port together', () => {
    expect(() => validateEnv({ PORT: 'abc' })).toThrow(/DATABASE_URL[\s\S]*PORT/);
  });
});
