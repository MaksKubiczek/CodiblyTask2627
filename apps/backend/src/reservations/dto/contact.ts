import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, Matches, MaxLength } from 'class-validator';

/** Empty values mean "not given". */
const blankToUndefined = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? undefined : value);

/** Optional email, trimmed and lower-cased. */
export function ContactEmail(): PropertyDecorator {
  return applyDecorators(
    Transform(({ value }) => {
      const v = blankToUndefined(value);
      return typeof v === 'string' ? v.trim().toLowerCase() : v;
    }),
    IsOptional(),
    MaxLength(254, { message: 'contactEmail must be at most 254 characters' }),
    IsEmail({}, { message: 'contactEmail must be a valid email address' }),
  );
}

/**
 * Optional phone number in international (E.164) form. Spaces, dashes, dots and
 * brackets are removed and a leading "00" becomes "+", so "+48 600-700-800" and
 * "0048600700800" are both stored as "+48600700800".
 */
export function ContactPhone(): PropertyDecorator {
  return applyDecorators(
    Transform(({ value }) => {
      const v = blankToUndefined(value);
      return typeof v === 'string' ? v.replace(/[\s\-.()]/g, '').replace(/^00/, '+') : v;
    }),
    IsOptional(),
    Matches(/^\+[1-9]\d{7,14}$/, {
      message: 'contactPhone must be an international phone number with a country code, e.g. +48 600 700 800',
    }),
  );
}
