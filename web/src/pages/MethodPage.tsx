// La méthode : ce que fait le bot, ce que la règle aurait donné dans le passé, et ce que coûtent les ordres.

import { ArrowUpRight } from 'lucide-react';
import { RULE, STOP_LOSS_PCT } from '../../../server/trading/rule.ts';
import { UNIVERSE } from '../../../shared/universe.ts';
import { PageTitle, Percent, Section } from '../components/ui.tsx';
import { YearsChart } from '../components/YearsChart.tsx';
import tests from '../data/backtest.json';
import { nbsp, num, pct } from '../lib/format.ts';

const STEPS = [
  {
    title: 'Le soir, il classe les actions',
    text: `Après la fermeture de New York, à 22 h 10, il prend le cours de clôture des ${UNIVERSE.length} actions. Il garde celles qui montent : au-dessus de leur prix d'il y a six mois et de leurs moyennes de ${RULE.trendDays} et ${RULE.shortDays} jours. La plus forte hausse est numéro 1.`,
  },
  {
    title: "L'IA lit les news",
    text: "À 22 h 30, une IA hébergée en Suisse lit les articles sur les actions en portefeuille et sur les candidates. Si une nouvelle est mauvaise, l'achat du lendemain est bloqué.",
  },
  {
    title: "À l'ouverture, il achète",
    text: `Il remplit ses places libres avec les meilleures du classement : ${RULE.slots} places de même taille, ${RULE.perSector} actions au plus par secteur. Quand le S&P 500 est sous sa moyenne de ${RULE.marketDays} jours, il se limite à ${RULE.weakSlots} places.`,
  },
  {
    title: 'Il revend vite',
    text: `Chaque minute, il surveille les cours. Une action qui perd ${STOP_LOSS_PCT} % est vendue tout de suite. Les autres sont vendues après ${RULE.maxDays} jours de bourse, en gain ou en perte.`,
  },
];

export function MethodPage() {
  const best = [...tests.years].sort((a, b) => b.botPct - a.botPct).slice(0, 2);
  const worstDrop = Math.max(...tests.years.map((y) => y.drawdownPct));
  const maxFees = Math.max(...tests.brokers.map((b) => b.feesPerYear));
  return (
    <>
      <PageTitle>Méthode</PageTitle>
      <ol className="mb-14 grid gap-x-14 sm:grid-cols-2">
        {STEPS.map((s, i) => (
          <li key={s.title} className="flex gap-4 border-t border-line py-5">
            <span className="num w-5 shrink-0 text-title font-semibold text-ink-3">{i + 1}</span>
            <div>
              <h2 className="text-title font-semibold tracking-tight">{s.title}</h2>
              <p className="mt-1.5 text-body leading-relaxed text-ink-2">{nbsp(s.text)}</p>
            </div>
          </li>
        ))}
      </ol>

      <div className="grid grid-cols-1 gap-x-14 gap-y-14 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Section title="La même règle dans le passé" aside="2018 à 2026">
          <p className="mb-6 max-w-prose text-body leading-relaxed text-ink-2">
            {nbsp(
              `Sur ces neuf années, avec les vrais cours et les frais d'Interactive Brokers, la règle aurait donné ${pct(tests.perYearPct)} par an, contre ${pct(tests.indexPerYearPct)} pour le S&P 500, en francs. Les news ne sont pas dans ce test : on n'a pas les articles de l'époque.`,
            )}
          </p>
          <YearsChart years={tests.years} />
        </Section>

        <Section title="À lire avant d'y croire">
          <ul className="text-body leading-relaxed text-ink-2">
            {[
              `Deux années font presque tout : ${best.map((y) => `${pct(y.botPct, 0)} en ${y.year}`).join(' et ')}. Sans ses 20 meilleures ventes, la règle tombe à ${pct(tests.withoutBestPerYearPct)} par an, moins que le S&P 500.`,
              "La liste d'actions est celle d'aujourd'hui. Elle contient des entreprises qui ont réussi depuis, ce qui embellit le passé.",
              `Au pire moment, le compte aurait perdu ${num(worstDrop, 0)} % depuis son sommet. Il faut le supporter sans tout arrêter.`,
              `Sur douze semaines, la durée du test du TIP, ${tests.windows.gainShare} % des périodes finissent en gain. Une sur dix perd plus de ${num(Math.abs(tests.windows.low), 0)} %.`,
            ].map((t) => (
              <li key={t} className="border-t border-line py-3.5">
                {nbsp(t)}
              </li>
            ))}
          </ul>
        </Section>

        <Section title="Les frais décident" className="lg:col-span-2">
          <p className="mb-5 max-w-prose text-body leading-relaxed text-ink-2">
            {nbsp("Le bot passe environ 430 ordres par an. Voici ce que la même règle donne avec 10'000 CHF, selon la banque. Le compte de trading utilise Interactive Brokers.")}
          </p>
          <table className="w-full text-body">
            <thead className="text-note text-ink-3">
              <tr className="[&>th]:pb-2 [&>th]:font-normal">
                <th className="text-left">Banque ou courtier</th>
                <th className="hidden text-left sm:table-cell">Frais par an</th>
                <th className="text-right">Résultat par an</th>
              </tr>
            </thead>
            <tbody>
              {tests.brokers.map((b) => (
                <tr key={b.id} className="border-t border-line align-middle [&>td]:py-3.5">
                  <td className="pr-4">
                    <a href={b.source} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-medium underline decoration-line-strong underline-offset-4 transition-colors hover:decoration-ink">
                      {b.name}
                      <ArrowUpRight className="size-3.5 text-ink-3" aria-label="Tarifs officiels" />
                    </a>
                    <span className="num mt-0.5 block text-note text-ink-3 sm:hidden">{num(b.feesPerYear, 0)} CHF de frais</span>
                  </td>
                  <td className="hidden w-1/2 sm:table-cell">
                    <span className="flex items-center gap-3">
                      <span className="h-2.5 rounded-r-[4px] bg-ink-3" style={{ width: `${(b.feesPerYear / maxFees) * 70}%` }} aria-hidden />
                      <span className="num text-ink-2">{num(b.feesPerYear, 0)} CHF</span>
                    </span>
                  </td>
                  <td className="text-right">
                    <Percent value={b.perYearPct} className="font-medium" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-4 max-w-prose text-note leading-relaxed text-ink-3">
            {nbsp("Projet scolaire (TIP). L'argent est fictif et rien ici n'est un conseil pour investir. Cours : Yahoo Finance. Graphiques en chandeliers : ")}
            <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer" className="underline underline-offset-2">
              TradingView
            </a>
            .
          </p>
        </Section>
      </div>
    </>
  );
}
