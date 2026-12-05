/**
 * Simulation des déplacements de bajaja et cyclo-pousse sur les vraies rues de Toamasina.
 *
 * Les rues sont lues dans les tuiles vectorielles déjà chargées par la carte (couche "transportation"
 * d'OpenMapTiles) et assemblées en graphe. Chaque véhicule part de sa dernière position connue,
 * se cale sur la rue la plus proche, puis roule de carrefour en carrefour en choisissant une direction au hasard.
 *
 * Seuls les véhicules dont la position est "gps_simulated" sont animés.
 * Les positions réelles (ESP32, "gps_real") ne sont jamais modifiées.
 */
import type { Map as MLMap } from "maplibre-gl";

export type Coord = [number, number];

// Rues praticables par un bajaja ou un cyclo-pousse (les sentiers et pistes sont exclus)
const ROAD_CLASSES = new Set(["trunk", "primary", "secondary", "tertiary", "minor", "service"]);

const keyOf = (c: Coord) => `${c[0].toFixed(5)},${c[1].toFixed(5)}`;
// Grille d'index (~220 m) : retrouver la rue la plus proche sans parcourir toute la ville
const CELL = 0.002;
const cellOf = (lon: number, lat: number) => `${Math.floor(lon / CELL)}:${Math.floor(lat / CELL)}`;
// Zones interdites aux bajaja et cyclo-pousse (contour approximatif, lon/lat) : leurs rues sont exclues de la simulation
const FORBIDDEN_AREAS: Coord[][] = [
  // Port de Toamasina (Pointe Hastie, quais et zone sous douane)
  [[49.4185, -18.1525], [49.433, -18.146], [49.442, -18.162], [49.428, -18.174], [49.417, -18.166]],
];

