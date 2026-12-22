// Les comptes : en changer, en ouvrir un, le mettre en pause, le renommer, le supprimer. Et le mot de passe.

import { Check, ChevronLeft } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { BotListItem } from '../../../shared/types.ts';
import { useAccount } from '../lib/account.tsx';
import { api, onPasswordNeeded } from '../lib/api.ts';
import { nbsp, num } from '../lib/format.ts';
import { Button, Choices, cx, ErrorNote, Percent, Sheet, useAction } from './ui.tsx';

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="text-body font-medium">{label}</span>
      <span className="mt-2 block">{children}</span>
      {hint && <span className="mt-2 block text-note leading-relaxed text-ink-3">{nbsp(hint)}</span>}
    </label>
  );
}
const INPUT = 'h-12 w-full rounded-xl bg-raised px-4 text-base placeholder:text-ink-3';

const LOSSES = ['10', '20', '30', '50'];

export function NewAccountForm({ onDone }: { onDone: () => void }) {
  const { select, reload } = useAccount();
  const { busy, error, run } = useAction();
  const [name, setName] = useState('');
  const [capital, setCapital] = useState("10'000");
  const [maxLoss, setMaxLoss] = useState('20');
  const amount = Number(capital.replace(/[^\d.]/g, ''));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const created = await api.createBot({ name: name.trim() || 'Trading', initialCapital: amount, maxLossPct: Number(maxLoss) });
      select(created.bot.id);
      reload();
      onDone();
    });
  };
  return (
    <form onSubmit={submit} className="space-y-6 pt-2">
      <Field label="Nom">
        <input name="nom" value={name} onChange={(e) => setName(e.target.value)} placeholder="Trading" maxLength={40} autoComplete="off" className={INPUT} />
      </Field>
      <Field label="Capital fictif, en CHF" hint="Au moins 1'000 CHF. Plus le compte est petit, plus les frais pèsent.">
        <input name="capital" value={capital} onChange={(e) => setCapital(e.target.value)} onBlur={() => amount && setCapital(num(amount, 0))} inputMode="numeric" autoComplete="off" className={cx(INPUT, 'num')} />
      </Field>
      <div>
        <p className="text-body font-medium">Perte maximale</p>
        <Choices className="mt-2" label="Perte maximale" value={maxLoss} onChange={setMaxLoss} options={LOSSES.map((l) => ({ id: l, label: `${l}\u00a0%` }))} />
        <p className="num mt-2 text-note leading-relaxed text-ink-3">{nbsp(`Si le compte descend à ${num(amount * (1 - Number(maxLoss) / 100), 0)} CHF, le bot vend tout et s'arrête.`)}</p>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      <Button type="submit" kind="primary" className="w-full" busy={busy} disabled={!(amount >= 1000)}>
        {busy ? 'Ouverture en cours' : 'Ouvrir le compte'}
      </Button>
    </form>
  );
}

function Settings({ onDone }: { onDone: () => void }) {
  const { detail, update, reload } = useAccount();
  const { busy, error, run } = useAction();
  const [name, setName] = useState(detail?.bot.name ?? '');
  const [confirm, setConfirm] = useState(false);
  if (!detail) return null;
  const { bot } = detail;
  const running = bot.status === 'running';
  return (
    <div className="space-y-6 pt-2">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(async () => update(await api.updateBot(bot.id, { name: name.trim() })));
        }}
      >
        <Field label="Nom">
          <span className="flex gap-2">
            <input name="nom" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="off" className={INPUT} />
            <Button type="submit" busy={busy} disabled={!name.trim() || name.trim() === bot.name}>
              Renommer
            </Button>
          </span>
        </Field>
      </form>
      <div className="flex items-center justify-between gap-4 border-t border-line pt-5">
        <p className="text-body">
          <span className="block font-medium">{running ? 'Le bot travaille' : 'Le bot est en pause'}</span>
          <span className="text-note text-ink-3">{running ? 'En pause, il ne passe plus aucun ordre.' : 'Il suit les cours sans passer d’ordre.'}</span>
        </p>
        <Button busy={busy} onClick={() => run(async () => update(await api.updateBot(bot.id, { status: running ? 'paused' : 'running' })))}>
          {running ? 'Mettre en pause' : 'Relancer'}
        </Button>
      </div>
      <div className="border-t border-line pt-5">
        {confirm ? (
          <>
            <p className="text-body leading-relaxed text-ink-2">{nbsp(`Supprimer « ${bot.name} » efface aussi ses ordres et son historique. C'est définitif.`)}</p>
            <div className="mt-4 flex gap-2">
              <Button className="flex-1" onClick={() => setConfirm(false)}>
                Garder
              </Button>
              <Button
                kind="danger"
                className="flex-1"
                busy={busy}
                onClick={() =>
                  run(async () => {
                    await api.deleteBot(bot.id);
                    reload();
                    onDone();
                  })
                }
              >
                Supprimer
              </Button>
            </div>
          </>
        ) : (
          <button type="button" onClick={() => setConfirm(true)} className="min-h-11 text-body font-medium text-down">
            Supprimer ce compte
          </button>
        )}
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
}

