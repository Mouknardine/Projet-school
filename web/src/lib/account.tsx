// Le compte affiché : partagé par toutes les pages, et retenu d'une visite à l'autre.

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { BotDetail, BotListItem } from '../../../shared/types.ts';
import { api } from './api.ts';
import { useQuery } from './query.ts';
import { storage } from './storage.ts';

const KEY = 'tradebot.account';

interface AccountContext {
  /** Tous les comptes : ceux du bot de trading d'abord, puis les anciens placements. */
  accounts: BotListItem[] | undefined;
  detail: BotDetail | undefined;
  error: string | null;
  select: (id: number) => void;
  /** Après une action : affiche tout de suite la réponse du serveur. */
  update: (detail: BotDetail) => void;
  reload: () => void;
}

const Context = createContext<AccountContext | null>(null);

export function AccountProvider({ children }: { children: ReactNode }) {
  const [wanted, setWanted] = useState(() => Number(storage.get(KEY)) || null);
  const list = useQuery('bots', api.bots, 60_000);
  const accounts = useMemo(() => list.data && [...list.data].sort((a, b) => Number(b.bot.strategy === 'momentum') - Number(a.bot.strategy === 'momentum')), [list.data]);
  const id = (accounts?.find((a) => a.bot.id === wanted) ?? accounts?.[0])?.bot.id ?? null;
  const detail = useQuery(id === null ? null : `bot:${id}`, () => api.bot(id!), 20_000);

  const select = useCallback((next: number) => {
    storage.set(KEY, String(next));
    setWanted(next);
  }, []);
  const value: AccountContext = {
    accounts,
    detail: detail.data,
    error: list.error ?? detail.error,
    select,
    update: (d) => {
      detail.set(d);
      list.reload();
    },
    reload: () => {
      list.reload();
      detail.reload();
    },
  };
  return <Context value={value}>{children}</Context>;
}

export function useAccount(): AccountContext {
  const value = useContext(Context);
  if (!value) throw new Error('useAccount hors de AccountProvider');
  return value;
}
