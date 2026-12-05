/**
 * Retouche du fond de carte OpenStreetMap (style « positron » d'OpenFreeMap) :
 * seule la mer (et les cours d'eau) passe en bleu ; tout le reste garde les couleurs d'origine.
 */
import type { Map as MLMap } from "maplibre-gl";

export const WATER = "#5FAEC4";

function paint(map: MLMap, layer: string, prop: "fill-color" | "line-color", value: string) {
  try {
    map.setPaintProperty(layer, prop, value);
  } catch {
    /* propriété absente sur cette couche : on ignore */
  }
}

export function applyToamasinaTheme(map: MLMap): void {
  for (const l of map.getStyle().layers ?? []) {
    const src = "source-layer" in l ? l["source-layer"] : undefined;
    if (l.type === "fill" && src === "water") paint(map, l.id, "fill-color", WATER);
    else if (l.type === "line" && src === "waterway") paint(map, l.id, "line-color", WATER);
  }
}