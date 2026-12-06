import { ApiError } from '../api/client';
import { createI18n } from '../i18n/i18n';
import { errorMessage } from './errors';

describe('errorMessage', () => {
  it('fills numbers from the error details into the translated text', () => {
    const tooMany = new ApiError(422, 'TOO_MANY_RESERVATIONS', 'You can hold at most 5 active reservations.', { limit: 5 });
    expect(errorMessage(tooMany, createI18n('en'))).toBe(
      'You can hold at most 5 active reservations. Cancel one in My reservations or wait until one is over.',
    );
    const limited = new ApiError(429, 'RATE_LIMITED', 'Too many requests.', { retryAfterSeconds: 42 });
    expect(errorMessage(limited, createI18n('pl'))).toBe('Za dużo zapytań w krótkim czasie. Spróbuj ponownie za 42 s.');
  });

  it('falls back to the server message for an unknown code and to a generic text for other errors', () => {
    expect(errorMessage(new ApiError(418, 'TEAPOT', 'I am a teapot', 'not an object'), createI18n('en'))).toBe('I am a teapot');
    expect(errorMessage(new Error('boom'), createI18n('en'))).toBe('Something went wrong. Please try again.');
  });
});
