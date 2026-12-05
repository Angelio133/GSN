"""Télécharge une fois les rues de Toamasina (OpenStreetMap) pour la simulation des véhicules du propriétaire.

    docker compose run --rm api python -m app.seed.roads
    docker compose run --rm api python -m app.seed.roads data/osm_toamasina.json   # export Overpass déjà téléchargé
"""
import sys

from app.services import roads


def main() -> None:
    raw = sys.argv[1] if len(sys.argv) > 1 else None
    print("Lecture de l'export" if raw else "Téléchargement des rues de Toamasina (OpenStreetMap)…")
    info = roads.download(raw)
    print(f"{info['nodes']} carrefours et {info['edges']} tronçons enregistrés dans {roads.ROADS_FILE}")


if __name__ == "__main__":
    main()
