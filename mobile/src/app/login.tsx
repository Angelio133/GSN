import { Redirect } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Banner, Brand, Button, FadeIn, Field, Ionicons } from "@/components/ui";
import { ApiError, OfflineError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { C } from "@/lib/theme";

/** Connexion : fond clair, logo bajaja, champs avec icônes, mot de passe affichable. */
export default function Login() {
  const { state, login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (state.status === "authenticated") return <Redirect href="/" />;

  async function submit() {
    if (!email || !password) return;
    setError(null);
    setBusy(true);
    try {
      await login(email.trim(), password);
    } catch (e) {
      setError(
        e instanceof OfflineError
          ? "Serveur injoignable. Vérifiez le Wi-Fi et l'adresse de l'API."
          : e instanceof ApiError ? e.message : "Connexion impossible.",
      );
      setPassword("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={s.root}>
      {/* Formes décoratives aux couleurs de la plateforme */}
      <View style={[s.blob, { top: -120, right: -90, backgroundColor: C.tealTint }]} />
      <View style={[s.blob, { top: 60, left: -150, width: 220, height: 220, backgroundColor: C.skyTint }]} />

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={s.wrap} keyboardShouldPersistTaps="handled">
          <FadeIn>
            <Brand size={44} />
          </FadeIn>

          <FadeIn delay={80} style={{ gap: 8 }}>
            <Text style={s.eyebrow}>Commune urbaine de Toamasina</Text>
            <Text style={s.title}>Bienvenue</Text>
            <Text style={s.lead}>Connectez-vous pour contrôler les véhicules ou suivre vos bajaja et cyclo-pousse.</Text>
            <View style={{ flexDirection: "row", gap: 8, marginTop: 6 }}>
              <View style={[s.role, { backgroundColor: C.tealTint }]}>
                <Ionicons name="shield-checkmark-outline" size={14} color={C.tealDark} />
                <Text style={[s.roleText, { color: C.tealDark }]}>Agents</Text>
              </View>
              <View style={[s.role, { backgroundColor: C.skyTint }]}>
                <Ionicons name="car-outline" size={14} color={C.skyDark} />
                <Text style={[s.roleText, { color: C.skyDark }]}>Propriétaires</Text>
              </View>
            </View>
          </FadeIn>

          <FadeIn delay={160} style={s.card}>
            <Field
              label="Adresse e-mail"
              icon="mail-outline"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              placeholder="prenom.nom@toamasina.mg"
              returnKeyType="next"
            />
            <Field
              label="Mot de passe"
              icon="lock-closed-outline"
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!show}
              autoComplete="password"
              placeholder="Votre mot de passe"
              onSubmitEditing={submit}
              returnKeyType="go"
              right={
                <Pressable onPress={() => setShow((v) => !v)} hitSlop={10} accessibilityRole="button"
                           accessibilityLabel={show ? "Masquer le mot de passe" : "Afficher le mot de passe"}>
                  <Ionicons name={show ? "eye-off-outline" : "eye-outline"} size={20} color={C.muted} />
                </Pressable>
              }
            />
            {error && <Banner tone="bad">{error}</Banner>}
            <Button label="Se connecter" icon="arrow-forward" onPress={submit} loading={busy} disabled={!email || !password} style={{ marginTop: 4 }} />
          </FadeIn>

          <FadeIn delay={240} style={s.foot}>
            <Ionicons name="lock-closed" size={12} color={C.muted} />
            <Text style={s.footText}>Connexion chiffrée · tentatives limitées · actions journalisées</Text>
          </FadeIn>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.white, overflow: "hidden" },
  blob: { position: "absolute", width: 300, height: 300, borderRadius: 300 },
  wrap: { flexGrow: 1, padding: 24, gap: 26, justifyContent: "center" },
  eyebrow: { fontSize: 11, fontWeight: "700", letterSpacing: 1.2, textTransform: "uppercase", color: C.tealDark },
  title: { fontSize: 34, fontWeight: "800", color: C.navy, letterSpacing: -0.6 },
  lead: { color: C.ink2, fontSize: 15, lineHeight: 22 },
  role: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  roleText: { fontSize: 12, fontWeight: "700" },
  card: {
    backgroundColor: C.white, borderRadius: 28, padding: 18, gap: 14, borderWidth: 1, borderColor: "#E9ECF1",
    shadowColor: C.navy, shadowOpacity: 0.08, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 6,
  },
  foot: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  footText: { color: C.muted, fontSize: 12 },
});
