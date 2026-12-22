// Le profil : son niveau, ce qui l'a décidé, et ce qu'il règle dans le bot. Montré après le formulaire et sur la page « Profil ».

import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { RULE, STOP_LOSS_PCT } from '../../../server/trading/rule.ts';
import { decidedBy, LEVELS, PROFILES, type ProfileResult, type RiskLevel } from '../../../shared/profile.ts';
import tests from '../data/backtest.json';
import { nbsp, num, pct } from '../lib/format.ts';
import { cx, Facts, Section } from './ui.tsx';

/** Les résultats de ce profil sur les cours de 2018 à 2026. */
export const testOf = (level: RiskLevel) => tests.profiles.find((p) => p.level === level)!;

/** Cinq barres de plus en plus hautes : la barre du profil est pleine. */
export function LevelBars({ level, className }: { level: RiskLevel; className?: string }) {
  return (
    <span className={cx('flex items-end gap-[8%]', className)} role="img" aria-label={`Niveau de risque ${level} sur 5`}>
      {LEVELS.map((l) => (
        <span key={l} className={cx('flex-1 rounded-[3px]', l === level ? 'bg-ink' : 'bg-line-strong')} style={{ height: `${20 + l * 16}%` }} />
      ))}
    </span>
  );
}

export function ProfileView({ profile, capital }: { profile: ProfileResult; capital: number }) {
  const { name, tagline, settings } = PROFILES[profile.level];
  const past = testOf(profile.level).windows;
  const deciding = decidedBy(profile);
  const invested = settings.slots * RULE.positionPct;
  const parts = [
    { section: 'Votre situation', level: profile.situation, text: 'ce que vous pouvez perdre' },
    { section: 'Votre caractère', level: profile.character, text: 'ce que vous supportez' },
    { section: 'Vos connaissances', level: profile.knowledge, text: 'ce que vous savez déjà' },
  ] as const;
  return (
    <div className="grid grid-cols-1 gap-x-14 gap-y-10 lg:grid-cols-2">
      <div>
        <div className="grid grid-cols-[1fr_auto] items-end gap-x-6 gap-y-3">
          <p className="col-span-2 text-hero font-semibold leading-none tracking-[-0.04em] sm:col-span-1">{name}</p>
          <p className="max-w-xs text-body leading-relaxed text-ink-2">{tagline}</p>
          <LevelBars level={profile.level} className="mb-1 h-12 w-16 sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:h-20 sm:w-24" />
        </div>
        <Section title="Ce qui a décidé" className="mt-10">
          <ul>
            {parts.map((p) => (
              <li key={p.section} className="flex items-center gap-4 border-t border-line py-3.5">
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-medium">{p.section}</span>
                  <span className="block text-note text-ink-3">{p.text}</span>
                </span>
                <span className="text-right">
                  <span className="block text-body font-medium">{PROFILES[p.level].name}</span>
                  {deciding.includes(p.section) && <span className="block text-note text-ink-3">a décidé</span>}
                </span>
              </li>
            ))}
          </ul>
          <p className="border-t border-line pt-3 text-note leading-relaxed text-ink-3">{"Le plus prudent des trois niveaux l'emporte toujours."}</p>
        </Section>
      </div>
      <Section title="Ce que ça règle dans le bot">
        <Facts
          items={[
            { label: 'Actions en même temps', value: `${settings.slots} au plus`, hint: nbsp(`${settings.weakSlots} si le S&P 500 est faible`) },
            { label: 'Argent en bourse', value: nbsp(`${num(invested, invested % 1 ? 1 : 0)} % au plus`), hint: invested < 100 ? 'le reste attend en liquidités' : 'tout le compte peut être investi' },
            {
              label: 'Agitation permise',
              value: settings.maxSwing ? nbsp(`${num(settings.maxSwing, settings.maxSwing % 1 ? 1 : 0)} % par jour`) : 'Sans limite',
              hint: settings.maxSwing ? 'il ignore les actions qui bougent plus' : 'même les actions très agitées',
            },
            { label: 'Perte maximale', value: nbsp(`${num(profile.maxLossPct, 0)} %`), hint: nbsp(`sous ${num(capital * (1 - profile.maxLossPct / 100), 0)} CHF, il vend tout`) },
          ]}
        />
        <p className="border-t border-line pt-4 text-body leading-relaxed text-ink-2">
          {nbsp(
            `Avec ces réglages, sur douze semaines entre 2018 et 2026, le compte aurait fini huit fois sur dix entre ${pct(past.low)} et ${pct(past.high)}. La pire période a fait ${pct(past.worst)}.`,
          )}
        </p>
        <p className="mt-3 text-note leading-relaxed text-ink-3">{nbsp(`Pour tous les profils, une action qui perd ${STOP_LOSS_PCT} % est vendue, et aucune n'est gardée plus de ${RULE.maxDays} jours de bourse.`)}</p>
      </Section>
    </div>
  );
}

/** Le profil du compte en une ligne, sur l'accueil. */
export function ProfileRow({ profile }: { profile: ProfileResult }) {
  const { name, settings } = PROFILES[profile.level];
  return (
    <Link to="/profil" className="-mx-3 flex items-center gap-4 rounded-xl px-3 py-3 transition-colors hover:bg-surface">
      <LevelBars level={profile.level} className="h-8 w-10 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block text-body font-medium">Profil {name.toLowerCase()}</span>
        <span className="block text-note text-ink-3">{nbsp(`${settings.slots} actions au plus, perte limitée à ${num(profile.maxLossPct, 0)} %`)}</span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-ink-3" aria-hidden />
    </Link>
  );
}
