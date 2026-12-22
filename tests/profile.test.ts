import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createApi } from '../server/app.ts';
import { createSqliteRepo } from '../server/db-sqlite.ts';
import { computeProfile, decidedBy, isComplete, LEVELS, PROFILES, profileOf, profileParams, QUESTIONS, type Answers } from '../shared/profile.ts';

/** La réponse la plus audacieuse à chaque question. */
const BOLD: Answers = { horizon: 'gt5', share: 'small', reserve: 'yes', goal: 'max', drop: 'buy_more', choice: 'd', maxloss: '30', experience: 'regular', quiz_diversify: 'less_risk', quiz_stop: 'sold' };
const profile = (over: Answers = {}) => computeProfile({ ...BOLD, ...over });

describe('le formulaire', () => {
  it('chaque question a des réponses différentes, et chaque quiz une bonne réponse', () => {
    assert.equal(new Set(QUESTIONS.map((q) => q.id)).size, QUESTIONS.length);
    for (const q of QUESTIONS) {
      assert.equal(new Set(q.options.map((o) => o.id)).size, q.options.length, q.id);
      if (q.section === 'Votre situation') assert.ok(q.options.every((o) => o.cap), q.id);
      if (q.quiz) assert.deepEqual(q.options.filter((o) => o.points).map((o) => o.id), [q.quiz.answer]);
    }
  });

  it('refuse un formulaire incomplet ou une réponse inconnue', () => {
    assert.equal(isComplete(BOLD), true);
    assert.equal(isComplete({ ...BOLD, goal: 'autre' }), false);
    const { goal: _, ...missing } = BOLD;
    assert.equal(isComplete(missing), false);
    assert.throws(() => computeProfile(missing), /Il manque une réponse/);
  });
});

describe('le calcul du profil', () => {
  it('le plus prudent des trois niveaux décide', () => {
    assert.equal(profile().level, 5);
    const poor = profile({ reserve: 'no' });
    assert.deepEqual([poor.level, poor.situation, poor.character, poor.knowledge], [1, 1, 5, 5]);
    assert.deepEqual(decidedBy(poor), ['Votre situation']);
    const afraid = profile({ goal: 'protect', drop: 'sell_all', choice: 'a', maxloss: '10' });
    assert.deepEqual([afraid.level, afraid.character], [1, 1]);
    assert.deepEqual(decidedBy(afraid), ['Votre caractère']);
  });

  it('un débutant ne peut pas être « Audacieux », et « Équilibré » au mieux s’il rate le quiz', () => {
    assert.equal(profile({ experience: 'never' }).level, 4);
    assert.equal(profile({ experience: 'never', quiz_stop: 'refund' }).level, 3);
    assert.equal(profile({ experience: 'never', quiz_stop: 'refund', quiz_diversify: 'more_gain' }).level, 3);
  });

  it('la limite de perte est la plus petite entre le profil et la réponse', () => {
    assert.equal(profile().maxLossPct, 30);
    assert.equal(profile({ maxloss: '5' }).maxLossPct, 5);
    assert.equal(profile({ horizon: '1to3' }).maxLossPct, 15); // « Équilibré », même si 30 % ne fait pas peur
  });

  it('chaque niveau prend plus de risque que le précédent', () => {
    for (const level of LEVELS.slice(1)) {
      const [a, b] = [PROFILES[(level - 1) as 1], PROFILES[level]];
      assert.ok(b.settings.slots > a.settings.slots && b.settings.weakSlots >= a.settings.weakSlots && b.maxLossPct > a.maxLossPct);
      assert.ok((b.settings.maxSwing || Infinity) > a.settings.maxSwing);
    }
  });

  it('le profil enregistré dans le compte se relit à l’identique', () => {
    const p = profile({ share: 'half', maxloss: '10' });
    assert.deepEqual(profileOf({ strategy: 'momentum', params: profileParams(p), maxLossPct: p.maxLossPct }), p);
    assert.equal(profileOf({ strategy: 'momentum', params: {}, maxLossPct: 20 }), null);
    assert.equal(profileOf({ strategy: 'buy_hold', params: { profile: 3 }, maxLossPct: 20 }), null);
  });
});

describe("l'ouverture d'un compte", () => {
  const post = (body: unknown) =>
    createApi({ repo: createSqliteRepo(':memory:') }).request('/bots', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  it('est impossible sans le formulaire complet', async () => {
    const without = await post({ name: 'Test', initialCapital: 10_000 });
    assert.equal(without.status, 400);
    assert.match(((await without.json()) as { error: string }).error, /formulaire est obligatoire/);
    const partial = await post({ name: 'Test', initialCapital: 10_000, answers: { horizon: 'gt5' } });
    assert.equal(partial.status, 400);
    assert.match(((await partial.json()) as { error: string }).error, /manque des réponses/);
  });

  it('se fait sans mot de passe, mais pas plus de 20 fois', async () => {
    const repo = createSqliteRepo(':memory:');
    const api = createApi({ repo });
    const bot = { name: 'Test', initialCapital: 10_000, symbols: [], strategy: 'momentum' as const, params: {}, positionSizePct: 12.5, stopLossPct: 8, takeProfitPct: 0, feePct: 0, allowFractional: true, currency: 'CHF', broker: 'ibkr' as const, maxLossPct: 20 };
    const ids: number[] = [];
    for (let i = 0; i < 20; i++) ids.push(await repo.insertBot(bot, {}, {}, Date.now()));
    const full = await api.request('/bots', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Test', initialCapital: 10_000, answers: BOLD }) });
    assert.equal(full.status, 409);
    assert.equal((await api.request(`/bots/${ids[0]}`, { method: 'DELETE' })).status, 204);
    assert.equal((await repo.listBots()).length, 19);
  });
});
