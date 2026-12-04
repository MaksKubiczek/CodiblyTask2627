import { checkContact, contactFields, loadContact, normalizePhone, saveContact } from './contact';

describe('contact details', () => {
  it('normalises phone numbers to the international form', () => {
    expect(normalizePhone('+48 (600) 700-800')).toBe('+48600700800');
    expect(normalizePhone('0044 7700.900.123')).toBe('+447700900123');
  });

  it.each([
    [{ email: '', phone: '' }, null],
    [{ email: 'maks@example.com', phone: '+44 7700 900123' }, null],
    [{ email: 'maks@', phone: '' }, 'INVALID_EMAIL'],
    [{ email: `${'a'.repeat(250)}@x.io`, phone: '' }, 'INVALID_EMAIL'],
    [{ email: '', phone: '600 700 800' }, 'INVALID_PHONE'],
    [{ email: '', phone: '+48 600' }, 'INVALID_PHONE'],
  ])('checks %j', (contact, expected) => {
    expect(checkContact(contact)).toBe(expected);
  });

  it('sends only the fields that were filled in', () => {
    expect(contactFields({ email: ' a@b.io ', phone: '' })).toEqual({ contactEmail: 'a@b.io' });
    expect(contactFields({ email: '', phone: '0048 600 700 800' })).toEqual({ contactPhone: '+48600700800' });
  });

  it('remembers the contact only when there is something to remember', () => {
    saveContact({ email: 'a@b.io', phone: '' });
    expect(loadContact()).toEqual({ email: 'a@b.io', phone: '' });
    saveContact({ email: '', phone: '' });
    expect(loadContact()).toBeNull();
    localStorage.setItem('codibly.contact', '{broken');
    expect(loadContact()).toBeNull();
  });
});
