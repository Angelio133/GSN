import { Redirect, Tabs } from "expo-router";
import { View } from "react-native";

import { NotificationToast } from "@/components/NotificationToast";
import { FloatingTabBar, type TabItem } from "@/components/TabBar";
import { useAuth } from "@/lib/auth";

const ITEMS: TabItem[] = [
  { href: "/owner", label: "Véhicules", icon: "car-outline", also: ["/owner/vehicle"] },
  { href: "/owner/map", label: "Carte", icon: "map-outline" },
  { href: "/owner/drivers", label: "Conducteurs", icon: "people-outline" },
  { href: "/owner/alerts", label: "Alertes", icon: "notifications-outline" },
];

export default function OwnerLayout() {
  const { state } = useAuth();
  if (state.status !== "authenticated" || state.user.role_code !== "owner") return <Redirect href="/" />;

  return (
    <View style={{ flex: 1 }}>
      <Tabs screenOptions={{ headerShown: false, lazy: true }} tabBar={() => <FloatingTabBar items={ITEMS} />}>
        <Tabs.Screen name="index" />
        <Tabs.Screen name="map" />
        <Tabs.Screen name="drivers" />
        <Tabs.Screen name="alerts" />
        <Tabs.Screen name="vehicle/[id]" />
      </Tabs>
      {/* Bandeau qui annonce chaque nouvelle notification, sur tous les écrans du propriétaire */}
      <NotificationToast />
    </View>
  );
}
