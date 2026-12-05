import { usePathname, useRouter, type Href } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Ionicons, type IconName } from "@/components/ui";
import { C, SHADOW } from "@/lib/theme";

export interface TabItem {
  href: string; // ex. "/agent"
  label: string;
  icon: IconName;
  /** Sous-pages rattachées à l'onglet (ex. la fiche résultat rattachée à « Contrôler ») */
  also?: string[];
}

/**
 * Barre de navigation flottante des maquettes.
 * Indépendante des props internes de la navigation (qui changent selon les versions d'expo-router) :
 * l'onglet actif vient de l'URL, la navigation passe par le router.
 */
export function FloatingTabBar({ items }: { items: TabItem[] }) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();

  // L'onglet actif = le chemin le plus long qui correspond à l'URL actuelle
  const match = (h: string) => pathname === h || pathname.startsWith(h + "/");
  const active =
    items.find((i) => i.also?.some(match))?.href ??
    [...items].sort((a, b) => b.href.length - a.href.length).find((i) => match(i.href))?.href;

  return (
    <View style={[s.wrap, { bottom: Math.max(insets.bottom, 12) + 8 }]}>
      {items.map((item) => {
        const focused = item.href === active;
        return (
          <Pressable
            key={item.href}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={item.label}
            onPress={() => {
              if (!focused) router.navigate(item.href as Href);
            }}
            style={({ pressed }) => [s.tab, focused && s.tabOn, pressed && !focused && { opacity: 0.6 }]}
          >
            <Ionicons name={item.icon} size={19} color={focused ? C.white : C.muted} />
            <Text style={[s.label, { color: focused ? C.white : C.muted }]} numberOfLines={1}>
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {
    position: "absolute", left: 14, right: 14, height: 66, borderRadius: 26, backgroundColor: C.white,
    flexDirection: "row", padding: 6, gap: 4, borderWidth: 1, borderColor: "#E9ECF1",
    ...SHADOW, shadowOpacity: 0.12, elevation: 10,
  },
  tab: { flex: 1, borderRadius: 20, alignItems: "center", justifyContent: "center", gap: 2 },
  tabOn: { backgroundColor: C.navy },
  label: { fontSize: 11, fontWeight: "700" },
});
