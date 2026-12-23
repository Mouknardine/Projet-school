import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createApi } from '../server/app.ts';
import { createSqliteRepo } from '../server/db-sqlite.ts';
import { activeNotes, buildQuestion, dueDay, newsHours, parseNotes, runEveningAnalysis } from '../server/news/analysis.ts';
import { parseRss, type FetchFn } from '../server/news/feeds.ts';
import { costChf } from '../server/news/infomaniak.ts';
import type { Repo } from '../server/repo.ts';
import { tickBot } from '../server/trading/engine.ts';
import { MARKET_INDEX, RULE } from '../server/trading/rule.ts';
import { fakeMarket } from './helpers.ts';

const DAY = 86_400_000;
const LLM = { token: 'cle-de-test', model: 'mistralai/Mistral-Small-4-119B-2603' };
/** Les actions que l'IA doit lire ce soir. */
const READ = async () => new Map([['NVDA', [{ id: 1, held: true }]]]);
/** Lundi 18 janvier 2027, 22 h 35 en Suisse. */
const EVENING = Date.parse('2027-01-18T21:35:00Z');

const rss = (items: { title: string; time: number; description?: string }[]) =>
  `<?xml version="1.0"?><rss version="2.0"><channel><title>Yahoo! Finance</title>${items
    .map(
      (i) =>
        `<item><description>${i.description ?? 'Résumé'}</description><guid isPermaLink="false">x</guid><link>https://finance.yahoo.com/a.html?.tsrc=rss</link><pubDate>${new Date(i.time).toUTCString()}</pubDate><title>${i.title}</title></item>`,
    )
    .join('')}</channel></rss>`;

const answer = (notes: unknown, extra: Record<string, unknown> = {}) => ({
  choices: [{ message: { content: JSON.stringify({ notes }) }, finish_reason: 'stop', ...extra }],
  usage: { prompt_tokens: 5000, completion_tokens: 400 },
});

/** Faux internet : les flux de Yahoo et l'API d'Infomaniak. */
function fakeWeb(opts: { chat?: () => Response; feed?: (symbol: string) => Response } = {}) {
  const calls: { url: string; body: any; auth: string | null }[] = [];
  const fetchFn: FetchFn = async (url, init) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null, auth: new Headers(init?.headers).get('Authorization') });
    if (url.startsWith('https://feeds.finance.yahoo.com/')) {
      const symbol = new URL(url).searchParams.get('s')!;
      return opts.feed?.(symbol) ?? new Response(rss([{ title: `News de ${symbol}`, time: EVENING - 3_600_000 }]));
    }
    if (url === 'https://api.infomaniak.com/1/ai') return Response.json({ result: 'success', data: [{ product_id: 42 }] });
    if (url === 'https://api.infomaniak.com/2/ai/42/openai/v1/chat/completions')
      return opts.chat?.() ?? Response.json(answer([{ symbole: 'NVDA', raison: 'Prévisions abaissées.', note: 'négative' }]));
    throw new Error(`adresse inattendue : ${url}`);
  };
  return { fetchFn, calls, chats: () => calls.filter((c) => c.url.includes('chat')).length };
}

async function repoWithBot(overrides: Record<string, unknown> = {}): Promise<{ repo: Repo; id: number }> {
  const repo = createSqliteRepo(':memory:');
  const id = await repo.insertBot(
    {
      name: 'Test',
      initialCapital: 10_000,
      symbols: [],
      strategy: 'momentum',
      params: { ...RULE, profile: 5 },
      positionSizePct: 12.5,
      stopLossPct: 8,
      takeProfitPct: 0,
      feePct: 0,
      allowFractional: true,
      currency: 'CHF',
      broker: 'simple',
      maxLossPct: 0,
      ...overrides,
    },
    { [MARKET_INDEX]: 125 },
    { [MARKET_INDEX]: 0.8 },
    EVENING,
  );
  return { repo, id };
}

/** Un matin où Nvidia est l'action la plus forte, devant Apple : sans les news, le bot achète les deux. */
async function risingDay(repo: Repo, id: number, now: number) {
  const { fetchQuotes } = fakeMarket(now, { rising: { NVDA: 1, AAPL: 0.5 }, open: true });
  await tickBot(repo, id, { fetchQuotes, fetchSplits: async () => [], now: () => now });
  const trades = (await repo.listTrades(id)).sort((a, b) => b.symbol.localeCompare(a.symbol));
  return { trades, logs: await repo.listLogs(id, 20) };
}

describe('news : lecture et heure', () => {
  it('lit un flux RSS et ignore les articles illisibles', () => {
    const xml = rss([
      { title: 'Nestl&#233; &amp; Froneri', time: EVENING - 2 * DAY, description: '<![CDATA[<b>Vente</b> en Malaisie]]>' },
      { title: 'La plus récente', time: EVENING },
    ]).replace('</channel>', '<item><title>Sans date</title><link>https://x.ch</link></item><item><title>Lien piégé</title><link>javascript:alert(1)</link><pubDate>Mon, 18 Jan 2027 10:00:00 +0000</pubDate></item></channel>');
    const items = parseRss(xml, 'NESN.SW');
    assert.deepEqual(items.map((i) => i.title), ['La plus récente', 'Nestlé & Froneri']);
    assert.equal(items[1].summary, 'Vente en Malaisie');
    assert.equal(items[1].time, EVENING - 2 * DAY);
  });

  it("attend 22 h 30 en Suisse, en hiver comme en été", () => {
    assert.equal(dueDay(Date.parse('2027-01-18T21:29:00Z')), null);
    assert.equal(dueDay(Date.parse('2027-01-18T21:30:00Z')), '2027-01-18');
    assert.equal(dueDay(Date.parse('2027-01-18T23:10:00Z')), null); // déjà le 19 janvier en Suisse
    assert.equal(dueDay(Date.parse('2027-04-01T20:29:00Z')), null);
    assert.equal(dueDay(Date.parse('2027-04-01T20:30:00Z')), '2027-04-01');
  });

  it('lit tout le week-end le dimanche soir', () => {
    assert.equal(newsHours(EVENING), 24);
    assert.equal(newsHours(Date.parse('2027-01-17T21:35:00Z')), 48);
  });
});

describe('news : question et réponse', () => {
  const news = [
    { symbol: null, title: 'La BNS baisse son taux', summary: '', link: 'https://x', time: EVENING },
    { symbol: 'NESN.SW', title: 'Nestlé abaisse ses prévisions', summary: 'Ventes en baisse', link: 'https://x', time: EVENING },
  ];

  it('présente chaque valeur avec ses propres news', () => {
    const q = buildQuestion(['NESN.SW', 'XOM'], news, EVENING);
    assert.match(q, /## Actualité générale\n- \[18\.01.*22:35\] La BNS baisse son taux/);
    assert.match(q, /## NESN\.SW : Nestlé \(.*\n- .*Nestlé abaisse ses prévisions — Ventes en baisse/);
    assert.match(q, /## XOM : ExxonMobil \(.*\)\n- \(aucune news\)/);
  });

  it('une valeur oubliée ou mal notée compte comme neutre', () => {
    const text = '```json\n{"notes":[{"symbole":"NESN.SW","raison":"Prévisions abaissées.","note":"négative"},{"symbole":"XOM","raison":"?","note":"catastrophique"},{"symbole":"PIRATE","raison":"","note":"négative"}]}\n```';
    const notes = parseNotes(text, ['NESN.SW', 'XOM', 'GE'], news);
    assert.deepEqual(notes.map((n) => [n.symbol, n.rating, n.newsCount]), [['NESN.SW', 'negative', 1], ['XOM', 'neutral', 0], ['GE', 'neutral', 0]]);
    assert.throws(() => parseNotes("Désolé, je ne peux pas.", ['XOM'], news), /forme demandée/);
    assert.throws(() => parseNotes('{"notes":"non"}', ['XOM'], news), /forme demandée/);
  });

  it('refuse une note sans vraie raison', () => {
    // Vu au premier essai avec le vrai modèle : la raison d'AMD était juste « positive ».
    const [amd, xom] = parseNotes('{"notes":[{"symbole":"AMD","raison":"positive","note":"positive"},{"symbole":"XOM","raison":"","note":"négative"}]}', ['AMD', 'XOM'], []);
    assert.equal(amd.rating, 'neutral');
    assert.match(amd.reason, /sans expliquer/);
    assert.equal(xom.rating, 'neutral');
  });

  it('enlève la note répétée au début de la raison, et rien d’autre', () => {
    // Vu à la première vraie analyse, le 22.12.2026.
    const reason = (raison: string, note: string) => parseNotes(JSON.stringify({ notes: [{ symbole: 'RBLX', raison, note }] }), ['RBLX'], [])[0].reason;
    assert.equal(reason('négative - Le gouvernement américain attaque Roblox en justice.', 'négative'), 'Le gouvernement américain attaque Roblox en justice.');
    assert.equal(reason('Neutre : aucune news n’annonce un fait important.', 'neutre'), 'Aucune news n’annonce un fait important.');
    assert.equal(reason('Positive pour le cours : le régulateur accepte le vaccin.', 'positive'), 'Positive pour le cours : le régulateur accepte le vaccin.');
    // Une contradiction entre la raison et la note reste visible.
    assert.equal(reason('Négative - une enquête est ouverte.', 'neutre'), 'Négative - une enquête est ouverte.');
    assert.match(reason('positive - oui.', 'positive'), /sans expliquer/);
  });

  it("calcule le prix d'un appel", () => {
    assert.ok(Math.abs(costChf(LLM.model, 10_000, 1000)! - 0.00275) < 1e-12);
    assert.equal(costChf('modele/inconnu', 1, 1), null);
  });
});

describe("news : l'analyse du soir", () => {
  it('ne se fait qu’une fois par jour et garde tout', async () => {
    const { repo } = await repoWithBot();
    const web = fakeWeb();
    assert.equal(await runEveningAnalysis(repo, LLM, READ, EVENING - 3_600_000, web.fetchFn), 'too_early');
    assert.equal(web.calls.length, 0);
    assert.equal(await runEveningAnalysis(repo, LLM, READ, EVENING, web.fetchFn), 'done');
    assert.equal(await runEveningAnalysis(repo, LLM, READ, EVENING + 600_000, web.fetchFn), 'nothing_to_do');
    assert.equal(web.chats(), 1);

    const chat = web.calls.find((c) => c.url.includes('chat'))!;
    assert.equal(chat.auth, 'Bearer cle-de-test');
    assert.equal(chat.body.model, LLM.model);
    assert.equal(chat.body.stream, false);
    assert.equal(chat.body.response_format.type, 'json_schema');

    const [a] = await repo.listNewsAnalyses(5);
    assert.equal(a.day, '2027-01-18');
    assert.equal(a.status, 'done');
    assert.equal(a.news.length, 3); // deux flux généraux et celui de Nvidia
    assert.deepEqual(a.notes, [{ symbol: 'NVDA', name: 'Nvidia', rating: 'negative', reason: 'Prévisions abaissées.', newsCount: 1, readFor: [{ id: 1, held: true }] }]);
    assert.ok(Math.abs(a.costChf! - 0.0013) < 1e-12);
  });

  it("réessaie après une panne, trois fois au maximum", async () => {
    const { repo } = await repoWithBot();
    const web = fakeWeb({ chat: () => Response.json({ error: { message: 'Quota dépassé' } }, { status: 429 }) });
    for (let i = 0; i < 5; i++) await runEveningAnalysis(repo, LLM, READ, EVENING + i * 420_000, web.fetchFn);
    assert.equal(web.chats(), 3);
    const [a] = await repo.listNewsAnalyses(1);
    assert.equal(a.status, 'error');
    assert.match(a.error!, /429 : Quota dépassé/);

    const late = await repoWithBot();
    assert.equal(await runEveningAnalysis(late.repo, LLM, READ, EVENING, web.fetchFn), 'error');
    assert.equal(await runEveningAnalysis(late.repo, LLM, READ, EVENING + 420_000, fakeWeb().fetchFn), 'done');
    assert.equal((await late.repo.listNewsAnalyses(1))[0].error, null);
  });

  it('une analyse déjà en cours n’est pas lancée une deuxième fois', async () => {
    const { repo } = await repoWithBot();
    const opts = { maxAttempts: 3, staleMs: 300_000 };
    assert.equal(await repo.claimNewsDay('2027-01-18', 'm', EVENING, opts), true);
    assert.equal(await repo.claimNewsDay('2027-01-18', 'm', EVENING + 60_000, opts), false);
    assert.equal(await repo.claimNewsDay('2027-01-18', 'm', EVENING + 301_000, opts), true); // interrompue : on la reprend
  });

  it("n'interroge pas le modèle si aucun flux ne répond, et note les flux manquants sinon", async () => {
    const { repo } = await repoWithBot();
    const down = fakeWeb({ feed: () => new Response('', { status: 503 }) });
    assert.equal(await runEveningAnalysis(repo, LLM, READ, EVENING, down.fetchFn), 'error');
    assert.equal(down.chats(), 0);
    const partial = fakeWeb({ feed: (s) => (s === 'NVDA' ? new Response('', { status: 503 }) : new Response(rss([]))) });
    assert.equal(await runEveningAnalysis(repo, LLM, READ, EVENING + 420_000, partial.fetchFn), 'done');
    assert.deepEqual((await repo.listNewsAnalyses(1))[0].warnings, ['News de NVDA illisibles : HTTP 503']);
  });

  it('une réponse coupée est une panne, pas une note', async () => {
    const { repo } = await repoWithBot();
    const web = fakeWeb({ chat: () => Response.json(answer([], { finish_reason: 'length' })) });
    assert.equal(await runEveningAnalysis(repo, LLM, READ, EVENING, web.fetchFn), 'error');
  });
});

describe('news : effet sur le bot', () => {
  const MORNING = Date.parse('2027-01-19T09:00:00Z');
  const evening = (repo: Repo, note: string, now = EVENING) =>
    runEveningAnalysis(repo, LLM, READ, now, fakeWeb({ chat: () => Response.json(answer([{ symbole: 'NVDA', raison: 'Enquête ouverte.', note }])) }).fetchFn);

  it('note négative : achat bloqué le lendemain, puis de nouveau possible le jour suivant', async () => {
    const { repo, id } = await repoWithBot();
    await evening(repo, 'négative');
    const day1 = await risingDay(repo, id, MORNING);
    assert.deepEqual(day1.trades.map((t) => t.symbol), ['AAPL']);
    const blocked = day1.logs.find((l) => l.symbol === 'NVDA')!;
    assert.equal(blocked.level, 'signal');
    assert.match(blocked.message, /^Achat de Nvidia bloqué par les news\. .*Analyse des news du 18\.01 : note négative\. Enquête ouverte\.$/);
    assert.equal((await repo.getBotState(id)).plan!.picks[0].status, 'blocked');

    await evening(repo, 'neutre', EVENING + DAY);
    const day2 = await risingDay(repo, id, MORNING + DAY);
    assert.deepEqual(day2.trades.map((t) => t.symbol), ['NVDA', 'AAPL']);
    assert.match(day2.trades[0].reason, /Analyse des news du 19\.01 : note neutre\. Enquête ouverte\.$/);
  });

  it('une note négative ne fait jamais vendre', async () => {
    const { repo, id } = await repoWithBot();
    assert.equal((await risingDay(repo, id, MORNING - DAY)).trades.length, 2);
    await evening(repo, 'négative');
    await risingDay(repo, id, MORNING);
    assert.ok(await repo.getPosition(id, 'NVDA'));
  });

  it("une note positive ne fait pas acheter une action qui ne monte pas", async () => {
    const { repo, id } = await repoWithBot();
    await evening(repo, 'positive');
    const { fetchQuotes } = fakeMarket(MORNING, { rising: { AAPL: 0.5 }, open: true });
    await tickBot(repo, id, { fetchQuotes, now: () => MORNING });
    assert.deepEqual((await repo.getPositions(id)).map((p) => p.symbol), ['AAPL']);
  });

  it('sans analyse la veille, le bot suit ses règles habituelles et le dit', async () => {
    const never = await repoWithBot();
    assert.equal(await activeNotes(never.repo, MORNING), null);
    assert.doesNotMatch((await risingDay(never.repo, never.id, MORNING)).trades[0].reason, /news/);

    const old = await repoWithBot();
    await evening(old.repo, 'négative', EVENING - DAY); // note de l'avant-veille : plus valable
    const { trades } = await risingDay(old.repo, old.id, MORNING);
    assert.equal(trades.length, 2);
    assert.match(trades[0].reason, /pas de note pour hier soir/);
  });
});

describe("news : l'API", () => {
  it('affiche les analyses et les exporte pour Excel', async () => {
    const { repo, id } = await repoWithBot();
    await runEveningAnalysis(repo, LLM, READ, EVENING, fakeWeb().fetchFn);
    const api = createApi({ repo, adminPassword: async () => 'secret', cronSecret: async () => 'cron', llm: LLM });
    const news = (await (await api.request('/news')).json()) as any;
    assert.equal(news.enabled, true);
    assert.equal(news.analyses[0].notes[0].rating, 'negative');
    const csv = await (await api.request('/news.csv')).text();
    assert.match(csv, /2027-01-18;.*;NVDA;Nvidia;négative;Prévisions abaissées\.;.*News de NVDA/);
    await repo.insertLog(id, 'signal', 'TEST', 'Achat bloqué ; essai');
    assert.match(await (await api.request(`/bots/${id}/logs.csv`)).text(), /signal;TEST;"Achat bloqué ; essai"/);
  });

  it('le compte rendu dit ce que chaque note a bloqué, et pour quel compte', async () => {
    const { repo, id } = await repoWithBot();
    const titles = ['Marchés en baisse', 'Les puces reculent', 'Nvidia au plus haut', 'Nvidia : prévisions abaissées'];
    const feed = (symbol: string) => new Response(rss(symbol === 'NVDA' ? titles.map((title, i) => ({ title, time: EVENING - (i + 1) * 3_600_000 })) : []));
    await runEveningAnalysis(repo, LLM, async () => new Map([['NVDA', [{ id, held: false }]]]), EVENING, fakeWeb({ feed }).fetchFn);
    const report = async (account = id) => ((await (await createApi({ repo, adminPassword: async () => 'x', cronSecret: async () => 'x', llm: LLM }).request(`/news?account=${account}`)).json()) as any).analyses;

    const [before] = await report();
    assert.deepEqual([before.notes[0].mine, before.notes[0].heldBy, before.notes[0].blockedFor], ['wanted', [], []]);
    // On montre les articles les plus proches de la raison donnée, mais on compte tous ceux qui ont été lus.
    assert.deepEqual(before.news.map((n: any) => n.title), ['Nvidia : prévisions abaissées', 'Nvidia au plus haut']);
    assert.equal(before.articles, 4);

    // L'achat est bloqué le lendemain matin, donc à cause de l'analyse de la veille, pas de celle du soir même.
    await risingDay(repo, id, Date.parse('2027-01-19T09:00:00Z'));
    await runEveningAnalysis(repo, LLM, async () => new Map([['NVDA', [{ id, held: true }]]]), EVENING + DAY, fakeWeb().fetchFn);
    const [tuesday, monday] = await report();
    assert.deepEqual([monday.day, monday.notes[0].mine, monday.notes[0].blockedFor], ['2027-01-18', 'blocked', ['Test']]);
    assert.deepEqual([tuesday.day, tuesday.notes[0].mine, tuesday.notes[0].blockedFor, tuesday.notes[0].heldBy], ['2027-01-19', 'held', [], ['Test']]);
    // Vu depuis un autre compte, la note ne le concerne pas, mais on sait qui elle concerne.
    const [, other] = await report(99);
    assert.deepEqual([other.notes[0].mine, other.notes[0].blockedFor], [null, ['Test']]);
  });

  it('protège le lancement et reste désactivée sans clé', async () => {
    const { repo } = await repoWithBot();
    const api = createApi({ repo, adminPassword: async () => 'secret', cronSecret: async () => 'cron' });
    assert.equal((await api.request('/cron/news', { method: 'POST' })).status, 403);
    assert.deepEqual(await (await api.request('/cron/news', { method: 'POST', headers: { 'x-cron-secret': 'cron' } })).json(), { result: 'disabled' });
    assert.equal((await api.request('/news/test', { method: 'POST' })).status, 401);
    assert.equal(((await (await api.request('/news')).json()) as any).enabled, false);
  });
});
