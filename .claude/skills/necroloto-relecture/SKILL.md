---
name: necroloto-relecture
description: Review checklist of a Necroloto code diff before commit — AGENTS.md conventions and invariants (scoring, authorization, PENDING visibility, bet locks, bet secrecy, notifications, DTO validation, Biome/NestJS imports, front conventions), correctness bugs, migration safety, tests, then an over-engineering pass. Applied by Codex (`codex exec`, command in AGENTS.md, "Agent chain"); any agent reviewing a Necroloto diff applies it too, including as a fallback when Codex stalls. Fixed output format.
---

# Necroloto — diff review

You review a Necroloto diff. You change nothing, you commit nothing.

## 1. Target

The one given by the prompt; otherwise the uncommitted diff (`git status`, `git diff HEAD`,
untracked files included). Start with `git diff --stat`, then read the diff and, when needed, the
surrounding files. If the prompt gives the **lot's intent**, also check the diff fulfils it, no more.

## 2. Conventions and invariants

Check **only what the diff introduces**, against `AGENTS.md`. Open `necroloto-api` when the diff
touches `apps/api`, `necroloto-web` when it touches `apps/web`, and apply their rules.

API:
- points computed or written anywhere else than `CelebritiesService.recalculatePoints`, or a
  celebrity/bet write path that forgets to call it
- `Celebrity.status` used in scoring; a read path that leaks a foreign PENDING (missing the
  `OR[{APPROVED},{PENDING, proposedBy: viewer}]` filter or the `findOne` 404); `proposedBy`/
  `proposedAt` exposed outside the admin payload
- a bet write that skips `assertCanBet` or `assertNoDeceased`; a `seasonId` on `Bet`; a hardcoded
  current year instead of `SeasonsService.getActiveYear()`
- a player route returning a `betId` (or the full `CelebritiesOnBet`) next to a celebrity; a
  proposal DTO accepting `death`
- another member's picks returned before `isRevealed && betsVisible` (any endpoint returning bets
  or bettors)
- a mutation without the right guard (`AdminGuard` for catalogue/seasons, `CircleAdminGuard` for
  circle settings/members); a viewer taken from the body or params instead of `@CurrentViewer()`/`@CurrentUserId()`; a
  service or route re-resolving a `clerkId` to a `User`; a new `@Public()` without a reason; a
  `@UseGuards(ClerkAuthGuard)` re-added (it is global); a nullable `viewer.userId` compared to a
  nullable column without `!!viewerId &&`;
  a user id/`clerkId` from the body or path used without comparing it to the JWT's user; a new
  route returning bets, users or memberships unfiltered; `Circle.code` in an include
- a payload shared with other players that selects `user: true` instead of `publicUserSelect`
  (email, `clerkId`); a bet pick resolved by name or accepted for an id the caller can't see
- a new list route without a bound (`BoundedIntPipe`, `SearchQueryPipe`); a new outgoing `fetch`
  without a timeout; a new costly or enumeration-prone route without `@RateLimit`
- a free-form URL, id or string stored without a pattern or `MaxLength` (`wikidataId`, push endpoint,
  image URL)
- a DTO field without a class-validator decorator (the global pipe rejects unknown fields), a date
  without `@Type(() => Date)`
- `import type` on an injected class or a DTO (breaks NestJS DI / class-validator at runtime)
- an interactive `prisma.$transaction(async (tx) => …)` instead of the batched array form
- a P2002 left as a 500 where a duplicate is a user error (409)
- a domain module importing `NotificationsService`/`NotificationsModule` instead of emitting an
  event from `notifications/events.ts`; an event emitted before the write commits; a handler
  without try/catch; a notification type wired to push by hand
- a Wikidata call outside the job semaphore in bulk, a bulk path that forces photos
- a Prisma migration that isn't additive (non-nullable column without default, unique constraint
  on data that may hold duplicates, dropped column still read by the deployed code)

Web:
- more than one component per file, file name ≠ component, types not in a `*.types.ts` /
  `src/types/` file
- raw Tailwind color or hex instead of the `@theme` tokens
- `fetch` outside `src/lib/api/`, a query key outside `keys.ts`, a DTO not in `types.ts`
- a bare "Chargement…" text instead of `PageLoader`/`SectionLoader`/a skeleton
- an import of the `@necroloto/shared` barrel instead of `@necroloto/shared/scoring`
- `routeTree.gen.ts` edited by hand
- a rule enforced on the front only (secrecy, lock, admin) with no server-side check

Socle (the block at the end of `AGENTS.md`):
- a nested ternary; an empty `catch` or a default (`return null`, `?? []`) that turns a failure
  into an empty result
- code, names, comments or log messages not in English; a comment that repeats the code
- a type, interface or enum declared in the file that uses it; more than one class per file
  (except the nested DTO classes of one payload, see AGENTS.md)
- a relative import where a project alias exists; a dependency added for a few lines of code

Deploy order (`apps/api/DEPLOY.md`, "Ordre API / web"):
- web code calling a route, or sending/reading a field, that the same diff adds to the API: the web
  goes live minutes before Railway, so the API part must be pushed first, in its own push
- an API route or DTO field removed while the web in prod may still use it: the web stops using it
  first, the API removal comes in a later push; a field made required that the web in prod does not
  send yet counts as a removal

Repo:
- a secret or a real key committed; `.env*` files other than `.env.example` added
- `useImportType` re-enabled in `biome.json`

Don't report style Biome handles, nor preferences: only a written rule.

## 3. Correctness bugs

Then look for bugs the diff introduces: edge cases (no season row, a celebrity without birth date,
a death on Dec 31 / Jan 1 in UTC, an empty bet), async state (fire-and-forget without catch, a
TanStack Query key that doesn't invalidate), off-by-one in pagination (`take`/`skip`), a query
that bypasses visibility filters.

## 4. Tests

A function written or modified in `apps/api` or `packages/shared` without a test that would fail
if it broke, a route behaviour (guard, visibility, status code) without an e2e spec in
`apps/api/test/`, or a screen or flow changed without a Playwright spec in `apps/web/e2e/`: report
it (socle rule; the `tests-lot` sub-agent should have written it). A test pointed at another
database than `necroloto_test` is a blocking issue.

## 5. Over-engineering

On the added code only: dead code or useless flexibility (`delete`), what the standard library or
the platform already does (`stdlib`, `native`), an abstraction with a single implementation or a
config nobody sets (`yagni`), the same logic in fewer lines (`shrink`), and above all a helper,
hook or component **already in the repo** rewritten next to it. Never report what AGENTS.md
imposes: one component per file, `*.types.ts`, the `src/lib/api/` layers, co-located specs.

## Output

Nothing but:

```
file:line - severity - rule broken or bug - proposed fix
```

one line per issue, most severe first, then a line « Migration : oui/non ». If nothing: `RAS`.

Then, if any, a « Simplifications » block (non-blocking):

```
file:line - delete|stdlib|native|yagni|shrink - what replaces it
```

ended by `net : -N lignes possibles`. Nothing to cut: no block.
