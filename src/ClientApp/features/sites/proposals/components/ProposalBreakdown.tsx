import Ionicons from "@expo/vector-icons/Ionicons";
import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useColorPalette } from "@/hooks/useColorPalette";
import { formatProposalMeasurement, formatProposalMoney } from "../formatters";
import type { ProposalBreakdown as ProposalBreakdownData } from "../types";
import ProposalMaterialList from "./ProposalMaterialList";

function BreakdownGroup({ title, subtitle, amount, description, initiallyExpanded = false, children }: {
  title: string;
  subtitle?: string;
  amount?: string;
  description?: string | null;
  initiallyExpanded?: boolean;
  children?: ReactNode;
}) {
  const palette = useColorPalette();
  const [expansion, setExpansion] = useState<boolean>();
  const expanded = expansion ?? initiallyExpanded;
  const heading = (
    <>
      <View style={styles.groupTitle}>
        <Text style={[styles.name, { color: palette.text }]}>{title}</Text>
        {subtitle ? <Text style={[styles.metadata, { color: palette.icon }]}>{subtitle}</Text> : null}
        {description ? <Text style={[styles.metadata, { color: palette.icon }]}>{description}</Text> : null}
      </View>
      {amount ? <Text style={[styles.amount, { color: palette.text }]}>{amount}</Text> : null}
    </>
  );

  return (
    <View style={[styles.group, { borderColor: `${palette.text}26` }]}>
      {children ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            onPress={() => setExpansion(open => !(open ?? initiallyExpanded))}
            style={({ pressed }) => [
              styles.groupButton,
              (expanded || pressed) && { backgroundColor: `${palette.primary}18` },
            ]}
          >
            <Ionicons accessible={false} name={expanded ? "chevron-down" : "chevron-forward"} size={16} color={palette.text} />
            <View style={styles.headingLine}>{heading}</View>
          </Pressable>
          {expanded ? (
            <View style={[styles.body, { borderColor: `${palette.text}26` }]}>{children}</View>
          ) : null}
        </>
      ) : (
        <View style={styles.staticGroup}><View style={styles.headingLine}>{heading}</View></View>
      )}
    </View>
  );
}

export default function ProposalBreakdown({ breakdown, currencyCode }: {
  breakdown: ProposalBreakdownData;
  currencyCode: string;
}) {
  const palette = useColorPalette();
  const firstExpandableActivity = breakdown.activities.find(activity => activity.sections.length > 0)?.id;
  const standaloneCount = breakdown.standaloneMaterials.length;
  const borderColor = `${palette.text}26`;

  return (
    <View style={[styles.card, { borderColor }]}>
      <View style={styles.cardHeader}>
        <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>Activities and Materials</Text>
        <Text style={[styles.metadata, { color: palette.icon }]}>Before Discounts</Text>
      </View>
      {breakdown.activities.map(activity => {
        const count = activity.sections.length;
        const amount = formatProposalMoney(activity.total, currencyCode);
        if (count === 0) {
          return <BreakdownGroup key={activity.id} title={activity.name} amount={amount} description={activity.description} />;
        }

        return (
          <BreakdownGroup
            key={activity.id}
            title={activity.name}
            subtitle={`${count} ${count === 1 ? "subactivity" : "subactivities"}`}
            amount={amount}
            initiallyExpanded={activity.id === firstExpandableActivity}
          >
            {activity.description ? <Text style={[styles.metadata, { color: palette.icon }]}>{activity.description}</Text> : null}
            {activity.sections.map((section, index) => (
              <View key={section.id} style={[styles.subactivity, index > 0 && styles.subactivitySeparator, { borderColor }]}>
                <View style={styles.headingLine}>
                  <View style={styles.groupTitle}>
                    <Text accessibilityRole="header" style={[styles.name, { color: palette.text }]}>{section.name}</Text>
                    <Text style={[styles.metadata, { color: palette.icon }]}>
                      Labor · {formatProposalMeasurement(section.requestedMeasurement, section.measurementUnit)}
                    </Text>
                  </View>
                  <Text style={[styles.amount, { color: palette.text }]}>{formatProposalMoney(section.laborTotal, currencyCode)}</Text>
                </View>
                {section.products.length > 0 ? (
                  <View style={styles.materials}>
                    <ProposalMaterialList materials={section.products} currencyCode={currencyCode} />
                  </View>
                ) : null}
              </View>
            ))}
          </BreakdownGroup>
        );
      })}
      {standaloneCount > 0 ? (
        <BreakdownGroup title="Other Materials" subtitle={`${standaloneCount} ${standaloneCount === 1 ? "item" : "items"}`}>
          <ProposalMaterialList materials={breakdown.standaloneMaterials} currencyCode={currencyCode} />
        </BreakdownGroup>
      ) : breakdown.activities.length === 0 ? (
        <Text style={[styles.empty, { color: palette.icon }]}>No activities or materials.</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, overflow: "hidden" },
  cardHeader: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: 6, padding: 12 },
  title: { fontSize: 16, fontWeight: "700" },
  metadata: { fontSize: 13 },
  group: { borderTopWidth: StyleSheet.hairlineWidth },
  groupButton: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, paddingVertical: 12 },
  staticGroup: { paddingHorizontal: 12, paddingVertical: 12 },
  headingLine: { flexGrow: 1, flexShrink: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: 6 },
  groupTitle: { flexGrow: 1, flexShrink: 1, flexBasis: 135, gap: 3 },
  name: { fontSize: 14, fontWeight: "700" },
  amount: { maxWidth: "100%", marginLeft: "auto", fontSize: 14, fontWeight: "700", fontVariant: ["tabular-nums"], textAlign: "right" },
  body: { paddingHorizontal: 12, paddingVertical: 10, gap: 10, borderTopWidth: StyleSheet.hairlineWidth },
  subactivity: { gap: 4 },
  subactivitySeparator: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10 },
  materials: { paddingLeft: 10 },
  empty: { paddingHorizontal: 12, paddingBottom: 12, fontSize: 13 },
});
