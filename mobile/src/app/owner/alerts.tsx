import { useRouter } from "expo-router";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Banner, FadeIn, Ionicons, ScreenHeader } from "@/components/ui";
import { ALERT_GROUPS, alertStyle } from "@/lib/alerts";
import { api, post } from "@/lib/api";
import { C, frDateTime, SHADOW } from "@/lib/theme";
import { invalidate, useCached } from "@/lib/useCached";

interface Notif {
  id: string;
  kind: string;
  title: string;
  body: string;
  data: { vehicle_id?: string };
  read_at: string | null;
  created_at: string;
}

/** Alertes du propriétaire (en malagasy), rangées par rubrique. */
export default function Alerts() {
  const router = useRouter();
  const { data, error, refreshing, reload } = useCached("owner:notifications", () => api<Notif[]>("/notifications"));
  const items = data ?? [];
  const unread = items.filter((n) => !n.read_at).length;

  async function open(n: Notif) {
    if (!n.read_at) {
      n.read_at = new Date().toISOString(); // retour visuel immédiat
      invalidate("owner:unread");
      void api(`/notifications/${n.id}/read`, { method: "POST" }).catch(() => undefined);
    }
    if (n.data.vehicle_id) router.navigate(`/owner/vehicle/${n.data.vehicle_id}`);
    else void reload();
  }

  async function readAll() {
    invalidate("owner:unread");
    await api("/notifications/read-all", post({})).catch(() => undefined);
    void reload();
  }

  const groups = ALERT_GROUPS.map((g) => ({ g, list: items.filter((n) => alertStyle(n.kind).group === g) })).filter((x) => x.list.length);

  return (
    <SafeAreaView style={s.root} edges={["top"]}>
      <ScrollView contentContainerStyle={s.wrap} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={reload} />}>
        <ScreenHeader
          eyebrow={unread ? `${unread} non lue(s)` : "Fampahafantarana"}
          title="Alertes"
          right={
            unread > 0 ? (
              <Pressable onPress={readAll} style={s.readAll} accessibilityRole="button">
                <Ionicons name="checkmark-done" size={16} color={C.skyDark} />
                <Text style={{ color: C.skyDark, fontWeight: "700", fontSize: 13 }}>Tout lu</Text>
              </Pressable>
            ) : undefined
          }
        />
        {error && <Banner tone="warn">{error}</Banner>}
        {!data && !error && <ActivityIndicator color={C.tealDark} style={{ marginTop: 40 }} />}
        {data && items.length === 0 && <Banner tone="ok">Tsy misy fampitandremana : ara-dalàna ny fiaranao.</Banner>}

        {groups.map(({ g, list }, gi) => (
          <FadeIn key={g} delay={gi * 60} style={{ gap: 10 }}>
            <Text style={s.group}>{g}</Text>
            {list.map((n) => {
              const st = alertStyle(n.kind);
              return (
                <Pressable key={n.id} onPress={() => void open(n)} accessibilityRole="button"
                           style={({ pressed }) => [s.item, !n.read_at && s.unread, pressed && { transform: [{ scale: 0.99 }] }]}>
                  <View style={[s.icon, { backgroundColor: st.bg }]}>
                    <Ionicons name={st.icon} size={20} color={st.fg} />
                  </View>
                  <View style={{ flex: 1, gap: 4 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Text style={[s.title, !n.read_at && { fontWeight: "800" }]} numberOfLines={2}>{n.title}</Text>
                      {!n.read_at && <View style={[s.dot, { backgroundColor: st.fg }]} />}
                    </View>
                    <Text style={s.body}>{n.body}</Text>
                    <Text style={s.date}>{frDateTime(n.created_at)}</Text>
                  </View>
                </Pressable>
              );
            })}
          </FadeIn>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.canvas },
  wrap: { padding: 18, gap: 16, paddingBottom: 130 },
  readAll: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: C.skyTint },
  group: { fontSize: 11, fontWeight: "700", letterSpacing: 1.2, textTransform: "uppercase", color: C.muted },
  item: { flexDirection: "row", gap: 12, backgroundColor: C.white, borderRadius: 20, padding: 14, borderWidth: 1, borderColor: "#E9ECF1" },
  unread: { ...SHADOW, borderColor: "#DCE3EA" },
  icon: { width: 42, height: 42, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 15, fontWeight: "700", color: C.ink, flexShrink: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  body: { fontSize: 13, color: C.ink2, lineHeight: 19 },
  date: { fontSize: 11, color: C.muted },
});
