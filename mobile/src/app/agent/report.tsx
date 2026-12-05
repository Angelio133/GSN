import * as Crypto from "expo-crypto";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState, type ReactNode } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Banner, Button, Chip, FadeIn, Field, Ionicons, ScreenHeader, type IconName } from "@/components/ui";
import { api, OfflineError, post } from "@/lib/api";
import { currentPosition, type Position } from "@/lib/location";
import { cachedVehicleByPlate } from "@/lib/offline";
import { C, SHADOW } from "@/lib/theme";
import { invalidate } from "@/lib/useCached";

/* Valeurs fermées, identiques côté serveur (schemas/field.py) : exploitables par les modèles d'IA */
type Category = "accident" | "infraction" | "route_degradee" | "embouteillage" | "inondation" | "eclairage" | "stationnement" | "agression" | "autre";
type Severity = "faible" | "moyenne" | "elevee";
type Condition = "pluie" | "nuit" | "trafic_dense" | "route_etroite" | "sans_eclairage" | "chaussee_glissante";

const CATEGORIES: { value: Category; label: string; icon: IconName }[] = [
  { value: "accident", label: "Accident", icon: "car-sport-outline" },
  { value: "infraction", label: "Infraction", icon: "hand-left-outline" },
  { value: "route_degradee", label: "Route dégradée", icon: "construct-outline" },
  { value: "embouteillage", label: "Embouteillage", icon: "time-outline" },
  { value: "inondation", label: "Zone inondée", icon: "water-outline" },
  { value: "eclairage", label: "Sans éclairage", icon: "bulb-outline" },
  { value: "stationnement", label: "Stationnement dangereux", icon: "remove-circle-outline" },
  { value: "agression", label: "Agression ou vol", icon: "alert-circle-outline" },
  { value: "autre", label: "Autre", icon: "ellipsis-horizontal" },
];

const SEVERITIES: { value: Severity; label: string; tone: "ok" | "warn" | "bad" }[] = [
  { value: "faible", label: "Faible", tone: "ok" },
  { value: "moyenne", label: "Moyenne", tone: "warn" },
  { value: "elevee", label: "Élevée", tone: "bad" },
];

const CONDITIONS: { value: Condition; label: string; icon: IconName }[] = [
  { value: "pluie", label: "Pluie", icon: "rainy-outline" },
  { value: "nuit", label: "Nuit", icon: "moon-outline" },
  { value: "trafic_dense", label: "Trafic dense", icon: "people-outline" },
  { value: "route_etroite", label: "Route étroite", icon: "git-merge-outline" },
  { value: "sans_eclairage", label: "Pas d'éclairage", icon: "flashlight-outline" },
  { value: "chaussee_glissante", label: "Chaussée glissante", icon: "warning-outline" },
];

// Le serveur range chaque signalement dans 3 grandes familles
const KIND: Record<Category, "accident" | "offense" | "anomaly"> = {
  accident: "accident", infraction: "offense", route_degradee: "anomaly", embouteillage: "anomaly", inondation: "anomaly",
  eclairage: "anomaly", stationnement: "offense", agression: "anomaly", autre: "anomaly",
};

