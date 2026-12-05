"""Réseau routier de Toamasina (OpenStreetMap) pour simuler des véhicules qui roulent sur les rues.

- `python -m app.seed.roads` télécharge une fois les rues (Overpass) dans data/roads_toamasina.json ;
- les véhicules simulés suivent ensuite un circuit tracé sur ce graphe : jamais sur l'eau ni dans le port.
Sans ce fichier, la simulation retombe sur un petit circuit libre (moins fidèle).
"""
from __future__ import annotations

import json
import logging
import math
import random
import threading
import time
from functools import lru_cache
from pathlib import Path

ROADS_FILE = Path(__file__).resolve().parents[2] / "data" / "roads_toamasina.json"
BBOX = (-18.22, 49.34, -18.08, 49.46)  # sud, ouest, nord, est (même emprise que la carte web)
HIGHWAYS = ("trunk|primary|secondary|tertiary|unclassified|residential|living_street|road|"
            "trunk_link|primary_link|secondary_link|tertiary_link")
# Port de Toamasina : interdit aux bajaja et cyclo-pousse (même zone que la carte web)
FORBIDDEN = [[(49.4185, -18.1525), (49.433, -18.146), (49.442, -18.162), (49.428, -18.174), (49.417, -18.166)]]
OVERPASS = (
    "https://overpass-api.de/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
    "https://z.overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
)
HEADERS = {"User-Agent": "SmartMobility501/1.0 (hackathon Commune de Toamasina)", "Accept": "application/json"}
CELL = 0.002  # ~220 m : grille de recherche du nœud le plus proche


def _inside(lon: float, lat: float, poly: list[tuple[float, float]]) -> bool:
    inside, j = False, len(poly) - 1
    for i in range(len(poly)):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def _meters(a: tuple[float, float], b: tuple[float, float]) -> float:
    return math.hypot((b[0] - a[0]) * 111_320 * math.cos(math.radians(a[1])), (b[1] - a[1]) * 110_540)


def query() -> str:
    s, w, n, e = BBOX
    return f'[out:json][timeout:90];way["highway"~"^({HIGHWAYS})$"]({s},{w},{n},{e});(._;>;);out skel qt;'


