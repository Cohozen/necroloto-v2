---
name: necroloto-api
description: Domain rules of the Necroloto NestJS API — celebrity proposals (PENDING/APPROVED/REJECTED, merge), Wikidata enrich and facets, seasons and the active year, phase-based bet locks, no already-deceased picks, server-side bet secrecy, async jobs (SyncJob, semaphore, Wikidata rate-limiting), notifications (event-emitter) and Web Push. Open it before touching apps/api/src/modules/{celebrities,bets,seasons,circle,jobs,automation,notifications,push,wikidata}, the Prisma schema or a migration.
---

# Necroloto — API domain rules

Invariants summarized in `AGENTS.md` ("Invariants"). This skill carries the mechanics.

## Celebrity proposals (user-submitted, admin-validated)

- `Celebrity.status` (`CelebrityStatus` PENDING/APPROVED/REJECTED, **default APPROVED** so
  legacy/admin-created rows are inert) + `proposedBy` (a soft `User.id`, **no FK**) + `proposedAt`.
- A player adds a missing celebrity from the bet draft via `CelebritiesService.propose`
  (`POST /celebrities/propose`): created PENDING, immediately usable in their bet. The DTO refuses `death` (400): a PENDING scores,
  so only Wikidata enrichment or an admin records a death. It has no `photo` field, `wikidataId`
  must match `WIKIDATA_ID_PATTERN` (`common/validation.constants.ts`, bounded length) and names
  carry `MaxLength`. The `propose` response strips `proposedBy`/`proposedAt` (a null return is an
  empty body).
- **Dedup**: a Wikidata pick reuses any existing row for that `wikidataId @unique` (refused if that
  entity is already REJECTED; a P2002 race re-fetches the existing row, like `UsersService.create`);
  a manual entry reuses an exact case-insensitive name match, but only an APPROVED row or the
  caller's own PENDING one. A Wikidata row that is a **foreign PENDING → 409** (without the proposer),
  REJECTED → 403; the same checks run after a P2002 race (`reusableWikidataRow`). With a `wikidataId` the row is
  **enriched inline** (`enrich` → dates/photo/role + facets + `recalculatePoints`).
- **Visibility, not scoring**: `recalculatePoints` ignores status, so a PENDING that dies still
  scores for its proposer. `findAll`/`search` filter `OR[{APPROVED},{PENDING, proposedBy: viewer}]`,
  `findOne` returns `null` for a foreign PENDING — an empty 200 body, not a 404, same as an unknown id (admins pass via `viewer.hasAdminClaim`), `deathFeed` is
  `APPROVED`-only.
