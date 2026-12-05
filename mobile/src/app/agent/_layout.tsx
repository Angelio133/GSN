import { Redirect, Tabs } from "expo-router";

import { FloatingTabBar, type TabItem } from "@/components/TabBar";
import { useAuth } from "@/lib/auth";

const ITEMS: TabItem[] = [
  { href: "/agent", label: "Accueil", icon: "home-outline" },
  { href: "/agent/scan", label: "Contrôler", icon: "qr-code-outline", also: ["/agent/result"] },
  { href: "/agent/report", label: "Signaler", icon: "warning-outline" },
  { href: "/agent/history", label: "Historique", icon: "calendar-outline" },
];

export default function AgentLayout() {
  const { state } = useAuth();
  // Garde côté app (le serveur refuse de toute façon les routes agent aux autres rôles)
  if (state.status !== "authenticated" || state.user.role_code !== "agent") return <Redirect href="/" />;

  return (
    <Tabs screenOptions={{ headerShown: false, lazy: true }} tabBar={() => <FloatingTabBar items={ITEMS} />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="scan" />
      <Tabs.Screen name="report" />
      <Tabs.Screen name="history" />
      <Tabs.Screen name="result" />
    </Tabs>
  );
}
