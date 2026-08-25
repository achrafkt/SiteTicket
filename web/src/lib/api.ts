export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';
const TOKEN_KEY = 'site-ticket-token';

// User-uploaded avatars are stored as backend-relative paths, but seeded/demo
// avatars (DiceBear etc.) are already absolute URLs — prefixing those with
// API_URL would produce a broken concatenated URL, so only relative paths
// get the backend origin prepended.
export function resolveAvatarUrl(avatarUrl: string | null | undefined): string | null {
  if (!avatarUrl) return null;
  return /^https?:\/\//i.test(avatarUrl) ? avatarUrl : `${API_URL}${avatarUrl}`;
}

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

function handleUnauthorized() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem('site-ticket-token');
  localStorage.removeItem('site-ticket-user');
  window.location.href = '/login';
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = typeof window !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null;
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;

  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  if (response.status === 401) {
    handleUnauthorized();
    throw new ApiError('Session expirée, merci de vous reconnecter.', 401);
  }

  const isJson = response.headers.get('content-type')?.includes('application/json');
  const payload = isJson ? await response.json() : null;

  if (!response.ok) {
    const message =
      payload && typeof payload === 'object' && 'message' in payload
        ? String((payload as { message?: string }).message ?? 'Une erreur est survenue.')
        : 'Une erreur est survenue.';
    throw new ApiError(message, response.status);
  }

  return payload as T;
}

export async function apiFetchBlob(
  path: string,
): Promise<{ blob: Blob; filename: string | null }> {
  const token = typeof window !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null;

  const response = await fetch(`${API_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  if (response.status === 401) {
    handleUnauthorized();
    throw new ApiError('Session expirée, merci de vous reconnecter.', 401);
  }

  if (!response.ok) {
    throw new ApiError('Une erreur est survenue.', response.status);
  }

  const disposition = response.headers.get('content-disposition');
  const filenameMatch = disposition ? /filename="?([^"]+)"?/.exec(disposition) : null;

  return { blob: await response.blob(), filename: filenameMatch?.[1] ?? null };
}
