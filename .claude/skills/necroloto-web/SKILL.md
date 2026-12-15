---
name: necroloto-web
description: Front web of Necroloto (apps/web) — routes and screens, typed API client pattern (src/lib/api), design system and loaders, bet draft, celebrity fiche, circle tabs and URL state, admin screens, global search, PWA/Web Push, custom Clerk auth forms, Vite/shared CJS setup. Open it before touching apps/web.
---

# Necroloto — front web (`apps/web`)

Conventions summarized in `AGENTS.md` ("Front web"). This skill carries the mechanics.

## Stack and setup

- Vite + React 19 + TS, **TanStack Router** (file-based routes in `src/routes/`,
  `routeTree.gen.ts` generated — git-tracked but Biome-ignored), **TanStack Query**, Tailwind v4
  (`@tailwindcss/vite`), shadcn/ui (new-york), Clerk (`@clerk/react` 6, Core 3).
- ⚠️ **`@necroloto/shared` is CommonJS** (`"type": "commonjs"`): its barrel uses `__exportStar`,
  which bundlers can't analyze statically → import the subpath `@necroloto/shared/scoring`.
  `vite.config.ts` needs `optimizeDeps.include: ['@necroloto/shared/scoring']` (dev). Vite 8
  (Rolldown) bundles the linked CJS workspace dep natively, so no `build.commonjsOptions`.
- Env (`apps/web/.env.local`): `VITE_API_URL`, `VITE_CLERK_PUBLISHABLE_KEY`,
  `VITE_VAPID_PUBLIC_KEY`. Talking to a real backend also needs `http://localhost:5173` in the
  API's `FRONTEND_ORIGIN`.
- Biome 2.6 (Markdown formatting off on purpose, it would rewrite the docs and the AGENTS.md socle block): `css.parser.tailwindDirectives: true` parses Tailwind v4 at-rules; `routeTree.gen.ts` and
  `docs/mockups/**` are ignored; `src/components/ui/**` has a11y overrides for vendored shadcn.
