import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react';
import type { AuthState, UserDto } from '../../../shared/api.ts';
import { Button, Spinner } from '../ui.tsx';
import { api } from './api.ts';
import { clearOfflineData } from './logStore.ts';

type Auth = { state: AuthState; user: UserDto | null; refresh: () => Promise<void>; logout: (options?: { stay?: boolean }) => Promise<void> };

const AuthContext = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ['auth'], queryFn: () => api<AuthState>('/auth/state'), staleTime: 60_000 });

  const refresh = useCallback(async () => {
    await qc.invalidateQueries({ queryKey: ['auth'] });
    await qc.refetchQueries({ queryKey: ['auth'] });
  }, [qc]);

  /** `stay` : rester sur la page (ex. ouvrir un lien d'invitation alors qu'un autre compte est connecté). */
  const logout = useCallback(async ({ stay = false }: { stay?: boolean } = {}) => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    await clearOfflineData();
    qc.clear();
    // Après une déconnexion, on arrive toujours sur l'écran de connexion (pas sur la page publique).
    if (!stay) return window.location.replace('/connexion');
    await qc.fetchQuery({ queryKey: ['auth'], queryFn: () => api<AuthState>('/auth/state') }).catch(() => undefined);
  }, [qc]);

  // La session a expiré côté serveur : on revient proprement à l'écran de connexion.
  useEffect(() => {
    const onExpired = () => qc.setQueryData<AuthState>(['auth'], (old) => (old ? { ...old, user: null } : old));
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, [qc]);

  useEffect(() => {
    if (query.data?.appName) document.title = query.data.appName;
  }, [query.data?.appName]);

  const value = useMemo<Auth | null>(() => (query.data ? { state: query.data, user: query.data.user, refresh, logout } : null), [query.data, refresh, logout]);

  if (!value) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        {query.isError ? (
          <>
            <p className="display text-3xl">Pas de connexion</p>
            <p className="max-w-sm text-mute">Impossible de joindre l'app pour l'instant. Vérifie ton réseau puis réessaie.</p>
            <Button variant="dark" onClick={() => query.refetch()}>
              Réessayer
            </Button>
          </>
        ) : (
          <Spinner />
        )}
      </div>
    );
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): Auth {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('AuthProvider manquant');
  return ctx;
}

/** L'utilisateur connecté (à n'utiliser que dans les pages protégées). */
export function useUser(): UserDto {
  const { user } = useAuth();
  if (!user) throw new Error('Utilisateur non connecté');
  return user;
}
