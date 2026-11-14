import { useMemo, useSyncExternalStore } from 'react';
import type { ServerLog } from '../../../shared/api.ts';
import type { LogUpsert } from '../../../shared/log.ts';
import { api, ApiFailure } from './api.ts';

/**
 * Journaux de séance « d'abord sur le téléphone ».
 * Chaque série validée est écrite tout de suite dans la mémoire du téléphone, puis envoyée
 * au serveur dès que possible. Sans réseau (salle en sous-sol), rien n'est perdu : l'envoi
 * est retenté tout seul au retour de la connexion, et il peut être rejoué sans risque.
 */

export type LocalLog = LogUpsert & { workoutId: string; dirty: boolean; error?: string };

const PREFIX = 'coach.log.';
let userId = '';

const listeners = new Set<() => void>();
const syncedListeners = new Set<() => void>();
let version = 0;

const emit = () => {
  version++;
  for (const listener of listeners) listener();
};

export const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Prévenu après chaque envoi réussi (pour rafraîchir l'accueil et les statistiques). */
export const onSynced = (listener: () => void): (() => void) => {
  syncedListeners.add(listener);
  return () => syncedListeners.delete(listener);
};

const keyOf = (workoutId: string) => `${PREFIX}${userId}.${workoutId}`;

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function setStoreUser(id: string): void {
  if (userId === id) return;
  userId = id;
  emit();
  void syncNow();
}

export function readLocal(workoutId: string): LocalLog | null {
  const raw = safeStorage()?.getItem(keyOf(workoutId));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as LocalLog;
  } catch {
    return null;
  }
}

function store(log: LocalLog): void {
  try {
    safeStorage()?.setItem(keyOf(log.workoutId), JSON.stringify(log));
  } catch {
    /* mémoire pleine ou navigation privée : la séance reste en mémoire vive et sera envoyée au serveur */
  }
  emit();
}

/** Enregistre une modification faite par le client et programme son envoi. */
export function writeLocal(log: Omit<LocalLog, 'dirty' | 'clientUpdatedAt' | 'error'>): LocalLog {
  const next: LocalLog = { ...log, dirty: true, clientUpdatedAt: Date.now() };
  store(next);
  scheduleSync(next.status === 'done' ? 0 : 4000);
  return next;
}

export function removeLocal(workoutId: string): void {
  safeStorage()?.removeItem(keyOf(workoutId));
  emit();
}

/**
 * Réconcilie la version du téléphone et celle du serveur : une modification locale pas
 * encore envoyée gagne toujours ; sinon la plus récente des deux.
 */
export function mergeServer(workoutId: string, server: ServerLog | null): LocalLog | null {
  const local = readLocal(workoutId);
  if (local?.dirty) return local;
  // Le serveur n'a rien (ou la réponse vient d'une copie hors-ligne trop ancienne) : on garde ce que le téléphone connaît.
  if (!server) return local;
  if (local && local.clientUpdatedAt >= server.clientUpdatedAt) return local;
  const { id: _id, ...rest } = server;
  const merged: LocalLog = { ...rest, workoutId, dirty: false };
  store(merged);
  return merged;
}

function allLocal(): LocalLog[] {
  const storage = safeStorage();
  if (!storage || !userId) return [];
  const out: LocalLog[] = [];
  const prefix = `${PREFIX}${userId}.`;
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(prefix)) continue;
    try {
      out.push(JSON.parse(storage.getItem(key) as string) as LocalLog);
    } catch {
      /* entrée illisible : ignorée */
    }
  }
  return out;
}

export const pendingLogs = (): LocalLog[] => allLocal().filter((l) => l.dirty);

let syncing: Promise<void> | null = null;
/** Vrai quand le dernier envoi a échoué (réseau coupé, serveur injoignable). */
let trouble = false;
export const syncTrouble = (): boolean => trouble;
let timer: ReturnType<typeof setTimeout> | undefined;

function scheduleSync(delayMs: number): void {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), delayMs);
}

/** Envoie au serveur tout ce qui attend. Sans réseau, on réessaiera plus tard. */
export function syncNow(): Promise<void> {
  if (syncing) return syncing;
  syncing = (async () => {
    let sent = false;
    for (const log of pendingLogs()) {
      const { workoutId, dirty: _dirty, error: _error, ...payload } = log;
      try {
        await api<ServerLog>(`/me/workouts/${workoutId}/log`, { method: 'PUT', body: payload });
        const current = readLocal(workoutId);
        // Si le client a encore modifié sa séance pendant l'envoi, elle repartira au prochain passage.
        if (current && current.clientUpdatedAt === log.clientUpdatedAt) store({ ...current, dirty: false, error: undefined });
        sent = true;
        trouble = false;
      } catch (err) {
        if (err instanceof ApiFailure && !err.offline && err.status >= 400 && err.status < 500 && err.status !== 401 && err.status !== 429) {
          // Le serveur refuse cette séance (elle a été retirée du programme, par exemple) : inutile d'insister.
          const current = readLocal(workoutId);
          if (current) store({ ...current, dirty: false, error: err.message });
          continue;
        }
        trouble = true;
        emit();
        break;
      }
    }
    if (sent) for (const listener of syncedListeners) listener();
  })().finally(() => {
    syncing = null;
    if (pendingLogs().length) scheduleSync(30_000);
  });
  return syncing;
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => void syncNow());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void syncNow();
  });
  // Un autre onglet a modifié la mémoire du téléphone.
  window.addEventListener('storage', (e) => e.key?.startsWith(PREFIX) && emit());
}

/** À la déconnexion : on tente un dernier envoi, puis on efface tout ce que l'appareil gardait. */
export async function clearOfflineData(): Promise<void> {
  await syncNow().catch(() => undefined);
  const storage = safeStorage();
  if (storage) {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(PREFIX)) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
  }
  navigator.serviceWorker?.controller?.postMessage({ type: 'clear-api-cache' });
  userId = '';
  emit();
}

const getVersion = () => version;

export function useLocalLog(workoutId: string | undefined): LocalLog | null {
  const v = useSyncExternalStore(subscribe, getVersion);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => (workoutId ? readLocal(workoutId) : null), [workoutId, v]);
}

/** Fait redessiner un composant à chaque changement des journaux gardés sur le téléphone. */
export const useStoreVersion = (): number => useSyncExternalStore(subscribe, getVersion);

/** Nombre de séances qui attendent encore d'être envoyées. */
export function usePendingCount(): number {
  const v = useSyncExternalStore(subscribe, getVersion);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => pendingLogs().length, [v]);
}