- Checks: `pnpm --filter necroloto-web build` (`tsc -b`), the Vitest unit tests
  (`pnpm --filter necroloto-web test`; `vitest.config.ts` is standalone from `vite.config.ts`, env
  `node`, `TZ` forced to `Europe/Paris`, `src/**/*.test.ts`, `e2e/` excluded; today only the
  `Api*→UI` adapters are covered, in `src/lib/api/adapters.test.ts`, no component tests) and the
  Playwright e2e
  (`pnpm --filter necroloto-web test:e2e`, `playwright.config.ts`, specs in `e2e/`). Playwright
  loads `.env.local`, `.env.test.local` and `../api/.env` (for `CLERK_SECRET_KEY`, required by
  `@clerk/testing`'s `clerkSetup`). ⚠️ `signInAsTestUser` waits for `window.Clerk` before
  `clerk.signIn`: on a cold Vite start it appears after `@clerk/testing` starts polling it.
  Specs that need a given season state use the seed helpers of `apps/api/scripts/test-db.cjs`
  (`setWebSeasonPresent`, `setWebPastSeasonPresent`, `joinWebCircleAsE2eUser`, `addWebCircleMember` — call it after
  `makeE2eUserWebCircleAdmin`; `resetWebMemberships` deletes that member, since the other helpers
  assume the e2e account is the only non-owner user; e.g. `bet-lock.spec.ts`: the draft is locked
  when the year has no `Season` row; `circle-year-tabs.spec.ts` for the year tabs). The web e2e refuses to start while another Vite dev server of the project runs on 5173 (browser preview): stop it first. Other players come typed as `ApiPublicUser` (no email, no
  `clerkId`) in `types.ts`; the bet limit constants and helpers live in `src/lib/circles/betLimit.ts`.
  `e2e/api-errors.spec.ts` fakes API failures with `page.route`. ⚠️ The landing redirects a
  signed-in visitor to `/dashboard` in the same document: a `page.goto` right after sign-in reloads
  the app (and re-runs provisioning).
  The browser preview (`.claude/launch.json` → `web`, plus `api` = `start:dev` on port 3000) stays
  for a visual pass. ⚠️ Patching `window.fetch` right after a full `navigate` can leave the app on
  the loading gate for a few seconds: patch once the page is loaded. With the pane hidden, long
  awaits in `javascript_tool` time out (throttled timers): split into short calls.

## Design system

- Ported from `docs/mockups/` (`necroloto.css`, `landing.css`) into `src/styles/globals.css` as a
  Tailwind v4 `@theme` (neon/arcade tokens: `bg-neon`, `text-ink-2`, `border-line`…). Glow/grain
  effects live as `--shadow-*`, `text-glow-*` `@utility`, the `.neon-surface` wrapper and the
  `--glow` intensity var. Screen markup reference: `docs/mockups/screens/*.js`.
- Palette: neon green = alive / score, coral = death / points, magenta = "you".
- **Loading states**: the brand motif is the animated space invader (`components/feedback/
  LoaderInvader`, `nl-loader-glow` keyframe / `animate-loader-glow`, killed by the global
  `prefers-reduced-motion` reset). `PageLoader` (full-area, `role=status`, route-level early
  returns) and `SectionLoader` (compact, `inline` variant for "load more" sentinels). Big repeated
  lists use content-shaped skeletons on `ui/skeleton` (`CircleCardSkeleton`/`CircleCardGridSkeleton`,
  `LeaderboardSkeleton`, `CelebrityTableSkeleton`). Error/empty branches stay plain
  `text-coral`/`text-ink-3` texts. Button busy states inline a `Loader2 animate-spin`.
  `auth/AppLoadingGate` keeps its own Logo+skeleton layout.
- **Brand mark**: the neon 11×8 space invader in `Logo` (`components/layout/`). Favicon and PWA
  icons in `apps/web/public/` are regenerated by the dependency-free `scripts/generate-favicon.mjs`.
- Avatars render the neon-gradient initials fallback only (the Clerk photo is not used).
- Enabled buttons get `cursor: pointer` from a base rule in `globals.css`.

## API client (`src/lib/api/`)

- Clerk-authenticated fetch wrapper (`client.ts` — Bearer token, `ApiError`) provided via
  `ApiClientProvider`/`context.ts` (anonymous variant when Clerk is unconfigured, so the UI stays
  previewable). `client.ts` returns `null` (not `undefined`) on 204/empty.
- Hand-written DTOs (`types.ts` — the API has **no Swagger**; reuse `@necroloto/shared` enums),
  `queryKeys` (`keys.ts`), TanStack Query hooks (`queries.ts`), `Api*→UI` adapters (`adapters.ts`).
  Reuse this pattern for every new slice.
- The Clerk user is resolved to a DB `User` and **provisioned on first sign-in** by
  `CurrentUserProvider` (`useMe`: GET `/users/me`, key `queryKeys.users.me(clerkId)`, keyed by Clerk
  id so another account never reads the previous row; POST `/users` on an empty body); read it via
  `useCurrentUser()`. Writes (provisioning, bet, circle creation, join) never send the user's id or
  `clerkId`: the API takes them from the JWT.
- Joining a circle (`useJoinCircleByCode`) sends the circle `code` to `POST /membership` (the API refuses
  without it, role is always `MEMBER`); the API has no generic bet/membership/user list routes.
- Aggregates the raw CRUD doesn't expose have dedicated endpoints: `GET /circle/user/:id/summary`
  (`allowEdit`/`allowNewBet`, `bettingOpen`, `seasonPhase`, `revealed`), `GET /circle/:id/bets`,
  `GET /celebrities/deaths/feed`, `GET /celebrities/catalogue`, `GET /celebrities/facets`,
  `GET /celebrities/admin/list`, `DELETE /celebrities/bulk`, `POST /jobs/bulk-enrich`,
  `GET /seasons`, `GET /seasons/active`. Simpler ones (dashboard score band, profile stats) are
  composed client-side.
- Errors are never hidden. `errors.ts`: `describeApiError(error, fallback)` returns the API
  message for a 4xx, else the fallback; `toastApiError` toasts it. `lib/query.ts` has a global
  `QueryCache.onError` that toasts every failed query (toast id = query hash). Mutations get **no**
  global toast: each one handles its own error (sonner toasts, `Toaster` mounted in
  `routes/__root.tsx`); put `onError` on the `useMutation` hook, not on `mutate`, when it must fire
  after an unmount. `useRemoveMember` / `useUpdateMemberRole` toast the API reason (e.g. last admin).
- Screens loading one row (celebrity fiche, circle members/settings, admin celebrity/season): with
  no data, show the error text if `isError`, the loader if `isPending`, else "introuvable" (the API
  answers `null` for a missing row). Use `isPending`, not `isLoading`, so a paused offline query
  doesn't read as "introuvable". Cached data stays mounted when a refetch fails.
- `CurrentUserProvider` does not retry a failed provisioning `POST /users`: a persistent toast
  offers "Réessayer", which resets the mutation.

## Season year

`useSeasonYear()` (active season's `year`, falling back to `new Date().getFullYear()` while
loading) drives `/dashboard` and the draft. It follows the API active season, which is N+1 while
N+1's bets are open, so it is not the circle tabs' default. `useSeasonYearTabs(betYears)` (circle
`betYears`, optional for an older API) returns `{ years, defaultYear, disabledYears }` through the
pure `inProgressSeasonYear` (season with `openDate ≤ now ≤ closeDate`) and `pickCircleYearTabs` of
`adapters.ts`: default = season being played if the circle has bets for it, else the latest bet year
among the tabs, else the current year; years without bets are disabled (`YearTabs` `disabledYears`,
`aria-pressed` on the selected one, never disabled). `CelebrityForm`'s scoring preview and the potential points of a
living celebrity (`celebrityPoints` in `adapters.ts`) use the UTC year, like the scoring (the fiche uses the active season year, each bettor row its bet year via
`celebrityPoints(c, year)`); ages come from `ageInYears` of `@necroloto/shared/scoring`.
`CelebritySummary.tooYoung` (`toCelebritySummary(c, seasonYear)`, from `isTooYoungToBet`) greys out the
draft card with a "−18 ans" badge, unless already selected (so an existing bet can drop it).
`ProposeCelebrityDialog.onProposed(celebrity)` returns whether the draft added it: the draft refuses
(toast) to auto-add an under-18 proposal and the dialog then skips its success toast. The Wikidata
search results don't flag minors. Vite keeps the pre-bundled `@necroloto/shared/scoring`: after a shared
change, `pnpm --filter necroloto-web dev` needs `--force` (or delete `apps/web/node_modules/.vite`);
Playwright already starts Vite with `--force`.

## Screens

- **App chrome**: account avatar in the mobile top bar (`UserMenu`) and at the bottom of the
  desktop rail (`SideNav`, logout-only dropdown guarded by `isClerkConfigured`; profile via the
  rail's "Profil" icon).
- **Global search (⌘K)**: `GlobalSearchDialog` (`components/search/`, cmdk) mounted in `AppShell`,
  which owns the open state + the global `⌘K`/`Ctrl+K` listener. Opens from the desktop TopBar
  search button and a mobile search icon. Groups **Cercles** (`useCircleSearch` →
  `GET /circle/search?q=`) and **Célébrités** (`useCelebritySearch` → `POST /celebrities/search`),
  debounced ~250ms. Search is server-side, so `shouldFilter={false}`; `HighlightMatch` highlights
  the term.
- **Dashboard**: `CountdownCard` (right rail after `BetProgressCard`) counts down client-side from
  `useSeasons()` via `nextCountdownTarget` (`adapters.ts`): end of betting (`betEndDate`, coral)
  when a bet window is open, else opening of betting (`betStartDate`, neon) of the nearest upcoming
  season, else nothing; `useCountdown` refreshes every minute (no seconds). "Décès récents"
  (`DeathFeedItem`) rows link to `/celebrities/$id`.
- **Bet draft** (`/celebrities`, "Mon pari"): edits the bet of the **selected circle** (selector
  defaults to the bet's circle, or the user's first; bets of circles the player left are ignored), seeding the selection from it and saving via
  `POST /bets` or `PATCH /bets/:id/celebrities` (≥1 celebrity). The draft counts against the **selected circle's** `CircleSummary.maxBetCelebrities` (constants,
  `parseBetLimit`, `isBetLimitEditable` mirroring `getSeasonPhase` order in
  `src/lib/circles/betLimit.ts`); an over-limit bet shows "N en trop" + a coral message and blocks
  validation. Grid paginated with infinite scroll (`useCatalogueCelebrities` →
  `GET /celebrities/catalogue`, `CATALOGUE_PAGE = 24`, `IntersectionObserver` sentinel +
  `SectionLoader`). ⚠️ a selected pick on a not-yet-loaded page only shows as checked once scrolled
  to — the `DraftTray` count stays correct. **Read-only** (cards + validate disabled, phase banner)
  from `CircleSummary.seasonPhase` + `allowEdit`/`allowNewBet`; phase `none` (no season for the year)
  is locked with its own banner. The "Ajouter une célébrité" button
  (page header, hidden when locked) opens `ProposeCelebrityDialog`: Wikidata search first (reuses
  `useWikidataSearch`, **deceased results disabled** with a "Décédé(e)" badge), manual fallback,
  `useProposeCelebrity`; the returned id joins the selection, pending cards carry an "En attente"
  badge (`proposalStatus`, orthogonal to alive/deceased).
- **Filters bar** (`CelebrityFilters`, on `FilterSelect` + `lib/celebrities/facets.ts`): one
  `flex-wrap` row of dropdowns (Catégorie/Nationalité/Genre/Âge), an always-visible reset (disabled
  when idle) and an inline count. Shared by the draft and the admin (which passes a `leading` slot
  for its Statut/Wikidata selectors).
- **Celebrity fiche** (`/celebrities/$id`, `useCelebrity`): read-only public detail. Reached from
  `LeaderPicksCard` (Paris tab + leaderboard), the admin "Eye" action, the deaths feed and ⌘K.
  `CelebrityPortrait` takes a `photo` prop with an `onError` fallback to the monogram. `StatusBadge`
  agrees Vivant/Vivante · Décédé/Décédée from `gender` (inclusive `·e` fallback). `PointsHero` on
  the active season; its player count is `CelebrityDetail.impactedBettors` (distinct players, not
  bets, since one player in two circles has two bets: death-season players when deceased,
  active-season players when alive). "Qui a parié dessus" grouped by season, each
  row with an `outcome`: `scored`, `potential`, or `missed` (`points === 0 && (dead || year <
  activeYear)` — never show points a bet can no longer earn). "Voir sur Wikidata" when linked.
  Back button: `router.history.back()` when there is history (`useCanGoBack`), else the catalogue.
- **Circle screens**: the selected `year` is a search param validated on the circle **layout**
  route (`/_app/circles/$id.tsx`), shared by Classement/Paris/Membres/Réglages; `YearTabs` writes
  it, children read it via `getRouteApi('/_app/circles/$id')`, `CircleTabs` forwards it
  (`search={(prev) => prev}`). Absent → `defaultYear` of `useSeasonYearTabs`.
  - **Paris** tab (`/circles/$id/bets`, `useCircleBets`): before reveal (or `betsVisible` off) only
    the viewer's bet + a "secret" banner. CSS-columns masonry (`columns-1 md:columns-2 lg:columns-3`
    + `break-inside-avoid`). `LeaderPicksCard` shows portraits and sorts picks deceased-first then
    alphabetical; on the leaderboard it hides behind a "Paris secrets" card until
    `isSeasonRevealed(season) && betsVisible`.
  - **Members**: sorted alphabetically (`localeCompare`, fr).
  - **Creation** (`/circles/new`): the three toggles are sent (`allowNewBet`/`allowEdit`/
    `betsVisible`, defaults `betsVisible` on, `allowEdit` off) plus the limit through
    `components/circles/BetLimitField` (also in `/circles/$id/settings`, locked outside the bet-writable
    window; the PATCH sends the limit only when changed); read-only season info block
    (`useActiveSeason` + `seasonStatus`); "Liste modifiable" disabled while the active season is
    `bets-open` (`SettingToggleRow` `disabled`/`hint`).
