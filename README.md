# TradeBot — bot de trading (TIP)

Application web qui fait tourner un **bot de trading à court terme** sur les **cours réels** de 423 actions connues (États-Unis,
Suisse, Europe), avec un **capital fictif**. C'est du *paper trading* : les ordres sont simulés, aucun argent réel n'est engagé.

Projet réalisé dans le cadre du TIP « Le trading algorithmique et l'intelligence artificielle en bourse ».

Le site : <https://projet-school-one.vercel.app>

## Ce que fait l'application

- **Formulaire et profil** : tout commence par dix questions. Elles donnent un profil de risque, de 1 (très prudent) à 5 (audacieux),
  et ce profil règle le bot. Sans formulaire rempli, un compte n'achète rien. On peut le refaire quand on veut.
- **Portefeuille** : la valeur du compte et sa courbe à côté du S&P 500, les positions avec leur durée et leur stop, les achats prévus.
- **Marché** : les 423 actions dans l'ordre où le bot les classe. Chaque action a sa fiche : graphique en chandeliers, conditions
  d'achat remplies ou non, note des news, ordres du bot.
- **Journal** : tous les ordres avec leur raison et le détail des frais, toutes les décisions, le compte rendu de l'IA
  soir par soir (les actions du compte, leurs notes, les achats bloqués), les chiffres clés (ventes gagnantes, gain et perte moyens, plus
  grosse baisse, volatilité, frais) et des fichiers pour Excel.
- **Méthode** : la règle en cinq étapes, les cinq profils, leur résultat sur le passé (2018 à 2026) et ce que coûtent les ordres selon la
  banque.
- **Comptes** : ouvrir un compte passe toujours par le formulaire, puis demande un nom et un capital. On peut mettre le bot en pause ou
  vendre soi-même.

Le site s'installe sur le téléphone comme une application (manifeste web).

## Démarrage rapide