- **A revealed bet shows every pick, PENDING ones included** (Corentin's decision, 2026-12-14): the
  admin rarely validates proposals, and hiding a pick would leave points without their celebrity.
  The PENDING privacy covers the catalogue, search and fiche, not other players' revealed bets.
- `proposedBy`/`proposedAt` ride **only** the admin payload (`findPage`: `pending` filter +
  `proposedAt desc` order, plus a `wikidata` axis `linked`/`unlinked` on `wikidataId` null) — never
  the public catalogue.
- Admins validate via `:id/approve` (optional Wikidata enrich) / `:id/reject` (kept REJECTED +
  pulled from every bet, so no bet keeps an unvalidated pick).
- **Merge** (`POST /:sourceId/merge/:targetId`, admin) folds a duplicate into a target: it drops
  source `CelebritiesOnBet` rows that would collide with the target on the `(betId, celebrityId)`
  PK **before** redirecting the rest, then `recalculatePoints(target)`.

## Wikidata enrich and facets

- `enrich` fills birth/death/photo/`role` and three **filter facets**: `nationality` (P27 → FR
  label), `gender` (P21 → `Homme`/`Femme`/`Autre`, via `deriveGender`) and `category` (coarse bucket
  mapped from the P106 occupation Q-id by the curated `modules/celebrities/occupation-categories.ts`;
  the free-text `role` keeps the exact first-occupation label). `WikidataService.resolveLabels` is
  batched (one call for role + nationality labels).
- Wikidata values win, missing values don't overwrite; `enrich` is idempotent and followed by
  `recalculatePoints`. Existing rows are backfilled by re-running the bulk-enrich job.
- `enrich(id, opts)`: `forcePhoto` (re-download even when a photo exists) and `photoOnly` (resync
  **only** the photo — skip dates/role/facets + rescore); both default off. By default the Commons
  photo is downloaded **only when the row has none**. The photo is re-hosted in Supabase Storage
  (falls back to the Commons URL if Storage is off or the download fails).
- `DELETE /celebrities/:id/wikidata` unlinks (`wikidataId` null, data kept). `wikidataId` is set
  only through `POST /celebrities/:id/enrich`, never by the create/update DTOs.
- Filtering is **server-side and orthogonal**: a shared `buildFacetWhere` (category/nationality/
  gender exact match + age range → `birth` date bounds) feeds both `findCataloguePage` (draft) and
  `findPage` (admin). `GET /celebrities/facets` returns the distinct categories (bucket order) +
  nationalities. Admin **status** and the **wikidata** axis are independent params.
- `GET /celebrities/catalogue` (bet draft): living only (`death: null`), alphabetical, name search,
  facets, `take`/`skip`; same visibility as `findAll`.
- **Player-facing celebrity lists** (`findAll`, `findCataloguePage`, `search`; `POST
  /celebrities/search` answers 201, it is a POST) include `bettorCountInclude` (`CelebritiesOnBet`
  `{ points }` only). The leaderboard returns each bet's id and owner, so a `betId` next to a
  celebrity would rebuild the secret picks. The admin list and `deathFeed` are separate payloads.

## Seasons and the active year

- `Season`: `year @unique` + `openDate`/`betStartDate`/`betEndDate`/`closeDate`, admin-only.
  **Betting precedes the season**: the betting window is normally the month *before* `openDate`
  (season 2027: bets Dec 2026, season Jan→Dec 2027).
- `SeasonsService.getActiveYear()`: (1) the season whose betting window is open now, else (2) the
  season whose `[openDate, closeDate]` contains now, else (3) most recent, else
  `new Date().getUTCFullYear()`. The whole app (ranking, deaths feed, circle summary, web
  `useSeasonYear`) switches to N+1 as soon as N+1's betting opens.
- `assertValid` checks the **two windows independently** (`betStart ≤ betEnd`, `open ≤ close`, no
  cross-window ordering) and forbids overlap of `[openDate, closeDate]` only; duplicate year → 409
  (P2002 mapping).
- DTO dates are coerced by `@Type(() => Date)`; the service still wraps them in `new Date()`, and
  `update` merges only the dates actually sent (the DTO carries untouched fields as `undefined`,
  which would otherwise blank the window).

## Bet locks and picks

- `BetsService.create` / `replaceCelebrities` gate on the **season phase**
  (`SeasonsService.getSeasonPhase`: `none` / `before` / `betting` / `season-open` / `closed`) via
  `assertCanBet(year, mode, flag)`: during `betting` create/edit are **always** allowed; during
  `season-open` they need the circle flag (`allowNewBet` to join late, `allowEdit` to finish an
  existing bet — the "rallonge"); `before`/`closed` → 403; `none` (no season row for the year) → 403 too
  (`isBettingOpen` is false as well; `CreateBetDto.year` is `@IsInt`). The front mirrors this from
  `CircleSummary.seasonPhase` (+ `allowEdit`/`allowNewBet`).
- `assertPickable(ids, year)` runs after `resolveCelebrityIds`, before any write (one query): a
  celebrity dead **before** the season can't be picked (trusts the stored `Celebrity.death`, no
  Wikidata call). A death in the **bet's own year is allowed** (the winning pick); only
  `deathYear(death) !== bet.year` → **400** naming the offending celebrities. From the 2027 season it
  also refuses (400, naming them) picks under 18 on January 1st of the bet year (`isTooYoungToBet`,
  `MIN_BETTING_AGE` of `@necroloto/shared/scoring`); a missing birth date passes.
- **Scoring scale** (`calculPointByCelebrity`): deaths up to 2026 keep the legacy scale (≥85→1 … else 5),
  deaths from `DECADE_SCALE_FROM_YEAR` (2027) use a decade scale (90+→1 … 18-29→8, under 18→0). A death
  only scores bets of its own year, so the death year picks the scale and past leaderboards never move.
