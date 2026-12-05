import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Banner, Button, Card, Eyebrow, FadeIn, Ionicons } from "@/components/ui";
import { api, OfflineError } from "@/lib/api";
import { cachedVehicle, flushQueue, queueInspection, type CachedVehicle, type InspectionResult } from "@/lib/offline";
import { currentPosition } from "@/lib/location";
import { C, DOC_LABEL, DOC_STATUS, frDate, frDateTime, OVERALL } from "@/lib/theme";
import { invalidate } from "@/lib/useCached";

type Last = { result: InspectionResult; notes: string | null; performed_at: string } | null;

interface Detail {
  plate: string;
  vehicle_type: string;
  zone: string | null;
  owner: { full_name: string } | null;
  driver: { full_name: string } | null;
  compliance: CachedVehicle["compliance"];
}

const CHOICES: { value: InspectionResult; label: string }[] = [
  { value: "ok", label: "En règle" },
  { value: "warning", label: "Avertir" },
  { value: "offense", label: "Infraction" },
];

export default function Result() {
  const { vehicleId, qr, t } = useLocalSearchParams<{ vehicleId?: string; qr: string; t?: string }>();
  const router = useRouter();
  const [v, setV] = useState<Detail | null>(null);
  const [last, setLast] = useState<Last>(null);
  const [source, setSource] = useState<"online" | "cache" | null>(null);
  const [loading, setLoading] = useState(true);
  const [choice, setChoice] = useState<InspectionResult | null>(null);
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    // L'écran reste monté entre deux contrôles : on repart de zéro à chaque ouverture
    setV(null);
    setLast(null);
    setSource(null);
    setChoice(null);
    setNotes("");
    setDone(null);
    setLoading(true);
    if (!vehicleId) {
      setLoading(false);
      return;
    }
    (async () => {
      try {
        const d = await api<Detail & { compliance_detail: CachedVehicle["compliance"] }>(`/vehicles/${vehicleId}`);
        setV({ ...d, compliance: d.compliance_detail });
        setSource("online");
        const hist = await api<Last[]>(`/vehicles/${vehicleId}/inspections`).catch(() => []);
        setLast(hist[0] ?? null);
      } catch (e) {
        const c = await cachedVehicle(vehicleId);
        if (c) {
          setV({ ...c, owner: c.owner ? { full_name: c.owner } : null, driver: c.driver ? { full_name: c.driver } : null });
          setSource("cache");
        } else if (!(e instanceof OfflineError)) setDone(e instanceof Error ? e.message : "Véhicule introuvable");
      } finally {
        setLoading(false);
      }
    })();
  }, [vehicleId, t]);

  async function save() {
    if (!choice || !vehicleId || !v) return;
    setSaving(true);
    const pos = await currentPosition(3000, false); // position si déjà autorisée, sans bloquer le contrôle
    await queueInspection({ id: vehicleId, plate: v.plate }, choice, notes.trim() || null, pos);
    invalidate("agent:monthly");
    try {
      await flushQueue();
      setDone("Contrôle enregistré et transmis.");
    } catch {
      setDone("Contrôle enregistré sur le téléphone. Il sera envoyé dès le retour du réseau.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <View style={s.center}><ActivityIndicator color={C.navy} /></View>;
  }

  if (qr === "invalid" || (!v && !done)) {
    return (
      <SafeAreaView style={[s.root, { padding: 20, gap: 14, justifyContent: "center" }]}>
        <View style={[s.verdict, { backgroundColor: C.bad }]}>
          <Text style={s.verdictTitle}>{qr === "invalid" ? "QR non authentique" : "Véhicule inconnu"}</Text>
          <Text style={s.verdictSub}>
            {qr === "invalid" ? "La signature ne correspond pas : QR falsifié ou abîmé." : "Ce véhicule n'est pas dans le registre téléchargé."}
          </Text>
        </View>
        <Button label="Saisir l'immatriculation" icon="keypad-outline" onPress={() => router.replace({ pathname: "/agent/scan", params: { mode: "plate" } })} />
        <Button label="Signaler un problème" variant="outline" icon="warning-outline" onPress={() => router.replace("/agent/report")} />
      </SafeAreaView>
    );
  }

  if (done) {
    return (
      <SafeAreaView style={[s.root, { padding: 22, justifyContent: "center" }]}>
        <FadeIn style={s.doneCard}>
          <View style={[s.doneIcon, { backgroundColor: done.startsWith("Contrôle") ? C.okBg : C.badBg }]}>
            <Ionicons name={done.startsWith("Contrôle") ? "checkmark" : "close"} size={36} color={done.startsWith("Contrôle") ? C.ok : C.bad} />
          </View>
          <Text style={{ fontSize: 15, color: C.ink, textAlign: "center", lineHeight: 21, fontWeight: "600" }}>{done}</Text>
          <Button label="Contrôler un autre véhicule" icon="qr-code-outline" onPress={() => router.replace("/agent/scan")} style={{ alignSelf: "stretch" }} />
          <Button label="Retour à l'accueil" variant="ghost" onPress={() => router.replace("/agent")} style={{ alignSelf: "stretch" }} />
        </FadeIn>
      </SafeAreaView>
    );
  }

  const d = v!;
  const o = OVERALL[d.compliance.overall];

  return (
    <SafeAreaView style={s.root} edges={["top"]}>
      <ScrollView contentContainerStyle={{ paddingBottom: 190 }}>
        <View style={s.header}>
          <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Retour" style={s.back}>
            <Ionicons name="chevron-back" size={22} color={C.navy} />
          </Pressable>
          <Text style={s.meta}>
            {d.vehicle_type === "bajaja" ? "Bajaja" : "Cyclo-pousse"} · {d.zone ?? "quartier inconnu"}
          </Text>
          <Text style={s.plate}>{d.plate}</Text>
          {qr === "valid" && (
            <View style={s.qrBadge}>
              <Ionicons name="shield-checkmark" size={13} color={C.okText} />
              <Text style={s.qrOk}>QR authentique</Text>
            </View>
          )}
          {qr === "manual" && <Text style={s.qrInfo}>Recherche par immatriculation</Text>}
        </View>

        <View style={{ paddingHorizontal: 16, marginTop: -44, gap: 12 }}>
          {qr === "revoked" && <Banner tone="bad">QR révoqué : un nouveau QR a été émis pour ce véhicule. Celui-ci peut être volé ou copié.</Banner>}

          <Card style={s.verdictCard}>
            <View style={[s.verdictIcon, { backgroundColor: o.bg }]}>
              <View style={{ width: 14, height: 14, borderRadius: 14, backgroundColor: o.solid }} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[s.verdictLabel, { color: o.fg }]}>{o.label}</Text>
              <Text style={{ color: C.ink2, fontSize: 13 }}>
                {source === "cache" ? "Données du registre téléchargé" : "Données du serveur à l'instant"}
              </Text>
            </View>
          </Card>

          <Card style={{ paddingVertical: 4 }}>
            {d.compliance.items.map((it, i) => (
              <View key={it.doc_type} style={[s.doc, i > 0 && { borderTopWidth: 1, borderTopColor: "#F0F2F5" }]}>
                <View style={[s.bar, { backgroundColor: DOC_STATUS[it.status].bar }]} />
                <View style={{ flex: 1 }}>
                  <Text style={s.docName}>{DOC_LABEL[it.doc_type]}</Text>
                  <Text style={{ fontSize: 12, color: DOC_STATUS[it.status].fg, fontWeight: "600" }}>
                    {DOC_STATUS[it.status].label}
                    {it.expires_at ? ` · ${frDate(it.expires_at)}` : ""}
                  </Text>
                </View>
              </View>
            ))}
          </Card>

          <Card style={{ gap: 10 }}>
            <Row k="Propriétaire" v={d.owner?.full_name ?? "—"} />
            <Row k="Conducteur" v={d.driver?.full_name ?? "Non associé"} warn={!d.driver} />
            <Row k="Dernier contrôle" v={last ? `${frDateTime(last.performed_at)} · ${CHOICES.find((c) => c.value === last.result)?.label}` : "Aucun"} />
          </Card>

          <Eyebrow>Décision de l'agent</Eyebrow>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {CHOICES.map((c) => (
              <Pressable
                key={c.value}
                onPress={() => setChoice(c.value)}
                accessibilityRole="radio"
                accessibilityState={{ selected: choice === c.value }}
                style={[s.choice, choice === c.value && { backgroundColor: C.navy, borderColor: C.navy }]}
              >
                <Text style={{ fontWeight: "700", color: choice === c.value ? C.white : C.ink }}>{c.label}</Text>
              </Pressable>
            ))}
          </View>
          {choice && choice !== "ok" && (
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Motif (ex. autorisation expirée)"
              placeholderTextColor="#8A94A6"
              multiline
              style={s.notes}
            />
          )}
        </View>
      </ScrollView>

      <View style={s.footer}>
        <Button label="Enregistrer le contrôle" variant="teal" onPress={save} disabled={!choice} loading={saving} />
      </View>
    </SafeAreaView>
  );
}

