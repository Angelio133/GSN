import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Banner, Button, FadeIn, Ionicons, ScreenHeader, Segmented } from "@/components/ui";
import { api, OfflineError } from "@/lib/api";
import { flushQueue, pending, type PendingInspection } from "@/lib/offline";
import { C, frDateTime, SHADOW } from "@/lib/theme";
import { useCached } from "@/lib/useCached";

interface Month {
  month: string; // AAAA-MM
  total: number;
  ok: number;
  warning: number;
  offense: number;
  incidents: number;
}

interface Done {
  id: string;
  plate: string;
  result: "ok" | "warning" | "offense";
  notes: string | null;
  performed_at: string;
}

interface Incident {
  id: string;
  plate: string | null;
  kind: "anomaly" | "accident" | "offense";
  description: string;
  status: "open" | "in_progress" | "closed";
  created_at: string;
  details: { category?: string; severity?: string } | null;
}

const LABEL = { ok: "En règle", warning: "Avertissement", offense: "Infraction" } as const;
const FG = { ok: C.okText, warning: C.warnText, offense: C.badText } as const;
const BG = { ok: C.okBg, warning: C.warnBg, offense: C.badBg } as const;
const STATUS = { open: "Ouvert", in_progress: "En cours", closed: "Clos" } as const;
const CATEGORY: Record<string, string> = {
  accident: "Accident", infraction: "Infraction", route_degradee: "Route dégradée", embouteillage: "Embouteillage",
  inondation: "Zone inondée", eclairage: "Sans éclairage", stationnement: "Stationnement dangereux",
  agression: "Agression ou vol", autre: "Autre",
};
const KIND = { accident: "Accident", offense: "Infraction", anomaly: "Anomalie" } as const;

const monthShort = (m: string) =>
  new Date(`${m}-15T12:00:00`).toLocaleDateString("fr-FR", { month: "short" }).replace(".", "");
const monthLong = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });

