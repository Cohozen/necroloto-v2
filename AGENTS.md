# AGENTS.md

Instructions for agents (Claude Code reads it through `CLAUDE.md`, Codex natively). Setup and
game rules for humans: [README.md](README.md); upcoming work: [docs/ROADMAP.md](docs/ROADMAP.md);
deployment: [apps/api/DEPLOY.md](apps/api/DEPLOY.md).

This file only keeps what an agent could break without opening a skill. Detail lives in the
`necroloto-*` skills (`.claude/skills/`): **open the named skill before touching its scope**.

- **`necroloto-api`** — domain rules of the API: proposals, facets, seasons, bet locks, bet
  secrecy, async jobs, notifications, Web Push.
- **`necroloto-web`** — front web: screens, API client pattern, design system, PWA, auth forms.
- **`necroloto-relecture`** — review checklist of a diff (applied by Codex, see "Agent chain").

**Priority**: this file and the `necroloto-*` skills win over the plugin modes installed on
Corentin's machine (Ponytail, Caveman). "Fewest files" does not undo "one component per file",
a throwaway `assert` does not replace a Jest/`node:test` test, and compressed style never applies
to a file of the repo.

## What this is

Necroloto V2 — a "celebrity death pool" game. Monorepo (pnpm + Turborepo):

- `apps/api` — **NestJS API, the single backend brain**. All business logic lives here.
- `apps/web` — front web (Vite + React 19 + TS, TanStack Router/Query, Tailwind v4 + shadcn,
  Clerk), every screen wired to the API through `src/lib/api/`.
- `packages/shared` — `@necroloto/shared`: scoring (`calculPointByCelebrity`, `deathYear`,
  UTC-based) and enums, consumed by the API **and** the web.
- Mobile (Expo) is planned, not built yet.

Stack: NestJS 11, Prisma 7 (pg adapter), Supabase Postgres + Storage, Clerk auth. Prod: API on
Railway, web on Vercel, **a push on `main` deploys both**.

## Commands

- `pnpm build` — Turbo build (shared → api → web). API build = `prisma generate && nest build`.
- `pnpm --filter necroloto-api start:dev` — run the API locally (port 3000).
- `pnpm --filter necroloto-web dev` — run the web app (Vite, port 5173).
- `pnpm --filter necroloto-web build` — web build (`tsc -b && vite build`), the web's only check.
- `pnpm --filter @necroloto/shared test` — scoring unit tests (`node:test`).
- `pnpm --filter necroloto-api test` — API unit tests (Jest, `src/**/*.spec.ts`).
- `pnpm lint` / `pnpm format` — Biome (read-only / write).
- Integration checks (need `apps/api/.env`, run against the **local** Supabase, mostly read-only):
  `node apps/api/scripts/verify-phase3.mjs`, `verify-auth.mjs`, `verify-storage.mjs`,
  `verify-jobs.mjs` (needs `dist/`, i.e. `pnpm --filter necroloto-api build` first).
  `verify-facets.mjs` enriches a sample from Wikidata and checks the facet filters; doubles as a
  local backfill helper (also needs `dist/`).

## Local dev environment

Develop against a **local Supabase stack**, never prod. Prod config stays as-is (Railway env
vars + prod Supabase project); only `apps/api/.env` differs locally.

- **Prereqs**: a Docker engine (**Colima** — `colima start` / `colima stop`, it does not
  auto-start at login) + the **Supabase CLI**.