function Row({ k, v, warn }: { k: string; v: string; warn?: boolean }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 12 }}>
      <Text style={{ color: C.muted, fontSize: 13 }}>{k}</Text>
      <Text style={{ fontSize: 13, fontWeight: "700", color: warn ? C.warnText : C.ink, flexShrink: 1, textAlign: "right" }}>{v}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.canvas },
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: C.canvas },
  header: { backgroundColor: C.white, paddingHorizontal: 20, paddingTop: 8, paddingBottom: 64, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, borderBottomWidth: 1, borderColor: "#E9ECF1" },
  back: { width: 44, height: 44, borderRadius: 44, borderWidth: 1, borderColor: C.line, backgroundColor: C.white, alignItems: "center", justifyContent: "center" },
  meta: { color: C.tealDark, fontSize: 13, fontWeight: "700", marginTop: 16 },
  plate: { color: C.navy, fontSize: 34, fontWeight: "800", letterSpacing: 1, marginTop: 2 },
  qrBadge: { flexDirection: "row", alignItems: "center", gap: 5, alignSelf: "flex-start", backgroundColor: C.okBg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, marginTop: 8 },
  qrOk: { color: C.okText, fontSize: 12, fontWeight: "700" },
  qrInfo: { color: C.ink2, fontSize: 12, fontWeight: "600", marginTop: 8 },
  doneCard: { backgroundColor: C.white, borderRadius: 28, padding: 24, gap: 14, alignItems: "center", borderWidth: 1, borderColor: "#E9ECF1" },
  doneIcon: { width: 76, height: 76, borderRadius: 38, alignItems: "center", justifyContent: "center" },
  verdictCard: { flexDirection: "row", alignItems: "center", gap: 14, shadowColor: C.navy, shadowOpacity: 0.1, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 4 },
  verdictIcon: { width: 52, height: 52, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  verdictLabel: { fontSize: 20, fontWeight: "800" },
  verdict: { borderRadius: 22, padding: 20, gap: 6 },
  verdictTitle: { color: C.white, fontSize: 20, fontWeight: "800" },
  verdictSub: { color: "#FBE3DF", fontSize: 14 },
  doc: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  bar: { width: 6, height: 32, borderRadius: 4 },
  docName: { fontSize: 14, fontWeight: "700", color: C.ink },
  choice: { flex: 1, minHeight: 56, borderRadius: 16, borderWidth: 1.5, borderColor: "#E3E7EC", backgroundColor: C.white, alignItems: "center", justifyContent: "center" },
  notes: { backgroundColor: C.white, borderRadius: 16, padding: 14, minHeight: 80, fontSize: 15, color: C.ink, textAlignVertical: "top" },
  footer: { position: "absolute", left: 16, right: 16, bottom: 108 },
});
