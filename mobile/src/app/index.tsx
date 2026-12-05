import { Redirect } from "expo-router";
import { ActivityIndicator, View } from "react-native";

import { Brand, Button, H1 } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { C } from "@/lib/theme";

/** Aiguillage selon le rôle renvoyé par le serveur. */
export default function Index() {
  const { state, logout } = useAuth();

  if (state.status === "loading") {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 18, backgroundColor: C.white }}>
        <Brand size={48} />
        <ActivityIndicator color={C.tealDark} />
      </View>
    );
  }
  if (state.status === "anonymous") return <Redirect href="/login" />;
  if (state.user.role_code === "agent") return <Redirect href="/agent" />;
  if (state.user.role_code === "owner") return <Redirect href="/owner" />;

  return (
    <View style={{ flex: 1, justifyContent: "center", padding: 24, gap: 16, backgroundColor: C.canvas }}>
      <H1>Espace administration</H1>
      <View>
        <Button label="Se déconnecter" variant="outline" onPress={() => void logout()} />
      </View>
    </View>
  );
}
