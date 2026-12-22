// Le formulaire : les questions, le calcul du profil, et ce que chaque profil règle dans le bot.
//
// Aucun compte ne trade sans lui. Il regarde trois choses, comme une banque suisse avant de conseiller un placement
// (loi sur les services financiers, LSFin) :
//   - la SITUATION : ce que la personne peut se permettre de perdre ;
//   - le CARACTÈRE : ce qu'elle est prête à supporter ;
//   - les CONNAISSANCES : un débutant ne reçoit pas un profil très risqué.
// Le profil est le plus bas des trois niveaux : on ne compense pas une situation fragile par du courage.

import type { Bot, RuleParams } from './types.ts';

export type RiskLevel = 1 | 2 | 3 | 4 | 5;
export const LEVELS: RiskLevel[] = [1, 2, 3, 4, 5];

/** Une réponse par question : { horizon: '1to3', … }. */
export type Answers = Record<string, string>;

export type Section = 'Votre situation' | 'Votre caractère' | 'Vos connaissances';

export interface Question {
  id: string;
  section: Section;
  title: string;
  /** Pourquoi on pose cette question. */
  why: string;
  options: {
    id: string;
    label: string;
    detail?: string;
    /** Niveau maximal permis par cette réponse (questions sur la situation). */
    cap?: RiskLevel;
    /** De 0 (très prudent) à 3 (très audacieux) pour le caractère, et points de connaissances. */
    points?: number;
  }[];
  /** Question de connaissances : la bonne réponse, et ce qu'il faut retenir. */
  quiz?: { answer: string; explanation: string };
}

