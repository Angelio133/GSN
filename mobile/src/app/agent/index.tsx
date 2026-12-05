import { useRouter } from "expo-router";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { SyncPill } from "@/components/SyncPill";
import { ActionTile, Brand, FadeIn, IconButton, Ionicons, type IconName } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { C, SHADOW } from "@/lib/theme";
import { useCached } from "@/lib/useCached";
import { useSync } from "@/lib/useSync";

interface Month {
  month: string;
  total: number;
  ok: number;
  warning: number;
  offense: number;
  incidents: number;
}

/** Accueil agent : choisir entre contrôler un véhicule et signaler un problème sur la route. */
export default function AgentHome() {
  const { state, logout } = useAuth();
  const router = useRouter();
  const { sync, synchronize } = useSync();
  const monthly = useCached("agent:monthly:1", () => api<Month[]>("/field/monthly?months=1"));
  const m = monthly.data?.[0];
  const firstName = state.user?.full_name.split(" ")[0];
  const monthName = new Date().toLocaleDateString("fr-FR", { month: "long" });

  return (
    <SafeAreaView style={s.root} edges={["top"]}>
      <ScrollView
        contentContainerStyle={s.wrap}
        refreshControl={<RefreshControl refreshing={monthly.refreshing} onRefresh={() => { void monthly.reload(); void synchronize(true); }} />}
      >
        <View style={s.top}>
          <Brand size={30} />
          <IconButton icon="log-out-outline" label="Se déconnecter" onPress={() => void logout()} />
        </View>

        <FadeIn style={{ gap: 6 }}>
          <Text style={s.hello}>Manao ahoana{firstName ? `, ${firstName}` : ""}</Text>
          <Text style={s.title}>Que voulez-vous faire ?</Text>
          <SyncPill sync={sync} onPress={() => void synchronize(true)} />
        </FadeIn>

        <FadeIn delay={80} style={{ gap: 12 }}>
          <ActionTile
            icon="qr-code-outline"
            title="Contrôler un véhicule"
            subtitle="Scanner le QR code ou saisir l'immatriculation"
            onPress={() => router.navigate("/agent/scan")}
          />
          <ActionTile
            icon="warning-outline"
            title="Signaler un problème sur la route"
            subtitle="Accident, route dégradée, embouteillage… avec la position GPS"
            accent={C.warnText}
            tint={C.warnBg}
            onPress={() => router.navigate("/agent/report")}
          />
        </FadeIn>

        <FadeIn delay={160} style={s.stats}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text style={s.statsTitle}>Mon mois de {monthName}</Text>
            <Text style={s.link} onPress={() => router.navigate("/agent/history")}>Historique ›</Text>
          </View>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Stat icon="checkmark-done-outline" label="Contrôles" value={m?.total} color={C.navy} tint={C.skyTint} />
            <Stat icon="hand-left-outline" label="Infractions" value={m?.offense} color={C.badText} tint={C.badBg} />
            <Stat icon="flag-outline" label="Signalements" value={m?.incidents} color={C.warnText} tint={C.warnBg} />
          </View>
          {monthly.error && <Text style={{ color: C.muted, fontSize: 12 }}>{monthly.error}</Text>}
        </FadeIn>
      </ScrollView>
    </SafeAreaView>
  );
}

function Stat({ icon, label, value, color, tint }: { icon: IconName; label: string; value?: number; color: string; tint: string }) {
  return (
    <View style={s.stat}>
      <View style={[s.statIcon, { backgroundColor: tint }]}>
        <Ionicons name={icon} size={16} color={color} />
      </View>
      <Text style={[s.statValue, { color }]}>{value ?? "–"}</Text>
      <Text style={s.statLabel}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.canvas },
  wrap: { padding: 18, gap: 20, paddingBottom: 120 },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  hello: { color: C.tealDark, fontSize: 14, fontWeight: "700" },
  title: { color: C.navy, fontSize: 28, fontWeight: "800", letterSpacing: -0.5, marginBottom: 6 },
  stats: { backgroundColor: C.white, borderRadius: 24, padding: 16, gap: 14, borderWidth: 1, borderColor: "#E9ECF1", ...SHADOW },
  statsTitle: { fontSize: 15, fontWeight: "800", color: C.ink },
  link: { color: C.skyDark, fontWeight: "700", fontSize: 13 },
  stat: { flex: 1, backgroundColor: C.canvas, borderRadius: 18, padding: 12, gap: 6 },
  statIcon: { width: 30, height: 30, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  statValue: { fontSize: 24, fontWeight: "800" },
  statLabel: { fontSize: 12, color: C.ink2, fontWeight: "600" },
});
