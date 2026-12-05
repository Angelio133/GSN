import { useRouter } from "expo-router";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { ActionTile, Banner, Brand, FadeIn, IconButton, Ionicons, OverallPill } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { C, SHADOW, type Overall } from "@/lib/theme";
import { useCached } from "@/lib/useCached";

interface Item {
  id: string;
  plate: string;
  vehicle_type: "bajaja" | "cyclo_pousse";
  zone: string | null;
  driver: { full_name: string } | null;
  compliance: Overall;
}

/** Accueil propriétaire : état du parc, accès à la carte, aux conducteurs et aux alertes. */
export default function OwnerHome() {
  const { state, logout } = useAuth();
  const router = useRouter();
  const vehicles = useCached("owner:vehicles", () => api<Item[]>("/me/vehicles"));
  const unread = useCached("owner:unread", () => api<{ id: string }[]>("/notifications?unread_only=true"));
  const firstName = state.user?.full_name.split(" ")[0];
  const n = unread.data?.length ?? 0;
  const list = vehicles.data ?? [];
  const ok = list.filter((v) => v.compliance === "compliant").length;
  const todo = list.length - ok;

  return (
    <SafeAreaView style={s.root} edges={["top"]}>
      <ScrollView
        contentContainerStyle={s.wrap}
        refreshControl={<RefreshControl refreshing={vehicles.refreshing} onRefresh={() => { void vehicles.reload(); void unread.reload(); }} />}
      >
        <View style={s.top}>
          <Brand size={30} />
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Pressable onPress={() => router.navigate("/owner/alerts")} style={s.bell} accessibilityLabel={`Alertes, ${n} non lues`}>
              <Ionicons name="notifications-outline" size={20} color={C.navy} />
              {n > 0 && (
                <View style={s.badge}>
                  <Text style={{ color: C.white, fontSize: 11, fontWeight: "800" }}>{n > 9 ? "9+" : n}</Text>
                </View>
              )}
            </Pressable>
            <IconButton icon="log-out-outline" label="Se déconnecter" onPress={() => void logout()} />
          </View>
        </View>

        <FadeIn style={{ gap: 4 }}>
          <Text style={s.hello}>Manao ahoana{firstName ? `, ${firstName}` : ""}</Text>
          <Text style={s.title}>Mes véhicules</Text>
        </FadeIn>

        <FadeIn delay={60} style={{ flexDirection: "row", gap: 10 }}>
          <Stat value={list.length} label="Véhicules" color={C.navy} bg={C.skyTint} icon="car-outline" />
          <Stat value={ok} label="En règle" color={C.okText} bg={C.okBg} icon="checkmark-circle-outline" />
          <Stat value={todo} label="À régulariser" color={todo ? C.badText : C.ink2} bg={todo ? C.badBg : C.soft} icon="alert-circle-outline" />
        </FadeIn>

        {vehicles.error && <Banner tone="warn">{vehicles.error}</Banner>}
        {!vehicles.data && !vehicles.error && <ActivityIndicator color={C.tealDark} style={{ marginTop: 30 }} />}
        {vehicles.data?.length === 0 && (
          <Banner tone="info">Aucun véhicule à votre nom. L'enregistrement et la remise du QR code se font à la Commune.</Banner>
        )}

        <FadeIn delay={120} style={{ gap: 10 }}>
          {list.map((v) => (
            <Pressable
              key={v.id}
              onPress={() => router.navigate(`/owner/vehicle/${v.id}`)}
              accessibilityRole="button"
              style={({ pressed }) => [s.vehicle, pressed && { transform: [{ scale: 0.98 }] }]}
            >
              <View style={[s.typeIcon, { backgroundColor: v.vehicle_type === "bajaja" ? C.tealTint : C.skyTint }]}>
                <Ionicons name={v.vehicle_type === "bajaja" ? "car" : "bicycle"} size={22} color={v.vehicle_type === "bajaja" ? C.tealDark : C.navy} />
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={s.plate}>{v.plate}</Text>
                <Text style={s.sub} numberOfLines={1}>
                  {v.zone ?? "Quartier non renseigné"} · {v.driver?.full_name ?? "sans conducteur"}
                </Text>
                <OverallPill value={v.compliance} />
              </View>
              <Ionicons name="chevron-forward" size={20} color={C.muted} />
            </Pressable>
          ))}
        </FadeIn>

        <FadeIn delay={180} style={{ gap: 10 }}>
          <ActionTile icon="map-outline" title="Suivre sur la carte" subtitle="Position de vos véhicules en direct"
                      onPress={() => router.navigate("/owner/map")} />
          <ActionTile icon="people-outline" title="Mes conducteurs" subtitle="Confier un véhicule à un conducteur certifié"
                      accent={C.skyDark} tint={C.skyTint} onPress={() => router.navigate("/owner/drivers")} />
        </FadeIn>
      </ScrollView>
    </SafeAreaView>
  );
}

function Stat({ value, label, color, bg, icon }: { value: number; label: string; color: string; bg: string; icon: "car-outline" | "checkmark-circle-outline" | "alert-circle-outline" }) {
  return (
    <View style={s.stat}>
      <View style={[s.statIcon, { backgroundColor: bg }]}>
        <Ionicons name={icon} size={16} color={color} />
      </View>
      <Text style={[s.statValue, { color }]}>{value}</Text>
      <Text style={s.statLabel}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.canvas },
  wrap: { padding: 18, gap: 18, paddingBottom: 130 },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  hello: { color: C.tealDark, fontSize: 14, fontWeight: "700" },
  title: { color: C.navy, fontSize: 28, fontWeight: "800", letterSpacing: -0.5 },
  badge: { position: "absolute", top: -4, right: -4, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: C.bad, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: C.white },
  bell: { width: 44, height: 44, borderRadius: 44, backgroundColor: C.white, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center" },
  stat: { flex: 1, backgroundColor: C.white, borderRadius: 18, padding: 12, gap: 6, borderWidth: 1, borderColor: "#E9ECF1" },
  statIcon: { width: 30, height: 30, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  statValue: { fontSize: 24, fontWeight: "800" },
  statLabel: { fontSize: 12, color: C.ink2, fontWeight: "600" },
  vehicle: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.white, borderRadius: 22, padding: 14, borderWidth: 1, borderColor: "#E9ECF1", ...SHADOW },
  typeIcon: { width: 48, height: 48, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  plate: { fontSize: 18, fontWeight: "800", color: C.ink, letterSpacing: 0.5 },
  sub: { fontSize: 13, color: C.ink2 },
});