- **Admin** — all `/admin/*` routes are gated by the `_app/admin.tsx` layout on the Clerk
  `public_metadata.roles` admin claim (non-admins get `AdminForbidden`; bypassed when Clerk is
  unconfigured). `AdminHeader` takes a `section` prop and an `actions` slot.
  - **Celebrities** (`/admin/celebrities/*`): `GET /celebrities/admin/list` with `useInfiniteQuery`.
    **Filters live in the URL** (`validateSearch`: `filter` (status) + `wikidata` + facets + `q`,
    all optional); the search input is a debounced local mirror. Statut dropdown (all/alive/
    deceased/pending) + independent Wikidata dropdown. Rows show a `WikidataIndicator` and a
    portrait; checkboxes feed a `BulkActionBar` (bulk delete, bulk Wikidata sync with live
    `processed/total` from `useSyncJob`). Pending rows swap edit for approve / reject /
    verify-on-Wikidata / merge (`MergeCelebrityDialog`). Desktop `CelebrityTable` (`hidden md:block`)
    vs mobile `CelebrityCard` list (`md:hidden`). The mobile card's "Recalculer" button is
    decorative (recalc is automatic server-side).
  - **Edit form** (`CelebrityForm`): ISO dates; `WikidataSearchDialog` → enrich; "Retirer la
    source" (`useUnlinkWikidata`); for a linked fiche, the Wikidata photo in the portrait,
    "Synchroniser la photo" (`photoOnly`) and "Tout synchroniser" (`forcePhoto`), read-only
    Catégorie/Nationalité (`IconField` `readOnly`). Edit/create routes use `max-w-6xl`.
  - **Seasons** (`/admin/seasons/*`): `SeasonForm` (`year`, optional `name`, four `datetime-local`
    dates, client-side ordering check; the server is the authority). Status badge via
    `seasonStatus` (`upcoming` / `open` / `bets-open` / `closed`).
  - **Automation** (`/admin/automation`): `useRecentJobs` (`GET /jobs`, refetch 5s), status badges
    (`SYNC_JOB_STATUS_*` in `types/job.ts`), "Lancer le scan" → `useDetectDeaths`. A `DEATH_SCAN` row appends "· N non vérifiée(s)" when its
    `failed` > 0.

