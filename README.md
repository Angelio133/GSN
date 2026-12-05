# Smart Mobility 501

Recenser, réguler, anticiper : plateforme de gouvernance du transport urbain (bajaja et cyclo-pousse) de la Commune urbaine de Toamasina.

| Dossier | Contenu | État |
| --- | --- | --- |
| `backend/` | API FastAPI, PostgreSQL + PostGIS | Authentification, rôles, audit, registre, conformité, QR signés |
| `web/` | Web admin React (Commune) | Connexion, accueil, registre (véhicules, propriétaires, conducteurs, documents, QR) |
| `mobile/` | App Expo (agent, propriétaire) | À venir |
| `ml/` | Entraînement des modèles de prévision | À venir |
| `iot/` | Firmware ESP32 + simulateur GPS | À venir |
| `infra/` | Init de la base, clés QR, tuiles de carte | Socle |

## Prérequis

- Docker Desktop (Windows / macOS) ou Docker Engine + Compose (Linux)
- Python 3.12+ sur votre machine, uniquement pour générer les clés QR (`pip install cryptography`)

## Premier lancement

```bash
# 1. Configuration : copier puis changer TOUTES les valeurs "change-me"
cp .env.example .env
python -c "import secrets; print(secrets.token_urlsafe(48))"   # à coller dans JWT_SECRET

# 2. Clés de signature des QR (une seule fois, ne jamais les commiter)
pip install cryptography
python infra/scripts/gen_qr_keys.py infra/keys

# 3. Lancer la base et l'API
docker compose up -d --build

# 4. Créer la première migration à partir des modèles, puis l'appliquer
docker compose run --rm api alembic revision --autogenerate -m "initial"
docker compose run --rm api alembic upgrade head

# 5. Créer les rôles et le premier administrateur (ADMIN_EMAIL / ADMIN_PASSWORD du .env)
docker compose run --rm api python -m app.seed.bootstrap
```

Avec `make` : `make keys`, `make up`, `make migration m="initial"`, `make migrate`, `make bootstrap`.

## Données de démonstration (synthétiques)

En attendant le jeu officiel :

```bash
docker compose run --rm api python -m app.seed.demo            # 180 véhicules, propriétaires, conducteurs, documents
docker compose run --rm api python -m app.seed.demo --reset    # efface uniquement le synthétique et recrée
```

Toutes ces données portent `origin = synthetic` et s'affichent avec l'étiquette « démo ».

## Lancer le web admin

```bash
cd web
corepack enable
pnpm install
pnpm dev        # http://localhost:5173
```

Ou tout en Docker : `docker compose up -d --build` puis http://localhost:8080. Détails dans `web/README.md`.

## Vérifier que tout marche

- Santé : http://localhost:8000/health renvoie `{"status": "ok", "postgis": "..."}`
- Documentation interactive : http://localhost:8000/docs
- Tests : `docker compose run --rm api pytest -q`

Test de connexion :

```bash
curl -X POST http://localhost:8000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@toamasina.mg","password":"<ADMIN_PASSWORD>"}'
```

## Sécurité en place

- Mots de passe hachés en Argon2id ; politique minimale (10 caractères, lettres et chiffres)
- Jeton d'accès JWT de 15 minutes ; jeton de rafraîchissement à usage unique (rotation), stocké haché ; réutilisation détectée = toutes les sessions du compte coupées
- Verrouillage du compte 15 minutes après 5 échecs ; limite de tentatives par IP
- Rôles vérifiés côté serveur sur chaque route ; compte relu à chaque requête (désactivation immédiate)
- Comptes agent et admin inactifs tant que la Commune ne les a pas validés ; comptes propriétaires créés par la Commune et reliés à leur fiche
- Journal d'audit en base pour connexions, échecs, créations, validations, changements de rôle
- QR codes signés Ed25519 ; clé privée uniquement sur le serveur
- En-têtes de sécurité HTTP, CORS restreint, documentation API coupée en production

## Notes

- Sous Linux, si `alembic revision` ne peut pas écrire dans `backend/alembic/versions`, donner les droits : `sudo chown -R 1000:1000 backend` (l'API tourne avec l'utilisateur 1000).
- Les données affichées portent leur origine : `official`, `synthetic`, `manual`, `gps_real`, `gps_simulated`.
