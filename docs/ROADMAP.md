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
- 🚫 Pari refusé sur une célébrité déjà décédée
- 🔒 Autorisations de l'API resserrées (identité tirée du JWT, routes inutilisées retirées, lectures réservées aux membres)

_Reste en suspens_ : relancer le bulk-enrich en prod pour peupler les facettes ; upload de photo
non câblé côté web.

## 🎯 Backlog priorisable

- 📧 **Notifications — canal e-mail** — sur le même store, diffusion par **e-mail** via **Resend**.
- 🔢 **Nombre de paris configurable par cercle** — aujourd'hui figé à
  `MAX_BET_CELEBRITIES = 50` (`apps/web/src/lib/api/queries.ts`, client seulement). Champ sur le
  modèle `Circle` (Prisma) + réglage dans `/circles/$id/settings`, appliqué à la validation du
  draft, au compteur et côté API (à côté de `BetsService.assertCanBet`).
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

- `pnpm lint` est rouge (4 erreurs Biome préexistantes, une sévérité de règle a changé avec Biome 2.6).
- `pnpm audit` : 7 avis restants, outillage de dev sous jest / `@nestjs/cli` et `effect` tiré par la
  CLI Prisma 7 ; corrigé seulement dans Prisma 8 (encore en RC), à migrer à sa sortie stable.
- TypeScript 7 bloqué tant que `ts-jest` exige `typescript <7`.
- Image de prod en Node 22 alors que le dev et les tests de l'API exigent Node ≥ 24.9 : envisager de
  passer l'image à Node 24.
- Couverture de tests encore mince : le harnais e2e (API + Playwright) existe, mais ne couvre que le
  secret des paris, les verrous, la visibilité PENDING et le draft.
- Scripts ponctuels de la migration Neon (`migrate-data.mjs`, `verify-parity.mjs`,
  `db-inventory.mjs`) et `NEON_DATABASE_URL` dans `.env.example` : à retirer.
- Autorisations, restes à traiter :
  - les membres voient les lignes `User` complètes (e-mail, `clerkId`) des autres dans le classement
    et les payloads de cercle ;
  - `POST /users` stocke l'e-mail fourni par le client, non vérifié, à la première création ;
  - un nom saisi librement dans un pari crée une célébrité APPROVED et contourne les propositions ;
  - une célébrité PENDING d'un autre joueur peut fuiter via le dédoublonnage des propositions, la
    résolution d'un pari par id/nom et les classements révélés ;
  - `Circle.code` n'a pas de contrainte unique (migration de dédoublonnage à prévoir) ;
  - les contrôles d'autorisation précèdent les écritures sans être dans la même opération BDD
    (fenêtre de course) ;
  - include `user: true` : e-mail et `clerkId` exposés (voir le premier point) ;
  - endpoint Web Push non validé (SSRF aveugle, abonnements illimités, l'upsert réattribue un
    endpoint existant) ; endpoints push journalisés ;
  - pagination sans plafond (`take` du catalogue, `limit` de deaths/feed) ;
  - aucun rate limiting : proxy `wikidata/search`, force brute des codes de cercle via
    `GET /circle/code/:code`, codes tirés avec `Math.random` ;
  - un admin de cercle peut retirer ou rétrograder le dernier admin via
    `/circle/:id/members/:userId` ;
  - URL libres pour la photo d'une proposition et l'image de profil ;
  - `year` non borné (un entier énorme donne un 500) ; `wikidataId` non validé (`^Q\d+$`) et non
    encodé dans `getEntities` ;
  - `authorizedParties` absent de `verifyToken`, CORS ouvert si `FRONTEND_ORIGIN` est vide,
    `app.useSecurityHeaders()` (Nest 12) non activé, fetch Wikidata/Commons sans timeout ;
  - conteneur Docker en root ; pnpm 11.6.0 visé par des avis de sécurité ;
  - un non-membre qui ouvre un cercle public voit un classement vide et un bouton « Inviter » sans
    code ;