- A duplicate bet (`@@unique([userId, circleId, year])` P2002) → **409**.
- **A bet always belongs to a circle**: `CreateBetDto.circleId` is required (400 without it) and
  `BetsService.create` always checks the membership (403 for a non-member or an empty string), then
  takes the circle from it for `assertCanBet` / `assertWithinCircleLimit`. A circle-less bet would skip
  membership, circle flags and limit, and escape the unique key (Postgres `NULLS DISTINCT`).
  `replaceCelebrities` refuses a circle-less bet (**403** `This bet has no circle`). The only
  circle-less rows are the 7 legacy V1 bets of 2024 in prod, read-only; `Bet.circleId` stays nullable
  in the schema on purpose (no NOT NULL migration). Tests: `bet-writes.e2e-spec.ts`,
  `bet-year-gate.e2e-spec.ts`.
- A bet is unique per `(userId, circleId, year)`. `bets.constants.ts` holds `MIN_BET_CELEBRITIES` (1) and
  `MAX_BET_CELEBRITIES` (100, the technical cap of the bet DTOs), `MIN_BET_YEAR`/`MAX_BET_YEAR` (2000–2100).
- **Per-circle pick limit**: `Circle.maxBetCelebrities` (1–100, default 50). `BetsService.create` /
  `replaceCelebrities` call `assertWithinCircleLimit` after `resolveCelebrityIds` → **400** above it. A
  bet saved before the limit was lowered is kept and must be trimmed at its next save. It is set at
  `POST /circle` (never gated) and in `PATCH /circle/:id`, where a change is accepted only while bets
  of the active year can be written (phase `betting`, or `season-open` with `allowEdit`, the value in
  the same PATCH winning), else **403**; resending the stored value is a 200. `null` is a 400: the DTO
  uses `@ValidateIf(v !== undefined)`, not `@IsOptional` (which lets null reach the non-null column →
  500). Limits: the check precedes the write (race window above), and a pick dead in the bet's year
  is not in the living-only catalogue, so a bet over a lowered limit made only of such picks cannot
  be trimmed from the web. Tests: `bet-limit.e2e-spec.ts`, `circle-bet-limit.e2e-spec.ts`.
- `resolveCelebrityIds` accepts **ids only**, and only those the caller may see (APPROVED or their
  own PENDING): no name matching, no celebrity creation from a bet.
- `replaceCelebrities` starts its batched `$transaction([...])` with a `SELECT … FOR UPDATE` on the
  bet row so concurrent replaces serialize (still no interactive transaction).

## Bet secrecy (server-side)

`isRevealed` stays true when no season row exists (old seasons such as 2024 stay public; no secret
bet can be written there anymore).

Other members' picks stay **secret** until the season is revealed (`SeasonsService.isRevealed` →
`now ≥ openDate`) **and** the circle has `betsVisible`; the viewer always sees their own. Enforced
in `celebrities.findOne` (fiche bettors), `bets.rankByYearAndCircle` (leader roster blanked, ranks/
points kept) and `GET /circle/:id/bets`. The viewer is the DB user id resolved once by
`ClerkAuthGuard` (see "Authorization and identity").

Circle ranking (`rankByYearAndCircle`): points desc, then `deathCount` desc; only bets equal on both
share the dense rank (sort `death`: deaths then points). `deathCount` counts only the picks whose
celebrity died in the bet's own UTC year, never later deaths. Podium, the summary's `myRank` and the
season-winner notification reuse this ranking.

## Authorization and identity

- **Layout** (`modules/auth/`): `auth.module.ts`, `auth.types.ts` (`ClerkClaims`, `Viewer`,
  `AuthenticatedRequest`), `clerk-claims.ts` (role helpers), `decorators/` (`public`,
  `current-viewer`, `current-user-id`, one per file), `guards/` (`clerk-auth`, `admin`,
  `circle-admin`, `membership-owner`).
- **Authenticated by default.** `ClerkAuthGuard` is global (`APP_GUARD` in `AuthModule`): a
  controller never carries `@UseGuards(ClerkAuthGuard)`, and `@Public()` opts a route out (only
  `GET /` health). A new `@Public()` must be justified. The guard verifies the JWT, sets
  `request.user` (claims, read by `AdminGuard`) and `request.viewer`
  `{ clerkId, userId | null, hasAdminClaim }` (`userId` is null until the account is provisioned);
  `CircleAdminGuard` and `MembershipOwnerGuard` read `request.viewer`.
