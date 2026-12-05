import { CameraView, useCameraPermissions } from "expo-camera";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { SyncPill } from "@/components/SyncPill";
import { Banner, Button, FadeIn, Field, Ionicons, ScreenHeader, Segmented } from "@/components/ui";
import { api, post } from "@/lib/api";
import { cachedVehicle, cachedVehicleByPlate, meta, refreshSnapshot } from "@/lib/offline";
import { verifyQrOffline } from "@/lib/qr";
import { C, SHADOW } from "@/lib/theme";
import { useSync } from "@/lib/useSync";

type Mode = "qr" | "plate";

/** Contrôle : l'agent choisit de scanner le QR du véhicule ou de saisir son immatriculation. */
export default function Scan() {
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: string }>();
  const [mode, setMode] = useState<Mode>(params.mode === "plate" ? "plate" : "qr");
  const [focused, setFocused] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const [plate, setPlate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const { sync, synchronize } = useSync();
  const locked = useRef(false);

  // Arrivée depuis un autre écran avec ?mode=plate (ex. QR illisible)
  useEffect(() => {
    if (params.mode === "plate" || params.mode === "qr") setMode(params.mode);
  }, [params.mode]);

  useFocusEffect(
    useCallback(() => {
      locked.current = false;
      setError(null);
      setFocused(true);
      return () => setFocused(false); // caméra coupée quand l'écran n'est pas affiché
    }, []),
  );

  function open(vehicleId: string, qr: "valid" | "revoked" | "unknown" | "manual") {
    router.push({ pathname: "/agent/result", params: { vehicleId, qr, t: String(Date.now()) } });
  }

  async function onScanned(payload: string) {
    if (locked.current) return;
    locked.current = true;
    setError(null);
    try {
      let key = await meta("public_key");
      if (!key) {
        await refreshSnapshot().catch(() => undefined);
        key = await meta("public_key");
      }
      if (!key) {
        setError("Registre non téléchargé : connectez-vous une fois au réseau.");
        locked.current = false;
        return;
      }
      const claims = verifyQrOffline(payload, key);
      if (!claims) {
        router.push({ pathname: "/agent/result", params: { qr: "invalid", t: String(Date.now()) } });
        return;
      }
      // Vérification en ligne si possible (QR régénéré depuis le dernier téléchargement)
      try {
        const r = await api<{ valid: boolean; reason: string | null }>("/qr/verify", post({ payload }));
        return open(claims.vehicleId, r.valid ? "valid" : r.reason?.includes("révoqué") ? "revoked" : "unknown");
      } catch {
        const v = await cachedVehicle(claims.vehicleId);
        return open(claims.vehicleId, !v ? "unknown" : v.qr_serial === claims.serial ? "valid" : "revoked");
      }
    } catch {
      setError("Lecture impossible, réessayez.");
      locked.current = false;
    }
  }

  async function searchPlate() {
    const q = plate.trim();
    if (q.length < 2) return;
    setError(null);
    setSearching(true);
    try {
      const v = await cachedVehicleByPlate(q);
      if (v) return open(v.id, "manual");
      try {
        const page = await api<{ items: { id: string; plate: string }[] }>(`/vehicles?q=${encodeURIComponent(q)}&page_size=5`);
        const exact = page.items.find((i) => i.plate.toUpperCase() === q.toUpperCase()) ?? page.items[0];
        if (exact) return open(exact.id, "manual");
        setError(`Aucun véhicule ${q.toUpperCase()} dans le registre.`);
      } catch {
        setError(`${q.toUpperCase()} absent du registre téléchargé (hors ligne).`);
      }
    } finally {
      setSearching(false);
    }
  }

  return (
    <SafeAreaView style={s.root} edges={["top"]}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={s.wrap} keyboardShouldPersistTaps="handled">
          <ScreenHeader eyebrow="Contrôle" title="Contrôler un véhicule" />
          <SyncPill sync={sync} onPress={() => void synchronize(true)} />

          <Segmented<Mode>
            value={mode}
            onChange={(m) => {
              setMode(m);
              setError(null);
            }}
            options={[
              { value: "qr", label: "Scanner le QR", icon: "qr-code-outline" },
              { value: "plate", label: "Immatriculation", icon: "keypad-outline" },
            ]}
          />

          {error && <Banner tone="bad">{error}</Banner>}

          {mode === "qr" ? (
            <FadeIn key="qr" style={s.cameraCard}>
              {!permission ? null : !permission.granted ? (
                <View style={{ alignItems: "center", gap: 14, padding: 24 }}>
                  <View style={s.camIcon}>
                    <Ionicons name="camera-outline" size={30} color={C.tealDark} />
                  </View>
                  <Text style={{ color: C.ink, textAlign: "center", fontSize: 15, fontWeight: "600" }}>
                    L'appareil photo sert uniquement à lire les QR des véhicules.
                  </Text>
                  <Button label="Autoriser l'appareil photo" variant="teal" icon="camera" onPress={requestPermission} />
                </View>
              ) : (
                <>
                  <View style={s.frame}>
                    {focused && (
                      <CameraView
                        style={StyleSheet.absoluteFill}
                        facing="back"
                        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                        onBarcodeScanned={(r) => void onScanned(r.data)}
                      />
                    )}
                    <View style={[s.corner, { top: 14, left: 14, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 18 }]} />
                    <View style={[s.corner, { top: 14, right: 14, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 18 }]} />
                    <View style={[s.corner, { bottom: 14, left: 14, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 18 }]} />
                    <View style={[s.corner, { bottom: 14, right: 14, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 18 }]} />
                  </View>
                  <View style={s.hintRow}>
                    <Ionicons name="shield-checkmark-outline" size={16} color={C.tealDark} />
                    <Text style={s.hint}>Visez le QR collé sur le véhicule. Un faux QR est refusé, même hors ligne.</Text>
                  </View>
                </>
              )}
            </FadeIn>
          ) : (
            <FadeIn key="plate" style={s.plateCard}>
              <Field
                label="Immatriculation du véhicule"
                icon="car-outline"
                value={plate}
                onChangeText={setPlate}
                autoCapitalize="characters"
                autoCorrect={false}
                placeholder="TMV 1187-A"
                onSubmitEditing={searchPlate}
                returnKeyType="search"
                style={{ fontSize: 20, fontWeight: "800", letterSpacing: 1.5 }}
                autoFocus
              />
              <Text style={s.help}>Bajaja : TMV 1234-A · Cyclo-pousse : CP 0123. Fonctionne aussi hors ligne avec le registre téléchargé.</Text>
              <Button label="Vérifier le véhicule" icon="search" onPress={searchPlate} loading={searching} disabled={plate.trim().length < 2} />
            </FadeIn>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.canvas },
  wrap: { padding: 18, gap: 16, paddingBottom: 120 },
  cameraCard: { backgroundColor: C.white, borderRadius: 26, padding: 14, gap: 12, borderWidth: 1, borderColor: "#E9ECF1", ...SHADOW },
  camIcon: { width: 64, height: 64, borderRadius: 22, backgroundColor: C.tealTint, alignItems: "center", justifyContent: "center" },
  frame: { width: "100%", aspectRatio: 1, borderRadius: 20, overflow: "hidden", backgroundColor: "#1B2433" },
  corner: { position: "absolute", width: 44, height: 44, borderColor: "#5FD3C8" },
  hintRow: { flexDirection: "row", gap: 8, alignItems: "flex-start", paddingHorizontal: 4 },
  hint: { color: C.ink2, fontSize: 13, flex: 1, lineHeight: 18 },
  plateCard: { backgroundColor: C.white, borderRadius: 26, padding: 16, gap: 12, borderWidth: 1, borderColor: "#E9ECF1", ...SHADOW },
  help: { color: C.muted, fontSize: 12, lineHeight: 17 },
});