export const QUESTIONS: Question[] = [
  {
    id: 'horizon',
    section: 'Votre situation',
    title: 'Dans combien de temps aurez-vous besoin de cet argent ?',
    why: "Le bot garde une action deux semaines au plus. Mais après une mauvaise période, il faut du temps pour remonter.",
    options: [
      { id: 'lt1', label: "Dans moins d'un an", cap: 1 },
      { id: '1to3', label: 'Dans 1 à 3 ans', cap: 3 },
      { id: '3to5', label: 'Dans 3 à 5 ans', cap: 4 },
      { id: 'gt5', label: 'Dans plus de 5 ans', cap: 5 },
    ],
  },
  {
    id: 'share',
    section: 'Votre situation',
    title: 'Quelle part de vos économies représente-t-il ?',
    why: "On ne trade qu'avec de l'argent qu'on peut perdre.",
    options: [
      { id: 'small', label: 'Une petite partie', detail: "Moins d'un quart", cap: 5 },
      { id: 'half', label: 'Environ la moitié', cap: 3 },
      { id: 'most', label: 'Presque tout', cap: 1 },
    ],
  },
  {
    id: 'reserve',
    section: 'Votre situation',
    title: 'Pouvez-vous payer une grosse facture imprévue sans y toucher ?',
    why: "Sans réserve, on doit parfois tout vendre au pire moment.",
    options: [
      { id: 'yes', label: 'Oui, sans problème', cap: 5 },
      { id: 'hard', label: 'Oui, mais difficilement', cap: 3 },
      { id: 'no', label: 'Non', cap: 1 },
    ],
  },
  {
    id: 'goal',
    section: 'Votre caractère',
    title: "Qu'attendez-vous du bot ?",
    why: 'Plus on vise haut, plus on peut perdre.',
    options: [
      { id: 'protect', label: "Surtout qu'il ne perde pas d'argent", points: 0 },
      { id: 'little', label: 'Un petit gain, sans grosses baisses', points: 1 },
      { id: 'grow', label: 'Un bon gain, même avec des baisses', points: 2 },
      { id: 'max', label: 'Le plus gros gain possible', points: 3 },
    ],
  },
  {
    id: 'drop',
    section: 'Votre caractère',
    title: "En deux semaines, vos 10'000 CHF deviennent 9'000 CHF. Que faites-vous ?",
    why: 'Ce genre de baisse arrive. Beaucoup de gens vendent alors par peur, au plus mauvais prix.',
    options: [
      { id: 'sell_all', label: 'Je vends tout', points: 0 },
      { id: 'sell_part', label: 'Je vends une partie', points: 1 },
      { id: 'wait', label: 'Je laisse faire le bot', points: 2 },
      { id: 'buy_more', label: "Je rajoute de l'argent", points: 3 },
    ],
  },
  {
    id: 'choice',
    section: 'Votre caractère',
    title: "Vous confiez 10'000 CHF au bot pendant douze semaines. Quel résultat vous va ?",
    why: 'Ces chiffres viennent de notre test sur les cours de 2018 à 2026. Huit fois sur dix, le compte finit entre les deux.',
    options: [
      { id: 'a', label: 'Entre −400 et +500 CHF', points: 0 },
      { id: 'b', label: 'Entre −500 et +700 CHF', points: 1 },
      { id: 'c', label: "Entre −700 et +1'500 CHF", points: 2 },
      { id: 'd', label: "Entre −1'100 et +2'900 CHF", points: 3 },
    ],
  },
  {
    id: 'maxloss',
    section: 'Votre caractère',
    title: 'À partir de quelle perte voulez-vous que le bot arrête tout ?',
    why: "C'est la limite du compte : si elle est atteinte, le bot vend toutes les actions et se met en pause.",
    options: [
      { id: '5', label: '5 %', detail: "500 CHF sur 10'000", points: 0 },
      { id: '10', label: '10 %', detail: "1'000 CHF sur 10'000", points: 1 },
      { id: '20', label: '20 %', detail: "2'000 CHF sur 10'000", points: 2 },
      { id: '30', label: '30 %', detail: "3'000 CHF sur 10'000", points: 3 },
    ],
  },
  {
    id: 'experience',
    section: 'Vos connaissances',
    title: 'Avez-vous déjà acheté des actions ?',
    why: 'Un débutant reçoit un profil plus prudent, le temps de découvrir comment la bourse bouge.',
    options: [
      { id: 'never', label: 'Jamais', points: 0 },
      { id: 'little', label: 'Quelques fois', points: 1 },
      { id: 'regular', label: 'Oui, régulièrement', points: 2 },
    ],
  },
  {
    id: 'quiz_diversify',
    section: 'Vos connaissances',
    title: 'Pourquoi acheter plusieurs actions plutôt qu’une seule ?',
    why: "Une petite question pour vérifier. Se tromper n'est pas grave.",
    options: [
      { id: 'more_gain', label: 'Pour être sûr de gagner' },
      { id: 'less_risk', label: "Pour que la chute d'une seule fasse moins mal", points: 1 },
      { id: 'mandatory', label: "Parce que c'est obligatoire" },
    ],
    quiz: { answer: 'less_risk', explanation: "C'est la diversification. Si une entreprise s'effondre, les autres limitent la perte. Rien ne garantit un gain." },
  },
  {
    id: 'quiz_stop',
    section: 'Vos connaissances',
    title: 'Une action achetée 100 CHF a un stop à 8 %. Que se passe-t-il ?',
    why: 'Le bot pose un stop sur chacun de ses achats.',
    options: [
      { id: 'sold', label: 'Elle est vendue si elle descend à 92 CHF', points: 1 },
      { id: 'refund', label: 'La banque me rembourse la perte' },
      { id: 'profit', label: 'Elle est vendue quand je gagne 8 %' },
    ],
    quiz: { answer: 'sold', explanation: 'Le stop coupe la perte. Si le cours saute par-dessus pendant la nuit, la vente se fait plus bas et la perte est plus grande.' },
  },
];

export interface Profile {
  level: RiskLevel;
  name: string;
  /** Ce que cherche cette personne. */
  tagline: string;
  /** Ce que le profil règle dans le bot. */
  settings: Pick<RuleParams, 'slots' | 'weakSlots' | 'maxSwing'>;
  /** Limite de perte du compte, en %. La réponse à la question « maxloss » peut la baisser, jamais la monter. */
  maxLossPct: number;
}