def download(raw_file: str | None = None) -> dict:
    """Télécharge les rues (ou lit un export Overpass déjà enregistré), construit le graphe, enregistre le fichier."""
    data, errors = None, []
    if raw_file:
        data = json.loads(Path(raw_file).read_text())
    else:
        import httpx

        for url in OVERPASS:
            try:
                r = httpx.post(url, data={"data": query()}, headers=HEADERS, timeout=120, follow_redirects=True)
                if r.status_code != 200 or not r.text.lstrip().startswith("{"):
                    errors.append(f"{url} -> {r.status_code} {r.text[:120].strip()!r}")
                    continue
                data = r.json()
                break
            except Exception as exc:  # noqa: BLE001 - on essaie le serveur suivant
                errors.append(f"{url} -> {type(exc).__name__}: {exc}")
    if data is None:
        raise RuntimeError("Téléchargement OpenStreetMap impossible :\n  " + "\n  ".join(errors))

    coords = {el["id"]: (el["lon"], el["lat"]) for el in data["elements"] if el["type"] == "node"}
    adj: dict[int, set[int]] = {}
    for el in data["elements"]:
        if el["type"] != "way":
            continue
        nodes = [nid for nid in el.get("nodes", []) if nid in coords]
        for a, b in zip(nodes, nodes[1:]):
            if any(_inside(*coords[x], p) for x in (a, b) for p in FORBIDDEN):
                continue
            adj.setdefault(a, set()).add(b)
            adj.setdefault(b, set()).add(a)

    # Plus grande composante connexe : pas de véhicule bloqué sur un bout de rue isolé
    seen: set[int] = set()
    best: list[int] = []
    for start in adj:
        if start in seen:
            continue
        comp, stack = [], [start]
        seen.add(start)
        while stack:
            x = stack.pop()
            comp.append(x)
            for y in adj[x]:
                if y not in seen:
                    seen.add(y)
                    stack.append(y)
        if len(comp) > len(best):
            best = comp
    index = {nid: i for i, nid in enumerate(best)}
    graph = {
        "nodes": [[round(coords[nid][0], 6), round(coords[nid][1], 6)] for nid in best],
        "adj": [sorted(index[y] for y in adj[nid] if y in index) for nid in best],
    }
    ROADS_FILE.parent.mkdir(parents=True, exist_ok=True)
    ROADS_FILE.write_text(json.dumps(graph, separators=(",", ":")))
    _load.cache_clear()
    return {"nodes": len(graph["nodes"]), "edges": sum(len(a) for a in graph["adj"]) // 2}


@lru_cache(maxsize=1)
def _load() -> tuple[list[tuple[float, float]], list[list[int]], dict[tuple[int, int], list[int]]] | None:
    if not ROADS_FILE.exists():
        return None
    g = json.loads(ROADS_FILE.read_text())
    nodes = [tuple(p) for p in g["nodes"]]
    grid: dict[tuple[int, int], list[int]] = {}
    for i, (lon, lat) in enumerate(nodes):
        grid.setdefault((int(lon // CELL), int(lat // CELL)), []).append(i)
    return nodes, g["adj"], grid


log = logging.getLogger("roads")
_dl_lock = threading.Lock()
_dl_last = 0.0


def available() -> bool:
    if _load() is None and ROADS_FILE.exists():
        _load.cache_clear()  # fichier arrivé depuis (téléchargé à part)
        route.cache_clear()
    return _load() is not None


def ensure_async() -> None:
    """Sans fichier des rues : téléchargement en arrière-plan (au plus une tentative toutes les 5 min)."""
    global _dl_last
    if available() or time.time() - _dl_last < 300 or not _dl_lock.acquire(blocking=False):
        return
    _dl_last = time.time()

    def run() -> None:
        try:
            info = download()
            route.cache_clear()
            log.warning("rues de Toamasina téléchargées : %s", info)
        except Exception as exc:  # noqa: BLE001
            log.warning("téléchargement des rues impossible : %s", exc)
        finally:
            _dl_lock.release()

    threading.Thread(target=run, daemon=True).start()


def _nearest(lon: float, lat: float) -> int | None:
    loaded = _load()
    if loaded is None:
        return None
    nodes, _, grid = loaded
    cx, cy = int(lon // CELL), int(lat // CELL)
    for ring in range(0, 25):  # jusqu'à ~5 km
        best, best_d = None, float("inf")
        for dx in range(-ring, ring + 1):
            for dy in range(-ring, ring + 1):
                if max(abs(dx), abs(dy)) != ring:
                    continue
                for i in grid.get((cx + dx, cy + dy), ()):
                    d = _meters((lon, lat), nodes[i])
                    if d < best_d:
                        best, best_d = i, d
        if best is not None:
            return best
    return None


@lru_cache(maxsize=4096)
def route(seed: int, lon: float, lat: float, length_m: float = 1500) -> tuple[tuple[float, float], ...] | None:
    """Circuit sur les rues (~1,5 km) près du point donné, toujours le même pour un véhicule. Points (lat, lon)."""
    loaded = _load()
    start = _nearest(lon, lat)
    if loaded is None or start is None:
        return None
    nodes, adj, _ = loaded
    rng = random.Random(seed)
    path, prev, cur, total = [start], None, start, 0.0
    while total < length_m and len(path) < 400:
        options = [x for x in adj[cur] if x != prev] or adj[cur]  # pas de demi-tour sauf impasse
        if not options:
            break
        nxt = rng.choice(options)
        total += _meters(nodes[cur], nodes[nxt])
        path.append(nxt)
        prev, cur = cur, nxt
    return tuple((nodes[i][1], nodes[i][0]) for i in path)
