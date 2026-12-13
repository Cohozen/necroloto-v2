---
name: necroloto-fin-session
description: End-of-session closing pass for Necroloto — checks that the work is really finished (git state, agent chain followed, checks green, docs up to date) and that every server and service the project started is stopped (dev and e2e servers, browser previews, background tasks, local Supabase, Colima when no other project uses it). Use when Corentin says the session is over ("on termine", "fin de session", "clôture", "/necroloto-fin-session"). Reports in French; never pushes.
---

# Necroloto — closing a session

Goal: when the session ends, nothing is half done and nothing keeps running.
You fix what is yours to fix, you report the rest. **Never push** (a push to `main` deploys
prod) and never touch prod.

Work through the steps in order, then give the report of step 7.

## 1. Background work of this session

Before anything else, nothing of yours may still be running:

- sub-agents (`tests-lot`, `docs-lot`, …) and background commands (a `codex exec` review, a
  test run): wait for the ones that are about to finish, read their result, and act on it if it
  belongs to the lot; stop the others (TaskStop / `kill` on the PID you started).
- browser preview servers: `preview_list`, then `preview_stop` on each.
- a pipe cut short (`… | head`) can leave `jest` or `pnpm` orphaned (parent PID 1): step 5 finds
  them.

## 2. Git state

```bash
git status --short
git stash list
git log --oneline origin/main..HEAD
```

- Uncommitted changes that belong to a finished lot: commit them, one logical commit each (socle
  "Git" rules, scopes `api` / `web` / `shared`). Changes you did not make, or an unfinished lot:
  leave them and report them.
- Never commit `.env*`, a prod dump or anything under `test-results/` / `playwright-report/`.
- Commits ahead of `origin/main`: list them for the report, do not push.

## 3. The agent chain was followed

For every lot of the session (AGENTS.md, "Agent chain"):

- `tests-lot` ran on the code, or the lot added its tests itself;
- Codex reviewed the diff before its code commit (and `gpt-6.2-astra` for a migration, a new
  endpoint or a guard change); each remark was checked, then fixed or reported;
- `docs-lot` ran after it and its changes are committed (`docs:` commit).

A missing step: run it now (a missing `docs-lot` is the usual one), or say why it was skipped.

## 4. Checks are green

Only for what the session touched (`git diff --name-only origin/main...HEAD`):

- shared: `pnpm --filter @necroloto/shared test`
- api: `pnpm --filter necroloto-api test`, `pnpm --filter necroloto-api test:e2e`,
  `pnpm --filter necroloto-api build`
- web: `pnpm --filter necroloto-web build`, `pnpm --filter necroloto-web test:e2e`
- always: `pnpm exec biome check <touched files>` (`pnpm lint` is red on pre-existing errors)

Run the two e2e suites one after the other, never at the same time: both wipe `necroloto_test`.
A failure is reported with its output, never called done.

## 5. Stop the servers and services

Read the state first (read-only script):

```bash
bash .claude/skills/necroloto-fin-session/check-services.sh
```

It lists the project ports (3000 API dev, 5173 Vite, 3100/5174 e2e, 4173 preview, 9323
Playwright report) with their owner, the node / headless Chrome / Codex processes whose working
directory is this repo, the Docker containers and Colima.

Then stop, in this order:

1. **App servers and leftovers from this repo** (`nest start`, `vite`, `node dist*/src/main.js`,
   `jest`, `playwright`, headless Chrome): `kill <pid>`, then `kill -9` only if it is still
   there a few seconds later. Leave the editor's `biome lsp-proxy` alone. A port owned by
   `ssh … colima` is a Docker container's port forward, not a Necroloto process.
2. **Local Supabase**: `supabase stop --workdir apps/api`. The data stays in the Docker volumes
   (the local prod clone survives); never add `--no-backup`.
3. **Colima**: `colima stop`, **only if** the script shows no `OTHER PROJECT` container once
   Supabase is down. Otherwise leave it running and name those containers in the report: they
   belong to other projects.

Run the script again: no port, no process, no `necroloto:` container may remain.

## 6. Memory

If the session changed the state of the project (a lot delivered, a decision, a new gotcha that
is not in the repo docs), update the progress memory file (`necroloto-v2-progress.md`) with the
date. Nothing to note: leave it.

## 7. Report (in French)

Short, one block per topic, nothing left implicit:

- **Git**: commits made during this pass, commits not pushed (list), changes left uncommitted and
  why.
- **Chain and checks**: what ran, the results, what failed or could not be checked.
- **Services**: what was stopped (servers, Supabase, Colima), what still runs and why (another
  project's containers, the editor).
- **To do next**: open items of the session (remaining debt written in `docs/ROADMAP.md`, a
  push waiting for Corentin's go).
