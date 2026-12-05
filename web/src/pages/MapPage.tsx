import "maplibre-gl/dist/maplibre-gl.css";

import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource } from "maplibre-gl";
import type { FeatureCollection, MultiPolygon, Point } from "geojson";
import { Compass, LogOut, Minus, Pause, Play, Plus, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, NavLink } from "react-router";

import { api } from "@/api/client";
import { DOC_LABEL, frDate, registry, TYPE_LABEL, type Overall, type VehicleDetail } from "@/api/registry";
import { useAuth } from "@/auth/AuthContext";
import { LogoMark } from "@/components/Logo";
import { ComplianceBadge, DocBadge } from "@/components/ui/Badge";
import { NAV } from "@/layouts/AppLayout";
import { RoadSimulator, type Coord } from "@/map/roadSimulator";
import { applyToamasinaTheme } from "@/map/theme";
import { buildIcons, OUTLINE } from "@/map/vehicleIcons";

/* Fond de carte OpenStreetMap (OpenFreeMap, sans clé). À remplacer par l'extrait PMTiles local pour la démo hors ligne. */
const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
const TOAMASINA: [number, number] = [49.402, -18.149];
// La carte reste dans l'agglomération de Toamasina : moins de tuiles à charger, carte plus fluide
const TOAMASINA_BOUNDS: [[number, number], [number, number]] = [[49.34, -18.22], [49.46, -18.08]];
const COLORS: Record<Overall, string> = { compliant: "#0E8C83", expiring: "#D9822B", non_compliant: "#C2413A" };
const REFRESH_MS = 30_000; // le parc compte ~14 000 véhicules : actualisation toutes les 30 s
const FRAME_MS = 33; // 30 images par seconde pour les véhicules
// Réglage global de la vitesse de la simulation : 1 = vitesse réelle, 0.5 = deux fois plus lent.
// Les vitesses de chaque véhicule sont dans src/map/roadSimulator.ts (fonction ensure).
const SIM_SPEED = 1;
const ICON_MIN_ZOOM = 14.5; // en dessous, de simples points (plus lisibles vu de loin)

interface Props {
  id: string;
  plate: string;
  vehicle_type: "bajaja" | "cyclo_pousse";
  compliance: Overall;
  zone: string | null;
  source: "gps_real" | "gps_simulated";
  recorded_at: string;
}
type FC = FeatureCollection<Point, Props>;

const LAYERS = [
  { id: "vehicles", label: "Véhicules" },
  { id: "heat", label: "Concentration" },
  { id: "zones", label: "Quartiers" },
  { id: "buildings", label: "Bâtiments 3D" },
] as const;
type LayerId = (typeof LAYERS)[number]["id"];

