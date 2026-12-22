// Client de l'IA d'Infomaniak (AI Services) : des modèles de langage hébergés en Suisse, avec la même API que celle d'OpenAI.
// Documentation : https://developer.infomaniak.com/docs/api/post/2/ai/%7Bproduct_id%7D/openai/v1/chat/completions

import type { FetchFn } from './feeds.ts';

const API = 'https://api.infomaniak.com';

/**
 * Choisi après un essai de 5 modèles sur les mêmes news (22.12.2026) : AMD, ASML et Alphabet négatifs à chacun des 4 essais,
 * pour des raisons présentes dans les news. Les cas limites peuvent changer d'un essai à l'autre (Johnson & Johnson, Swisscom : 1 fois sur 4).
 * Mistral Small 4, quatre fois moins cher, manquait la loi américaine qui touchait ASML ce jour-là.
 */
export const DEFAULT_MODEL = 'Qwen/Qwen3.5-397B-A17B-FP8';

/** Tarifs en CHF par million de tokens, hors TVA (page « Tarifs » d'Infomaniak, relevés le 22.12.2026). */
export const PRICES: Record<string, { in: number; out: number }> = {
  'google/gemma-4-31B-it': { in: 0.2, out: 0.4 },
  'mistralai/Ministral-3-14B-Instruct-2512': { in: 0.3, out: 0.4 },
  'moonshotai/Kimi-K2.6': { in: 0.6, out: 3 },
  'mistralai/Mistral-Small-4-119B-2603': { in: 0.2, out: 0.75 },
  'Qwen/Qwen3.5-397B-A17B-FP8': { in: 0.8, out: 3.6 },
  'swiss-ai/Apertus-v1.5-70B': { in: 0.7, out: 2.5 },
  'Qwen/Qwen3.8-27B-FP8': { in: 0.4, out: 3 },
  'zai-org/GLM-5.3-Flash': { in: 0.1, out: 0.4 },
};

export function costChf(model: string, tokensIn: number, tokensOut: number): number | null {
  const p = PRICES[model];
  return p ? (tokensIn * p.in + tokensOut * p.out) / 1_000_000 : null;
}

export interface LlmConfig {
  token: string;
  model: string;
  /** Numéro du produit « AI Services » (facultatif : sinon, on le demande à l'API). */
  productId?: string | null;
}

export interface ChatRequest {
  system: string;
  user: string;
  /** Forme exacte de la réponse attendue (JSON Schema). */
  schema: { name: string; schema: Record<string, unknown> };
  maxTokens: number;
}

export interface ChatAnswer {
  text: string;
  tokensIn: number;
  tokensOut: number;
}

async function call(cfg: LlmConfig, path: string, body: unknown, timeoutMs: number, fetchFn: FetchFn): Promise<any> {
  const res = await fetchFn(API + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json: any = await res.json().catch(() => null);
  if (!res.ok) {
    const detail = json?.error?.message ?? json?.error?.description ?? 'réponse sans explication';
    throw new Error(`Infomaniak a répondu ${res.status} : ${String(detail).slice(0, 300)}`);
  }
  return json;
}

async function findProductId(cfg: LlmConfig, fetchFn: FetchFn): Promise<string> {
  if (cfg.productId) return cfg.productId;
  const json = await call(cfg, '/1/ai', undefined, 15_000, fetchFn);
  const id = json?.data?.[0]?.product_id;
  if (!id) throw new Error("Aucun produit « AI Services » sur ce compte Infomaniak : il faut d'abord l'activer");
  return String(id);
}

/** Pose une question au modèle et attend la réponse complète. */
export async function askModel(cfg: LlmConfig, req: ChatRequest, fetchFn: FetchFn = fetch): Promise<ChatAnswer> {
  const productId = await findProductId(cfg, fetchFn);
  const json = await call(
    cfg,
    `/2/ai/${encodeURIComponent(productId)}/openai/v1/chat/completions`,
    {
      model: cfg.model,
      messages: [
        { role: 'system', content: req.system },
        { role: 'user', content: req.user },
      ],
      temperature: 0,
      // Pas de « réflexion » cachée avant la réponse : elle est facturée et prendrait plus de temps que le serveur n'en a.
      reasoning_effort: 'none',
      max_completion_tokens: req.maxTokens,
      response_format: { type: 'json_schema', json_schema: { name: req.schema.name, strict: true, schema: req.schema.schema } },
      // Chez Infomaniak, la réponse arrive morceau par morceau si on ne précise rien.
      stream: false,
    },
    100_000,
    fetchFn,
  );
  const choice = json?.choices?.[0];
  if (choice?.finish_reason === 'length') throw new Error('La réponse du modèle a été coupée avant la fin');
  const text = choice?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw new Error('Le modèle a renvoyé une réponse vide');
  return { text, tokensIn: Number(json.usage?.prompt_tokens ?? 0), tokensOut: Number(json.usage?.completion_tokens ?? 0) };
}