- **Bring it up**: `cd apps/api && supabase start` (config in `supabase/config.toml`;
  analytics/vector is disabled there — its container can't mount the Docker socket under Colima).
  `supabase status` prints the local URLs/keys. `supabase stop` to tear down.
- **Env split**: prod values live in `apps/api/.env.production.local` (gitignored);
  `apps/api/.env` points at local — DB `postgresql://postgres:postgres@127.0.0.1:54322/postgres`
  (both `DATABASE_URL` and `DIRECT_URL`, no pooler), `SUPABASE_URL=http://127.0.0.1:54321`, local
  `SUPABASE_SECRET_KEY` from `supabase status`. The runtime loads `.env` via
  `import 'dotenv/config'` at the top of `main.ts` (no-op on Railway).
- **Schema**: `pnpm exec prisma migrate deploy` (from `apps/api`). Prisma migrations are the
  single source of truth for the schema (`supabase db reset` does not apply them).
- **Clone prod data**: `apps/api/scripts/clone-prod-to-local.sh` dumps prod *data only* and loads
  it locally. **Storage files (images) are NOT copied**. The dump contains real user data — keep
  it out of git.
- **Authenticated browser preview**: a dedicated e2e account (password login on the Clerk dev
  instance) lives in `apps/web/.env.test.local` (gitignored) as `LOGIN_TEST` / `PASSWORD_TEST`.

## Gotchas (learned the hard way)

- **Biome `useImportType` is OFF on purpose** (`biome.json`). It converts injected
  classes/DTOs to `import type`, which erases the runtime import NestJS DI and class-validator
  need (reflect-metadata) → broken at runtime. Do NOT re-enable it, and prefer `pnpm format` over
  `biome check --write` on NestJS files.
- **Supabase connection**: pooler host is `aws-1-eu-west-3` (not aws-0). `DATABASE_URL` =
  transaction pooler `:6543?pgbouncer=true` (runtime, via pg adapter in `PrismaService`).
  `DIRECT_URL` = session pooler `:5432` (migrations). The direct `db.<ref>.supabase.co` host is
  IPv6-only — unusable from many local machines.
- **Interactive Prisma transactions are avoided** for pgBouncer safety — use the batched
  `prisma.$transaction([...])` array form (see `BetsService.replaceCelebrities`,
  `CelebritiesService.recalculatePoints`).
- **Prisma 7 `prisma-client` generator** emits TypeScript into `apps/api/generated/`, compiled by
  `nest build` into `dist/generated`. Because `generated/` is a sibling of `src/`, the build
  output is `dist/src/main.js` (not `dist/main.js`). `start:prod` and the Dockerfile point there.
- **`prisma.config.ts`** datasource uses `DIRECT_URL ?? DATABASE_URL` (CLI/migrations need a
  session connection). The runtime client ignores this and uses `DATABASE_URL`.
- **pnpm 11** requires `allowBuilds` in `pnpm-workspace.yaml` to run Prisma's postinstall.
- **`@necroloto/shared` is CommonJS**: the web imports the subpath `@necroloto/shared/scoring`,
  never the barrel (skill `necroloto-web`).
- **Global `ValidationPipe`** runs `whitelist` + `forbidNonWhitelisted`: an unknown field is a
  400, so every DTO field needs a class-validator decorator (dates via `@Type(() => Date)`).
- Nest serializes a `null` handler return as an **empty body**: the web client returns `null` on
  204/empty, else TanStack Query throws.
- `p-limit` v6 is ESM-only and breaks the CJS build: the job semaphore is hand-rolled.

## Invariants (detail in `necroloto-api`)

- **Scoring is centralized**: `CelebritiesService.recalculatePoints(celebrityId)` is the single
  source of truth, called on celebrity create/update and after bet edits. A death scores only
  bets whose `year` matches the death year; idempotent.
- **Authorization**: `ClerkAuthGuard` (controller-level, JWT) + method-level `AdminGuard` (global
  admin via the Clerk `public_metadata.roles` claim) and `CircleAdminGuard` (`Membership.role`).
  Catalogue and season mutations = global admin only, circle settings/members = circle admin.
  Exceptions, on purpose: `POST /celebrities/propose` and `GET /celebrities/wikidata/search` are
  open to any authenticated user.
- **Celebrity status governs visibility, never points**: a PENDING row is visible only to its
  proposer (and admins) and still scores.
- **One season = one calendar year**: `Bet.year` stays the key, **no `seasonId` FK on `Bet`**;
  betting happens *before* the season opens. Season logic is a no-op until a `Season` row exists.
- **Bet writes** go through `assertCanBet` (season phase) and `assertNoDeceased` before any write.
- **Bet secrecy is server-side**: other members' picks stay hidden until the season is revealed
  **and** the circle has `betsVisible`; never rely on the front to hide them.
- **Facets are filter-only**, never scoring.
- **Long Wikidata work runs as in-process jobs** (`SyncJob`), capped by one global semaphore;
  no queue infra.
- **Notifications are one-directional**: domain modules import only `notifications/events.ts`
  and emit after commit; every notification (and its push) goes through
  `NotificationsService.create`/`createMany`. A handler failure never breaks the triggering action.
- Global admins live in Clerk (no DB role): admin-targeted notifications read `ADMIN_CLERK_IDS`.

## Front web (detail in `necroloto-web`)

- **One component per file / one file per component**; types in separate files (`*.types.ts`
  co-located, domain models in `src/types/`). shadcn primitives in `src/components/ui/`, re-themed
  in place.
- **Design tokens only** (`src/styles/globals.css`, Tailwind v4 `@theme`: `bg-neon`, `text-ink-2`,
  `border-line`…), no raw Tailwind colors or hex.
- **API access only through `src/lib/api/`**: hand-written DTOs in `types.ts` (no Swagger),
  `queryKeys` in `keys.ts`, hooks in `queries.ts`, `Api*→UI` adapters in `adapters.ts`.
- **Loading states** use the brand loaders (`PageLoader`, `SectionLoader`, content-shaped
  skeletons), never a bare "Chargement…" text.
- `routeTree.gen.ts` is generated (tracked, Biome-ignored): never edit it by hand.
- Auth routes (`/sign-in`, `/sign-up`, `/forgot-password`) **require Clerk keys**; the rest of the
  UI stays previewable without them.

## Agent chain

Claude launches these on its own, without waiting to be asked. A sub-agent created during a
session can only be launched from the next turn ("Agent type not found" until then).

Order for a lot of code: **implement → `tests-lot` → Codex review → fix → commit → `docs-lot` →
commit `docs:`**.

- **`tests-lot`** (`.claude/agents/`, Sonnet) — once the code is written, before the review:
  writes the missing unit tests for the logic the lot touches and runs the checks of the touched
  packages. Does not commit, does not touch prod.
- **Codex review** — before each code commit (never for a docs or config commit), Codex
  (Corentin's ChatGPT subscription) reviews the diff applying the skill `necroloto-relecture`.
  Launched in the background, from the repo root:

  ```bash
  codex exec -m gpt-6.2-sol -c model_reasoning_effort='"high"' --sandbox read-only --ephemeral -o <scratchpad>/codex-review.txt "Relecture du diff non commité (git status, git diff HEAD, fichiers non suivis compris). Tu ne modifies rien. Applique le skill necroloto-relecture. Intention du lot : <deux ou trois phrases>." < /dev/null
  ```

- **`docs-lot`** (`.claude/agents/`, Sonnet) — at the end of each lot, even a small one: updates
  `AGENTS.md`, the `necroloto-*` skills, `README.md` and checks `docs/ROADMAP.md`. Does not commit.

Codex rules:
- Always give the **lot's intent**: Codex doesn't see the conversation and can't tell whether the
  diff does what was meant without it.
- Always `--sandbox read-only`: Codex never edits, commits or pushes. It reviews, Claude decides.
- Always `< /dev/null`: in the background, `codex exec` otherwise waits for stdin and never reviews.
- Model and effort are pinned in the command, never left to `~/.codex/config.toml` (the Codex app
  may rewrite it). The output header (`model:`, `reasoning effort:`) confirms them.
- Its remarks are leads, not verdicts: each one is checked (code, doc, reasoning) before being
  reported to Corentin or fixed.
- `codex exec review --commit` refuses a custom prompt: go through `codex exec`.
- Codex stuck or unavailable: a `general-purpose` sub-agent applies the same skill as a fallback.
- Codex reads this file natively and the skills through the tracked link
  `.agents/skills → ../.claude/skills`. Skills are written in `.claude/skills/`, never in
  `.agents/`. Sub-agents in `.claude/agents/` stay Claude-only.

Two other moments where Codex reviews, same command with `-m gpt-6.2-astra` (its strongest model,
kept for rare cases where a miss costs a lot), prompt replaced and always ended with « Une ligne par
écart avec fichier:ligne et gravité, ou RAS. »:
- **Prisma migration, new endpoint or guard change, before the commit**: « Tu ne modifies rien. Tu
  es un joueur connecté malveillant : avec le diff non commité, essaie de lire les paris secrets
  d'un autre joueur, de voir une célébrité PENDING qui n'est pas la tienne, d'agir en admin de
  cercle ou en admin global sans l'être, de parier hors de la phase autorisée, ou de casser une
  migration en prod (colonne non nullable sans défaut, contrainte unique sur des doublons). Ouvre
  le skill necroloto-api. »
- **A bug that resists, after two wrong hypotheses in the session**: symptoms, reproduction
  steps and files involved, **without the session's lead** so as not to bias it: « Tu ne modifies
  rien. Propose ta propre hypothèse de cause, avec les lignes de code qui l'étayent et le moyen de
  la vérifier. »

## Commit hygiene

Commit **often and in small, coherent steps** — one logical change per commit — so the history
stays a readable thread and any step can be rolled back in isolation.

- Commit as soon as a unit of work builds and its checks pass; don't batch unrelated changes.
- Messages: `type(scope): summary` (e.g. `feat(api): …`, `chore: …`, `fix(shared): …`), with a
  short body explaining the *why* when it isn't obvious.
- Keep each commit green (build + relevant tests pass) so `git bisect` / rollback stays useful.
- Separate mechanical changes (formatting, renames) from behavioural ones.
- **Never `git push` without Corentin's explicit go**: it deploys prod.

## Known debt

- pg adapter logs a benign `client.query when already executing` deprecation warning.
- `pnpm lint` is red on 3 pre-existing Biome errors (see `docs/ROADMAP.md`).

<!-- socle:start modules=base,git,frontend -->
## Communication

- Réponds toujours en français.
- Ne réponds jamais seulement « c'est fait ». Termine toujours par un court récapitulatif des modifications : fichiers touchés, ce qui a changé, ce qui reste à faire ou n'a pas été vérifié.

## Code

- Écris le code en anglais : noms de variables, fonctions, classes, fichiers et messages de log.
- Écris les commentaires en anglais, et seulement quand ils apportent une information que le code ne donne pas. Une fonction bien nommée qui fait exactement ce que son nom décrit n'a pas besoin de commentaire.
- Déclare les types, interfaces, enums et classes dans des fichiers dédiés, jamais dans le fichier qui les utilise :
  - les types et interfaces d'un même module sont regroupés dans un fichier dédié (ex. `user.types.ts`) ;
  - une classe par fichier.
- Utilise les alias d'import du projet (ex. `@/components/…`) quand ils existent, plutôt que des chemins relatifs.
- N'imbrique jamais de ternaires. Préfère des variables bien nommées, des `if`/`else` plats et des retours anticipés. Un ternaire simple reste acceptable.
- Ne masque jamais une erreur : pas de `catch` vide, ni de valeur par défaut (`return null`, `?? []`) qui fait passer un échec pour un résultat vide. Propage l'erreur ou affiche-la.
- N'ajoute pas de dépendance pour ce que quelques lignes de code suffisent à faire.
- N'édite jamais à la main un fichier généré (types de base de données, clients d'API…). Modifie sa source et relance le générateur.

## Tests et vérification

- Si le projet a des tests unitaires, écris des tests pour chaque fonction écrite ou modifiée.
- Après une modification, lance les tests qui couvrent le code touché et indique le résultat.
- Ne conclus jamais au succès sur un signal indirect. Vérifie à la source qui fait foi : données en base, rendu à l'écran, réponse réelle de l'API.
- Ne présente jamais une estimation ou une supposition comme une vérification. Si quelque chose n'a pas pu être vérifié, dis-le.

## Production et secrets

- N'écris jamais sur un environnement de production : migrations et données en base, serveurs, déploiements. La lecture seule est permise. Pour toute écriture, donne la commande et laisse le développeur la lancer.
- Fais les essais et les vérifications sur une base locale ou une copie, jamais sur les données réelles.
- Ne commite jamais de secret, de fichier `.env` ni de donnée personnelle. Les notes privées vont dans un dossier ignoré par git.

## Git

### Commits

- Commite régulièrement, sans attendre qu'on te le demande : un commit par changement logique, dès qu'il est terminé.
- Chaque commit est atomique : un seul sujet et le moins de code possible, pour pouvoir le cherry-pick ou le revert seul.
- Ne mélange jamais une refacto, un correctif et une fonctionnalité dans le même commit.
- Écris les messages en anglais, au format Conventional Commits : `type(scope): résumé` (`feat`, `fix`, `refactor`, `docs`, `test`, `chore`…). Le résumé dit clairement ce que fait le commit, pour l'identifier sans lire le diff.

### Push

- Ne push jamais sans autorisation explicite. Le développeur s'en charge la plupart du temps.
- Après le rebase d'une branche déjà poussée, le push forcé suit la même règle, et utilise `--force-with-lease`, jamais `--force`.

### Branches et PR

- Travaille sur la branche courante. Ne crée une branche que si on te le demande.
- Pour mettre une branche à jour avec `main`, rebase-la sur `main`. Ne merge jamais `main` dans la branche.
- Fusionne les PR en « rebase and merge », pas en merge commit ni en squash.

## Frontend

- Un composant par fichier, et un fichier par composant. Ne déclare jamais un sous-composant dans le fichier d'un autre composant, même s'il est petit.
<!-- socle:end -->