export function MapPage() {
  const { state, logout } = useAuth();
  const container = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  const [is3d, setIs3d] = useState(true);
  const [layers, setLayers] = useState<Record<LayerId, boolean>>({ vehicles: true, heat: false, zones: true, buildings: true });
  const [types, setTypes] = useState<Record<string, boolean>>({ bajaja: true, cyclo_pousse: true });
  const [statuses, setStatuses] = useState<Record<Overall, boolean>>({ compliant: true, expiring: true, non_compliant: true });
  const [zone, setZone] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [simOn, setSimOn] = useState(true);
  const [simReady, setSimReady] = useState(false);

  /* La simulation et le dessin des véhicules vivent hors de React : rien n'est re-rendu à chaque image */
  const simRef = useRef(new RoadSimulator());
  const filteredRef = useRef<FC>({ type: "FeatureCollection", features: [] });
  const selectedRef = useRef<string | null>(null);
  const showVehiclesRef = useRef(true);
  const simOnRef = useRef(true);
  const screenPts = useRef<{ id: string; x: number; y: number }[]>([]);
  simOnRef.current = simOn;
  selectedRef.current = selected;
  showVehiclesRef.current = layers.vehicles;

  const vehicles = useQuery({ queryKey: ["map", "vehicles"], queryFn: () => api<FC>("/map/vehicles"), refetchInterval: REFRESH_MS });
  const zones = useQuery({ queryKey: ["map", "zones"], queryFn: () => api<FeatureCollection>("/map/zones"), staleTime: 300_000 });
  const detail = useQuery({ queryKey: ["vehicle", selected], queryFn: () => registry.vehicle(selected!), enabled: !!selected });

  const filtered = useMemo<FC>(() => {
    const all = vehicles.data?.features ?? [];
    return {
      type: "FeatureCollection",
      features: all.filter((f) => types[f.properties.vehicle_type] && statuses[f.properties.compliance] && (!zone || f.properties.zone === zone)),
    };
  }, [vehicles.data, types, statuses, zone]);
  filteredRef.current = filtered;

  const counts = useMemo(() => {
    const f = vehicles.data?.features ?? [];
    return {
      compliant: f.filter((x) => x.properties.compliance === "compliant").length,
      expiring: f.filter((x) => x.properties.compliance === "expiring").length,
      non_compliant: f.filter((x) => x.properties.compliance === "non_compliant").length,
    };
  }, [vehicles.data]);

  // Création de la carte (une seule fois)
  useEffect(() => {
    if (!container.current || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d")!;
    const sim = simRef.current;

    const map = new maplibregl.Map({
      container: container.current,
      style: STYLE_URL,
      center: TOAMASINA,
      zoom: 14, // vue d'ensemble au départ : toutes les rues de la ville se chargent d'un coup
      minZoom: 12.5,
      maxZoom: 18,
      maxBounds: TOAMASINA_BOUNDS,
      renderWorldCopies: false,
      pitch: 55,
      maxPitch: 60,
      bearing: -18,
      pixelRatio: Math.min(window.devicePixelRatio, 2),
      attributionControl: { compact: true },
    });
    mapRef.current = map;

    /* --- Calque des véhicules : un canvas 2D par-dessus la carte, redessiné juste après chaque rendu de la carte.
           Pas de GeoJSON mis à jour à chaque image : la carte reste fluide et les points suivent la caméra sans décalage. --- */
    const dpr = Math.min(window.devicePixelRatio, 2);
    const icons = buildIcons(COLORS, dpr);
    const facingLeft = new Map<string, boolean>(); // dernier sens connu, pour éviter que l'icône clignote à l'arrêt
    const resize = () => {
      const { clientWidth: w, clientHeight: h } = container.current!;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    };
    resize();
    map.on("resize", resize);

    let last = performance.now();
    const draw = () => {
      const t = performance.now();
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;
      if (simOnRef.current) sim.step(dt, SIM_SPEED);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const pts: { id: string; x: number; y: number }[] = [];
      if (!showVehiclesRef.current) {
        screenPts.current = pts;
        return;
      }
      const w = canvas.width / dpr;
      const h = canvas.height / dpr;
      const zoom = map.getZoom();
      const useIcons = zoom >= ICON_MIN_ZOOM;
      const size = Math.max(22, Math.min(34, 22 + (zoom - ICON_MIN_ZOOM) * 5)); // taille de l'icône en px
      const r = useIcons ? size / 2 : Math.max(4, Math.min(7, 4 + (zoom - 13) * 1.5));
      const sel = selectedRef.current;
      let selPt: { x: number; y: number } | null = null;
      // Ne projeter que les véhicules proches de la zone visible (~14 000 au total)
      const vb = map.getBounds();
      const padLon = (vb.getEast() - vb.getWest()) * 0.1;
      const padLat = (vb.getNorth() - vb.getSouth()) * 0.1;
      const west = vb.getWest() - padLon, east = vb.getEast() + padLon;
      const south = vb.getSouth() - padLat, north = vb.getNorth() + padLat;

      for (const f of filteredRef.current.features) {
        const p = f.properties;
        let pos = f.geometry.coordinates as Coord;
        if (p.source === "gps_simulated") {
          // Position simulée : affichée seulement une fois placée sur une rue (jamais sur la mer)
          sim.ensure(p.id, pos, p.vehicle_type);
          const onRoad = sim.position(p.id);
          if (!onRoad) continue;
          pos = onRoad;
        }
        if (pos[0] < west || pos[0] > east || pos[1] < south || pos[1] > north) continue;
        const s = map.project(pos);
        if (s.x < -20 || s.y < -20 || s.x > w + 20 || s.y > h + 20) continue;
        pts.push({ id: p.id, x: s.x, y: s.y });
        if (p.id === sel) selPt = s;

        if (useIcons) {
          // Icône de bajaja ou de cyclo-pousse, tournée dans le sens de la marche
          const seg = sim.segment(p.id);
          if (seg) {
            const dx = map.project(seg[1]).x - map.project(seg[0]).x;
            if (Math.abs(dx) > 0.5) facingLeft.set(p.id, dx < 0);
          }
          const icon = icons.get(`${p.vehicle_type}|${p.compliance}|${facingLeft.get(p.id) ? 1 : 0}`)!;
          ctx.drawImage(icon, s.x - size / 2, s.y - size / 2, size, size);
        } else {
          ctx.beginPath();
          if (p.vehicle_type === "bajaja") ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
          else ctx.roundRect(s.x - r * 0.85, s.y - r * 0.85, r * 1.7, r * 1.7, 2.5); // cyclo-pousse : carré arrondi
          ctx.fillStyle = COLORS[p.compliance];
          ctx.fill();
          ctx.lineWidth = 2.5;
          ctx.strokeStyle = OUTLINE[p.vehicle_type]; // turquoise : bajaja, marine : cyclo-pousse
          ctx.stroke();
        }
      }
      if (selPt) {
        ctx.beginPath();
        ctx.arc(selPt.x, selPt.y, r + 7, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(59,163,224,0.18)";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#1E6FB0";
        ctx.stroke();
      }
      screenPts.current = pts;
    };
    map.on("render", draw);

    // Horloge de la simulation : demande un rendu 30 fois par seconde tant que les véhicules roulent
    let raf = 0;
    let lastTick = 0;
    const tick = (t: number) => {
      if (simOnRef.current && t - lastTick >= FRAME_MS) {
        lastTick = t;
        map.triggerRepaint();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    // Clic et survol : recherche du véhicule le plus proche du pointeur (rayon 18 px)
    const pick = (x: number, y: number) => {
      let best: string | null = null;
      let bestD = 18 * 18;
      for (const p of screenPts.current) {
        const d = (p.x - x) ** 2 + (p.y - y) ** 2;
        if (d < bestD) {
          bestD = d;
          best = p.id;
        }
      }
      return best;
    };
    map.on("click", (e) => {
      const id = pick(e.point.x, e.point.y);
      if (id) setSelected(id);
    });
    map.on("mousemove", (e) => {
      map.getCanvas().style.cursor = pick(e.point.x, e.point.y) ? "pointer" : "";
    });

    map.on("load", () => {
      applyToamasinaTheme(map); // mer en bleu, le reste du fond de carte inchangé
      const firstSymbol = map.getStyle().layers?.find((l) => l.type === "symbol")?.id;
      map.addLayer(
        {
          id: "buildings-3d",
          type: "fill-extrusion",
          source: "openmaptiles",
          "source-layer": "building",
          minzoom: 13,
          paint: {
            "fill-extrusion-color": "#F3F4F7",
            "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6],
            "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
            "fill-extrusion-opacity": 0.92,
          },
        },
        firstSymbol,
      );
      map.addSource("zones", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "zones-line", type: "line", source: "zones", paint: { "line-color": "#0F1F3D", "line-opacity": 0.35, "line-width": 1.5, "line-dasharray": [3, 2] } });
      // Noms des quartiers : sur une source de points placés sur la rue la plus proche du centre (jamais sur la mer)
      map.addSource("zone-labels", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "zones-label", type: "symbol", source: "zone-labels",
        layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-transform": "uppercase", "text-letter-spacing": 0.08 },
        paint: { "text-color": "#0F1F3D", "text-halo-color": "#FFFFFF", "text-halo-width": 2 },
      });
      map.addSource("heat", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "heat", type: "heatmap", source: "heat", maxzoom: 17, layout: { visibility: "none" },
        paint: {
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 12, 18, 16, 40],
          "heatmap-intensity": 0.9,
          "heatmap-opacity": 0.75,
          "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(242,165,65,0)", 0.3, "rgba(242,165,65,0.35)", 0.7, "rgba(228,87,46,0.6)", 1, "rgba(194,65,58,0.8)"],
        },
      });
      setReady(true);
    });

    // Les rues des tuiles chargées alimentent le graphe de la simulation
    let lastIngest = 0;
    let intro = true;
    map.on("sourcedata", (e) => {
      if (e.sourceId !== "openmaptiles" || !e.isSourceLoaded) return;
      if (Date.now() - lastIngest < 1000) return;
      lastIngest = Date.now();
      sim.ingestRoads(map);
      if (sim.ready) {
        setSimReady(true);
        if (intro) {
          intro = false;
          map.easeTo({ zoom: 16, duration: 2500 }); // assez près pour voir les véhicules avancer à vitesse réelle
        }
      }
    });

    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(clock);
      cancelAnimationFrame(raf);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Redessiner tout de suite quand les filtres, la sélection ou les données changent (même en pause)
  useEffect(() => {
    mapRef.current?.triggerRepaint();
  }, [filtered, selected, layers.vehicles, simOn]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !zones.data) return;
    (map.getSource("zones") as GeoJSONSource).setData(zones.data);
  }, [ready, zones.data]);

  // Étiquettes des quartiers, une fois les rues connues
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !simReady || !map || !zones.data) return;
    const sim = simRef.current;
    const features = zones.data.features.flatMap((z) => {
      const c = z.properties?.center as [number, number] | null | undefined;
      const at = c ? sim.snap(c) : null;
      return at ? [{ type: "Feature" as const, geometry: { type: "Point" as const, coordinates: at }, properties: { name: z.properties?.name } }] : [];
    });
    (map.getSource("zone-labels") as GeoJSONSource).setData({ type: "FeatureCollection", features });
  }, [ready, simReady, zones.data]);

  // Concentration : positions mises à jour toutes les 5 s seulement (suffisant pour une carte de chaleur)
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !layers.heat) return;
    const update = () => {
      const sim = simRef.current;
      (map.getSource("heat") as GeoJSONSource).setData({
        type: "FeatureCollection",
        features: filteredRef.current.features.map((f) => ({
          ...f,
          geometry: { type: "Point" as const, coordinates: sim.position(f.properties.id) ?? f.geometry.coordinates },
        })),
      });
    };
    update();
    const t = setInterval(update, 5000);
    return () => clearInterval(t);
  }, [ready, layers.heat, filtered]);

  // Couches visibles
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const vis = (on: boolean) => (on ? "visible" : "none");
    map.setLayoutProperty("heat", "visibility", vis(layers.heat));
    map.setLayoutProperty("zones-line", "visibility", vis(layers.zones));
    map.setLayoutProperty("zones-label", "visibility", vis(layers.zones));
    map.setLayoutProperty("buildings-3d", "visibility", vis(layers.buildings));
  }, [ready, layers]);

  // Centrer sur le quartier choisi
  useEffect(() => {
    const map = mapRef.current;
    const z = zones.data?.features.find((f) => f.properties?.name === zone);
    if (!map || !z) return;
    const coords = (z.geometry as MultiPolygon).coordinates.flat(2) as [number, number][];
    const b = coords.reduce((acc, c) => acc.extend(c), new maplibregl.LngLatBounds(coords[0], coords[0]));
    map.fitBounds(b, { padding: { top: 120, bottom: 90, left: 300, right: selected ? 380 : 80 }, pitch: is3d ? 55 : 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zone, zones.data]);

  function toggle3d() {
    const next = !is3d;
    setIs3d(next);
    mapRef.current?.easeTo({ pitch: next ? 55 : 0, bearing: next ? -18 : 0, duration: 600 });
  }

  const age = vehicles.dataUpdatedAt ? Math.max(0, Math.round((now - vehicles.dataUpdatedAt) / 1000)) : null;
  const glass = "border border-white/70 bg-white/75 shadow-[0_10px_30px_rgba(15,31,61,0.10)] backdrop-blur-xl backdrop-saturate-150";

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#D7E4EC] text-ink">
      {/* Enveloppe : le CSS de MapLibre force position:relative sur la carte, on la place donc dans un conteneur absolu */}
      <div className="absolute inset-0">
        <div ref={container} style={{ width: "100%", height: "100%" }} />
      </div>
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0" aria-hidden="true" />

      {/* En-tête flottant */}
      <header className={clsx("absolute top-4 right-4 left-4 z-10 flex items-center gap-4 rounded-full py-2 pr-2 pl-4", glass)}>
        <Link to="/" className="flex items-center gap-2.5" aria-label="Accueil">
          <LogoMark className="size-8" />
          <span className="font-display text-[15px] font-extrabold">Smart Mobility <span className="text-teal-dark">501</span></span>
        </Link>
        <nav aria-label="Navigation principale" className="flex flex-1 justify-center gap-0.5">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                clsx("rounded-full px-3.5 py-1.5 text-[13px] font-semibold", isActive ? "bg-navy text-white" : "text-ink-2 hover:text-navy")
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <span className="hidden text-[13px] font-semibold lg:block">{state.user?.full_name}</span>
        <button type="button" onClick={() => void logout()} aria-label="Se déconnecter" className="flex size-9 items-center justify-center rounded-full bg-white hover:bg-canvas">
          <LogOut size={16} aria-hidden="true" />
        </button>
      </header>

      {/* Panneau gauche : filtres essentiels */}
      <aside className={clsx("absolute top-[84px] left-4 z-10 flex max-h-[calc(100%-180px)] w-[236px] flex-col gap-4 overflow-y-auto rounded-[20px] p-4", glass)}>
        <Group title="Statut">
          {(Object.keys(COLORS) as Overall[]).map((k) => (
            <Check key={k} checked={statuses[k]} onChange={(v) => setStatuses((s) => ({ ...s, [k]: v }))}>
              <span className="size-2.5 rounded-full" style={{ background: COLORS[k] }} />
              {k === "compliant" ? "Conforme" : k === "expiring" ? "Expire sous 30 j" : "Non conforme"}
              <span className="ml-auto tabular-nums text-muted">{counts[k]}</span>
            </Check>
          ))}
        </Group>
        <Group title="Type">
          <Check checked={types.bajaja} onChange={(v) => setTypes((s) => ({ ...s, bajaja: v }))}>
            <span className="size-3 rounded-full border-[2.5px] bg-white" style={{ borderColor: OUTLINE.bajaja }} /> Bajaja
          </Check>
          <Check checked={types.cyclo_pousse} onChange={(v) => setTypes((s) => ({ ...s, cyclo_pousse: v }))}>
            <span className="size-3 rounded-[3px] border-[2.5px] bg-white" style={{ borderColor: OUTLINE.cyclo_pousse }} /> Cyclo-pousse
          </Check>
        </Group>
        <Group title="Couches">
          {LAYERS.map((l) => (
            <Check key={l.id} checked={layers[l.id]} onChange={(v) => setLayers((s) => ({ ...s, [l.id]: v }))}>
              {l.label}
            </Check>
          ))}
        </Group>
        <select
          aria-label="Quartier"
          value={zone}
          onChange={(e) => setZone(e.target.value)}
          className="min-h-10 w-full rounded-[10px] border border-[#D5DAE1] bg-white px-2.5 text-[13px]"
        >
          <option value="">Tous les quartiers</option>
          {zones.data?.features.map((z) => (
            <option key={String(z.properties?.id)} value={String(z.properties?.name)}>{String(z.properties?.name)}</option>
          ))}
        </select>
      </aside>

      {/* Contrôles de la carte (se décalent quand la fiche est ouverte) */}
      <div className={clsx("absolute top-[84px] z-10 flex flex-col overflow-hidden rounded-[14px] transition-[right]", glass, selected ? "right-[376px]" : "right-4")}>
        <MapBtn label="Zoom avant" onClick={() => mapRef.current?.zoomIn()}><Plus size={16} /></MapBtn>
        <MapBtn label="Zoom arrière" onClick={() => mapRef.current?.zoomOut()}><Minus size={16} /></MapBtn>
        <MapBtn label="Orienter au nord" onClick={() => mapRef.current?.easeTo({ bearing: 0 })}><Compass size={16} /></MapBtn>
        <MapBtn label="Basculer 2D ou 3D" onClick={toggle3d}><span className="text-[11px] font-bold">{is3d ? "2D" : "3D"}</span></MapBtn>
      </div>

      {/* Bandeau du bas : état en direct et simulation */}
      <div className={clsx("absolute bottom-4 left-4 z-10 flex items-center gap-3 rounded-full py-1.5 pr-4 pl-1.5 text-xs text-ink-2", glass)}>
        <button
          type="button"
          onClick={() => setSimOn((v) => !v)}
          aria-label={simOn ? "Mettre la simulation en pause" : "Reprendre la simulation"}
          className="flex size-8 items-center justify-center rounded-full bg-navy text-white hover:bg-navy-soft"
        >
          {simOn ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
        </button>
        <span className="flex items-center gap-2 font-semibold text-navy">
          <span className={clsx("size-2 rounded-full", vehicles.isError ? "bg-bad" : "bg-teal shadow-[0_0_0_4px_rgba(14,140,131,0.2)]")} />
          {vehicles.isError ? "Connexion perdue" : !simReady ? "Chargement des rues…" : simOn ? "Simulation en temps réel" : "Simulation en pause"}
        </span>
        <span className="h-4 w-px bg-[#D5DAE1]" />
        <span className="tabular-nums">{filtered.features.length} véhicules</span>
        {age !== null && !vehicles.isError && <span className="text-muted">· données il y a {age} s</span>}
      </div>

      {/* Fiche du véhicule : n'apparaît qu'après un clic sur un point */}
      {selected && (
        <aside className={clsx("absolute top-[84px] right-4 bottom-4 z-10 flex w-[344px] flex-col gap-4 overflow-y-auto rounded-[20px] p-5", glass)}>
          {detail.data ? (
            <VehiclePanel
              v={detail.data}
              source={vehicles.data?.features.find((f) => f.properties.id === selected)?.properties}
              simKmh={simRef.current.speedKmh(selected)}
              onClose={() => setSelected(null)}
            />
          ) : (
            <p className="text-sm text-muted">Chargement…</p>
          )}
        </aside>
      )}
    </div>
  );
}

function VehiclePanel({ v, source, simKmh, onClose }: { v: VehicleDetail; source?: Props; simKmh: number | null; onClose: () => void }) {
  return (
    <>
      <div className="flex items-start justify-between">
        <div>
          <p className="text-[11px] font-bold tracking-[0.1em] text-muted uppercase">Véhicule sélectionné</p>
          <h2 className="mt-1 font-display text-[26px] font-extrabold tracking-tight">{v.plate}</h2>
          <p className="text-[13px] text-ink-2">{TYPE_LABEL[v.vehicle_type]} · {v.zone ?? "quartier inconnu"}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Fermer" className="flex size-8 items-center justify-center rounded-full bg-white">
          <X size={14} aria-hidden="true" />
        </button>
      </div>
      <ComplianceBadge value={v.compliance} />
      <div className="rounded-[14px] bg-white px-3.5 py-1 text-[13px]">
        {v.compliance_detail.items.map((i) => (
          <div key={i.doc_type} className="flex items-center justify-between gap-2 border-b border-[#F0F2F5] py-2.5 last:border-0">
            <span>{DOC_LABEL[i.doc_type]}</span>
            <span className="flex flex-col items-end gap-0.5">
              <DocBadge value={i.status} />
              {i.expires_at && <span className="text-[11px] text-muted">{frDate(i.expires_at)}</span>}
            </span>
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-2 text-[13px]">
        <p><span className="text-muted">Propriétaire</span><br /><b>{v.owner?.full_name ?? "—"}</b></p>
        <p><span className="text-muted">Conducteur</span><br /><b className={v.driver ? "" : "text-warn-text"}>{v.driver?.full_name ?? "Non associé"}</b></p>
        {source && (
          <p>
            <span className="text-muted">Position</span><br />
            <b className={source.source === "gps_real" ? "text-teal-dark" : ""}>{source.source === "gps_real" ? "GPS réel (ESP32)" : "Déplacement simulé"}</b>
            {source.source === "gps_real"
              ? ` · ${new Date(source.recorded_at).toLocaleTimeString("fr-FR")}`
              : simKmh !== null && ` · ${simKmh === 0 ? "à l'arrêt" : `${simKmh} km/h`}`}
          </p>
        )}
      </div>
      <Link to={`/registre/vehicules/${v.id}`} className="mt-auto rounded-full bg-navy py-3 text-center text-[13px] font-semibold text-white hover:bg-navy-soft">
        Fiche complète
      </Link>
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col">
      <legend className="mb-1 text-[11px] font-bold tracking-[0.1em] text-muted uppercase">{title}</legend>
      {children}
    </fieldset>
  );
}

function Check({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex min-h-8 cursor-pointer items-center gap-2.5 text-[13px]">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-teal" />
      {children}
    </label>
  );
}

function MapBtn({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="flex size-10 items-center justify-center border-b border-navy/5 last:border-0 hover:bg-white">
      {children}
    </button>
  );
}