Prérequis : [Node.js](https://nodejs.org) **22.13 ou plus récent** (la version LTS actuelle convient).

```bash
npm install
npm run dev
```

Ouvrez ensuite <http://localhost:5173>. Le serveur (API + bot) tourne sur le port 3001, le dashboard sur le port 5173.

### Version « production » (un seul serveur)

```bash
npm install
npm run build      # génère le dashboard dans dist/web
npm start          # serveur + dashboard sur http://localhost:3001
```

> Le bot ne fonctionne que tant que le serveur tourne. Pour qu'il trade pendant des jours ou des semaines, il faut l'héberger sur une
> machine allumée en permanence (voir « Mise en ligne »).

## Comment fonctionne le bot

```mermaid
flowchart LR
    P[Formulaire<br/>profil de 1 à 5] --> A[22 h 10<br/>tri des 423 actions] --> B[22 h 30<br/>l'IA note les news]
    B --> C[À l'ouverture<br/>achats]
    C --> D[Chaque minute<br/>stop et durée]
    D --> A
```

### Le formulaire et le profil

Les questions et le calcul sont dans `shared/profile.ts`. Le serveur refait toujours le calcul à partir des réponses. Trois parties
donnent chacune un niveau de 1 à 5, et **le plus bas des trois devient le profil** :

- la **situation** (quand l'argent sera nécessaire, part des économies, réserve pour les imprévus) : chaque réponse fixe un maximum ;
- le **caractère** (objectif, réaction à une baisse, résultat préféré, perte maximale) : des points de 0 à 12 ;
- les **connaissances** (expérience et deux questions de quiz) : un débutant ne peut pas être « Audacieux ».

| Profil | Places | Agitation maximale d'une action | Perte maximale du compte | 12 semaines, 8 fois sur 10 | Par an, 2018 à 2026 |
|---|---|---|---|---|---|
| 1 Très prudent | 2 (1 si marché faible) | 2,5 % par jour | 5 % | −3,8 à +5,2 % | +0,2 % |
| 2 Prudent | 3 (2) | 3 % par jour | 10 % | −4,9 à +7,2 % | +1,4 % |
| 3 Équilibré | 4 (2) | 4 % par jour | 15 % | −7,0 à +9,5 % | +2,1 % |
| 4 Dynamique | 6 (3) | 5 % par jour | 20 % | −7,1 à +14,9 % | +11,1 % |
| 5 Audacieux | 8 (4) | sans limite | 30 % | −10,7 à +29,3 % | +18,2 % |

Chaque place vaut un huitième du compte : un profil prudent garde donc surtout des liquidités. L'agitation est l'écart-type des variations
quotidiennes sur 50 jours. La perte maximale est plus basse si la personne l'a demandé dans le formulaire.

### La règle

La règle s'appelle « Force du moment ». Elle est dans `server/trading/rule.ts`, et la même sert en direct et dans le test sur le passé.

1. **Le tri du soir.** Après la fermeture de New York, le bot prend la clôture de chaque action. Il garde celles qui montent : cours
   plus haut qu'il y a 126 jours de bourse (6 mois), au-dessus de sa moyenne de 50 jours et de sa moyenne de 10 jours. Il les classe
   de la plus forte hausse sur 6 mois à la plus faible.
2. **Les achats.** Le lendemain, dès que la bourse de l'action ouvre, il remplit ses places libres avec les premières du classement que le
   profil accepte : 2 à 8 places de même taille, 2 actions au plus par secteur, et 5 jours d'attente avant de racheter une action vendue. Une note
   « négative » de l'IA bloque l'achat, et la suivante du classement prend la place.
3. **Le marché.** Quand le S&P 500 est sous sa moyenne de 100 jours, le bot n'utilise qu'environ la moitié de ses places. Le reste est gardé en
   liquidités.
4. **Les ventes.** Une action qui perd 8 % est vendue tout de suite. Les autres sont vendues après 10 jours de bourse.
5. **La protection.** Si le compte perd plus que la limite du profil, le bot vend tout et se met en pause.

Chaque ordre paie ses vrais frais (barème d'Interactive Brokers) : courtage, change au taux du moment, taxe française, frais SEC et FINRA.
Les barèmes de Yuh, Swissquote et PostFinance servent à la comparaison. Tarifs relevés le 12.10.2026, sources dans
`server/trading/costs.ts`.

Les comptes ouverts avec l'ancienne version (« Anciens placements ») sont conservés : ils gardent leurs actions, avec leur limite de perte.

### L'analyse des news (Infomaniak)

Un seul appel par soir, pour les actions en portefeuille et celles que le bot pourrait acheter le lendemain :

1. Le serveur lit les flux RSS de Yahoo Finance : l'actualité générale et un flux par valeur, sur 24 heures (48 le dimanche soir,
   pour que les news du week-end comptent le lundi). Yahoo n'a pas de news pour la plupart des fonds suisses : ils sont notés
   d'après l'actualité générale.
2. Il envoie le tout au modèle, qui répond avec une note et une raison par valeur. Une valeur oubliée compte comme neutre.
3. Le lendemain, l'achat d'une action notée « négative » est bloqué et le journal dit pourquoi. Le jour suivant, c'est la nouvelle
   note qui compte. Une note ne fait jamais vendre.

Si l'analyse échoue, elle est retentée (trois essais au maximum par soir). Si elle échoue quand même, aucun achat n'est bloqué. Le
test sur le passé n'utilise pas les news : sur le passé, le modèle pourrait déjà connaître la suite.

Tout est gardé dans la table `news_analyses` : les news, la question exacte, la réponse brute, les notes, les comptes concernés
par chaque action, le nombre de tokens et le prix. Les fichiers `/api/news.csv` et `/api/bots/:id/logs.csv` servent d'annexes.

**Prix** : avec 13 valeurs, un soir représente environ 6 500 tokens envoyés et 900 reçus, soit moins de 1 centime avec tous les
modèles proposés (environ 0,8 centime avec le modèle par défaut, `Qwen/Qwen3.5-397B-A17B-FP8`).

### Le test sur le passé

`npm run backtest` rejoue la règle, pour chacun des cinq profils, sur les cours de 2018 à aujourd'hui, frais compris, et écrit le résultat affiché dans la page
Méthode (`web/src/data/backtest.json`). Le bot décide avec la clôture d'un jour et achète à l'ouverture du suivant. Chaque résultat est la
médiane de 10 dates de départ. Les cours sont gardés dans `data/history` (`npm run backtest -- --fresh` les télécharge à nouveau).

Au 22.12.2026, le profil le plus audacieux donne +18,2 % par an avec Interactive Brokers, contre +10,3 % pour le S&P 500 en francs. Les
profils prudents perdent moins au pire moment (8 % pour « Très prudent »), mais font moins bien que l'indice. À lire avec prudence :

- l'essentiel vient de deux années (2020 et 2024) ; sans les 20 actions qui ont le plus monté, il reste +5,9 % par an ;
- la liste d'actions est celle d'aujourd'hui, donc avec des entreprises qui ont réussi depuis (biais du survivant) ;
- le compte « Audacieux » aurait perdu jusqu'à 33 % depuis son sommet ;
- avec les tarifs de Yuh, Swissquote ou PostFinance, la même règle perd de l'argent chaque année.

## Architecture

```
server/                      Serveur (TypeScript), fonctionne sous Node.js et sous Deno
  app.ts                     routes de l'API REST (/api/...), écrites avec Hono
  index.ts                   point d'entrée local (Node.js) : API + site + planificateur
  repo.ts                    interface d'accès aux données
  db-sqlite.ts               base SQLite (par défaut en local)
  db-postgres.ts             base Postgres (en ligne, Supabase)
  config.ts                  configuration (variables d'environnement)
  time.ts                    calendrier et heure suisses
  market/yahoo.ts            cours, taux de change et graphiques (Yahoo Finance)
  news/feeds.ts              lecture des news (flux RSS de Yahoo Finance)
  news/infomaniak.ts         appel au modèle de langage hébergé chez Infomaniak, et ses tarifs
  news/analysis.ts           l'analyse du soir : question, notes, et leur effet le lendemain
  trading/rule.ts            la règle : mesures, classement, choix, raisons
  trading/scan.ts            le tri du soir
  trading/engine.ts          le bot en direct : plan du jour, achats, ventes, protection
  trading/replay.ts          la même règle rejouée sur le passé
  trading/costs.ts           frais réels d'un ordre
  trading/portfolio.ts       taille des ordres, stop, résultat d'une vente
  trading/stats.ts           volatilité et baisse maximale
  trading/summary.ts         chiffres clés du compte
shared/profile.ts            le formulaire, le calcul du profil et ses réglages
shared/universe.ts           les 423 actions : nom, secteur, bourse
shared/types.ts              types communs au serveur et au site
scripts/backtest.ts          lance le test sur le passé
supabase/                    version en ligne : fonction « api » (Deno), schéma SQL, planificateur
web/                         le site (React, Vite, Tailwind CSS, TradingView Lightweight Charts)
tests/                       tests automatiques (npm test)
```

En local, les données sont stockées dans un fichier SQLite (`data/tradebot.db`, créé automatiquement).
En ligne, elles sont dans la base Postgres de Supabase.

### API

| Méthode | Route | Rôle |
|---|---|---|
| GET | `/api/market` | les 423 actions : cours, variation du jour, force, rang, note des news |
| GET | `/api/stocks/:symbol?range=` | une action : bougies (`1d`, `5d`, `1mo`, `6mo`, `1y`), moyenne de 50 jours, mesures, note |
| GET | `/api/bots` | les comptes et leurs chiffres clés |
| POST | `/api/bots` | ouvrir un compte : `{"name", "initialCapital", "answers"}` (toutes les réponses du formulaire) |
| GET | `/api/bots/:id` | un compte : résumé, positions, achats prévus |
| PATCH | `/api/bots/:id` | pause, reprise, nouveau nom, nouveau formulaire (`answers`) |
| DELETE | `/api/bots/:id` | supprimer |
| POST | `/api/bots/:id/positions/:symbol/close` | vendre une position à la main |
| GET | `/api/bots/:id/trades` · `/trades.csv` | les ordres |
| GET | `/api/bots/:id/equity?range=` · `/equity.csv` | la valeur du compte (`1d`, `1w`, `1m`, `all`) |
| GET | `/api/bots/:id/logs` · `/logs.csv` | les décisions du bot |
| GET | `/api/news?limit=&account=` · `/api/news.csv` | les comptes rendus de l'IA : articles, notes, raisons, comptes concernés et achats bloqués |
| POST | `/api/news/test` | essai à blanc de l'analyse, rien n'est enregistré ; `{"symbols", "model"}` en option |
| POST | `/api/cron/tick` | un passage de tous les bots (chaque minute, par le planificateur en ligne) |
| POST | `/api/cron/news` | l'analyse des news du soir (appelée plusieurs fois, faite une seule fois par jour) |

## Configuration (serveur local)

Copiez `.env.example` en `.env` pour changer :

| Variable | Défaut | Rôle |
|---|---|---|
| `PORT` | `3001` | port du serveur |
| `TICK_SECONDS` | `60` | fréquence d'analyse (minimum 15 s) |
| `ADMIN_PASSWORD` | *(vide)* | si défini, demandé pour créer, modifier ou supprimer un bot ; la consultation reste publique |
| `DB_PATH` | `data/tradebot.db` | emplacement de la base SQLite |
| `DATABASE_URL` | *(vide)* | si défini, utilise une base Postgres au lieu de SQLite |
| `INFOMANIAK_API_TOKEN` | *(vide)* | clé d'accès à l'IA d'Infomaniak ; sans elle, l'analyse des news est désactivée |
| `INFOMANIAK_MODEL` | `Qwen/Qwen3.5-397B-A17B-FP8` | modèle qui note les news |
| `INFOMANIAK_PRODUCT_ID` | *(trouvé tout seul)* | numéro du produit « AI Services », s'il y en a plusieurs sur le compte |

## Mise en ligne (gratuite) : Supabase + Vercel

```mermaid
flowchart LR
    V[Vercel<br/>le site] -- requêtes /api --> F[Supabase Edge Function<br/>« api »]
    C[pg_cron<br/>chaque minute] -- POST /api/cron/tick --> F
    F --> D[(Postgres<br/>bots, trades, journal)]
    F --> Y[Yahoo Finance<br/>cours réels et news]
    F -- chaque soir --> I[Infomaniak<br/>notes des news]
```

- **Supabase** (gratuit) héberge le serveur : la base de données Postgres, la fonction `api` (le même code que `server/`,
  exécuté par Deno) et le planificateur `pg_cron`, qui lance l'analyse de tous les bots chaque minute, 24 h/24.
- **Vercel** (gratuit) héberge seulement la page du dashboard (fichiers statiques) ; elle appelle l'API de Supabase.

### Installation sur un nouveau projet Supabase

1. Créer un projet sur [supabase.com](https://supabase.com) (plan gratuit).
2. Dans l'éditeur SQL, exécuter les fichiers de `supabase/migrations/`, dans l'ordre (tables et extensions).
3. Déployer la fonction (avec la [CLI Supabase](https://supabase.com/docs/guides/cli)) :
   `npx supabase functions deploy api --project-ref <PROJECT_REF> --no-verify-jwt`
4. Exécuter `supabase/setup-cron.sql` en remplaçant `<PROJECT_REF>` et en choisissant le mot de passe administrateur.
5. Pour l'analyse des news : activer *AI Services* chez [Infomaniak](https://www.infomaniak.com/fr/hebergement/ai-services) (une carte de
   crédit est demandée), créer un token API limité à ce produit (son ancien nom, « AI Tools », apparaît encore par endroits), et
   l'ajouter dans les secrets des Edge Functions de Supabase sous le nom `INFOMANIAK_API_TOKEN`.
6. Mettre l'adresse de la fonction dans `web/.env.vercel` : `VITE_API_URL=https://<PROJECT_REF>.supabase.co/functions/v1`.

### Publication du dashboard sur Vercel

Sur [vercel.com/new](https://vercel.com/new), importer ce dépôt GitHub et cliquer sur **Deploy** : les réglages sont déjà dans
`vercel.json` (commande `npm run build:vercel`, dossier `dist/web`). Chaque nouveau commit sur GitHub redéploie automatiquement.

### Mot de passe administrateur

Ouvrir, mettre en pause ou supprimer un compte, ou vendre à la main, demande le mot de passe administrateur (la consultation est publique).
Il est stocké dans la table `app_settings` de Supabase ; pour le changer, dans l'éditeur SQL :
`update app_settings set value = 'nouveau-mot-de-passe' where key = 'admin_password';`

> Projets gratuits Supabase : un projet sans aucune activité pendant une semaine peut être mis en pause. Le planificateur et les
> visites du dashboard génèrent de l'activité ; si le projet est quand même suspendu, il suffit de cliquer sur « Restore » dans
> le tableau de bord Supabase.

### Autre hébergement (Docker)

Le serveur Node.js complet (API + dashboard + planificateur) peut aussi tourner sur n'importe quel hébergeur qui garde le
processus allumé en permanence, avec un disque persistant (ou une base Postgres via `DATABASE_URL`) :

```bash
docker build -t tradebot .
docker run -d -p 3001:3001 -v tradebot-data:/data -e ADMIN_PASSWORD=choisissez-un-mot-de-passe tradebot
```

## Tests

```bash
npm test          # formulaire, règle, moteur du bot, frais, calcul des ordres, test sur le passé, news, lecture des cours
npm run typecheck
```

## Limites

- Les cours Yahoo Finance sont gratuits mais non officiels ; ils peuvent être différés (~15 min selon la bourse) et Yahoo peut limiter
  les requêtes venant de certains hébergeurs.
- Pas de *slippage* (écart entre le prix attendu et le prix réellement obtenu), pas de dividendes, pas de vente à découvert.
- Les news viennent des flux RSS de Yahoo Finance, surtout en anglais et centrés sur les États-Unis : les petites valeurs suisses en
  ont peu, les fonds suisses aucune. Le modèle de langage peut se tromper ; il ne donne pas forcément deux fois la même note.
- Le test sur le passé souffre du biais du survivant et ne contient pas les news : il ne prédit pas l'avenir.
- Si le serveur est arrêté, un stop franchi pendant l'arrêt est exécuté à la reprise, au cours du moment.

> Projet pédagogique. Rien dans cette application ne constitue un conseil en investissement.
