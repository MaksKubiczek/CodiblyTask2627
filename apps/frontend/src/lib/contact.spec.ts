import { checkContact, contactFields, loadContact, saveContact } from './contact';

describe('contact details', () => {
  afterEach(() => localStorage.clear());

  it.each([
    [{ email: '' }, null],
    [{ email: 'maks@example.com' }, null],
    [{ email: 'maks@' }, 'INVALID_EMAIL'],
    [{ email: `${'a'.repeat(250)}@x.io` }, 'INVALID_EMAIL'],
  ])('checks %j', (contact, expected) => {
    expect(checkContact(contact)).toBe(expected);
  });

  it('sends the email only when it was filled in', () => {
    expect(contactFields({ email: ' a@b.io ' })).toEqual({ contactEmail: 'a@b.io' });
    expect(contactFields({ email: '  ' })).toEqual({});
  });

  it('remembers the email only when there is something to remember', () => {
    saveContact({ email: 'a@b.io' });
    expect(loadContact()).toEqual({ email: 'a@b.io' });
    saveContact({ email: '' });
    expect(loadContact()).toBeNull();
    localStorage.setItem('codibly.contact', '{broken');
    expect(loadContact()).toBeNull();
  });

  it('drops a phone number remembered by an earlier version', () => {
    localStorage.setItem('codibly.contact', JSON.stringify({ email: 'a@b.io', phone: '+48600700800' }));
    expect(loadContact()).toEqual({ email: 'a@b.io' });
    localStorage.setItem('codibly.contact', JSON.stringify({ email: '', phone: '+48600700800' }));
    expect(loadContact()).toBeNull();
  });
});
