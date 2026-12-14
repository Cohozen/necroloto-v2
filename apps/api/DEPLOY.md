# Déploiement

Un push sur `main` déploie la prod : l'**API** sur Railway, le **web** sur Vercel.

## API (Railway)

L'API se déploie via le `Dockerfile` à la **racine du monorepo** (contexte racine
pour embarquer `@necroloto/shared`). Config dans `railway.json` :

- **pre-deploy** : `pnpm exec prisma migrate deploy` (applique les migrations en attente, idempotent)
- **start** : `node dist/src/main.js`

L'image part de `node:24-bookworm-slim` et tourne en utilisateur `node` (non root), avec `COREPACK_HOME=/corepack` pour que le `pnpm exec` du
pre-deploy retrouve pnpm. Le rate limiting (plafond global par compte et budgets par route) est en mémoire, par instance : il suppose une seule instance.

### Variables d'environnement

| Variable | Valeur | Notes |
|---|---|---|
| `DATABASE_URL` | transaction pooler Supabase (port **6543**, `?pgbouncer=true`) | runtime |
| `DIRECT_URL` | session pooler Supabase (port **5432**) | migrations |
| `CLERK_JWT_KEY` | clé publique JWT Clerk | vérif des tokens |
| `CLERK_SECRET_KEY` | secret Clerk | lecture des rôles admin ; vérifie les e-mails à la création de compte (`POST /users`) |
| `ADMIN_CLERK_IDS` | ids Clerk des admins globaux, séparés par virgule | destinataires des notifs admin ; vide = no-op |
| `SUPABASE_URL` / `SUPABASE_SECRET_KEY` | projet Supabase prod | Storage (photos) |
| `SUPABASE_BUCKET` | `images` par défaut | |
| `FRONTEND_ORIGIN` | origines autorisées (CORS) et `authorizedParties` du JWT, séparées par virgule | **à renseigner en prod** : vide = CORS ouvert et contrôle `azp` désactivé (dev seulement) |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | clés Web Push | absentes = push désactivé |

> Ne PAS définir `PORT` : Railway l'injecte automatiquement (l'app l'écoute, bind `0.0.0.0`).

### Vérifier

- Image en local : `docker build` depuis la racine, puis `docker run` en passant les variables avec
  `-e` (pas `--env-file` : il rejette `apps/api/.env` à cause de la clé PEM multi-ligne) et en
  remplaçant `127.0.0.1` par `host.docker.internal` dans les URL de base et de Supabase.
- Healthcheck : `GET /` doit répondre `Hello World!` (route non protégée).
- `GET /celebrities` sans token → `401` (garde Clerk active).
- Logs de pre-deploy : « All migrations have been successfully applied » (ou « No pending migrations »).

## Web (Vercel)

SPA Vite (`apps/web`, `vercel.json` réécrit tout vers `index.html`). Variables :
`VITE_API_URL`, `VITE_CLERK_PUBLISHABLE_KEY`, `VITE_VAPID_PUBLIC_KEY`.
