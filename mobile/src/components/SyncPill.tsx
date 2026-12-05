import { Pressable, StyleSheet, Text, View } from "react-native";

import { Ionicons } from "@/components/ui";
import { C } from "@/lib/theme";
import type { SyncInfo } from "@/lib/useSync";

/** État du réseau et des contrôles en attente ; un appui relance la synchronisation. */
export function SyncPill({ sync, onPress }: { sync: SyncInfo; onPress: () => void }) {
  const fg = sync.online ? C.okText : C.warnText;
  return (
    <View style={{ gap: 4 }}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel="Synchroniser"
        style={[s.pill, { backgroundColor: sync.online ? C.okBg : C.warnBg }]}
      >
        <View style={[s.dot, { backgroundColor: sync.online ? C.ok : C.warn }]} />
        <Text style={{ color: fg, fontSize: 12, fontWeight: "700" }}>
          {sync.busy ? "Synchronisation…" : sync.online ? "En ligne" : "Hors ligne"}
          {sync.pending ? ` · ${sync.pending} en attente` : ""}
        </Text>
        <Ionicons name="sync" size={14} color={fg} />
      </Pressable>
      {sync.message && <Text style={s.msg}>{sync.message}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  pill: { flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "flex-start", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  dot: { width: 8, height: 8, borderRadius: 8 },
  msg: { color: C.muted, fontSize: 12, marginLeft: 4 },
});
