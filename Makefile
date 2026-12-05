# Raccourcis. Sous Windows sans make : copier la commande de droite.
.PHONY: up down logs keys migration migrate bootstrap test psql

up:            ## Construire et lancer la base + l'API
	docker compose up -d --build

down:
	docker compose down

logs:
	docker compose logs -f api

keys:          ## Générer la paire de clés Ed25519 des QR (une seule fois)
	python infra/scripts/gen_qr_keys.py infra/keys

migration:     ## Créer une migration à partir des modèles : make migration m="message"
	docker compose run --rm api alembic revision --autogenerate -m "$(m)"

migrate:       ## Appliquer les migrations
	docker compose run --rm api alembic upgrade head

bootstrap:     ## Créer les rôles et le premier administrateur
	docker compose run --rm api python -m app.seed.bootstrap

test:
	docker compose run --rm api pytest -q

psql:
	docker compose exec db psql -U $${POSTGRES_USER:-sm501} -d $${POSTGRES_DB:-sm501}
