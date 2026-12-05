import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Banner, Button, FadeIn, Field, Ionicons, ScreenHeader } from "@/components/ui";
import { api, ApiError, OfflineError, post } from "@/lib/api";
import { C, frDate, SHADOW } from "@/lib/theme";
import { invalidate, useCached } from "@/lib/useCached";

interface Cert {
  status: "valid" | "expiring" | "expired" | "unpaid" | "missing";
  number: string | null;
  expires_at: string | null;
}
interface Row {
  vehicle_id: string;
  plate: string;
  vehicle_type: "bajaja" | "cyclo_pousse";
  driver: { id: string; full_name: string; phone: string | null; cin: string | null; since: string | null; certificate: Cert } | null;
}

const CERT: Record<Cert["status"], { label: string; fg: string; bg: string }> = {
  valid: { label: "Certificat valide", fg: C.okText, bg: C.okBg },
  expiring: { label: "Certificat bientôt expiré", fg: C.warnText, bg: C.warnBg },
  expired: { label: "Certificat expiré", fg: C.badText, bg: C.badBg },
  unpaid: { label: "Certificat impayé", fg: C.badText, bg: C.badBg },
  missing: { label: "Sans certificat", fg: C.badText, bg: C.badBg },
};

type Sheet = { mode: "assign"; row: Row } | { mode: "phone"; row: Row } | null;

const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");
const maskCin = (c: string | null) => (c ? `CIN •••• ${c.replace(/\s/g, "").slice(-4)}` : "CIN non renseigné");

function message(e: unknown): string {
  if (e instanceof OfflineError) return "Réseau requis pour cette action.";
  if (e instanceof ApiError) return e.message;
  return "Action impossible.";
}