## PWA + Web Push

- `vite-plugin-pwa`, strategy **`injectManifest`** (a custom SW is required for push). SW
  `src/sw.ts`: Workbox `precacheAndRoute(self.__WB_MANIFEST)` + `push` → `showNotification` +
  `notificationclick` → focus/open the payload `url`; registered manually in `main.tsx` via
  `virtual:pwa-register` (`injectRegister: null`). Needs `workbox-precaching` + `workbox-window`.
- `usePushSubscription` (`src/lib/push/`) detects support (needs `VITE_VAPID_PUBLIC_KEY`), asks
  permission **from a user gesture**, subscribes and syncs with `POST/DELETE /push/subscribe`. UI:
  « Notifications push » toggle in `/profile` (`PushNotificationsRow`) with an iOS install hint;
  admins also get « Tester une notification » (`TestNotificationRow` → `POST /push/test`).
- ⚠️ Secure context only (HTTPS or `localhost`; a LAN `http://<ip>` has no push API). ⚠️ iOS ≥ 16.4
  **only when installed to the home screen**. ⚠️ **Brave** blocks Google's FCM push service by
  default → `pushManager.subscribe` throws `AbortError: …push service error`; the toggle tells the
  user to enable Google push messaging or use another browser.

## Auth

- `ClerkProvider` is mounted **only if** `VITE_CLERK_PUBLISHABLE_KEY` is set
  (`src/lib/auth/clerk.ts`). The gate lives in `src/routes/_app.tsx` (`<Show when="signed-in">` /
  `<Show when="signed-out">` + `RedirectToSignIn`; `SignedIn`/`SignedOut` do not exist in Core 3). `main.tsx` sets `signInUrl`/`signUpUrl` + fallback redirects to `/dashboard`.
