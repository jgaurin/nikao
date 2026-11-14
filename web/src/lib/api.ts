import type { ApiError } from '../../../shared/api.ts';

/** Erreur renvoyée par le serveur (ou absence de réseau), avec un message en français prêt à afficher. */
export class ApiFailure extends Error {
  readonly status: number;
  readonly code: string;
  readonly issues: NonNullable<ApiError['issues']>;

  constructor(status: number, code: string, message: string, issues: ApiError['issues'] = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.issues = issues ?? [];
  }

  get offline(): boolean {
    return this.status === 0 || this.code === 'offline';
  }
}

type Options = { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; signal?: AbortSignal };

export async function api<T>(path: string, options: Options = {}): Promise<T> {
  const hasBody = options.body !== undefined;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: options.method ?? (hasBody ? 'POST' : 'GET'),
      headers: hasBody ? { 'Content-Type': 'application/json' } : undefined,
      body: hasBody ? JSON.stringify(options.body) : undefined,
      credentials: 'same-origin',
      signal: options.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiFailure(0, 'offline', 'Pas de connexion. Vérifie ton réseau puis réessaie.');
  }
  const data = (await res.json().catch(() => null)) as (ApiError & T) | null;
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('auth:expired'));
    throw new ApiFailure(res.status, data?.error ?? 'error', data?.message ?? 'Une erreur est survenue. Réessaie dans un instant.', data?.issues);
  }
  return data as T;
}

export const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : 'Une erreur est survenue.');
