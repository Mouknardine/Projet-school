# TradeBot — bot de trading algorithmique (TIP)

Application web qui fait tourner un ou plusieurs **bots de trading** sur les **cours réels** du marché (actions américaines, suisses,
européennes, ETF, cryptos), avec un **capital fictif** choisi au départ. C'est du *paper trading* : les ordres sont simulés, aucun
argent réel n'est engagé.

Projet réalisé dans le cadre du TIP « Le trading algorithmique et l'intelligence artificielle en bourse ».

**La question du projet : peut-on faire trader un robot, sans prendre soi-même aucune décision ?** La personne, qui n'y connaît
rien, répond seulement à un questionnaire. Le bot fait tout le reste : il choisit les valeurs, ouvre et ferme les positions (achats et
ventes) en suivant la tendance, et protège le capital selon le risque accepté.

## Fonctionnalités

- **Questionnaire d'investisseur** (une question par écran, pensé pour le téléphone) : horizon, part de l'épargne, réserve de
  secours, objectif, réaction à une baisse, perte maximale acceptée, expérience, deux questions de connaissances (avec la bonne
  réponse expliquée), préférences (Suisse, monde, tech, cryptos), entreprises favorites, montant, devise et banque.
- **Profil de risque** en 5 niveaux (très prudent → audacieux), calculé comme dans les banques suisses (LSFin) : capacité de risque,
  tolérance au risque et connaissances ; le plus prudent des trois l'emporte. Les réponses contradictoires sont signalées.
- **Choix des actions par le bot** : il mesure la volatilité sur un an d'une soixantaine de placements (actions suisses, américaines,
  européennes, fonds, obligations, or, cryptos) et remplit chaque « case » du profil (très calme, calme, moyen, agité…) avec le
  placement au meilleur rapport gain / risque, sans plus de deux placements par secteur. Les favoris de la personne sont ajoutés.
