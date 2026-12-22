import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { storage } from './storage.ts';

/** Dernières réponses reçues : en changeant d'onglet, l'écran s'affiche tout de suite, puis se met à jour. */
const cache = new Map<string, unknown>();

/** Les comptes sont aussi gardés sur l'appareil : à l'ouverture, l'accueil montre les dernières valeurs connues sans attendre. */
// Changer ce numéro si la forme des réponses change : les anciennes valeurs gardées ne seront plus lues.
const SAVED = 'tradebot.saved.1';
const isSaved = (key: string) => key === 'bots' || key.startsWith('bot:');
try {
  for (const [key, value] of Object.entries(JSON.parse(storage.get(SAVED) ?? '{}'))) cache.set(key, value);
} catch {
  storage.set(SAVED, null);
}

function store(key: string, value: unknown) {
  cache.set(key, value);
  if (isSaved(key)) storage.set(SAVED, JSON.stringify(Object.fromEntries([...cache].filter(([k]) => isSaved(k)))));
}

/** Charge des données, puis les rafraîchit tant que l'application est visible. `key` null : rien à charger. */
export function useQuery<T>(key: string | null, fetcher: () => Promise<T>, intervalMs = 0) {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(fetcher);
  latest.current = fetcher;

  const reload = useCallback(async () => {
    if (!key) return;
    try {
      store(key, await latest.current());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
    refresh();
  }, [key]);

  useEffect(() => {
    setError(null);
    reload();
    if (!key || !intervalMs) return;
    const whenVisible = () => {
      if (document.visibilityState === 'visible') reload();
    };
    const timer = setInterval(whenVisible, intervalMs);
    document.addEventListener('visibilitychange', whenVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', whenVisible);
    };
  }, [key, reload, intervalMs]);

  const set = useCallback(
    (data: T) => {
      if (key) store(key, data);
      refresh();
    },
    [key],
  );
  return { data: key ? (cache.get(key) as T | undefined) : undefined, error, reload, set };
}

/** L'heure actuelle, mise à jour régulièrement (pour les « il y a 3 min »). */
export function useNow(intervalMs = 20_000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
