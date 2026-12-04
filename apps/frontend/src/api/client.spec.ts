import { api, ApiError } from './client';
import { getClientId } from './client-id';

function mockFetch(status: number, body: unknown) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status }));
}

describe('getClientId', () => {
  it('creates a UUID once and reuses it', () => {
    const id = getClientId();
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(getClientId()).toBe(id);
  });

  it('replaces a corrupted stored value', () => {
    localStorage.setItem('codibly.clientId', 'not-a-uuid');
    expect(getClientId()).not.toBe('not-a-uuid');
  });
});

describe('api client', () => {
  it('sends the client id header and JSON body', async () => {
    const fetch = mockFetch(201, { id: 'r1' });
    await api.createReservation({ chargerId: 'c1', startsAt: '2026-12-05T04:00:00.000Z', hours: 3 });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('/api/reservations');
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({ 'X-Client-Id': getClientId(), 'Content-Type': 'application/json' });
    expect(JSON.parse(init?.body as string)).toEqual({ chargerId: 'c1', startsAt: '2026-12-05T04:00:00.000Z', hours: 3 });
  });

  it('turns an error body into an ApiError with its code and details', async () => {
    mockFetch(409, { statusCode: 409, code: 'SLOT_TAKEN', message: 'taken', details: { conflicts: [] } });
    const error = await api.getMyReservations().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: 'SLOT_TAKEN', details: { conflicts: [] } });
  });

  it('reports a network failure as NETWORK_ERROR', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(api.getChargers()).rejects.toMatchObject({ code: 'NETWORK_ERROR', status: 0 });
  });

  it('sends the idempotency key of a booking', async () => {
    const fetch = mockFetch(201, { id: 'r1' });
    await api.createReservation({ chargerId: 'c1', startsAt: '2026-12-05T04:00:00.000Z', hours: 3 }, 'key-12345678');
    expect(fetch.mock.calls[0][1]?.headers).toMatchObject({ 'Idempotency-Key': 'key-12345678' });
  });

  it('retries a read once when the server is briefly unavailable', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }));
    await expect(api.getChargers()).resolves.toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('never retries a booking automatically', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('', { status: 503 }));
    await expect(api.createReservation({ chargerId: 'c1', startsAt: 'x', hours: 1 })).rejects.toMatchObject({ status: 503 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('reports a timeout and keeps the request id of a server error', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new DOMException('timed out', 'TimeoutError'));
    await expect(api.createReservation({ chargerId: 'c1', startsAt: 'x', hours: 1 })).rejects.toMatchObject({ code: 'TIMEOUT' });

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ statusCode: 500, code: 'INTERNAL_ERROR', message: 'oops' }), {
        status: 500,
        headers: { 'X-Request-Id': 'req-42' },
      }),
    );
    await expect(api.cancelReservation('r1')).rejects.toMatchObject({ code: 'INTERNAL_ERROR', requestId: 'req-42' });
  });

  it('handles an error response without a JSON body', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('Bad Gateway', { status: 502 }));
    await expect(api.getChargers()).rejects.toMatchObject({ code: 'UNKNOWN_ERROR', status: 502 });
  });
});
