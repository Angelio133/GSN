import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";

import { C, OVERALL, SHADOW, type Overall } from "@/lib/theme";

export type IconName = keyof typeof Ionicons.glyphMap;
export { Ionicons };

const LOGO = require("../assets/logo-bajaja.png");

export function H1({ children, color = C.ink }: { children: ReactNode; color?: string }) {
  return <Text style={[s.h1, { color }]}>{children}</Text>;
}

export function Eyebrow({ children, color = C.muted }: { children: ReactNode; color?: string }) {
  return <Text style={[s.eyebrow, { color }]}>{children}</Text>;
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

/** Logo bajaja + nom de la plateforme. */
export function Brand({ size = 40, showName = true }: { size?: number; showName?: boolean }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <Image source={LOGO} style={{ width: size * 1.2, height: size }} resizeMode="contain" accessibilityIgnoresInvertColors />
      {showName && (
        <Text style={s.brand}>
          Smart Mobility <Text style={{ color: C.tealDark }}>501</Text>
        </Text>
      )}
    </View>
  );
}

/** Contenu qui apparaît en fondu avec une légère montée (délai pour un effet en cascade). */
export function FadeIn({ children, delay = 0, style }: { children: ReactNode; delay?: number; style?: StyleProp<ViewStyle> }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 380, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [v, delay]);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

export function Button({
  label,
  onPress,
  variant = "primary",
  icon,
  disabled,
  loading,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: "primary" | "teal" | "outline" | "danger" | "ghost";
  icon?: IconName;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const bg = { primary: C.navy, teal: C.tealDark, outline: C.white, danger: C.bad, ghost: C.field }[variant];
  const fg = variant === "outline" || variant === "ghost" ? C.navy : C.white;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        s.btn,
        { backgroundColor: bg, opacity: disabled ? 0.45 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
        variant === "outline" && { borderWidth: 1.5, borderColor: C.line },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {icon && <Ionicons name={icon} size={18} color={fg} />}
          <Text style={[s.btnText, { color: fg }]}>{label}</Text>
        </View>
      )}
    </Pressable>
  );
}

/** Champ de saisie avec icône, contour turquoise quand il est actif. */
export function Field({
  label,
  icon,
  right,
  style,
  ...props
}: TextInputProps & { label?: string; icon?: IconName; right?: ReactNode }) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      {label && <Text style={s.label}>{label}</Text>}
      <View style={[s.field, focus && { borderColor: C.tealDark, backgroundColor: C.white }]}>
        {icon && <Ionicons name={icon} size={18} color={focus ? C.tealDark : C.muted} />}
        <TextInput
          placeholderTextColor="#8A94A6"
          {...props}
          onFocus={(e) => {
            setFocus(true);
            props.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocus(false);
            props.onBlur?.(e);
          }}
          style={[s.fieldInput, style]}
        />
        {right}
      </View>
    </View>
  );
}

/** Choix exclusif en pastilles (onglets de mode). */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string; icon?: IconName }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View style={s.segment} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={[s.segmentItem, on && s.segmentOn]}
          >
            {o.icon && <Ionicons name={o.icon} size={16} color={on ? C.white : C.ink2} />}
            <Text style={{ fontWeight: "700", fontSize: 13, color: on ? C.white : C.ink2 }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Pastille sélectionnable (questionnaire, filtres). */
export function Chip({
  label,
  selected,
  onPress,
  icon,
  tone = "navy",
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  icon?: IconName;
  tone?: "navy" | "ok" | "warn" | "bad";
}) {
  const on = { navy: C.navy, ok: C.ok, warn: C.warn, bad: C.bad }[tone];
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      style={[s.chip, selected && { backgroundColor: on, borderColor: on }]}
    >
      {icon && <Ionicons name={icon} size={15} color={selected ? C.white : C.ink2} />}
      <Text style={{ fontSize: 13, fontWeight: "700", color: selected ? C.white : C.ink }}>{label}</Text>
    </Pressable>
  );
}

/** Grande carte d'action de l'accueil agent. */
export function ActionTile({
  icon,
  title,
  subtitle,
  onPress,
  accent = C.tealDark,
  tint = C.tealTint,
}: {
  icon: IconName;
  title: string;
  subtitle: string;
  onPress: () => void;
  accent?: string;
  tint?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [s.tile, { transform: [{ scale: pressed ? 0.98 : 1 }] }]}
    >
      <View style={[s.tileIcon, { backgroundColor: tint }]}>
        <Ionicons name={icon} size={26} color={accent} />
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={s.tileTitle}>{title}</Text>
        <Text style={s.tileSub}>{subtitle}</Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={C.muted} />
    </Pressable>
  );
}