/** Conducteurs : le propriétaire confie chaque véhicule à un conducteur certifié par la Commune. */
export default function Drivers() {
  const q = useCached("owner:drivers", () => api<Row[]>("/me/drivers"));
  const [sheet, setSheet] = useState<Sheet>(null);
  const [cin, setCin] = useState("");
  const [certNo, setCertNo] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  function openAssign(row: Row) {
    setCin("");
    setCertNo("");
    setError(null);
    setSheet({ mode: "assign", row });
  }

  function openPhone(row: Row) {
    setPhone(row.driver?.phone ?? "");
    setError(null);
    setSheet({ mode: "phone", row });
  }

  async function submit() {
    if (!sheet) return;
    setBusy(true);
    setError(null);
    try {
      if (sheet.mode === "assign") {
        const r = await api<{ status: string; driver?: { full_name: string } }>(
          `/me/vehicles/${sheet.row.vehicle_id}/driver`,
          post({ cin: cin.trim(), certificate_number: certNo.trim() || undefined }),
        );
        setDone(r.status === "unchanged" ? "Ce conducteur conduit déjà ce véhicule." : `${r.driver?.full_name} conduit maintenant ${sheet.row.plate}.`);
      } else {
        await api(`/me/drivers/${sheet.row.driver!.id}`, { method: "PATCH", body: JSON.stringify({ phone: phone.trim() }) });
        setDone("Téléphone mis à jour.");
      }
      setSheet(null);
      invalidate("owner:");
      void q.reload();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  function remove(row: Row) {
    Alert.alert("Retirer le conducteur", `${row.driver?.full_name} ne conduira plus ${row.plate}. Le véhicule ne sera plus conforme tant qu'aucun conducteur n'est associé.`, [
      { text: "Annuler", style: "cancel" },
      {
        text: "Retirer",
        style: "destructive",
        onPress: async () => {
          try {
            await api(`/me/vehicles/${row.vehicle_id}/driver`, { method: "DELETE" });
            setDone(`Conducteur retiré de ${row.plate}.`);
            invalidate("owner:");
            void q.reload();
          } catch (e) {
            setDone(message(e));
          }
        },
      },
    ]);
  }

  const rows = q.data ?? [];

  return (
    <SafeAreaView style={s.root} edges={["top"]}>
      <ScrollView contentContainerStyle={s.wrap} refreshControl={<RefreshControl refreshing={q.refreshing} onRefresh={q.reload} />}>
        <ScreenHeader eyebrow="Mpitondra fiara" title="Mes conducteurs" />

        <View style={s.info}>
          <Ionicons name="ribbon-outline" size={20} color={C.skyDark} />
          <Text style={s.infoText}>
            Seuls les conducteurs <Text style={{ fontWeight: "800" }}>certifiés par la Commune</Text> (certificat de capacité) peuvent conduire vos
            véhicules. L'enregistrement d'un nouveau bajaja ou cyclo-pousse et la remise du QR code se font à la Commune.
          </Text>
        </View>

        {done && <Banner tone="ok">{done}</Banner>}
        {q.error && <Banner tone="warn">{q.error}</Banner>}
        {!q.data && !q.error && <ActivityIndicator color={C.tealDark} style={{ marginTop: 30 }} />}

        {rows.map((r, i) => (
          <FadeIn key={r.vehicle_id} delay={i * 50} style={s.card}>
            <View style={s.cardHead}>
              <View style={[s.typeIcon, { backgroundColor: r.vehicle_type === "bajaja" ? C.tealTint : C.skyTint }]}>
                <Ionicons name={r.vehicle_type === "bajaja" ? "car-outline" : "bicycle-outline"} size={18} color={r.vehicle_type === "bajaja" ? C.tealDark : C.navy} />
              </View>
              <Text style={s.plate}>{r.plate}</Text>
              <Text style={s.type}>{r.vehicle_type === "bajaja" ? "Bajaja" : "Cyclo-pousse"}</Text>
            </View>

            {r.driver ? (
              <>
                <View style={s.driver}>
                  <View style={s.avatar}><Text style={s.avatarText}>{initials(r.driver.full_name)}</Text></View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={s.name}>{r.driver.full_name}</Text>
                    <Text style={s.sub}>{maskCin(r.driver.cin)} · {r.driver.phone ?? "téléphone non renseigné"}</Text>
                    {r.driver.since && <Text style={s.sub}>Conduit depuis le {frDate(r.driver.since)}</Text>}
                  </View>
                </View>
                <View style={[s.cert, { backgroundColor: CERT[r.driver.certificate.status].bg }]}>
                  <Ionicons name="ribbon" size={14} color={CERT[r.driver.certificate.status].fg} />
                  <Text style={{ color: CERT[r.driver.certificate.status].fg, fontWeight: "700", fontSize: 12 }}>
                    {CERT[r.driver.certificate.status].label}
                    {r.driver.certificate.expires_at ? ` · jusqu'au ${frDate(r.driver.certificate.expires_at)}` : ""}
                  </Text>
                </View>
                <View style={s.actions}>
                  <Action icon="swap-horizontal" label="Changer" onPress={() => openAssign(r)} />
                  <Action icon="call-outline" label="Téléphone" onPress={() => openPhone(r)} />
                  <Action icon="person-remove-outline" label="Retirer" danger onPress={() => remove(r)} />
                </View>
              </>
            ) : (
              <>
                <Banner tone="warn">Aucun conducteur : le véhicule ne peut pas circuler en règle.</Banner>
                <Button label="Ajouter un conducteur certifié" icon="person-add-outline" onPress={() => openAssign(r)} />
              </>
            )}
          </FadeIn>
        ))}
      </ScrollView>

      <Modal visible={sheet !== null} transparent animationType="slide" onRequestClose={() => setSheet(null)}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <Pressable style={s.backdrop} onPress={() => setSheet(null)} />
          <View style={s.sheet}>
            <View style={s.grab} />
            {sheet?.mode === "assign" ? (
              <>
                <Text style={s.sheetTitle}>Conducteur de {sheet.row.plate}</Text>
                <Text style={s.sheetText}>
                  Saisissez le numéro de CIN d'un conducteur certifié à la Commune. Son certificat de capacité doit être valide.
                </Text>
                <Field label="Numéro de CIN" icon="card-outline" value={cin} onChangeText={setCin} keyboardType="number-pad" placeholder="501 011 012 345" autoFocus />
                <Field label="Numéro du certificat (facultatif)" icon="ribbon-outline" value={certNo} onChangeText={setCertNo} autoCapitalize="characters" placeholder="Pour une vérification renforcée" />
              </>
            ) : sheet?.mode === "phone" ? (
              <>
                <Text style={s.sheetTitle}>Téléphone de {sheet.row.driver?.full_name}</Text>
                <Field label="Numéro de téléphone" icon="call-outline" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="034 00 000 00" autoFocus />
              </>
            ) : null}
            {error && <Banner tone="bad">{error}</Banner>}
            <Button
              label={sheet?.mode === "phone" ? "Enregistrer" : "Vérifier et confier le véhicule"}
              icon="checkmark"
              onPress={submit}
              loading={busy}
              disabled={sheet?.mode === "phone" ? phone.trim().length < 6 : cin.replace(/\s/g, "").length < 6}
            />
            <Button label="Annuler" variant="ghost" onPress={() => setSheet(null)} />
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

function Action({ icon, label, onPress, danger }: { icon: "swap-horizontal" | "call-outline" | "person-remove-outline"; label: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.action, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={17} color={danger ? C.badText : C.navy} />
      <Text style={{ fontSize: 13, fontWeight: "700", color: danger ? C.badText : C.navy }}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.canvas },
  wrap: { padding: 18, gap: 16, paddingBottom: 130 },
  info: { flexDirection: "row", gap: 10, backgroundColor: C.skyTint, borderRadius: 18, padding: 14 },
  infoText: { flex: 1, color: C.skyDark, fontSize: 13, lineHeight: 19 },
  card: { backgroundColor: C.white, borderRadius: 24, padding: 16, gap: 12, borderWidth: 1, borderColor: "#E9ECF1", ...SHADOW },
  cardHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  typeIcon: { width: 34, height: 34, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  plate: { fontSize: 17, fontWeight: "800", color: C.ink, flex: 1 },
  type: { fontSize: 12, color: C.muted, fontWeight: "600" },
  driver: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: C.navy, alignItems: "center", justifyContent: "center" },
  avatarText: { color: C.white, fontWeight: "800", fontSize: 15 },
  name: { fontSize: 16, fontWeight: "800", color: C.ink },
  sub: { fontSize: 12, color: C.ink2 },
  cert: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  actions: { flexDirection: "row", gap: 8 },
  action: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 42, borderRadius: 14, backgroundColor: C.field },
  backdrop: { flex: 1, backgroundColor: "rgba(15,31,61,0.35)" },
  sheet: { backgroundColor: C.white, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: 34, gap: 14 },
  grab: { alignSelf: "center", width: 44, height: 5, borderRadius: 3, backgroundColor: C.line },
  sheetTitle: { fontSize: 20, fontWeight: "800", color: C.navy },
  sheetText: { fontSize: 13, color: C.ink2, lineHeight: 19 },
});