/** Chaque place vaut un huitième du compte : moins de places, c'est moins d'argent en bourse et plus de liquidités. */
export const PROFILES: Record<RiskLevel, Profile> = {
  1: { level: 1, name: 'Très prudent', tagline: "Perdre le moins possible passe avant le gain.", settings: { slots: 2, weakSlots: 1, maxSwing: 2.5 }, maxLossPct: 5 },
  2: { level: 2, name: 'Prudent', tagline: 'Un petit gain, avec peu de baisses.', settings: { slots: 3, weakSlots: 2, maxSwing: 3 }, maxLossPct: 10 },
  3: { level: 3, name: 'Équilibré', tagline: 'Viser un gain, en acceptant quelques baisses.', settings: { slots: 4, weakSlots: 2, maxSwing: 4 }, maxLossPct: 15 },
  4: { level: 4, name: 'Dynamique', tagline: 'Viser plus haut, avec de vraies baisses.', settings: { slots: 6, weakSlots: 3, maxSwing: 5 }, maxLossPct: 20 },
  5: { level: 5, name: 'Audacieux', tagline: 'Chercher le plus gros gain, avec les plus grosses pertes possibles.', settings: { slots: 8, weakSlots: 4, maxSwing: 0 }, maxLossPct: 30 },
};

export interface ProfileResult {
  level: RiskLevel;
  /** Le niveau permis par chacune des trois parties du formulaire. Le plus bas décide. */
  situation: RiskLevel;
  character: RiskLevel;
  knowledge: RiskLevel;
  maxLossPct: number;
}

export const isComplete = (answers: Answers) => QUESTIONS.every((q) => q.options.some((o) => o.id === answers[q.id]));

export function computeProfile(answers: Answers): ProfileResult {
  const chosen = (section: Section) =>
    QUESTIONS.filter((q) => q.section === section).map((q) => {
      const option = q.options.find((o) => o.id === answers[q.id]);
      if (!option) throw new Error(`Il manque une réponse au formulaire : « ${q.title} »`);
      return option;
    });
  const points = (section: Section) => chosen(section).reduce((sum, o) => sum + (o.points ?? 0), 0);

  const situation = Math.min(...chosen('Votre situation').map((o) => o.cap!)) as RiskLevel;
  const taste = points('Votre caractère'); // de 0 à 12
  const character: RiskLevel = taste <= 2 ? 1 : taste <= 5 ? 2 : taste <= 8 ? 3 : taste <= 10 ? 4 : 5;
  const known = points('Vos connaissances'); // de 0 à 4
  const knowledge: RiskLevel = known <= 1 ? 3 : known === 2 ? 4 : 5;

  const level = Math.min(situation, character, knowledge) as RiskLevel;
  return { level, situation, character, knowledge, maxLossPct: Math.min(PROFILES[level].maxLossPct, Number(answers.maxloss)) };
}

/** Les parties du formulaire qui ont fixé le profil. */
export function decidedBy(r: Pick<ProfileResult, 'level' | 'situation' | 'character' | 'knowledge'>): Section[] {
  const parts: [Section, RiskLevel][] = [
    ['Votre situation', r.situation],
    ['Votre caractère', r.character],
    ['Vos connaissances', r.knowledge],
  ];
  return parts.filter(([, level]) => level === r.level).map(([section]) => section);
}

/** Ce qu'on enregistre dans le compte : les réglages du bot, et d'où ils viennent. */
export function profileParams({ level, situation, character, knowledge }: ProfileResult): Record<string, number> {
  return { ...PROFILES[level].settings, profile: level, situation, character, knowledge };
}

/** Le profil d'un compte, ou null si le formulaire n'a pas été rempli : le bot n'achète alors rien. */
export function profileOf(bot: Pick<Bot, 'params' | 'maxLossPct' | 'strategy'>): ProfileResult | null {
  const { profile, situation, character, knowledge } = bot.params as Record<string, RiskLevel | undefined>;
  if (bot.strategy !== 'momentum' || !profile || !(profile in PROFILES)) return null;
  return { level: profile, situation: situation ?? profile, character: character ?? profile, knowledge: knowledge ?? profile, maxLossPct: bot.maxLossPct };
}
