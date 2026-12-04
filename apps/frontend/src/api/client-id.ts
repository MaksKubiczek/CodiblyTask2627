/**
 * Anonymous identity of this browser. The backend scopes "my reservations" by
 * the X-Client-Id header; there are no user accounts in the task, so a random
 * UUID kept in localStorage plays that role.
 */
const STORAGE_KEY = 'codibly.clientId';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function getClientId(storage: Storage = localStorage): string {
  const stored = storage.getItem(STORAGE_KEY);
  if (stored && UUID_PATTERN.test(stored)) return stored;
  const id = crypto.randomUUID();
  storage.setItem(STORAGE_KEY, id);
  return id;
}
