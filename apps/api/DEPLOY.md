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

## CI et déploiement bloqué par les tests

`.github/workflows/ci.yml` a deux jobs : `checks` (lint, build, tests unitaires, e2e API) et
`web-e2e` (Playwright contre l'instance Clerk **de dev**). Railway et Vercel déploient un push sur
`main` sans les attendre tant que les deux réglages ci-dessous ne sont pas activés.

### 1. Secrets du job `web-e2e`

Cinq secrets de dépôt (GitHub → Settings → Secrets and variables → Actions), tous de l'instance
Clerk de dev, jamais de prod : `E2E_CLERK_PUBLISHABLE_KEY` (`pk_test_…`), `E2E_CLERK_SECRET_KEY`
(`sk_test_…`), `E2E_CLERK_JWT_KEY` (la clé PEM, multi-ligne), `E2E_LOGIN_TEST`, `E2E_PASSWORD_TEST`
(le compte e2e). Sans eux, le job échoue en nommant le secret manquant.

Depuis la racine du dépôt, cette commande les copie depuis les fichiers locaux sans les afficher
(elle refuse une clé qui n'est pas de dev ou une valeur absente ; elle ne contient aucun `!`, que zsh
interpréterait comme une expansion d'historique) :

```bash
node -e "const d=require(require.resolve('dotenv',{paths:['apps/web']}));const fs=require('fs');const {spawnSync}=require('child_process');const v={...d.parse(fs.readFileSync('apps/web/.env.local')),...d.parse(fs.readFileSync('apps/web/.env.test.local')),...d.parse(fs.readFileSync('apps/api/.env'))};if(v.CLERK_SECRET_KEY.startsWith('sk_test_')===false||v.VITE_CLERK_PUBLISHABLE_KEY.startsWith('pk_test_')===false)throw new Error('not the Clerk dev keys');for(const [n,k] of [['E2E_CLERK_PUBLISHABLE_KEY','VITE_CLERK_PUBLISHABLE_KEY'],['E2E_CLERK_SECRET_KEY','CLERK_SECRET_KEY'],['E2E_CLERK_JWT_KEY','CLERK_JWT_KEY'],['E2E_LOGIN_TEST','LOGIN_TEST'],['E2E_PASSWORD_TEST','PASSWORD_TEST']]){if(v[k]===undefined||v[k]==='')throw new Error('missing '+k);const r=spawnSync('gh',['secret','set',n],{input:v[k],stdio:['pipe','inherit','inherit']});if(r.status)process.exit(r.status)}"
```

### 2. Attendre la CI avant de déployer

À activer **après** un run vert des deux jobs sur `main`, sinon le premier déploiement est sauté :

- **Railway** : service API → Settings → « Wait for CI ». Le déploiement reste en attente pendant
  les workflows du commit, puis est sauté (la prod garde la version précédente) si l'un échoue. Un
  déploiement manuel ou un Redeploy passe outre, et un Redeploy peut remettre le réglage à off.
- **Vercel** : projet → Settings → Deployment Checks → ajouter les checks `checks` et `web-e2e`.
  Le déploiement de prod est construit mais pas promu sur le domaine tant qu'ils ne sont pas verts ;
  « Force Promote » reste possible en urgence. La promotion automatique de la prod doit rester
  activée.

Un run annulé (un nouveau push sur `main` avant la fin du précédent) compte comme un échec : seul
le dernier commit est déployé.

### 3. Ordre API / web

Les deux réglages font attendre la CI aux deux plateformes, ils ne fixent pas d'ordre entre elles.
Vercel construit pendant la CI et met en ligne dès qu'elle est verte, Railway ne commence qu'après
(build de l'image puis migrations) : **le web arrive quelques minutes avant l'API**. La PWA et les
onglets ouverts gardent en plus l'ancien web pendant des heures, voire des jours.

L'API reste donc toujours compatible avec le web déjà en prod, et un changement de contrat se fait
en deux pushes :

- **Le web utilise une nouvelle route ou un nouveau champ** : pousser l'API d'abord, attendre que
  Railway l'ait mise en ligne, puis pousser le web qui l'appelle.
- **L'API retire une route ou un champ** : pousser d'abord le web qui ne s'en sert plus, puis
  retirer côté API dans un push ultérieur, une fois les anciens onglets et la PWA mis à jour
  (exemple : lot 8, `GET /users/me` puis le retrait des champs d'identité dépréciés).

Un déploiement piloté par GitHub Actions (Railway puis Vercel) ne couvrirait que le premier sens et
ne dispense pas de la compatibilité avec les anciens clients : écarté. Un job qui attendrait l'API
avant Vercel bloquerait Railway, qui attend tous les workflows du commit.