- **Writing a route**: `@CurrentViewer() viewer: Viewer` when the route works for an unprovisioned
  account (`POST /users`, reads) or needs `hasAdminClaim`; `@CurrentUserId() viewerId: string`
  (403 `Unknown user` if not provisioned) for any route acting as a player. Services take the DB
  user id, never a `clerkId`. Record-level checks (owner, membership) stay in the service. A
  nullable `viewer.userId` is never compared to a nullable column (`proposedBy === viewerId`
  matches `null === null`): guard with `!!viewerId &&`.
- **Identity comes from the JWT only.** A user id, `clerkId` or `userId` in a body or path is never
  trusted: compare it to the viewer's user id. Four body fields are **deprecated**, optional and
  kept only for clients still open: `CreateUserDto.clerkId`, `CreateBetDto.userId`,
  `CreateMembershipDto.userId`, `CreateCircleDto.creatorUserId`. When present (`!== undefined`, so
  `""` and `null` too) they must equal the caller, else 403; otherwise they are ignored and the
  service writes the caller's id / `clerkId`. A new DTO never gets such a field. Writes act **as the caller**: `POST /bets` (own bet, caller still
  a member of the circle), `PATCH /bets/:id/celebrities` (bet owner, still a member), `POST /circle`
  (creator = caller, always `ADMIN`), `POST /membership` (self, the circle `code` is required, role
  always `MEMBER`; `DELETE /membership/:id` stays). There is no `POST /circle/:id/members`: nobody
  adds another user to a circle without their consent. Self-only reads/writes: `GET /bets/user/:userId`,
  `GET /circle/user/:userId/summary`, `GET /users/me` (the caller's row, empty body before provisioning), `GET /users/clerk/:clerkId` (deprecated), `PATCH /users/:id` (`email` is not
  writable: Clerk owns it).
- **Pending removal (phase 2)**: delete the four deprecated DTO fields and `GET /users/clerk/:clerkId`
  once phase 1 is deployed and open tabs / installed PWAs have updated: with
  `forbidNonWhitelisted`, an old client still sending a field would get 400s.
- **Other players are exposed through `publicUserSelect`** (`users/public-user.select.ts`: id,
  username, firstname, lastname, image): every payload shared with other players (leaderboard,
  circle members, bettors) selects it, never `user: true`, so email and `clerkId` stay private. The
  circle display name falls back to `'Joueur'`, never the email. The web type is `ApiPublicUser`.
- **Members-only reads**: `GET /bets/circle/:id/rank` answers `[]` to a non-member; on
  `GET /circle/:id` a non-member gets `code: null` and `memberships: []`. `GET /circle/code/:code`
  returns the bare circle (rate-limited). `GET /circle/:id` also returns `betYears` (distinct years with a bet in the circle, ascending) to members and `[]` to non-members. `Circle.code` is stripped from bet and fiche includes with Prisma `omit`:
  keep it out of any new include that reaches a non-admin.
- **Route surface is deliberately small.** No generic list/search/get-by-id/PATCH/DELETE on `bets`,
  `circle` (besides `/:id`, `/code/:code`, `/search`, `/:id/bets`, `/:id/members`, the summary) or `membership`, and no
  `GET /users`, `GET /users/:id`, `DELETE /users/:id`. A new route that returns bets, users or
  memberships must filter by the viewer from the start; `test/removed-routes.e2e-spec.ts` pins the
  removed ones, `authorization.e2e-spec.ts` and `account-and-circle-access.e2e-spec.ts` the refusals.
- A check precedes the write, it is not part of the same DB operation (race window, known debt).
- **Circle admins**: `removeMember`/`updateMemberRole` refuse (403) to leave a circle without an
  admin (check not race-proof). Invite codes are drawn with `crypto.randomInt` (6 chars from
  `CODE_CHARS`, the web join form accepts only 6), are not settable through the create/update DTOs,
  and `Circle.code` is `@unique`.