- **Réglages automatiques** selon le profil : placements choisis, réserve de liquidités et **limite de perte globale** (si le
  placement baisse plus que la perte acceptée, le bot vend tout et se met en pause). Les profils prudents ne prennent que des
  placements dans la monnaie du compte (pas de risque ni de frais de change) ; pour tous, le risque est mesuré dans cette monnaie.
  Le bot **trade** : il suit la tendance (il ouvre une position quand le prix passe au-dessus de sa moyenne sur 100 jours de bourse,
  la clôture quand il passe plus de 10 % en dessous). Nos tests honnêtes (choix en novembre 2022 avec les seuls cours d'avant, rejoué
  jusqu'en novembre 2026, frais réels de Yuh, 10 000 CHF) montrent que trader rapporte **moins** que garder ses actions, à tous les
  niveaux de risque (profil équilibré : +28 % en gardant, +17 % en suivant la tendance, frais 111 vs 565 CHF) ; une stratégie plus
  nerveuse (score de plusieurs indicateurs, ~100 ordres en 4 ans) perd de l'argent. La simulation avant le lancement affiche cette
  comparaison. Résultats détaillés dans la page « Comprendre ».
- **Simulation honnête avant de lancer** : le bot se place il y a 2 ans, choisit ses placements avec les seuls cours connus à
  cette date, puis on rejoue ce qui s'est réellement passé ensuite, frais compris. Aucune information du futur n'est utilisée.
- **Page d'un placement, pour débutants** : la valeur de l'argent (courbe avec la mise de départ, la limite de perte et chaque
  achat ou vente) ; la chronologie de tout ce que le bot a fait, jour par jour, et de ce qu'il va faire (achats à l'ouverture d'une
  bourse, surveillance de la limite de perte) ; chaque placement avec son graphique (date et prix d'achat, zone de gain ou de
  perte) ; **comment le bot a choisi** (les trois notes du profil, la carte agitation / gain de tous les placements analysés, le
  classement de chaque case du profil, la répartition de l'argent) ; et les seules situations où il revend.
- **Mode expert** (depuis la page « Comprendre ») : créer un bot à la main et tester toutes les stratégies sur le passé.

- **Création de bots** : capital de départ et devise du compte (CHF, EUR ou USD), banque dont le bot paie les tarifs, actions suivies
  (recherche par nom ou listes prêtes : Tech US, SMI, Europe, crypto… ; on peut mélanger les bourses), stratégie et ses paramètres,
  unité de temps des bougies (5 min → 1 jour), gestion du risque (taille de position, stop-loss, take-profit, fractions d'actions).
- **Frais réels** : chaque ordre paie ce qu'il coûterait vraiment à un investisseur suisse, ligne par ligne :
  - le courtage selon le barème de la banque choisie (Yuh, Swissquote, PostFinance ou Interactive Brokers) ;
  - le change au vrai taux du moment (Yahoo Finance), avec la marge de la banque ;
  - le droit de timbre fédéral (0,075 % / 0,15 %, seulement chez une banque suisse) ;
  - les taxes étrangères : taxe française de 0,4 %, droit de timbre britannique de 0,5 %, frais SEC/FINRA américains.

  Un mode « frais simplifiés » (un pourcentage fixe) reste disponible. Tarifs relevés le 12.10.2026 (sources dans
  `server/trading/costs.ts`).
- **Bot en direct** : toutes les 60 secondes, il récupère les cours réels (Yahoo Finance), calcule ses indicateurs et passe des ordres
  simulés pendant les heures d'ouverture de la bourse.
- **Analyse des news par une IA** : chaque soir après 22 h 30 (heure suisse), un modèle de langage hébergé chez Infomaniak lit les
  news du jour et donne à chaque valeur suivie une note (négative, neutre ou positive) avec sa raison. Une note négative bloque
  l'achat le lendemain. Le modèle ne peut ni acheter ni vendre. Détails plus bas.
- **Dashboard** : valeur du portefeuille, performance, comparaison avec le *Buy & Hold*, liquidités, drawdown maximal, positions ouvertes
  avec gain/perte latent, graphique en chandeliers avec les indicateurs et les achats/ventes du bot.
- **Historique complet des trades** : date, prix, quantité, frais, résultat, et **la raison de chaque décision**
  (ex. « RSI à 27.4 < 30 : titre survendu »). Export CSV pour Excel.
- **Journal du bot** : chaque analyse, signal, ordre, ouverture/fermeture de marché.
- **Backtest** : rejoue une stratégie sur jusqu'à 10 ans d'historique réel et calcule rendement, drawdown, ratio de Sharpe,
  taux de réussite, profit factor… comparés au Buy & Hold.
- **Page « Comment ça marche »** : explication de l'algorithme, des indicateurs (avec formules) et des limites.
- Pause / reprise, analyse immédiate, vente manuelle d'une position, réinitialisation.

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
    A[Données de marché<br/>Yahoo Finance] --> B[Indicateurs<br/>MM, RSI, MACD, Bollinger]
    B --> C{Signal de la stratégie}
    C -- ACHAT --> D[Gestion du risque<br/>taille, cash, frais]
    C -- VENTE --> D
    C -- ATTENTE --> F
    D --> E[Ordre simulé<br/>au cours actuel]
    E --> F[Historique + journal<br/>courbe de performance]
    F -. toutes les 60 s .-> A
```

À chaque cycle (« tick »), pour chaque action suivie :

1. **Données** : le bot télécharge les dernières bougies et le cours actuel.
2. **Stop-loss / take-profit** : si une position est ouverte et que le cours a franchi un seuil, elle est vendue immédiatement.
3. **Signal** : uniquement quand une nouvelle bougie vient de se **clôturer** (une bougie en cours peut encore changer), la stratégie
   calcule ses indicateurs et renvoie ACHAT, VENTE ou ATTENTE, avec une explication.
4. **Exécution** : l'ordre est simulé au cours actuel, converti dans la devise du compte au taux de change du moment. Un achat investit
   *x %* de la valeur du portefeuille (sans dépasser le cash), tous frais compris (courtage, change, droit de timbre, taxes). Une vente
   solde toute la position et calcule le gain/perte réalisé, frais d'achat et de vente inclus.
5. **Suivi** : la valeur du portefeuille est enregistrée et comparée au **Buy & Hold** (les mêmes actions achetées à parts égales au
   lancement du bot).

Les ordres ne sont passés que pendant les heures d'ouverture de la bourse de chaque action. Un bot en pause continue de suivre les cours
(la valeur du portefeuille évolue) mais ne passe aucun ordre.

### L'analyse des news (Infomaniak)

Un seul appel par soir, pour toutes les valeurs des bots qui tournent :

1. Le serveur lit les flux RSS de Yahoo Finance : l'actualité générale et un flux par valeur, sur 24 heures (48 le dimanche soir,
   pour que les news du week-end comptent le lundi). Yahoo n'a pas de news pour la plupart des fonds suisses : ils sont notés
   d'après l'actualité générale.
2. Il envoie le tout au modèle, qui répond avec une note et une raison par valeur. Une valeur oubliée compte comme neutre.
3. Le lendemain, un signal d'achat sur une valeur notée « négative » est ignoré et le journal dit pourquoi. La note est aussi
   ajoutée à l'explication de chaque achat. Le jour suivant, c'est la nouvelle note qui compte.

Si l'analyse échoue, elle est retentée (trois essais au maximum par soir). Si elle échoue quand même, aucun achat n'est bloqué. Le
backtest n'utilise pas les news : sur le passé, le modèle pourrait déjà connaître la suite.

Tout est gardé dans la table `news_analyses` : les news, la question exacte, la réponse brute, les notes, le nombre de tokens et le
prix. Les fichiers `/api/news.csv` et `/api/bots/:id/logs.csv` servent d'annexes.

**Prix** : avec 13 valeurs, un soir représente environ 6 500 tokens envoyés et 900 reçus, soit moins de 1 centime avec tous les
modèles proposés (environ 0,2 centime avec le modèle par défaut, `mistralai/Mistral-Small-4-119B-2603`).

### Stratégies disponibles

| Stratégie | Type | Achat | Vente |
|---|---|---|---|
| Suivre la tendance (utilisée par le questionnaire) | suivi de tendance | clôture au-dessus de sa moyenne mobile | clôture à plus de x % sous la moyenne (marge anti-allers-retours) |
| Croisement de moyennes mobiles | suivi de tendance | MM courte croise MM longue vers le haut | croisement vers le bas |
| RSI | retour à la moyenne | RSI < 30 (survendu) | RSI > 70 (suracheté) |
| MACD | momentum | MACD croise sa ligne de signal vers le haut | croisement vers le bas |
| Bandes de Bollinger | statistique | clôture sous la bande basse (moyenne − 2σ) | retour à la moyenne |
| Score multi-indicateurs | modèle de décision | tendance + RSI + MACD votent, score ≥ +2 | score ≤ −2 |
| Buy & Hold | référence passive | achat au départ | jamais |

Tous les paramètres (périodes, seuils) sont réglables à la création du bot.

### Backtest

Le backtest utilise **exactement les mêmes stratégies et règles de calcul** que le bot en direct, sur l'historique réel : le signal est
calculé à la clôture d'une bougie et l'ordre est exécuté à l'ouverture de la bougie suivante ; le stop-loss et le take-profit sont
vérifiés avec le plus haut et le plus bas de chaque bougie (si les deux sont touchés, on suppose le pire cas).

## Architecture

```
server/                      Serveur (TypeScript), fonctionne sous Node.js et sous Deno
  app.ts                     routes de l'API REST (/api/...), écrites avec Hono
  index.ts                   point d'entrée local (Node.js) : API + dashboard + planificateur
  repo.ts                    interface d'accès aux données
  db-sqlite.ts               base SQLite (par défaut en local)
  db-postgres.ts             base Postgres (en ligne, ex. Supabase)
  config.ts                  configuration (variables d'environnement)
  market/yahoo.ts            récupération des cours (Yahoo Finance) + cache
  market/fx.ts               taux de change (Yahoo Finance)
  market/risk.ts             volatilité et rendement sur un an (choix des actions selon le profil)
  news/feeds.ts              lecture des news (flux RSS de Yahoo Finance)
  news/infomaniak.ts         appel au modèle de langage hébergé chez Infomaniak, et ses tarifs
  news/analysis.ts           l'analyse du soir : question, notes, et leur effet le lendemain
  trading/indicators.ts      SMA, EMA, RSI, MACD, Bollinger
  trading/strategies.ts      les 7 stratégies et leurs explications
  trading/costs.ts           frais réels d'un ordre : courtage des banques, change, droit de timbre, taxes étrangères
  trading/portfolio.ts       taille des ordres, résultat d'une vente
  trading/engine.ts          le bot en direct
  trading/backtest.ts        le backtest
  trading/stats.ts           drawdown, volatilité, Sharpe, taux de réussite
  trading/summary.ts         chiffres clés du dashboard
shared/types.ts              types communs serveur / dashboard
shared/profile.ts            questionnaire, calcul du profil, choix des actions, réglages du bot par profil
supabase/                    version en ligne : fonction « api » (Deno), schéma SQL, planificateur
web/                         Dashboard React (Vite + Tailwind CSS + TradingView Lightweight Charts)
tests/                       tests automatiques (npm test)
```

En local, les données sont stockées dans un fichier SQLite (`data/tradebot.db`, créé automatiquement).
En ligne, elles sont dans la base Postgres de Supabase.

### API

| Méthode | Route | Rôle |
|---|---|---|
| GET | `/api/bots` | liste des bots et leurs chiffres clés |
| POST | `/api/bots` | créer un bot |
| GET | `/api/bots/:id` | détail : résumé, positions, actions suivies |
| PATCH | `/api/bots/:id` | pause / reprise, renommer |
| POST | `/api/bots/:id/tick` | lancer une analyse immédiatement |
| POST | `/api/bots/:id/reset` | réinitialiser au capital de départ |
| DELETE | `/api/bots/:id` | supprimer |
| POST | `/api/bots/:id/positions/:symbol/close` | vendre une position manuellement |
| GET | `/api/bots/:id/trades` · `/trades.csv` | historique des trades (JSON ou CSV) |
| GET | `/api/bots/:id/equity` | évolution de la valeur du portefeuille |
| GET | `/api/bots/:id/logs` · `/logs.csv` | journal du bot (JSON, ou CSV complet) |
| GET | `/api/news?limit=` · `/api/news.csv` | analyses des news : articles lus, notes et raisons |
| POST | `/api/news/test` | essai à blanc de l'analyse des news : `{"symbols": ["NESN.SW"]}`, avec `"model"` en plus pour comparer un autre modèle ; rien n’est enregistré |
| GET | `/api/bots/:id/chart?symbol=` | bougies + indicateurs + trades d'une action |
| GET | `/api/bots/:id/selection` | comment un placement du questionnaire a choisi : tout ce que le bot a mesuré au moment du choix |
| POST | `/api/backtest` | lancer un backtest |
| GET | `/api/market/search?q=` | rechercher une action |
| GET | `/api/profile/assets?level=&region=&crypto=&favorites=&currency=` | placements choisis par le bot pour un profil (volatilité mesurée sur un an, dans la monnaie du compte) |
| POST | `/api/profile/simulate` | simulation honnête d'un profil : choix des placements avec les seuls cours connus à la date de départ |
| GET | `/api/costs/preview?broker=&currency=&amount=&symbols=` | frais réels d'un achat puis d'une revente, aux cours actuels |
| POST | `/api/cron/tick` | analyse de tous les bots (appelée chaque minute par le planificateur en ligne) |
| POST | `/api/cron/news` | analyse des news du soir (appelée plusieurs fois dans la soirée, faite une seule fois par jour) |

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
| `INFOMANIAK_MODEL` | `mistralai/Mistral-Small-4-119B-2603` | modèle qui note les news |
| `INFOMANIAK_PRODUCT_ID` | *(trouvé tout seul)* | numéro du produit « AI Services », s'il y en a plusieurs sur le compte |

## Mise en ligne (gratuite) : Supabase + Vercel

```mermaid
flowchart LR
    V[Vercel<br/>page du dashboard] -- requêtes /api --> F[Supabase Edge Function<br/>« api »]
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

Créer, mettre en pause, réinitialiser ou supprimer un bot demande le mot de passe administrateur (la consultation est publique).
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
npm test          # indicateurs, calcul des ordres, backtest, moteur du bot, base de données, lecture des données Yahoo
npm run typecheck
```

## Limites

- Les cours Yahoo Finance sont gratuits mais non officiels ; ils peuvent être différés (~15 min selon la bourse) et Yahoo peut limiter
  les requêtes venant de certains hébergeurs.
- Pas de *slippage* (écart entre le prix attendu et le prix réellement obtenu), pas de dividendes, pas de vente à découvert.
- Les news viennent des flux RSS de Yahoo Finance, surtout en anglais et centrés sur les États-Unis : les petites valeurs suisses en
  ont peu, les fonds suisses aucune. Le modèle de langage peut se tromper ; il ne donne pas forcément deux fois la même note.
- Le backtest souffre des biais classiques : surapprentissage (paramètres trop optimisés sur le passé) et biais du survivant.
- Si le serveur est arrêté, le bot ne rattrape pas les signaux manqués : il reprend à la bougie suivante.

> Projet pédagogique. Rien dans cette application ne constitue un conseil en investissement.
