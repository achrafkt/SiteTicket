import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch, apiFetchBlob, ApiError, resolveAvatarUrl } from './api';

function jsonResponse(body: unknown, init: { ok?: boolean; status?: number; contentType?: string } = {}) {
  const { ok = true, status = 200, contentType = 'application/json' } = init;
  return {
    ok,
    status,
    headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? contentType : null) },
    json: () => Promise.resolve(body),
  };
}

describe('resolveAvatarUrl', () => {
  it('returns null for a missing avatar', () => {
    expect(resolveAvatarUrl(null)).toBeNull();
    expect(resolveAvatarUrl(undefined)).toBeNull();
  });

  it('leaves absolute URLs untouched', () => {
    expect(resolveAvatarUrl('https://cdn.example.com/a.png')).toBe('https://cdn.example.com/a.png');
  });

  it('prefixes a relative backend path with API_URL', () => {
    expect(resolveAvatarUrl('/uploads/a.png')).toBe('http://localhost:3001/uploads/a.png');
  });
});

describe('apiFetch / apiFetchBlob', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    localStorage.clear();
    delete (window as unknown as { location?: unknown }).location;
    (window as unknown as { location: { href: string } }).location = { href: '' };
  });

  it('redirects to /login and throws on a 401', async () => {
    localStorage.setItem('site-ticket-token', 'expired-token');
    fetchMock.mockResolvedValue(jsonResponse({}, { ok: false, status: 401 }));

    await expect(apiFetch('/tickets')).rejects.toThrow(ApiError);

    expect(localStorage.getItem('site-ticket-token')).toBeNull();
    expect(window.location.href).toBe('/login');
  });

  it('throws an ApiError with the server message on a non-ok response', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ message: 'Champ requis manquant' }, { ok: false, status: 400 }));

    await expect(apiFetch('/tickets')).rejects.toThrow('Champ requis manquant');
  });

  it('falls back to a generic message when the error payload has none', async () => {
    fetchMock.mockResolvedValue(jsonResponse({}, { ok: false, status: 500 }));

    await expect(apiFetch('/tickets')).rejects.toThrow('Une erreur est survenue.');
  });

  it('returns the parsed JSON payload on success', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ id: 'ticket-1' }));

    await expect(apiFetch('/tickets/ticket-1')).resolves.toEqual({ id: 'ticket-1' });
  });

  it('apiFetchBlob redirects to /login and throws on a 401', async () => {
    localStorage.setItem('site-ticket-token', 'expired-token');
    fetchMock.mockResolvedValue({ ok: false, status: 401, headers: { get: () => null } });

    await expect(apiFetchBlob('/project-hub/1/report')).rejects.toThrow(ApiError);
    expect(window.location.href).toBe('/login');
  });

  it('apiFetchBlob throws a generic ApiError on a non-ok response', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500, headers: { get: () => null } });

    await expect(apiFetchBlob('/project-hub/1/report')).rejects.toThrow('Une erreur est survenue.');
  });

  it('apiFetchBlob returns the blob and filename parsed from content-disposition', async () => {
    const blob = new Blob(['pdf-bytes']);
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      headers: {
        get: (name: string) =>
          name === 'content-disposition' ? 'attachment; filename="rapport-CHA.pdf"' : null,
      },
      blob: () => Promise.resolve(blob),
    });

    const result = await apiFetchBlob('/project-hub/1/report');

    expect(result.blob).toBe(blob);
    expect(result.filename).toBe('rapport-CHA.pdf');
  });

  it('apiFetchBlob returns a null filename when content-disposition is absent', async () => {
    const blob = new Blob(['pdf-bytes']);
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => null },
      blob: () => Promise.resolve(blob),
    });

    const result = await apiFetchBlob('/project-hub/1/report');

    expect(result.filename).toBeNull();
  });
});
