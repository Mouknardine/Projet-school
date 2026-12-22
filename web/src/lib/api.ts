// Client de l'API du serveur.

import type { Answers } from '../../../shared/profile.ts';
import type { BotDetail, BotListItem, BotStatus, ChartRange, EquityPoint, LogEntry, MarketOverview, NewsOverview, StockDetail, Trade } from '../../../shared/types.ts';

/**
 * Adresse du serveur. Vide en local (le serveur de développement relaie /api),
 * et l'URL des fonctions Supabase une fois en ligne (voir web/.env.vercel).
 */
const API = `${(import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')}/api`;

export class ApiError extends Error {}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    // Les lectures partent sans en-tête particulier : le navigateur n'a alors pas besoin d'une vérification CORS préalable.
    res = await fetch(API + path, body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new ApiError('Pas de connexion au serveur');
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? `Le serveur a répondu avec l'erreur ${res.status}`);
  return data as T;
}

export type EquityRange = '1d' | '1w' | '1m' | 'all';

export const api = {
  bots: () => request<BotListItem[]>('GET', '/bots'),
  bot: (id: number) => request<BotDetail>('GET', `/bots/${id}`),
  createBot: (input: { name: string; initialCapital: number; answers: Answers }) => request<BotDetail>('POST', '/bots', input),
  updateBot: (id: number, patch: { status?: BotStatus; name?: string; answers?: Answers }) => request<BotDetail>('PATCH', `/bots/${id}`, patch),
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
