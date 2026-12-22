// Client de l'API du serveur.

import type { AppConfig, BotDetail, BotListItem, BotStatus, ChartRange, EquityPoint, LogEntry, MarketOverview, NewsOverview, StockDetail, Trade } from '../../../shared/types.ts';

const PASSWORD_KEY = 'tradebot.adminPassword';

/**
 * Adresse du serveur. Vide en local (le serveur de développement relaie /api),
 * et l'URL des fonctions Supabase une fois en ligne (voir web/.env.vercel).
 */
const API = `${(import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')}/api`;

export class ApiError extends Error {}

const storage = {
  get: (key: string) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key: string, value: string | null) => {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      // Stockage indisponible (navigation privée) : rien n'est retenu.
    }
  },
};
export { storage };

let password = storage.get(PASSWORD_KEY);

/** Demande le mot de passe à l'écran. Remplacée par la vraie fenêtre au démarrage (PasswordSheet). */
let askPassword: (wrong: boolean) => Promise<string | null> = async () => null;
export function onPasswordNeeded(ask: typeof askPassword) {
  askPassword = ask;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    // Les lectures partent sans en-tête particulier : le navigateur n'a alors pas besoin d'une vérification CORS préalable.
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (password && method !== 'GET') headers['x-admin-password'] = password;
    let res: Response;
    try {
      res = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch {
      throw new ApiError('Pas de connexion au serveur');
    }
    if (res.status === 204) return undefined as T;
    const data = await res.json().catch(() => ({}));
    if (res.ok) return data as T;
    if (res.status === 401 && data.authRequired && attempt < 5) {
      password = await askPassword(!!password);
      storage.set(PASSWORD_KEY, password);
      if (password) continue;
      throw new ApiError('Mot de passe nécessaire pour cette action');
    }
    throw new ApiError(data.error ?? `Le serveur a répondu avec l'erreur ${res.status}`);
  }
}

export type EquityRange = '1d' | '1w' | '1m' | 'all';

export const api = {
  config: () => request<AppConfig>('GET', '/config'),
  bots: () => request<BotListItem[]>('GET', '/bots'),
  bot: (id: number) => request<BotDetail>('GET', `/bots/${id}`),
  createBot: (input: { name: string; initialCapital: number; maxLossPct: number }) => request<BotDetail>('POST', '/bots', input),
  updateBot: (id: number, patch: { status?: BotStatus; name?: string }) => request<BotDetail>('PATCH', `/bots/${id}`, patch),
  deleteBot: (id: number) => request<void>('DELETE', `/bots/${id}`),
  closePosition: (id: number, symbol: string) => request<BotDetail>('POST', `/bots/${id}/positions/${encodeURIComponent(symbol)}/close`),
  trades: (id: number) => request<Trade[]>('GET', `/bots/${id}/trades`),
  equity: (id: number, range: EquityRange) => request<EquityPoint[]>('GET', `/bots/${id}/equity?range=${range}`),
  logs: (id: number) => request<LogEntry[]>('GET', `/bots/${id}/logs?limit=150&levels=signal,warn,error,info`),
  market: () => request<MarketOverview>('GET', '/market'),
  stock: (symbol: string, range: ChartRange) => request<StockDetail>('GET', `/stocks/${encodeURIComponent(symbol)}?range=${range}`),
  news: () => request<NewsOverview>('GET', '/news?limit=10'),
  csv: {
    trades: (id: number) => `${API}/bots/${id}/trades.csv`,
    logs: (id: number) => `${API}/bots/${id}/logs.csv`,
    equity: (id: number) => `${API}/bots/${id}/equity.csv`,
    news: `${API}/news.csv`,
  },
};
