import Ionicons from "@expo/vector-icons/Ionicons";
import { Alert, Linking, Pressable, StyleSheet, Text, View } from "react-native";

import { useColorPalette } from "@/hooks/useColorPalette";
import { formatProposalMeasurement, formatProposalMoney } from "../formatters";
import type { ProposalBreakdownMaterial } from "../types";

function materialQuantity(material: ProposalBreakdownMaterial) {
  const { quantity, packageQuantity, packageUnit, unit } = material;
  if (packageQuantity !== null && packageUnit !== null) {
    const packages = quantity === "1" ? "package" : "packages";
    return `${quantity} ${packages} · ${formatProposalMeasurement(packageQuantity, packageUnit)} per package`;
  }
  return `${quantity} ${unit ?? (quantity === "1" ? "item" : "items")}`;
}

async function openProduct(url: string) {
  try {
    await Linking.openURL(url);
  } catch {
    Alert.alert("Could not open product page", "Try opening the link again.");
  }
}

export default function ProposalMaterialList({ materials, currencyCode }: {
  materials: readonly ProposalBreakdownMaterial[];
  currencyCode: string;
}) {
  const palette = useColorPalette();
  if (materials.length === 0) return null;

  return (
    <View>
      {materials.map((material, index) => {
        const { name, productUrl, retailerName, unitPrice, priceBasis, total, isOptionalPriceExcluded } = material;
        const webUrl = productUrl && /^https?:\/\/[^\s]+$/i.test(productUrl) ? productUrl : null;
        const linkLabel = retailerName || "View product";
        const amount = !isOptionalPriceExcluded && total !== null ? formatProposalMoney(total, currencyCode) : null;

        return (
          <View key={material.id} style={[
            styles.material,
            index > 0 && styles.separator,
            { borderColor: `${palette.text}26` },
          ]}>
            <View style={styles.details}>
              <Text style={[styles.name, { color: palette.text }]}>{name}</Text>
              <Text style={[styles.metadata, { color: palette.icon }]}>{materialQuantity(material)}</Text>
              {isOptionalPriceExcluded ? (
                <Text style={[styles.metadata, styles.excluded, { color: palette.text }]}>
                  Unpriced optional material · excluded from total
                </Text>
              ) : unitPrice !== null ? (
                <Text style={[styles.metadata, { color: palette.icon }]}>
                  {formatProposalMoney(unitPrice, currencyCode)}{priceBasis ? ` per ${priceBasis}` : ""}
                </Text>
              ) : null}
            </View>
            {amount !== null || retailerName || webUrl ? (
              <View style={styles.commercial}>
                {amount !== null ? (
                  <Text style={[styles.amount, { color: palette.text }]}>{amount}</Text>
                ) : null}
                {webUrl ? (
                  <Pressable
                    accessibilityRole="link"
                    accessibilityLabel={`${linkLabel}, ${name}`}
                    onPress={() => void openProduct(webUrl)}
                    style={({ pressed }) => [styles.link, pressed && styles.pressed]}
                  >
                    <Text style={[styles.linkLabel, { color: palette.text }]}>{linkLabel}</Text>
                    <Ionicons accessible={false} name="open-outline" size={14} color={palette.text} />
                  </Pressable>
                ) : retailerName ? (
                  <Text style={[styles.metadata, { color: palette.icon }]}>{retailerName}</Text>
                ) : null}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  material: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8, paddingVertical: 8 },
  separator: { borderTopWidth: StyleSheet.hairlineWidth },
  details: { flexGrow: 1, flexShrink: 1, flexBasis: 140, gap: 3 },
  commercial: { maxWidth: "100%", marginLeft: "auto", alignItems: "flex-end", gap: 3 },
  name: { fontSize: 14, fontWeight: "600" },
  amount: { fontSize: 14, fontWeight: "700", fontVariant: ["tabular-nums"], textAlign: "right" },
  metadata: { fontSize: 13 },
  excluded: { fontWeight: "600" },
  link: { minHeight: 48, minWidth: 48, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 4 },
  linkLabel: { flexShrink: 1, fontSize: 13, textDecorationLine: "underline" },
  pressed: { opacity: 0.65 },
});