- Custom forms (no Clerk widget) in `src/components/auth/` (`SignInForm`/`SignUpForm`/
  `ForgotPasswordForm`), on the headless `useSignIn`/`useSignUp` hooks imported from `@clerk/react/legacy` (the main exports are
  the new signal-based API, without `isLoaded`/`signIn.create`/`setActive`), inside the marketing
  `AuthLayout`. Google SSO via `authenticateWithRedirect` (`auth/sso.ts`) → `/sso-callback`
  (`AuthenticateWithRedirectCallback`). Shared bits: `AuthField`, `GoogleButton`, `AuthFeedback`
  (`getClerkErrorMessage` + `AuthErrorBanner` + `AuthFormLoader`).
- Sign-up: email + password + confirm (checked client-side before `create`), then if status isn't
  `complete`, `prepareEmailAddressVerification({ strategy: 'email_code' })` and an OTP step
  (`attemptEmailAddressVerification`, "Renvoyer" resend). Forgot-password: `reset_password_email_code`
  (request code → OTP via `ui/input-otp` + new password).
- `getToken()` throws `ClerkOfflineError` offline instead of returning `null`. `e2e/auth.spec.ts`
  covers the anonymous redirect and the sign-in form (`setupClerkTestingToken`); sign-up, password
  reset and Google OAuth are manual checks.
- ⚠️ These routes **require Clerk keys**: without `ClerkProvider` the hooks throw.
