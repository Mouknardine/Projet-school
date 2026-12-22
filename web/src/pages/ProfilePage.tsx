// Le profil du compte affiché, ou l'invitation à remplir le formulaire.

import { useNavigate } from 'react-router';
import { profileOf } from '../../../shared/profile.ts';
import { ProfileView } from '../components/profile.tsx';
import { Button, ErrorNote, PageTitle, Skeleton } from '../components/ui.tsx';
import { useAccount } from '../lib/account.tsx';
import { nbsp } from '../lib/format.ts';

/** Le début de tout : sans formulaire, pas de bot. */
export function StartForm({ accountId }: { accountId?: number }) {
  const navigate = useNavigate();
  return (
    <div className="max-w-lg pt-6 sm:pt-14">
      <h1 className="text-price font-semibold leading-[1.1] tracking-[-0.03em] sm:text-hero">{nbsp("D'abord, votre profil")}</h1>
      <p className="mt-5 text-title leading-relaxed text-ink-2">
        {nbsp("Dix questions, environ une minute. Vos réponses fixent le risque que le bot a le droit de prendre : combien d'actions, lesquelles, et à quelle perte il s'arrête. Sans elles, il n'achète rien.")}
      </p>
      <Button kind="primary" className="mt-8 w-full sm:w-auto sm:px-8" onClick={() => navigate(accountId ? `/formulaire?compte=${accountId}` : '/formulaire')}>
        Remplir le formulaire
      </Button>
    </div>
  );
}

export function ProfilePage() {
  const { accounts, detail, error } = useAccount();
  const navigate = useNavigate();
  if (accounts?.length === 0) return <StartForm />;
  if (!detail) return error ? <ErrorNote>{error}</ErrorNote> : <Skeleton rows={4} className="pt-24" />;
  const { bot } = detail;
  const profile = profileOf(bot);
  if (!profile) return <StartForm accountId={bot.strategy === 'momentum' ? bot.id : undefined} />;
  return (
    <>
      <PageTitle aside={<Button onClick={() => navigate(`/formulaire?compte=${bot.id}`)}>Refaire</Button>}>Votre profil</PageTitle>
      <ProfileView profile={profile} capital={(detail.lossFloor ?? 0) / (1 - profile.maxLossPct / 100)} />
    </>
  );
}
