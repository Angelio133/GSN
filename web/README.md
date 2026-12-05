# Web admin — Commune de Toamasina

React 19 + Vite + TypeScript + Tailwind CSS 4. Réservé aux comptes **admin** (les agents et propriétaires utilisent l'app mobile).

## Développement (recommandé)

L'API doit tourner (`docker compose up -d` à la racine).

```bash
cd web
corepack enable          # active pnpm (fourni avec Node 18+)
pnpm install
pnpm dev
```

Ouvrir http://localhost:5173 et se connecter avec le compte admin du `.env`.
Vite relaie `/api` vers http://localhost:8000 : pas de configuration CORS à faire.

## Production locale (Docker)

```bash
docker compose up -d --build web
```

Ouvrir http://localhost:8080 (Nginx sert le front et relaie `/api` vers l'API).

## Vérifications

```bash
pnpm typecheck
pnpm build
```

Committer `pnpm-lock.yaml` après le premier `pnpm install`.

## Ce qui est en place

- Connexion (jeton d'accès en mémoire, jeton de rafraîchissement en sessionStorage, rafraîchissement unique et automatique)
- Demande d'accès agent / admin (validée ensuite par la Commune)
- Garde de route : web réservé au rôle admin
- Accueil d'après la maquette (scène 3D de Toamasina, bascule Maquette / Couleurs)
- Carte, Registre, Contrôles, Analyses, Simulation : écrans « module en cours de développement », sans données inventées
- Polices servies localement (fonctionne sans Internet), CSP stricte côté Nginx
