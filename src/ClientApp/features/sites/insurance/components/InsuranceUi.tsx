import { Link, type Href } from "expo-router";
import type { ReactNode } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import Card from "@/components/ui/Card/Card";
import { useColorPalette } from "@/hooks/useColorPalette";

export function InsuranceAction({
  label,
  href,
  onPress,
  disabled,
  busy,
}: {
  label: string;
  href?: Href;
  onPress?: () => void;
  disabled?: boolean;
  busy?: boolean;
}) {
  const colors = useColorPalette();
  const button = (
    <Pressable
      accessibilityRole={href ? "link" : "button"}
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        { borderColor: colors.primary, opacity: disabled || pressed ? 0.6 : 1 },
      ]}
    >
      <Text style={[styles.actionText, { color: colors.text }]}>{label}</Text>
    </Pressable>
  );

  return href ? <Link href={href} asChild>{button}</Link> : button;
}

export function InsuranceNotice({
  message,
  retry,
}: {
  message: string;
  retry?: () => void;
}) {
  const colors = useColorPalette();

  return (
    <View style={styles.notice}>
      <Text accessibilityLiveRegion="polite" style={{ color: colors.text }}>
        {message}
      </Text>
      {retry ? <InsuranceAction label="Try again" onPress={retry} /> : null}
    </View>
  );
}

export function InsurancePage({
  children,
  refreshing = false,
  onRefresh,
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const colors = useColorPalette();
  return (
    <ScrollView
      automaticallyAdjustKeyboardInsets
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: colors.background }}
      refreshControl={
        onRefresh ? (
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  );
}

export function InsuranceSummary({
  title,
  status,
  children,
  onPress,
}: {
  title: string;
  status: string;
  children: ReactNode;
  onPress?: () => void;
}) {
  const colors = useColorPalette();
  const content = (
    <>
      <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
      <InsuranceText>{status}</InsuranceText>
      {children}
    </>
  );

  return onPress ? (
    <Card
      backgroundColor={colors.background}
      borderColor={colors.secondary}
      style={styles.card}
      onPress={onPress}
    >
      {content}
    </Card>
  ) : (
    <View style={[styles.card, { borderColor: colors.secondary }]}>{content}</View>
  );
}

export function InsuranceText({ children }: { children: ReactNode }) {
  const { text } = useColorPalette();
  return <Text style={[styles.text, { color: text }]}>{children}</Text>;
}

export function InsuranceRow({ label, value }: { label: string; value: string }) {
  const { text } = useColorPalette();
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel, { color: text }]}>{label}</Text>
      <Text selectable style={[styles.rowValue, { color: text }]}>{value}</Text>
    </View>
  );
}

export const insuranceListStyles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32 },
  separator: { height: 10 },
  sectionTitle: { fontSize: 18, fontWeight: "700", marginVertical: 12 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 12 },
});

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32, gap: 16 },
  card: { borderWidth: 1, borderRadius: 16, padding: 16, marginBottom: 0, gap: 6 },
  title: { fontSize: 18, fontWeight: "700" },
  text: { fontSize: 15, lineHeight: 22 },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 16 },
  rowLabel: { flex: 1 },
  rowValue: { flex: 2, textAlign: "right", fontWeight: "600" },
  action: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 16,
    justifyContent: "center",
    alignItems: "center",
  },
  actionText: { fontWeight: "700" },
  notice: { gap: 12, paddingVertical: 12, alignItems: "flex-start" },
});