function AccountRow({ item, active, onSelect }: { item: BotListItem; active: boolean; onSelect: () => void }) {
  return (
    <li className="border-t border-line">
      <button type="button" onClick={onSelect} aria-current={active || undefined} className="flex w-full items-center gap-3 py-3.5 text-left">
        <span className={cx('grid size-6 shrink-0 place-items-center rounded-full', active ? 'bg-ink text-page' : 'bg-raised')}>{active && <Check className="size-3.5" strokeWidth={3} aria-hidden />}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-medium">{item.bot.name}</span>
          <span className="block text-note text-ink-3">{item.bot.status === 'running' ? `Ouvert le ${new Date(item.bot.createdAt).toLocaleDateString('fr-CH')}` : 'En pause'}</span>
        </span>
        <span className="num text-right">
          <span className="block text-body font-medium">{num(item.summary.equity)}</span>
          <Percent value={item.summary.pnlPct} className="text-note" />
        </span>
      </button>
    </li>
  );
}

export function AccountsSheet({ onClose }: { onClose: () => void }) {
  const { accounts = [], detail, select } = useAccount();
  const [view, setView] = useState<'list' | 'new' | 'settings'>('list');
  const groups = [
    { title: null, items: accounts.filter((a) => a.bot.strategy === 'momentum') },
    { title: 'Anciens placements', items: accounts.filter((a) => a.bot.strategy !== 'momentum') },
  ];
  const title = { list: 'Comptes', new: 'Nouveau compte', settings: detail?.bot.name ?? 'Réglages' }[view];
  return (
    <Sheet
      onClose={onClose}
      title={
        view === 'list' ? (
          title
        ) : (
          <span className="flex items-center gap-1">
            <button type="button" onClick={() => setView('list')} aria-label="Retour aux comptes" className="-ml-3 grid size-11 shrink-0 place-items-center rounded-full text-ink-2 hover:text-ink">
              <ChevronLeft className="size-5" aria-hidden />
            </button>
            <span className="truncate">{title}</span>
          </span>
        )
      }
    >
      {view === 'new' && <NewAccountForm onDone={onClose} />}
      {view === 'settings' && <Settings onDone={onClose} />}
      {view === 'list' && (
        <>
          {groups.map(
            (g) =>
              g.items.length > 0 && (
                <div key={g.title ?? 'trading'} className="mb-4">
                  {g.title && <h3 className="pt-3 pb-2 text-note text-ink-3">{g.title}</h3>}
                  <ul>
                    {g.items.map((a) => (
                      <AccountRow
                        key={a.bot.id}
                        item={a}
                        active={a.bot.id === detail?.bot.id}
                        onSelect={() => {
                          select(a.bot.id);
                          onClose();
                        }}
                      />
                    ))}
                  </ul>
                </div>
              ),
          )}
          <div className="flex gap-2 border-t border-line pt-5">
            <Button kind="primary" className="flex-1" onClick={() => setView('new')}>
              Nouveau compte
            </Button>
            {detail && (
              <Button className="flex-1" onClick={() => setView('settings')}>
                Réglages
              </Button>
            )}
          </div>
        </>
      )}
    </Sheet>
  );
}

/** Demande le mot de passe quand le serveur l'exige, puis relance l'action qui attendait. */
export function PasswordGate() {
  const [asking, setAsking] = useState<{ wrong: boolean; answer: (password: string | null) => void } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    onPasswordNeeded((wrong) => new Promise((answer) => setAsking({ wrong, answer })));
  }, []);
  if (!asking) return null;
  const finish = (value: string | null) => {
    setAsking(null);
    asking.answer(value);
  };
  return (
    <Sheet title="Mot de passe" onClose={() => finish(null)}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (input.current?.value) finish(input.current.value);
        }}
        className="space-y-5 pt-2"
      >
        <Field label="Mot de passe administrateur" hint="Il protège les ordres et les réglages. Cet appareil s'en souviendra.">
          <input ref={input} type="password" name="password" autoComplete="current-password" data-focus className={INPUT} />
        </Field>
        {asking.wrong && <ErrorNote>Ce mot de passe n'est pas le bon.</ErrorNote>}
        <Button type="submit" kind="primary" className="w-full">
          Continuer
        </Button>
      </form>
    </Sheet>
  );
}