function inPolygon(p: Coord, poly: Coord[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const forbidden = (c: Coord) => FORBIDDEN_AREAS.some((poly) => inPolygon(c, poly));

const MAX_RING = 10; // ~2,2 km : au-delà (position aberrante), le véhicule n'est pas placé sur la carte
const rand = (a: number, b: number) => a + Math.random() * (b - a);

function meters(a: Coord, b: Coord): number {
  const dx = (b[0] - a[0]) * 111_320 * Math.cos((a[1] * Math.PI) / 180);
  const dy = (b[1] - a[1]) * 110_540;
  return Math.hypot(dx, dy);
}

interface Agent {
  fromKey: string;
  toKey: string;
  from: Coord;
  to: Coord;
  t: number; // avancement sur le tronçon, de 0 à 1
  segLen: number; // longueur du tronçon en mètres
  speed: number; // m/s
  pause: number; // secondes d'arrêt restantes (client qui monte ou descend)
  pos: Coord;
}

export class RoadSimulator {
  private nodes = new Map<string, Coord>();
  private adj = new Map<string, Set<string>>();
  private agents = new Map<string, Agent>();
  private grid = new Map<string, string[]>();
  // Véhicules pas encore calés faute de rue chargée à proximité : on réessaie quand le graphe grandit
  private tried = new Map<string, number>();

  /** Le graphe contient assez de rues pour commencer à faire rouler les véhicules. */
  get ready(): boolean {
    return this.nodes.size > 200;
  }

  get roadNodes(): number {
    return this.nodes.size;
  }

  /** Ajoute au graphe les rues des tuiles actuellement chargées. Sans effet sur ce qui existe déjà. */
  ingestRoads(map: MLMap): void {
    if (!map.getSource("openmaptiles") || map.getZoom() < 13) return;
    const features = map.querySourceFeatures("openmaptiles", { sourceLayer: "transportation" });
    for (const f of features) {
      if (!ROAD_CLASSES.has(String(f.properties?.class))) continue;
      const g = f.geometry;
      const lines =
        g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
      for (const line of lines) {
        for (let i = 1; i < line.length; i++) this.addEdge(line[i - 1] as Coord, line[i] as Coord);
      }
    }
  }

  private addEdge(a: Coord, b: Coord): void {
    const ka = keyOf(a);
    const kb = keyOf(b);
    if (ka === kb || forbidden(a) || forbidden(b)) return;
    if (!this.nodes.has(ka)) this.addNode(ka, a);
    if (!this.nodes.has(kb)) this.addNode(kb, b);
    if (!this.adj.has(ka)) this.adj.set(ka, new Set());
    if (!this.adj.has(kb)) this.adj.set(kb, new Set());
    this.adj.get(ka)!.add(kb);
    this.adj.get(kb)!.add(ka);
  }

  private addNode(k: string, c: Coord): void {
    this.nodes.set(k, [c[0], c[1]]);
    const cell = cellOf(c[0], c[1]);
    const list = this.grid.get(cell);
    if (list) list.push(k);
    else this.grid.set(cell, [k]);
  }

  /** Nœud de rue le plus proche : on élargit le carré de recherche case par case (jusqu'à ~2 km). */
  private nearest(c: Coord): string | null {
    const cx = Math.floor(c[0] / CELL);
    const cy = Math.floor(c[1] / CELL);
    let best: string | null = null;
    let bestD = Infinity;
    for (let r = 0; r <= MAX_RING; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dy = -r; dy <= r; dy++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue; // seulement le pourtour du carré
          for (const k of this.grid.get(`${cx + dx}:${cy + dy}`) ?? []) {
            const n = this.nodes.get(k)!;
            const d = (n[0] - c[0]) ** 2 + (n[1] - c[1]) ** 2;
            if (d < bestD) {
              bestD = d;
              best = k;
            }
          }
        }
      }
      if (best && r >= 1) break; // trouvé (la couronne suivante a déjà été comparée)
    }
    return best;
  }

  /** Point de rue le plus proche (sur la terre ferme), ou null si aucune rue à moins de ~2 km. */
  snap(c: Coord): Coord | null {
    if (!this.ready) return null;
    const k = this.nearest(c);
    return k ? this.nodes.get(k)! : null;
  }

  /** Crée le véhicule dans la simulation s'il n'y est pas encore. */
  ensure(id: string, start: Coord, kind: "bajaja" | "cyclo_pousse"): void {
    if (this.agents.has(id) || !this.ready || this.tried.get(id) === this.nodes.size) return;
    this.tried.set(id, this.nodes.size);
    const k = this.nearest(start);
    if (!k) return;
    const c = this.nodes.get(k)!;
    this.tried.delete(id);
    const parked = Math.random() < 0.15; // une partie du parc est à l'arrêt
    this.agents.set(id, {
      fromKey: k,
      toKey: k,
      from: c,
      to: c,
      t: 1,
      segLen: 0,
      // Vitesses normales en ville (mètres par seconde) : bajaja 20 à 35 km/h, cyclo-pousse 8 à 14 km/h
      speed: parked ? 0 : kind === "bajaja" ? rand(5.6, 9.7) : rand(2.2, 3.9),
      pause: 0,
      pos: c,
    });
  }

  /** Avance tous les véhicules de dt secondes (multiplié par le facteur d'accélération). */
  step(dt: number, factor: number): void {
    const elapsed = dt * factor;
    for (const a of this.agents.values()) {
      if (a.speed === 0) continue;
      if (a.pause > 0) {
        a.pause -= elapsed;
        continue;
      }
      let dist = a.speed * elapsed;
      for (let guard = 0; dist > 0 && guard < 50; guard++) {
        const remaining = a.segLen * (1 - a.t);
        if (dist < remaining) {
          a.t += dist / a.segLen;
          dist = 0;
        } else {
          dist -= remaining;
          if (!this.nextSegment(a)) break;
        }
      }
      a.pos = [a.from[0] + (a.to[0] - a.from[0]) * a.t, a.from[1] + (a.to[1] - a.from[1]) * a.t];
    }
  }

  private nextSegment(a: Agent): boolean {
    const here = a.toKey;
    const neighbours = [...(this.adj.get(here) ?? [])];
    // Éviter le demi-tour, sauf en cul-de-sac
    let options = neighbours.filter((n) => n !== a.fromKey);
    if (options.length === 0) options = neighbours;
    if (options.length === 0) return false;
    const next = options[Math.floor(Math.random() * options.length)];
    a.fromKey = here;
    a.from = this.nodes.get(here)!;
    a.toKey = next;
    a.to = this.nodes.get(next)!;
    a.t = 0;
    a.segLen = Math.max(0.5, meters(a.from, a.to));
    if (neighbours.length > 2 && Math.random() < 0.03) a.pause = rand(8, 45); // arrêt à un carrefour
    return true;
  }

  /** Tronçon en cours (départ, arrivée) : sert à tourner l'icône dans le sens de la marche. */
  segment(id: string): [Coord, Coord] | null {
    const a = this.agents.get(id);
    return a && a.speed > 0 ? [a.from, a.to] : null;
  }

  position(id: string): Coord | null {
    return this.agents.get(id)?.pos ?? null;
  }

  speedKmh(id: string): number | null {
    const a = this.agents.get(id);
    if (!a) return null;
    return a.pause > 0 ? 0 : Math.round(a.speed * 3.6);
  }
}
