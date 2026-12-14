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

_Reste en suspens_ : relancer le bulk-enrich en prod pour peupler les facettes ; upload de photo
non câblé côté web.

## 🎯 Backlog priorisable

- 📧 **Notifications — canal e-mail** — sur le même store, diffusion par **e-mail** via **Resend**.
- 🏆 **Refonte du système de points + cote** — le barème actuel est « trop plat ». Pondérer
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
- 🔁 **Jobs persistants** — migrer vers BullMQ/Redis si le volume l'exige (un job `RUNNING` est
  perdu au redéploiement, réconcilié en `FAILED` au boot).

## 🛠️ Tech / dette

- `CreateBetDto.circleId` est optionnel et `@@unique([userId, circleId, year])` ne contraint pas les
  `circleId` NULL en Postgres : un joueur peut créer des paris sans cercle à volonté. La prod en
  compte 7, tous de 2024 (données V1), sans doublon ; décider de leur sort avant de rendre
  `circleId` obligatoire.
- `pnpm audit` : 7 avis restants, outillage de dev sous jest / `@nestjs/cli` et `effect` tiré par la
  CLI Prisma 7 ; corrigé seulement dans Prisma 8 (encore en RC), à migrer à sa sortie stable.
- TypeScript 7 bloqué tant que `ts-jest` exige `typescript <7`.
- Image de prod en Node 22 alors que le dev et les tests de l'API exigent Node ≥ 24.9 : envisager de
  passer l'image à Node 24.
- Couverture de tests à compléter : 17 specs e2e API et 5 Playwright, mais rien sur
  `NotificationsService`, le scheduler de saison, la détection de décès ni les jobs ; pas de tests
  unitaires côté web et seulement 4 tests de scoring.
- Scripts ponctuels de la migration Neon (`migrate-data.mjs`, `verify-parity.mjs`,
  `db-inventory.mjs`) et `NEON_DATABASE_URL` dans `.env.example` : à retirer.
- Sécurité de l'API, restes à traiter :
  - courses à faible risque, sans fuite de données (corriger demande des transactions
    interactives, évitées à cause de pgBouncer) :
    - deux admins qui se rétrogradent ou se retirent au même instant peuvent laisser un cercle
      sans admin ;
    - deux cercles créés au même instant peuvent tirer le même code (≈ 1 sur un milliard) : 500 sur
      l'un des deux ;
    - une célébrité rejetée pendant l'enregistrement d'un pari peut y rester ;
    - un échec juste après l'ajout d'un appareil push peut laisser 11 abonnements au lieu de 10 ;
  - `FRONTEND_ORIGIN` vide en prod désactive le contrôle `azp` : il doit rester renseigné sur Railway ;
  - le rate limiting est en mémoire, par instance : passer à Redis si l'API passe à plusieurs
    instances ;
  - le téléchargement Commons est mis en mémoire avant le contrôle de taille quand `Content-Length`
    manque, et une photo uploadée garde le mimetype déclaré par le client ;
  - `pnpm audit` : `effect` (haute, via la CLI Prisma qui lit notre `prisma.config.ts`, corrigé avec
    Prisma 8) et glob/minimatch (outillage de dev seulement : Jest, Nest CLI), hors de portée des joueurs ;
  - un non-membre qui ouvre un cercle public voit un classement vide et un bouton « Inviter » sans
    code.