/** Historique : un graphique de 12 mois sert de filtre ; le détail du mois choisi en dessous. */
export default function History() {
  const monthly = useCached("agent:monthly:12", () => api<Month[]>("/field/monthly?months=12"));
  const months = [...(monthly.data ?? [])].reverse(); // du plus ancien au plus récent
  const [selected, setSelected] = useState<string | null>(null);
  const month = selected ?? months[months.length - 1]?.month ?? null;
  const cur = months.find((m) => m.month === month);

  const [tab, setTab] = useState<"controles" | "signalements">("controles");
  const [list, setList] = useState<{ month: string; inspections: Done[]; incidents: Incident[] } | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [queue, setQueue] = useState<PendingInspection[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const loadList = useCallback(async (m: string) => {
    setListError(null);
    try {
      const [ins, inc] = await Promise.all([
        api<{ items: Done[] }>(`/inspections?month=${m}&page_size=200`),
        api<{ items: Incident[] }>(`/incidents?month=${m}&page_size=200`),
      ]);
      setList({ month: m, inspections: ins.items, incidents: inc.items });
    } catch (e) {
      setListError(e instanceof OfflineError ? "Hors ligne : détail du mois indisponible." : "Chargement impossible.");
    }
  }, []);

  useEffect(() => {
    if (month) void loadList(month);
  }, [month, loadList]);

  useEffect(() => {
    void pending().then(setQueue);
  }, [monthly.data]);

  async function send() {
    setBusy(true);
    setMsg(null);
    try {
      const n = await flushQueue();
      setMsg(n ? `${n} contrôle(s) transmis.` : "Rien à envoyer.");
      void monthly.reload();
    } catch (e) {
      setMsg(e instanceof OfflineError ? "Toujours hors ligne : réessayez plus tard." : "Envoi impossible.");
    }
    setQueue(await pending());
    setBusy(false);
  }

  const max = Math.max(1, ...months.map((m) => m.total + m.incidents));
  const loaded = list && list.month === month;

  return (
    <SafeAreaView style={s.root} edges={["top"]}>
      <ScrollView
        contentContainerStyle={s.wrap}
        refreshControl={<RefreshControl refreshing={monthly.refreshing} onRefresh={() => { void monthly.reload(); if (month) void loadList(month); }} />}
      >
        <ScreenHeader eyebrow="Mes contrôles" title="Historique" />

        {queue.length > 0 && (
          <View style={s.card}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Ionicons name="cloud-upload-outline" size={18} color={C.warnText} />
              <Text style={s.cardTitle}>{queue.length} contrôle(s) en attente d'envoi</Text>
            </View>
            {queue.map((q) => (
              <Text key={q.client_uuid} style={s.sub}>
                {q.plate} · {frDateTime(q.performed_at)} · {LABEL[q.result]}{q.error ? ` · refusé : ${q.error}` : ""}
              </Text>
            ))}
            {queue.some((q) => !q.error) && <Button label="Envoyer maintenant" icon="send" onPress={send} loading={busy} />}
            {msg && <Banner tone="info">{msg}</Banner>}
          </View>
        )}

        {/* Graphique 12 mois : appuyer sur un mois le sélectionne */}
        <FadeIn style={s.card}>
          <Text style={s.cardTitle}>Activité sur 12 mois</Text>
          {!monthly.data ? (
            monthly.error ? <Text style={s.sub}>{monthly.error}</Text> : <ActivityIndicator color={C.tealDark} />
          ) : (
            <View style={s.chart}>
              {months.map((m) => {
                const on = m.month === month;
                const h = ((m.total + m.incidents) / max) * 96;
                return (
                  <Pressable
                    key={m.month}
                    onPress={() => setSelected(m.month)}
                    style={s.barCol}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={`${monthLong(m.month)} : ${m.total} contrôles, ${m.incidents} signalements`}
                  >
                    <View style={[s.barTrack, on && { backgroundColor: C.tealTint }]}>
                      <View style={{ height: Math.max(h, m.total + m.incidents ? 4 : 0), width: "100%", borderRadius: 6, backgroundColor: on ? C.navy : "#C9D3E3" }} />
                    </View>
                    <Text style={[s.barLabel, on && { color: C.navy, fontWeight: "800" }]}>{monthShort(m.month)}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </FadeIn>

        {cur && (
          <FadeIn key={cur.month} style={s.card}>
            <Text style={s.monthTitle}>{monthLong(cur.month)}</Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Mini value={cur.total} label="Contrôles" color={C.navy} bg={C.skyTint} />
              <Mini value={cur.ok} label="En règle" color={C.okText} bg={C.okBg} />
              <Mini value={cur.warning} label="Avertis." color={C.warnText} bg={C.warnBg} />
              <Mini value={cur.offense} label="Infractions" color={C.badText} bg={C.badBg} />
            </View>
            {cur.total > 0 && (
              <View style={s.stack}>
                {(["ok", "warning", "offense"] as const).map((k) =>
                  cur[k] > 0 ? <View key={k} style={{ flex: cur[k], backgroundColor: FG[k], borderRadius: 4 }} /> : null,
                )}
              </View>
            )}
            <Text style={s.sub}>
              {cur.incidents} signalement(s) ce mois-ci. Ces données servent à anticiper les zones à risque.
            </Text>
          </FadeIn>
        )}

        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: "controles", label: `Contrôles${loaded ? ` (${list!.inspections.length})` : ""}`, icon: "checkmark-done-outline" },
            { value: "signalements", label: `Signalements${loaded ? ` (${list!.incidents.length})` : ""}`, icon: "flag-outline" },
          ]}
        />

        {listError && <Banner tone="warn">{listError}</Banner>}
        {!loaded && !listError && <ActivityIndicator color={C.tealDark} />}

        {loaded && tab === "controles" && (
          <View style={s.card}>
            {list!.inspections.length === 0 && <Text style={s.sub}>Aucun contrôle ce mois-ci.</Text>}
            {list!.inspections.map((d, i) => (
              <View key={d.id} style={[s.row, i > 0 && s.sep]}>
                <View style={{ flex: 1 }}>
                  <Text style={s.plate}>{d.plate}</Text>
                  <Text style={s.sub} numberOfLines={1}>{frDateTime(d.performed_at)}{d.notes ? ` · ${d.notes}` : ""}</Text>
                </View>
                <View style={[s.badge, { backgroundColor: BG[d.result] }]}>
                  <Text style={[s.badgeText, { color: FG[d.result] }]}>{LABEL[d.result]}</Text>
                </View>
              </View>
            ))}
          </View>
        )}

        {loaded && tab === "signalements" && (
          <View style={s.card}>
            {list!.incidents.length === 0 && <Text style={s.sub}>Aucun signalement ce mois-ci.</Text>}
            {list!.incidents.map((d, i) => (
              <View key={d.id} style={[s.row, i > 0 && s.sep]}>
                <View style={{ flex: 1 }}>
                  <Text style={s.plate}>
                    {d.details?.category ? CATEGORY[d.details.category] ?? KIND[d.kind] : KIND[d.kind]}
                    {d.plate ? ` · ${d.plate}` : ""}
                  </Text>
                  <Text style={s.sub} numberOfLines={1}>{frDateTime(d.created_at)} · {d.description}</Text>
                </View>
                <View style={[s.badge, { backgroundColor: d.status === "closed" ? C.soft : C.warnBg }]}>
                  <Text style={[s.badgeText, { color: d.status === "closed" ? C.ink2 : C.warnText }]}>{STATUS[d.status]}</Text>
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Mini({ value, label, color, bg }: { value: number; label: string; color: string; bg: string }) {
  return (
    <View style={[s.mini, { backgroundColor: bg }]}>
      <Text style={[s.miniValue, { color }]}>{value}</Text>
      <Text style={s.miniLabel} numberOfLines={1}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.canvas },
  wrap: { padding: 18, gap: 16, paddingBottom: 130 },
  card: { backgroundColor: C.white, borderRadius: 24, padding: 16, gap: 12, borderWidth: 1, borderColor: "#E9ECF1", ...SHADOW },
  cardTitle: { fontSize: 15, fontWeight: "800", color: C.ink },
  monthTitle: { fontSize: 18, fontWeight: "800", color: C.navy, textTransform: "capitalize" },
  chart: { flexDirection: "row", alignItems: "flex-end", gap: 4, height: 130 },
  barCol: { flex: 1, alignItems: "center", gap: 6 },
  barTrack: { width: "100%", height: 100, borderRadius: 8, justifyContent: "flex-end", padding: 2 },
  barLabel: { fontSize: 10, color: C.muted, fontWeight: "600" },
  mini: { flex: 1, borderRadius: 14, paddingVertical: 10, alignItems: "center", gap: 2 },
  miniValue: { fontSize: 20, fontWeight: "800" },
  miniLabel: { fontSize: 11, color: C.ink2, fontWeight: "600" },
  stack: { flexDirection: "row", height: 10, gap: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10 },
  sep: { borderTopWidth: 1, borderTopColor: C.soft },
  plate: { fontWeight: "800", fontSize: 15, color: C.ink },
  sub: { color: C.muted, fontSize: 12, marginTop: 2, lineHeight: 17 },
  badge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  badgeText: { fontSize: 12, fontWeight: "700" },
});