/** En-tête d'écran : sur-titre, titre et action à droite. */
export function ScreenHeader({ eyebrow, title, right }: { eyebrow?: string; title: string; right?: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 12 }}>
      <View style={{ flex: 1, gap: 4 }}>
        {eyebrow && <Eyebrow color={C.tealDark}>{eyebrow}</Eyebrow>}
        <H1>{title}</H1>
      </View>
      {right}
    </View>
  );
}

export function IconButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={s.iconBtn}>
      <Ionicons name={icon} size={19} color={C.navy} />
    </Pressable>
  );
}

export function OverallPill({ value }: { value: Overall }) {
  const o = OVERALL[value];
  return (
    <View style={[s.pill, { backgroundColor: o.bg }]}>
      <View style={[s.dot, { backgroundColor: o.solid }]} />
      <Text style={[s.pillText, { color: o.fg }]}>{o.label}</Text>
    </View>
  );
}

export function Banner({ tone, children }: { tone: "warn" | "bad" | "ok" | "info"; children: ReactNode }) {
  const t = {
    warn: { bg: C.warnBg, fg: C.warnText, icon: "warning-outline" as IconName },
    bad: { bg: C.badBg, fg: C.badText, icon: "alert-circle-outline" as IconName },
    ok: { bg: C.okBg, fg: C.okText, icon: "checkmark-circle-outline" as IconName },
    info: { bg: C.skyTint, fg: C.skyDark, icon: "information-circle-outline" as IconName },
  }[tone];
  return (
    <View style={[s.banner, { backgroundColor: t.bg }]}>
      <Ionicons name={t.icon} size={18} color={t.fg} />
      <Text style={{ color: t.fg, fontSize: 13, fontWeight: "600", lineHeight: 18, flex: 1 }}>{children}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  h1: { fontSize: 26, fontWeight: "800", letterSpacing: -0.3 },
  eyebrow: { fontSize: 11, fontWeight: "700", letterSpacing: 1.2, textTransform: "uppercase" },
  brand: { fontSize: 16, fontWeight: "800", color: C.navy, letterSpacing: -0.2 },
  card: { backgroundColor: C.white, borderRadius: 22, padding: 16, borderWidth: 1, borderColor: "#E9ECF1" },
  btn: { minHeight: 54, borderRadius: 999, alignItems: "center", justifyContent: "center", paddingHorizontal: 22 },
  btnText: { fontSize: 15, fontWeight: "700" },
  label: { fontSize: 13, fontWeight: "600", color: C.ink },
  field: {
    flexDirection: "row", alignItems: "center", gap: 10, minHeight: 54, borderRadius: 16, paddingHorizontal: 16,
    backgroundColor: C.field, borderWidth: 1.5, borderColor: "transparent",
  },
  fieldInput: { flex: 1, fontSize: 16, color: C.ink, paddingVertical: 12 },
  segment: { flexDirection: "row", backgroundColor: C.field, borderRadius: 999, padding: 4, gap: 4 },
  segmentItem: { flex: 1, minHeight: 44, borderRadius: 999, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  segmentOn: { backgroundColor: C.navy },
  chip: {
    flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, paddingHorizontal: 14, borderRadius: 999,
    borderWidth: 1.5, borderColor: C.line, backgroundColor: C.white,
  },
  tile: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: C.white, borderRadius: 24, padding: 16, borderWidth: 1, borderColor: "#E9ECF1", ...SHADOW },
  tileIcon: { width: 56, height: 56, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  tileTitle: { fontSize: 17, fontWeight: "800", color: C.ink },
  tileSub: { fontSize: 13, color: C.ink2, lineHeight: 18 },
  iconBtn: { width: 44, height: 44, borderRadius: 44, borderWidth: 1, borderColor: C.line, backgroundColor: C.white, alignItems: "center", justifyContent: "center" },
  pill: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, alignSelf: "flex-start" },
  dot: { width: 7, height: 7, borderRadius: 7 },
  pillText: { fontSize: 12, fontWeight: "700" },
  banner: { flexDirection: "row", alignItems: "flex-start", gap: 10, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11 },
});
