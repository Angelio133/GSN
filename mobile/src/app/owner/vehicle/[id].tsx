import { useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Banner, Button, Card, Eyebrow, Ionicons, OverallPill } from "@/components/ui";
import { api } from "@/lib/api";
import { useCached } from "@/lib/useCached";
import { C, DOC_LABEL, DOC_STATUS, frDate, frDateTime, type DocStatus, type Overall } from "@/lib/theme";

interface Detail {
  plate: string;
  vehicle_type: string;
  zone: string | null;
  driver: { full_name: string } | null;
  compliance_detail: { overall: Overall; items: { doc_type: string; status: DocStatus; expires_at: string | null }[] };
  documents: { id: string; doc_type: string; number: string | null; expires_at: string | null; paid: boolean; amount_due: string | null }[];
}
interface Insp {
  id: string;
  result: "ok" | "warning" | "offense";
  notes: string | null;
  performed_at: string;
}
const RES = { ok: "En règle", warning: "Avertissement", offense: "Infraction" } as const;

export default function OwnerVehicle() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const q = useCached(`owner:vehicle:${id}`, async () => {
    const [v, i] = await Promise.all([api<Detail>(`/me/vehicles/${id}`), api<Insp[]>(`/me/vehicles/${id}/inspections`)]);
    return { v, i };
  });
  const d = q.data?.v ?? null;
  const insp = q.data?.i ?? [];
  const error = d ? null : q.error;

  if (error) return <SafeAreaView style={[s.root, { padding: 16 }]}><Banner tone="bad">{error}</Banner></SafeAreaView>;
  if (!d) return <View style={[s.root, { alignItems: "center", justifyContent: "center" }]}><ActivityIndicator color={C.navy} /></View>;

  const unpaid = d.documents.filter((x) => !x.paid);

  return (
    <SafeAreaView style={s.root} edges={["top"]}>
      <ScrollView contentContainerStyle={s.wrap}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={s.back}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Ionicons name="chevron-back" size={18} color={C.skyDark} />
            <Text style={{ color: C.skyDark, fontWeight: "700" }}>Mes véhicules</Text>
          </View>
        </Pressable>

        <View style={s.head}>
          <Text style={{ color: C.ink2, fontSize: 13 }}>
            {d.vehicle_type === "bajaja" ? "Bajaja" : "Cyclo-pousse"} · {d.zone ?? "—"}
          </Text>
          <Text style={s.plate}>{d.plate}</Text>
          <View style={{ marginTop: 10 }}>
            <OverallPill value={d.compliance_detail.overall} />
          </View>
        </View>

        {unpaid.map((u) => (
          <Banner key={u.id} tone="bad">
            {DOC_LABEL[u.doc_type]} impayée
            {u.amount_due ? ` : ${Number(u.amount_due).toLocaleString("fr-FR")} Ar` : ""}. À régler auprès de la Commune.
          </Banner>
        ))}

        <Card style={{ paddingVertical: 4 }}>
          {d.compliance_detail.items.map((it, i) => (
            <View key={it.doc_type} style={[s.doc, i > 0 && { borderTopWidth: 1, borderTopColor: "#F0F2F5" }]}>
              <View style={[s.bar, { backgroundColor: DOC_STATUS[it.status].bar }]} />
              <View style={{ flex: 1 }}>
                <Text style={s.docName}>{DOC_LABEL[it.doc_type]}</Text>
                <Text style={{ fontSize: 12, color: DOC_STATUS[it.status].fg, fontWeight: "600" }}>
                  {DOC_STATUS[it.status].label}{it.expires_at ? ` · échéance ${frDate(it.expires_at)}` : ""}
                </Text>
              </View>
            </View>
          ))}
        </Card>

        <Button label="Suivre sur la carte" icon="map-outline" variant="teal"
                onPress={() => router.navigate({ pathname: "/owner/map", params: { focus: id } })} />

        <Card style={{ gap: 8 }}>
          <Eyebrow>Conducteur</Eyebrow>
          <Text style={{ fontSize: 16, fontWeight: "700", color: d.driver ? C.ink : C.warnText }}>
            {d.driver?.full_name ?? "Aucun conducteur déclaré"}
          </Text>
          <Pressable onPress={() => router.navigate("/owner/drivers")} accessibilityRole="button">
            <Text style={{ color: C.skyDark, fontWeight: "700", fontSize: 13 }}>
              {d.driver ? "Changer de conducteur ›" : "Ajouter un conducteur certifié ›"}
            </Text>
          </Pressable>
        </Card>

        <Card style={{ gap: 8 }}>
          <Eyebrow>Contrôles récents</Eyebrow>
          {insp.length === 0 && <Text style={{ color: C.ink2 }}>Aucun contrôle enregistré.</Text>}
          {insp.map((x) => (
            <View key={x.id} style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
              <Text style={{ color: C.ink2, flex: 1 }} numberOfLines={2}>{frDateTime(x.performed_at)}{x.notes ? ` · ${x.notes}` : ""}</Text>
              <Text style={{ fontWeight: "700", color: x.result === "ok" ? C.okText : x.result === "warning" ? C.warnText : C.badText }}>{RES[x.result]}</Text>
            </View>
          ))}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.canvas },
  wrap: { padding: 16, gap: 12, paddingBottom: 120 },
  back: { minHeight: 36, justifyContent: "center" },
  head: { backgroundColor: C.white, borderRadius: 26, padding: 20, borderWidth: 1, borderColor: "#E9ECF1", borderLeftWidth: 6, borderLeftColor: C.tealDark },
  plate: { color: C.navy, fontSize: 30, fontWeight: "800", marginTop: 2, letterSpacing: 0.5 },
  doc: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 },
  bar: { width: 6, height: 32, borderRadius: 4 },
  docName: { fontSize: 14, fontWeight: "700", color: C.ink },
});
