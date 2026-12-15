# 🗺️ Roadmap — Necroloto V2

Programme des prochaines features. Non priorisé de façon ferme — à arbitrer au fil de l'eau.
Ce fichier porte le programme, pas l'avancement : le détail de ce qui est livré vit dans
`AGENTS.md`, les skills `necroloto-*` et `git log`.

## ✅ Livré

- 🏷️ Facettes catalogue (nationalité, genre, catégorie) + barre de filtres unifiée (draft et admin)
- 🖼️ Formulaire d'édition admin enrichi (photo Wikidata, resync photo / tout, retrait de la source)
- 🎯 Fiche célébrité : joueurs impactés comptés par saison
- 📱 PWA installable + Web Push
- 🔄 Synchronisation Wikidata en masse (jobs asynchrones in-process) + suppression en masse
- 📅 Saisons en base + modèle « paris avant la saison » (verrous par phase)
- 🤫 Secret des paris + onglet « Paris »
- 💀 Détection automatique des décès (cron quotidien + déclenchement manuel)
- 🔐 Écrans d'auth custom (Clerk headless, Google SSO, vérification e-mail par code)
- ⏳ Compte à rebours du dashboard
- ➕ Proposition de célébrités hors base depuis le pari (validation admin, fusion des doublons)
- 🔍 Recherche globale ⌘K
- 🔔 Notifications in-app (phases 1 & 2)
- ✨ Polissage UX post-déploiement (lots 1 & 2 : photos partout, draft en scroll infini, filtres en URL…)
- 🛡️ Validation DTO stricte (whitelist + forbidNonWhitelisted)
- 🔑 `@unique` sur `User.clerkId`
- 🔢 Nombre de paris configurable par cercle (1–100, réglé par l'admin du cercle)
- 🚫 Pari refusé sur une célébrité déjà décédée
- 🔒 Autorisations de l'API resserrées (identité tirée du JWT, routes inutilisées retirées, lectures réservées aux membres)
- 🛡️ Audit de sécurité de l'API : champs publics des joueurs, paris par id visible, propositions et Web Push validés, rate limiting, plafonds de pagination, durcissement runtime
- 🤖 CI GitHub Actions (lint, build, tests unitaires, e2e API et Playwright), prête à bloquer les déploiements

_Reste en suspens_ : relancer le bulk-enrich en prod pour peupler les facettes.

## 🎯 Backlog priorisable

- 📧 **Notifications — canal e-mail** — sur le même store, diffusion par **e-mail** via **Resend**.
- 🏆 **Refonte du système de points + cote** — le barème par décennie (2027+) reste « plat »,
  sans cote par célébrité. Pondérer
  le gain par une **cote** par célébrité (dérivée de l'âge / état de santé via Wikidata, ou
  ajustée à la main en admin), bonus de précision (mois / cause), malus, séries. Logique
  centralisée dans `packages/shared/scoring` (`calculPointByCelebrity`) — garder
  l'idempotence et le recalcul via `CelebritiesService.recalculatePoints`. Concrétise le copy
  déjà présent (« plus la cote est haute, plus le pari rapporte gros »).
- 🥇 **Palmarès all-time / historique des saisons** — classement inter-saisons, archives.
  Idéalement **par cercle** (un palmarès propre à chaque cercle, au fil des saisons).
- 🎖️ **Trophées / badges** — gamification (meilleure cote trouvée, saison parfaite, séries…).
  Une petite partie existe déjà **en front sur les profils** ; large marge pour aller beaucoup
  plus loin.
- 🌍 **Classement global inter-cercles** — au-delà du leaderboard par cercle, mais **uniquement
  sur les cercles publics**.
- 🧭 **Cercle vu par un non-membre** — un cercle ouvert sans en être membre affiche un classement
  vide et un bouton « Inviter » sans code : proposer de rejoindre, ou refuser l'accès.
- 🔁 **Jobs persistants** — migrer vers BullMQ/Redis si le volume l'exige (un job `RUNNING` est
  perdu au redéploiement, réconcilié en `FAILED` au boot).

## 🛠️ Tech / dette

- `pnpm audit` : 7 avis restants, outillage de dev sous jest / `@nestjs/cli` et `effect` tiré par la
  CLI Prisma 7 ; corrigé seulement dans Prisma 8 (encore en RC), à migrer à sa sortie stable.
- Identité depuis le JWT, phase 2 : supprimer des DTO les quatre champs dépréciés (`clerkId`,
  `userId` des paris et des adhésions, `creatorUserId`) et la route `GET /users/clerk/:clerkId`.
  Prérequis : la phase 1 est poussée en prod, puis le temps que les onglets ouverts et les PWA
  installées se mettent à jour (`forbidNonWhitelisted` renverrait 400 aux anciens clients).
- TypeScript 7 bloqué tant que `ts-jest` exige `typescript <7`.
- Couverture de tests à compléter : couverts aujourd'hui, 18 specs e2e API, 5 Playwright, 100 tests
  unitaires API (dont notifications, scheduler de saison, détection de décès, jobs), 11 tests de
  scoring et 61 tests Vitest sur les adaptateurs web. Reste : aucun test de composant côté web.
- `CelebrityForm` calcule l'année de son aperçu de points une seule fois au chargement du module :
  un onglet laissé ouvert à la Saint-Sylvestre garde l'ancienne année.
- `DeathScanSummary` (`jobs.service.ts`) et `DeathDetectionResult` (`death-detection.service.ts`)
  décrivent la même forme : à fusionner en un seul type.
- Le toast du scan manuel (`/admin/automation`) n'affiche pas encore `failed` ; à ajouter une fois
  l'API qui le renvoie en prod (règle « Ordre API / web » de `apps/api/DEPLOY.md`).
- Risques acceptés (connus, pas à coder tant que l'API tourne sur une instance et derrière
  pgBouncer, qui exclut les transactions interactives) :
  - courses sans fuite de données : deux admins qui se rétrogradent ou se retirent au même instant
    peuvent laisser un cercle sans admin ; deux cercles créés au même instant peuvent tirer le même
    code (≈ 1 sur un milliard, 500 sur l'un des deux) ; une célébrité rejetée pendant
    l'enregistrement d'un pari peut y rester ; un échec juste après l'ajout d'un appareil push peut
    laisser 11 abonnements au lieu de 10 ;
  - le rate limiting est en mémoire, par instance (Redis si l'API passe à plusieurs instances) ;
  - le téléchargement Commons (enrichissement admin, ou proposition Wikidata d'un joueur, limitée
    en débit) est mis en mémoire avant le contrôle de taille quand `Content-Length` manque.
