// Le formulaire : une question par écran, puis le profil, puis l'ouverture du compte (ou le réglage d'un compte déjà ouvert).

import { ArrowLeft, Check, ChevronRight, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { computeProfile, isComplete, QUESTIONS, type Answers, type Question } from '../../../shared/profile.ts';
import { Field, INPUT } from '../components/accounts.tsx';
import { ProfileView } from '../components/profile.tsx';
import { Button, cx, ErrorNote, useAction } from '../components/ui.tsx';
import { useAccount } from '../lib/account.tsx';
import { api } from '../lib/api.ts';
import { nbsp, num } from '../lib/format.ts';

/** Le temps de voir sa réponse cochée avant de passer à la suite. */
const NEXT_AFTER_MS = 220;

/** Un trait par question, avec un espace entre les trois parties. */
function Progress({ step }: { step: number }) {
  return (
    <div className="flex flex-1 gap-1" role="progressbar" aria-label="Avancement du formulaire" aria-valuemin={0} aria-valuemax={QUESTIONS.length} aria-valuenow={step}>
      {QUESTIONS.map((q, i) => (
        <span key={q.id} className={cx('h-1 flex-1 rounded-full transition-colors duration-300', i < step ? 'bg-ink' : 'bg-line-strong', i > 0 && q.section !== QUESTIONS[i - 1].section && 'ml-2')} />
      ))}
    </div>
  );
}

function QuestionScreen({ question: q, index, answer, onAnswer, onNext }: { question: Question; index: number; answer: string | undefined; onAnswer: (id: string) => void; onNext: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  const timer = useRef(0);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    return () => clearTimeout(timer.current);
  }, []);
  // Au quiz, la première réponse compte : l'explication donne ensuite la bonne.
  const revealed = !!q.quiz && !!answer;
  const pick = (id: string) => {
    onAnswer(id);
    clearTimeout(timer.current);
    if (!q.quiz) timer.current = window.setTimeout(onNext, NEXT_AFTER_MS);
  };
  return (
    <div className="question">
      <p className="text-note text-ink-3">
        {q.section}, question {index + 1} sur {QUESTIONS.length}
      </p>
      <h1 ref={title} tabIndex={-1} className="mt-2 text-balance text-heading font-semibold leading-tight tracking-[-0.02em]">
        {nbsp(q.title)}
      </h1>
      <p className="mt-3 text-body leading-relaxed text-ink-2">{nbsp(q.why)}</p>
      <ul className="mt-7 border-b border-line">
        {q.options.map((o) => {
          const chosen = o.id === answer;
          const right = revealed && o.id === q.quiz!.answer;
          return (
            <li key={o.id} className="border-t border-line">
              <button
                type="button"
                aria-pressed={chosen}
                disabled={revealed}
                onClick={() => pick(o.id)}
                className={cx('-mx-3 flex min-h-16 w-[calc(100%+1.5rem)] items-center gap-4 rounded-xl px-3 py-3 text-left transition-colors', !revealed && 'hover:bg-surface active:bg-surface', revealed && !right && !chosen && 'opacity-45')}
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-title font-medium leading-snug">{nbsp(o.label)}</span>
                  {o.detail && <span className="num mt-0.5 block text-note text-ink-3">{nbsp(o.detail)}</span>}
                </span>
                {revealed ? (
                  (right || chosen) && (
                    <span className={cx('grid size-6 shrink-0 place-items-center rounded-full', right ? 'bg-up/15 text-up' : 'bg-down/15 text-down')}>
                      {right ? <Check className="size-3.5" strokeWidth={3} aria-label="Bonne réponse" /> : <X className="size-3.5" strokeWidth={3} aria-label="Votre réponse" />}
                    </span>
                  )
                ) : chosen ? (
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-ink text-page">
                    <Check className="size-3.5" strokeWidth={3} aria-hidden />
                  </span>
                ) : (
                  <ChevronRight className="size-5 shrink-0 text-ink-3" aria-hidden />
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {revealed && (
        <div className="mt-5" role="status">
          <p className="text-body leading-relaxed text-ink-2">{nbsp(q.quiz!.explanation)}</p>
          <Button kind="primary" className="mt-6 w-full sm:w-auto sm:px-8" onClick={onNext}>
            Continuer
          </Button>
        </div>
      )}
    </div>
  );
}

function Result({ answers, accountId }: { answers: Answers; accountId: number | null }) {
  const { accounts, select, reload, update } = useAccount();
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const [name, setName] = useState('');
  const [capital, setCapital] = useState("10'000");
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);

  const profile = computeProfile(answers);
  const existing = accounts?.find((a) => a.bot.id === accountId);
  const amount = Number(capital.replace(/[^\d.]/g, ''));
  const finish = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      if (existing) update(await api.updateBot(existing.bot.id, { answers }));
      else {
        const created = await api.createBot({ name: name.trim() || 'Trading', initialCapital: amount, answers });
        select(created.bot.id);
        reload();
      }
      navigate('/', { replace: true });
    });
  };
  return (
    <div className="question">
      <h1 ref={title} tabIndex={-1} className="mb-6 text-title font-medium text-ink-2">
        Votre profil
      </h1>
      <ProfileView profile={profile} capital={existing ? existing.summary.equity : amount || 0} />
      <form onSubmit={finish} className="mt-12 max-w-md space-y-6 border-t border-line pt-8">
        <h2 className="text-heading font-semibold leading-tight tracking-[-0.02em]">{existing ? `Régler « ${existing.bot.name} »` : 'Ouvrir le compte'}</h2>
        {existing ? (
          <p className="text-body leading-relaxed text-ink-2">
            {nbsp("Le bot suit ce profil dès maintenant pour ses achats. Il garde les actions qu'il a déjà jusqu'à leur vente normale. La limite de perte repart de la valeur actuelle du compte.")}
          </p>
        ) : (
          <>
            <Field label="Nom">
              <input name="nom" value={name} onChange={(e) => setName(e.target.value)} placeholder="Trading" maxLength={40} autoComplete="off" className={INPUT} />
            </Field>
            <Field label="Capital fictif, en CHF" hint="Au moins 1'000 CHF. Plus le compte est petit, plus les frais pèsent.">
              <input name="capital" value={capital} onChange={(e) => setCapital(e.target.value)} onBlur={() => amount && setCapital(num(amount, 0))} inputMode="numeric" autoComplete="off" className={cx(INPUT, 'num')} />
            </Field>
          </>
        )}
        {error && <ErrorNote>{error}</ErrorNote>}
        <Button type="submit" kind="primary" className="w-full" busy={busy} disabled={!existing && !(amount >= 1000)}>
          {existing ? (busy ? 'Réglage en cours' : 'Utiliser ce profil') : busy ? 'Ouverture en cours' : 'Ouvrir le compte'}
        </Button>
      </form>
    </div>
  );
}

export function FormPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [answers, setAnswers] = useState<Answers>({});
  const accountId = Number(params.get('compte')) || null;

  // L'étape est dans l'adresse : le bouton « retour » du téléphone revient à la question d'avant.
  const missing = QUESTIONS.findIndex((q) => !answers[q.id]);
  const reachable = missing < 0 ? QUESTIONS.length : missing;
  const step = Math.min(Math.max(0, Number(params.get('etape')) || 0), reachable);
  const goTo = (next: number) =>
    setParams((p) => {
      p.set('etape', String(next));
      return p;
    });
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step]);

  const question = QUESTIONS[step];
  const leave = () => navigate('/', { replace: true });
  return (
    <div className="mx-auto min-h-dvh max-w-[1120px] px-5 sm:px-8">
      <header className="sticky top-0 z-30 -mx-5 bg-page px-5 pt-[env(safe-area-inset-top)] sm:-mx-8 sm:px-8">
        <div className={cx('mx-auto flex h-16 items-center gap-3', question && 'max-w-[560px]')}>
          <button type="button" onClick={() => (step > 0 ? navigate(-1) : leave())} aria-label={step > 0 ? 'Question précédente' : 'Quitter le formulaire'} className="-ml-3 grid size-11 shrink-0 place-items-center rounded-full text-ink-2 transition-colors hover:text-ink">
            <ArrowLeft className="size-5" aria-hidden />
          </button>
          <Progress step={question ? step + 1 : step} />
          <button type="button" onClick={leave} aria-label="Fermer" className={cx('-mr-3 grid size-11 shrink-0 place-items-center rounded-full text-ink-2 transition-colors hover:text-ink', step === 0 && 'invisible')}>
            <X className="size-5" aria-hidden />
          </button>
        </div>
      </header>
      <main className={cx('mx-auto pt-6 pb-[max(3rem,env(safe-area-inset-bottom))] sm:pt-14', question && 'max-w-[560px]')}>
        {question ? (
          <QuestionScreen key={question.id} question={question} index={step} answer={answers[question.id]} onAnswer={(id) => setAnswers((a) => ({ ...a, [question.id]: id }))} onNext={() => goTo(step + 1)} />
        ) : (
          isComplete(answers) && <Result answers={answers} accountId={accountId} />
        )}
      </main>
    </div>
  );
}
