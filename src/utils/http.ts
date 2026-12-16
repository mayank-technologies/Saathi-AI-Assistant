export async function readJsonSafe<T = Record<string, unknown>>(
  res: Response,
  fallbackError = 'Unexpected response from server',
): Promise<T> {
  const raw = await res.text();
  if (!raw || !raw.trim()) {
    if (!res.ok) {
      throw new Error(`${fallbackError} (${res.status})`);
    }
    return {} as T;
  }

  try {
    return JSON.parse(raw) as T;
  } catch {
    if (res.status === 404) {
      throw new Error(
        'API route unavailable (404). Make sure the backend or serverless API routes are deployed.',
      );
    }
    if (!res.ok) {
      throw new Error(`${fallbackError} (${res.status})`);
    }
    throw new Error('Server returned a non-JSON response.');
  }
}
