import { usePathname, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Animated, AppState, Easing, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Ionicons } from "@/components/ui";
import { api } from "@/lib/api";
import { alertStyle } from "@/lib/alerts";
import { C, SHADOW } from "@/lib/theme";
import { invalidate } from "@/lib/useCached";

interface Notif {
  id: string;
  kind: string;
  title: string;
  body: string;
}

const POLL_MS = 15_000;

/**
 * Vérifie les nouvelles notifications toutes les 15 s tant que l'application est ouverte
 * et les annonce dans un bandeau. (Les notifications push, application fermée, demandent une version installée.)
 */
export function NotificationToast() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();
  const [current, setCurrent] = useState<Notif | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const y = useRef(new Animated.Value(-160)).current;
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let stop = false;

    async function poll() {
      if (AppState.currentState !== "active") return;
      try {
        const list = await api<Notif[]>("/notifications?unread_only=true");
        if (stop) return;
        if (seen.current === null) {
          seen.current = new Set(list.map((n) => n.id)); // premières données : pas d'annonce pour l'existant
          return;
        }
        const fresh = list.filter((n) => !seen.current!.has(n.id));
        fresh.forEach((n) => seen.current!.add(n.id));
        if (fresh.length) {
          invalidate("owner:");
          show(fresh[0]);
        }
      } catch {
        // hors ligne : on réessaiera
      }
    }

    void poll();
    const t = setInterval(() => void poll(), POLL_MS);
    return () => {
      stop = true;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function show(n: Notif) {
    setCurrent(n);
    Animated.timing(y, { toValue: 0, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(hide, 7000);
  }

  function hide() {
    Animated.timing(y, { toValue: -160, duration: 260, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() =>
      setCurrent(null),
    );
  }

  if (!current) return null;
  const st = alertStyle(current.kind);

  return (
    <Animated.View style={[s.wrap, { top: insets.top + 8, transform: [{ translateY: y }] }]} pointerEvents="box-none">
      <Pressable
        style={s.toast}
        accessibilityRole="alert"
        onPress={() => {
          hide();
          if (pathname !== "/owner/alerts") router.navigate("/owner/alerts");
        }}
      >
        <View style={[s.icon, { backgroundColor: st.bg }]}>
          <Ionicons name={st.icon} size={20} color={st.fg} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.title} numberOfLines={1}>{current.title}</Text>
          <Text style={s.body} numberOfLines={2}>{current.body}</Text>
        </View>
        <Pressable onPress={hide} hitSlop={10} accessibilityLabel="Fermer">
          <Ionicons name="close" size={18} color={C.muted} />
        </Pressable>
      </Pressable>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  wrap: { position: "absolute", left: 12, right: 12, zIndex: 100 },
  toast: {
    flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.white, borderRadius: 20, padding: 12,
    borderWidth: 1, borderColor: "#E9ECF1", ...SHADOW, shadowOpacity: 0.16, elevation: 12,
  },
  icon: { width: 42, height: 42, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 14, fontWeight: "800", color: C.ink },
  body: { fontSize: 12, color: C.ink2, lineHeight: 16, marginTop: 2 },
});
