import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import MapView, { Marker, Polyline, type Region } from "react-native-maps";
import { SafeAreaView } from "react-native-safe-area-context";

import { Banner, Button, FadeIn, Ionicons, OverallPill } from "@/components/ui";
import { api } from "@/lib/api";
import { C, SHADOW, type Overall } from "@/lib/theme";

const ICON = { bajaja: require("../../assets/marker-bajaja.png"), cyclo_pousse: require("../../assets/marker-cyclo.png") };

interface Pos {
  lat: number;
  lon: number;
  speed_kmh: number;
  moving: boolean;
  recorded_at: string;
  simulated: boolean;
  route: [number, number][] | null; // circuit simulé [lat, lon] (démonstration)
}
interface Item {
  vehicle_id: string;
  plate: string;
  vehicle_type: "bajaja" | "cyclo_pousse";
  driver: string | null;
  zone: string | null;
  compliance: Overall;
  position: Pos | null;
}

const TOAMASINA: Region = { latitude: -18.1492, longitude: 49.4023, latitudeDelta: 0.05, longitudeDelta: 0.05 };
const REFRESH_MS = 15000; // nouvelles données du serveur
const TICK_MS = 500; // animation des véhicules simulés
const OUTLINE = { bajaja: "#0E8C83", cyclo_pousse: C.navy } as const; // mêmes contours que la carte web

/** Position sur le circuit simulé à l'instant t : le véhicule roule à sa vitesse, aller puis retour. */
function along(route: [number, number][], speedKmh: number, t: number): { lat: number; lon: number } {
  const m = (a: [number, number], b: [number, number]) =>
    Math.hypot((b[0] - a[0]) * 111_320, (b[1] - a[1]) * 111_320 * Math.cos((a[0] * Math.PI) / 180));
  const lens = route.slice(1).map((p, i) => m(route[i], p));
  const total = lens.reduce((x, y) => x + y, 0);
  if (!total) return { lat: route[0][0], lon: route[0][1] };
  let d = ((speedKmh / 3.6) * t) % (2 * total);
  if (d > total) d = 2 * total - d;
  for (let i = 0; i < lens.length; i++) {
    if (d <= lens[i]) {
      const f = lens[i] ? d / lens[i] : 0;
      return { lat: route[i][0] + (route[i + 1][0] - route[i][0]) * f, lon: route[i][1] + (route[i + 1][1] - route[i][1]) * f };
    }
    d -= lens[i];
  }
  const last = route[route.length - 1];
  return { lat: last[0], lon: last[1] };
}

function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  return `il y a ${Math.round(s / 3600)} h`;
}