- **Rate limiting**: in-memory fixed windows per Clerk id, 429 beyond, single instance only. Two layers:
  a global budget `GLOBAL_RATE_LIMIT` (300 requests a minute across all routes) charged by
  `ClerkAuthGuard` through `consumeRateLimit` (`auth/guards/rate-limit.guard.ts`) right after the token
  check and before the user DB lookup, so an account over budget costs no DB read; anonymous calls to
  `@Public()` routes are not counted (a token there is not verified). Then per-route budgets:
  `@RateLimit(limit, windowMs)` only sets metadata, enforced by `RateLimitGuard`, a global `APP_GUARD`
  registered after `ClerkAuthGuard` in `AuthModule`. Applied to `GET /circle/code/:code`, `POST /membership`,
  `POST /celebrities/propose`, `GET /celebrities/wikidata/search`, `POST /push/subscribe`,
  `POST /users`. Use Redis if the API runs on several instances. The e2e fake guard overrides only
  `verifyClaims`, so the global budget applies in e2e: more than 300 requests with one Clerk id in a
  minute gets a 429.
- **Bounds**: list routes take their paging through `common/bounded-int.pipe.ts` (catalogue
  `take` ≤ 100, `skip` ≥ 0, admin list ≤ 100, deaths feed ≤ 50, jobs ≤ 100) and search strings
  through `common/search-query.pipe.ts` (≤ 150 chars, a repeated param is a 400); `POST
  /celebrities/search` returns ≤ 50 and bounds `birthYear`. A new list route needs a bound.
- **Hardening**: `app.useSecurityHeaders()` in `configure-app`; `verifyToken` gets
  `authorizedParties` from `FRONTEND_ORIGIN` (`common/frontend-origins.ts`; unset disables the `azp`
  check and warns, so it stays set on Railway); CORS without credentials; every Wikidata/Commons
  fetch times out after 15 s; a re-hosted Commons photo must be
  jpeg/png/webp/gif ≤ 5 MB (no SVG; the storage path id is a UUID); `AdminGuard` logs Clerk lookup
  failures. The user profile `image` must be an `https://img.clerk.com/` URL.
- Known gap: Commons download is buffered before the size check when `Content-Length` is missing.

## Users