/** Questionnaire « problème sur la route » : quelques choix rapides, la position GPS est relevée seule. */
export default function Report() {
  const router = useRouter();
  const [category, setCategory] = useState<Category | null>(null);
  const [severity, setSeverity] = useState<Severity>("moyenne");
  const [injured, setInjured] = useState<boolean | null>(null);
  const [involved, setInvolved] = useState(1);
  const [conditions, setConditions] = useState<Condition[]>([]);
  const [place, setPlace] = useState("");
  const [plate, setPlate] = useState("");
  const [text, setText] = useState("");
  const [pos, setPos] = useState<Position | null>(null);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const locate = useCallback(async () => {
    setLocating(true);
    setPos(await currentPosition(6000));
    setLocating(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!pos) void locate();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  function reset() {
    setCategory(null);
    setSeverity("moyenne");
    setInjured(null);
    setInvolved(1);
    setConditions([]);
    setPlace("");
    setPlate("");
    setText("");
    setError(null);
    setSent(false);
    void locate();
  }

  const toggle = (c: Condition) => setConditions((l) => (l.includes(c) ? l.filter((x) => x !== c) : [...l, c]));

  async function send() {
    if (!category) return;
    setBusy(true);
    setError(null);
    try {
      let vehicleId: string | undefined;
      if (plate.trim()) {
        const v = await cachedVehicleByPlate(plate);
        if (!v) {
          setError(`${plate.toUpperCase()} n'est pas dans le registre téléchargé.`);
          return;
        }
        vehicleId = v.id;
      }
      const label = CATEGORIES.find((c) => c.value === category)!.label;
      const description = text.trim() || `${label} · gravité ${severity}${place.trim() ? ` · ${place.trim()}` : ""}`;
      await api(
        "/incidents",
        post({
          client_uuid: Crypto.randomUUID(),
          kind: KIND[category],
          vehicle_id: vehicleId,
          description,
          ...(pos ? { lat: pos.lat, lon: pos.lon } : {}),
          details: {
            category,
            severity,
            injured: category === "accident" ? injured : null,
            vehicles_involved: category === "accident" ? involved : null,
            conditions,
            place: place.trim() || null,
            gps_accuracy_m: pos?.accuracy ?? null,
          },
        }),
      );
      invalidate("agent:monthly");
      setSent(true);
    } catch (e) {
      setError(e instanceof OfflineError ? "Réseau requis pour envoyer un signalement. Réessayez dès le retour du réseau." : e instanceof Error ? e.message : "Envoi impossible.");
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <SafeAreaView style={[s.root, { justifyContent: "center", padding: 22 }]}>
        <FadeIn style={s.success}>
          <View style={[s.bigIcon, { backgroundColor: C.okBg }]}>
            <Ionicons name="checkmark" size={36} color={C.ok} />
          </View>
          <Text style={s.successTitle}>Signalement transmis</Text>
          <Text style={s.successText}>
            Il apparaît dans Contrôles sur la plateforme de la Commune{pos ? " et sur la carte des points dangereux" : ""}.
          </Text>
          <Button label="Nouveau signalement" icon="add" onPress={reset} style={{ alignSelf: "stretch" }} />
          <Button label="Retour à l'accueil" variant="ghost" onPress={() => { reset(); router.navigate("/agent"); }} style={{ alignSelf: "stretch" }} />
        </FadeIn>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.root} edges={["top"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={s.wrap} keyboardShouldPersistTaps="handled">
          <ScreenHeader eyebrow="Sur la route" title="Signaler un problème" />

          <Step n={1} title="Quel problème ?">
            <View style={s.grid}>
              {CATEGORIES.map((c) => {
                const on = category === c.value;
                return (
                  <Pressable
                    key={c.value}
                    onPress={() => setCategory(c.value)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    style={[s.cat, on && { borderColor: C.navy, backgroundColor: C.navy }]}
                  >
                    <Ionicons name={c.icon} size={22} color={on ? C.white : C.tealDark} />
                    <Text style={[s.catText, on && { color: C.white }]} numberOfLines={2}>{c.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </Step>

          {category && (
            <FadeIn style={{ gap: 18 }}>
              <Step n={2} title="Gravité">
                <View style={s.row}>
                  {SEVERITIES.map((v) => (
                    <Chip key={v.value} label={v.label} tone={v.tone} selected={severity === v.value} onPress={() => setSeverity(v.value)} />
                  ))}
                </View>
                {category === "accident" && (
                  <View style={{ gap: 10, marginTop: 4 }}>
                    <Text style={s.q}>Y a-t-il des blessés ?</Text>
                    <View style={s.row}>
                      <Chip label="Oui" tone="bad" selected={injured === true} onPress={() => setInjured(true)} />
                      <Chip label="Non" tone="ok" selected={injured === false} onPress={() => setInjured(false)} />
                      <Chip label="Je ne sais pas" selected={injured === null} onPress={() => setInjured(null)} />
                    </View>
                    <Text style={s.q}>Véhicules impliqués</Text>
                    <View style={[s.row, { alignItems: "center" }]}>
                      <Pressable style={s.step} onPress={() => setInvolved((n) => Math.max(1, n - 1))} accessibilityLabel="Moins">
                        <Ionicons name="remove" size={20} color={C.navy} />
                      </Pressable>
                      <Text style={s.count}>{involved}</Text>
                      <Pressable style={s.step} onPress={() => setInvolved((n) => Math.min(20, n + 1))} accessibilityLabel="Plus">
                        <Ionicons name="add" size={20} color={C.navy} />
                      </Pressable>
                    </View>
                  </View>
                )}
              </Step>

              <Step n={3} title="Conditions sur place" hint="Plusieurs choix possibles">
                <View style={s.row}>
                  {CONDITIONS.map((c) => (
                    <Chip key={c.value} label={c.label} icon={c.icon} selected={conditions.includes(c.value)} onPress={() => toggle(c.value)} />
                  ))}
                </View>
              </Step>

              <Step n={4} title="Où ?">
                <View style={s.gps}>
                  <View style={[s.gpsIcon, { backgroundColor: pos ? C.okBg : C.warnBg }]}>
                    {locating ? <ActivityIndicator color={C.tealDark} /> : <Ionicons name={pos ? "location" : "location-outline"} size={20} color={pos ? C.ok : C.warnText} />}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={s.gpsTitle}>{locating ? "Recherche de la position…" : pos ? "Position GPS relevée" : "Position non disponible"}</Text>
                    <Text style={s.gpsSub}>
                      {pos
                        ? `${pos.lat.toFixed(5)}, ${pos.lon.toFixed(5)}${pos.accuracy ? ` · précision ±${Math.round(pos.accuracy)} m` : ""}`
                        : "Autorisez la localisation ou décrivez le lieu ci-dessous."}
                    </Text>
                  </View>
                  <Pressable onPress={() => void locate()} hitSlop={8} accessibilityLabel="Relever la position">
                    <Ionicons name="refresh" size={20} color={C.skyDark} />
                  </Pressable>
                </View>
                <Field icon="navigate-outline" value={place} onChangeText={setPlace} placeholder="Repère : rue, carrefour, fokontany" maxLength={160} />
              </Step>

              <Step n={5} title="Détails" hint="Facultatif">
                <Field icon="car-outline" value={plate} onChangeText={setPlate} autoCapitalize="characters" placeholder="Immatriculation concernée (TMV 1187-A)" />
                <TextInput
                  value={text}
                  onChangeText={setText}
                  multiline
                  maxLength={2000}
                  placeholder="Ce que vous avez constaté"
                  placeholderTextColor="#8A94A6"
                  style={s.text}
                />
              </Step>

              {error && <Banner tone="bad">{error}</Banner>}
              <Button label="Envoyer le signalement" icon="send" onPress={send} loading={busy} />
            </FadeIn>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Step({ n, title, hint, children }: { n: number; title: string; hint?: string; children: ReactNode }) {
  return (
    <View style={s.card}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={s.num}><Text style={s.numText}>{n}</Text></View>
        <Text style={s.stepTitle}>{title}</Text>
        {hint && <Text style={s.hint}>{hint}</Text>}
      </View>
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.canvas },
  wrap: { padding: 18, gap: 18, paddingBottom: 130 },
  card: { backgroundColor: C.white, borderRadius: 24, padding: 16, gap: 14, borderWidth: 1, borderColor: "#E9ECF1", ...SHADOW },
  num: { width: 26, height: 26, borderRadius: 13, backgroundColor: C.tealTint, alignItems: "center", justifyContent: "center" },
  numText: { color: C.tealDark, fontWeight: "800", fontSize: 13 },
  stepTitle: { fontSize: 16, fontWeight: "800", color: C.ink, flex: 1 },
  hint: { fontSize: 12, color: C.muted },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  cat: {
    width: "31.5%", minHeight: 84, borderRadius: 18, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.white,
    alignItems: "center", justifyContent: "center", gap: 6, padding: 8,
  },
  catText: { fontSize: 12, fontWeight: "700", color: C.ink, textAlign: "center" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  q: { fontSize: 13, fontWeight: "700", color: C.ink2 },
  step: { width: 44, height: 44, borderRadius: 14, backgroundColor: C.field, alignItems: "center", justifyContent: "center" },
  count: { minWidth: 36, textAlign: "center", fontSize: 20, fontWeight: "800", color: C.navy },
  gps: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: C.canvas, borderRadius: 16, padding: 12 },
  gpsIcon: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  gpsTitle: { fontSize: 14, fontWeight: "700", color: C.ink },
  gpsSub: { fontSize: 12, color: C.ink2, marginTop: 2 },
  text: { backgroundColor: C.field, borderRadius: 16, padding: 14, minHeight: 100, fontSize: 15, color: C.ink, textAlignVertical: "top" },
  success: { backgroundColor: C.white, borderRadius: 28, padding: 24, gap: 14, alignItems: "center", borderWidth: 1, borderColor: "#E9ECF1", ...SHADOW },
  bigIcon: { width: 76, height: 76, borderRadius: 38, alignItems: "center", justifyContent: "center" },
  successTitle: { fontSize: 22, fontWeight: "800", color: C.navy },
  successText: { fontSize: 14, color: C.ink2, textAlign: "center", lineHeight: 20 },
});