/** Suivi des véhicules du propriétaire, position actualisée toutes les 5 secondes. */
export default function OwnerMap() {
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  const router = useRouter();
  const map = useRef<MapView>(null);
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const fitted = useRef(false);

  // Où est chaque véhicule maintenant (simulé : calculé sur son circuit)
  const where = (i: Item) => {
    const p = i.position!;
    return p.route && p.moving ? along(p.route, p.speed_kmh, now / 1000) : { lat: p.lat, lon: p.lon };
  };

  const load = useCallback(async () => {
    try {
      setItems(await api<Item[]>("/me/positions"));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Positions indisponibles");
    }
  }, []);

  // Actualisation seulement quand l'écran est affiché
  useFocusEffect(
    useCallback(() => {
      void load();
      const t = setInterval(() => void load(), REFRESH_MS);
      const a = setInterval(() => setNow(Date.now()), TICK_MS);
      return () => {
        clearInterval(t);
        clearInterval(a);
      };
    }, [load]),
  );

  const located = (items ?? []).filter((i) => i.position);

  // Cadrage sur les véhicules au premier chargement
  useEffect(() => {
    if (fitted.current || located.length === 0) return;
    fitted.current = true;
    map.current?.fitToCoordinates(
      located.flatMap((i) => (i.position!.route ?? [[i.position!.lat, i.position!.lon]]).map(([lat, lon]) => ({ latitude: lat, longitude: lon }))),
      { edgePadding: { top: 120, right: 60, bottom: 260, left: 60 }, animated: true },
    );
  }, [located]);

  function zoomTo(i: Item) {
    setSelected(i.vehicle_id);
    if (i.position) {
      const w = where(i);
      map.current?.animateToRegion({ latitude: w.lat, longitude: w.lon, latitudeDelta: 0.01, longitudeDelta: 0.01 }, 500);
    }
  }

  useEffect(() => {
    if (!focus || !items) return;
    const i = items.find((x) => x.vehicle_id === focus);
    if (i) zoomTo(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, items === null]);

  const simulated = located.some((i) => i.position!.simulated);
  const sel = (items ?? []).find((i) => i.vehicle_id === selected) ?? null;

  return (
    <View style={{ flex: 1, backgroundColor: C.canvas }}>
      <MapView ref={map} style={StyleSheet.absoluteFill} initialRegion={TOAMASINA} showsUserLocation={false}
               toolbarEnabled={false} showsBuildings>
        {located.map((i) => {
          const p = i.position!;
          const w = where(i);
          const on = selected === i.vehicle_id;
          return [
            p.route && on ? (
              <Polyline key={`${i.vehicle_id}-t`} coordinates={p.route.map(([lat, lon]) => ({ latitude: lat, longitude: lon }))}
                        strokeColor={OUTLINE[i.vehicle_type]} strokeWidth={3} lineDashPattern={[6, 6]} />
            ) : null,
            <Marker key={i.vehicle_id} coordinate={{ latitude: w.lat, longitude: w.lon }} anchor={{ x: 0.5, y: 0.5 }}
                    onPress={() => zoomTo(i)}>
              <View style={[s.marker, { borderColor: OUTLINE[i.vehicle_type] }, on && s.markerOn]}>
                <Image source={ICON[i.vehicle_type]} style={s.markerIcon} resizeMode="contain" />
              </View>
            </Marker>,
          ];
        })}
      </MapView>

      <SafeAreaView edges={["top"]} style={s.top} pointerEvents="box-none">
        <View style={s.header}>
          <View style={{ flex: 1 }}>
            <Text style={s.eyebrow}>Suivi en direct</Text>
            <Text style={s.title}>Mes véhicules</Text>
          </View>
          <View style={s.live}>
            <View style={s.liveDot} />
            <Text style={s.liveText}>Direct</Text>
          </View>
        </View>
        {simulated && <Text style={s.note}>Positions simulées pour la démonstration, en attendant les boîtiers GPS.</Text>}
        {error && <View style={{ marginTop: 8 }}><Banner tone="warn">{error}</Banner></View>}
      </SafeAreaView>

      <View style={s.bottom} pointerEvents="box-none">
        {sel ? (
          <FadeIn key={sel.vehicle_id} style={s.info}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={[s.infoIcon, { borderColor: OUTLINE[sel.vehicle_type] }]}>
                <Image source={ICON[sel.vehicle_type]} style={{ width: 34, height: 30 }} resizeMode="contain" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.infoPlate}>{sel.plate}</Text>
                <Text style={s.sub}>{sel.vehicle_type === "bajaja" ? "Bajaja" : "Cyclo-pousse"} · {sel.zone ?? "quartier inconnu"}</Text>
              </View>
              <Pressable onPress={() => setSelected(null)} hitSlop={10} accessibilityLabel="Fermer" style={s.close}>
                <Ionicons name="close" size={18} color={C.ink2} />
              </Pressable>
            </View>
            <View style={s.infoRows}>
              <InfoRow icon="speedometer-outline" label="État"
                       value={sel.position ? (sel.position.moving ? `En mouvement · ${Math.round(sel.position.speed_kmh)} km/h` : "À l'arrêt") : "Pas de position"}
                       color={sel.position?.moving ? C.okText : C.ink} />
              <InfoRow icon="person-outline" label="Conducteur" value={sel.driver ?? "Aucun"} color={sel.driver ? C.ink : C.warnText} />
              <InfoRow icon="time-outline" label="Mise à jour"
                       value={sel.position ? `${ago(sel.position.recorded_at)}${sel.position.simulated ? " · simulée" : ""}` : "—"} />
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
              <OverallPill value={sel.compliance} />
              <Button label="Voir la fiche" icon="document-text-outline" variant="primary" style={{ minHeight: 44, paddingHorizontal: 16 }}
                      onPress={() => router.navigate(`/owner/vehicle/${sel.vehicle_id}`)} />
            </View>
          </FadeIn>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: 14 }}>
            {(items ?? []).map((i) => {
              const p = i.position;
              return (
                <Pressable key={i.vehicle_id} onPress={() => zoomTo(i)} style={s.card}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Image source={ICON[i.vehicle_type]} style={{ width: 26, height: 22 }} resizeMode="contain" />
                    <Text style={s.plate}>{i.plate}</Text>
                  </View>
                  <Text style={[s.state, { color: p ? (p.moving ? C.okText : C.ink2) : C.warnText }]}>
                    {p ? (p.moving ? `En mouvement · ${Math.round(p.speed_kmh)} km/h` : "À l'arrêt") : "Pas de position"}
                  </Text>
                  <Text style={s.sub} numberOfLines={1}>{i.driver ?? "Sans conducteur"}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </View>
    </View>
  );
}

function InfoRow({ icon, label, value, color = C.ink }: { icon: "speedometer-outline" | "person-outline" | "time-outline"; label: string; value: string; color?: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Ionicons name={icon} size={16} color={C.muted} />
      <Text style={{ fontSize: 13, color: C.muted, width: 90 }}>{label}</Text>
      <Text style={{ fontSize: 13, fontWeight: "700", color, flex: 1 }} numberOfLines={1}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  top: { position: "absolute", top: 0, left: 0, right: 0, paddingHorizontal: 14 },
  header: { flexDirection: "row", alignItems: "center", backgroundColor: C.white, borderRadius: 22, padding: 14, marginTop: 8, borderWidth: 1, borderColor: "#E9ECF1", ...SHADOW },
  eyebrow: { fontSize: 11, fontWeight: "700", letterSpacing: 1.2, textTransform: "uppercase", color: C.tealDark },
  title: { fontSize: 20, fontWeight: "800", color: C.navy },
  live: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: C.okBg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.ok },
  liveText: { color: C.okText, fontWeight: "800", fontSize: 12 },
  note: { marginTop: 8, alignSelf: "flex-start", backgroundColor: "rgba(255,255,255,0.92)", color: C.ink2, fontSize: 11, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 5, overflow: "hidden" },
  marker: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.white, borderWidth: 3, alignItems: "center", justifyContent: "center", ...SHADOW, shadowOpacity: 0.2 },
  markerOn: { transform: [{ scale: 1.25 }] },
  markerIcon: { width: 26, height: 22 },
  info: { marginHorizontal: 14, backgroundColor: C.white, borderRadius: 24, padding: 16, gap: 14, borderWidth: 1, borderColor: "#E9ECF1", ...SHADOW, shadowOpacity: 0.16 },
  infoIcon: { width: 52, height: 52, borderRadius: 26, borderWidth: 3, alignItems: "center", justifyContent: "center", backgroundColor: C.white },
  infoPlate: { fontSize: 20, fontWeight: "800", color: C.navy, letterSpacing: 0.5 },
  infoRows: { gap: 8, backgroundColor: C.canvas, borderRadius: 16, padding: 12 },
  close: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.field, alignItems: "center", justifyContent: "center" },
  bottom: { position: "absolute", left: 0, right: 0, bottom: 106 },
  card: { width: 180, backgroundColor: C.white, borderRadius: 20, padding: 14, gap: 4, borderWidth: 2, borderColor: "transparent", ...SHADOW, shadowOpacity: 0.14 },
  typeDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 3 },
  plate: { fontSize: 16, fontWeight: "800", color: C.ink },
  state: { fontSize: 13, fontWeight: "700" },
  sub: { fontSize: 12, color: C.muted },
});