`POST /users` (`UsersService.create`) is **idempotent** (rate-limited, stores the email only when Clerk reports it verified for that account) and only provisions the JWT's own Clerk id
(another `clerkId` → 403; the field is optional and deprecated, the JWT's id is used). It returns the existing row for a known `clerkId`; otherwise, if a row
already holds the email, it **relinks the `clerkId` onto it only when Clerk reports that address
verified for the account** (`CLERK_SECRET_KEY`, a Clerk lookup in `verifiedEmails`), else **409**
(clone/migration reconciliation). Emits `user.welcomed` on a genuine new row only.

## Async jobs (`modules/jobs`)

- Long/networked admin work runs **in-process** (no Redis), tracked in `SyncJob` (status +
  progress counters + JSON `payload`/`result`). `JobsService.enqueueBulkEnrich` creates the row and
  fire-and-forgets the worker (`void this.runBulkEnrich(...)`): `POST /jobs/bulk-enrich` returns
  `202`, the front polls `GET /jobs/:id`.
- A **single global `Semaphore(2)`** caps concurrent Wikidata `enrich` calls **across all jobs**.
  Per-item failures are isolated into `result.errors`.
- **Wikidata rate-limiting**: each `enrich` fans out into several calls; `WikidataService.fetchJson`
  retries 429/503 with backoff (honours `Retry-After`). The low semaphore + the photo skip keep bulk
  backfills under the limit — don't raise the semaphore or force photos in bulk.
- A job left `RUNNING`/`PENDING` at a restart (Railway redeploy) is **reconciled to `FAILED`** on
  boot (`onApplicationBootstrap`) — no resume.
- Death detection (`DeathDetectionService`, daily `@Cron` at 4h + `POST /automation/detect-deaths`)
  is wrapped in `JobsService.recordDeathScan` (`DEATH_SCAN` job). The tracked Q-ids are checked in
  batches of `WIKIDATA_IDS_PER_REQUEST` (50, `wikidata/wikidata.constants.ts`): a failed batch is
  logged and counted in `failed`, the deaths of the other batches are recorded right away. A
  successful scan stores `failed` and `processed = checked - failed`; when **every** batch failed,
  `run()` throws `DeathScanFailedError` (`jobs/death-scan-failed.error.ts`, carries the counts) and
  the `FAILED` row keeps `total`/`failed`. `WikidataService.fetchJson` throws
  `Wikidata API error: <code>` on an HTTP 200 body carrying a MediaWiki `error` (search, enrich,
  labels alike), so such a body is never read as an empty batch. Both job types surface on
  `GET /jobs` (`/admin/automation`). The bulk-enrich endpoint lives on `JobsController` to keep
  module deps one-directional (`JobsModule` → `CelebritiesModule`).

## Notifications (`modules/notifications`)

- Per-user `Notification` rows, populated **asynchronously** via `@nestjs/event-emitter`: domain
  modules **emit** after commit, `NotificationsService` consumes with `@OnEvent` (each handler
  wrapped in try/catch + `Logger`). Domain modules import only `notifications/events.ts`
  (event-name constants + payload types, no DI), so there is no cycle. `NotificationsModule` imports
  `BetsModule` (winner on season close).
- Events: `celebrity.died` (`DeathDetectionService` + admin manual death), `membership.created`,
  season milestones (`SeasonSchedulerService`, daily `@Cron` 5h, monotone `Season.notifiedMilestone`
  cursor — bets open / open / closed, fired once), `season.closed` also announces the winner
  (`SEASON_WINNER`), `bets.closingSoon` (~3 days before `betEndDate`, once via
  `Season.betsClosingNotifiedAt`, to members without a bet that year), proposal lifecycle
  (`proposal.pending` → admins, `proposal.approved`/`rejected` → proposer) and `user.welcomed`.
- **Recipients of season-wide events = circle members** (users with ≥1 `Membership`). Admin-targeted
  notifications resolve recipients from `ADMIN_CLERK_IDS` (CSV of Clerk ids; empty = no-op).
- API: `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/read` (mark
  all), `DELETE /notifications/:id`, `DELETE /notifications`.
- A ranking-change event was deliberately dropped (rank is computed on the fly; a snapshot was
  judged too costly for the value).

## Web Push (`modules/push`)

- `NotificationsService.create`/`createMany` (the single convergence point for every notification
  type) fire-and-forget `PushService.sendToUsers(userIds, payload)` after the DB write: a new
  notification type needs **no push wiring**.
- `PushService` (lib `web-push` 4, ESM-only: `import * as webpush`; covered by `push.service.spec.ts`; VAPID) is a **no-op without `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`**
  (boot warns). Subscriptions live in `PushSubscription` (`endpoint @unique`, `p256dh`/`auth`,
  owned by `userId`); endpoints answering **404/410 are pruned** on send.
- `endpoint` must match `PUSH_ENDPOINT_PATTERN` (`push/push.constants.ts`: https on the FCM,
  Mozilla, Apple and WNS hosts); keys are bounded base64url; 10 subscriptions per user (oldest
  pruned); sends time out after 10 s; logs carry the endpoint origin only. A stored endpoint outside
  the allowlist is dropped at send time. In unit specs mock `push.constants` so the real `web-push`
  send stays offline.
- Unit specs of `NotificationsService`: `ADMIN_CLERK_IDS` is read at module load, so the spec
  loads the service inside `jest.isolateModules` and builds it with `new`; errors are asserted by
  `{ status }`, not `instanceof` (the isolated module has its own exception classes).
- API (global `ClerkAuthGuard` + `@CurrentUserId()`): `POST /push/subscribe` (upsert by endpoint),
  `DELETE /push/subscribe` (body `{ endpoint }`), `GET /push/vapid-public-key`, `POST /push/test`
  (global admin) → `{ enabled, subscriptions }`.
- `toPushPayload` derives a deep-link `url` from the notification `data` (`celebrityId` → fiche,
  `circleId` → circle, else `/notifications`).

## Migrations

Additive by default (nullable columns, columns with a default, new tables) so a prod deploy is safe: Railway runs
`prisma migrate deploy` in pre-deploy, before the new code starts. A unique constraint on existing
data needs a dedupe run first (precedent: a one-off script, since removed, ran before
`add_user_clerkid_unique`); a migration can also dedupe in SQL itself (`add_circle_code_unique`
reassigns duplicate codes, oldest circle keeps it; a correlated subquery such as `WHERE c.id IS NOT
NULL` is needed for PostgreSQL to draw a new random value per row).
