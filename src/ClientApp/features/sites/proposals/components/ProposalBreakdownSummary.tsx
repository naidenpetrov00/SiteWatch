import { StyleSheet, Text, View } from "react-native";

import { useColorPalette } from "@/hooks/useColorPalette";
import { formatProposalMoney } from "../formatters";
import type { ClientProposalDetails } from "../types";

function SummaryLine({ label, value, final = false }: { label: string; value: string; final?: boolean }) {
  const palette = useColorPalette();
  return (
    <View style={[styles.line, final && [styles.finalLine, { borderColor: `${palette.text}26` }]]}>
      <Text style={[final ? styles.finalLabel : styles.label, { color: final ? palette.text : palette.icon }]}>{label}</Text>
      <Text selectable style={[styles.amount, final && styles.finalAmount, { color: palette.text }]}>{value}</Text>
    </View>
  );
}

function DiscountLine({ label, percent, amount, currencyCode }: {
  label: string;
  percent: number | string;
  amount: number | string;
  currencyCode: string;
}) {
  const amountText = String(amount);
  const hasDiscountAmount = /[1-9]/.test(amountText);
  if (!hasDiscountAmount && !/[1-9]/.test(String(percent))) return null;

  const value = formatProposalMoney(amount, currencyCode);
  const discount = hasDiscountAmount && !amountText.startsWith("-") ? `−${value}` : value;
  return <SummaryLine label={`${label} (${percent}%)`} value={discount} />;
}

export default function ProposalBreakdownSummary({ proposal, total }: {
  proposal: ClientProposalDetails;
  total: string;
}) {
  const palette = useColorPalette();
  const { currencyCode, exactTotals } = proposal;

  return (
    <View style={[styles.card, { borderColor: `${palette.text}26` }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>Summary</Text>
      <SummaryLine label="Labor" value={formatProposalMoney(exactTotals?.activitySubtotalBeforeDiscount ?? proposal.activitySubtotalBeforeDiscount, currencyCode)} />
      <SummaryLine label="Materials" value={formatProposalMoney(exactTotals?.productSubtotalBeforeDiscount ?? proposal.productSubtotalBeforeDiscount, currencyCode)} />
      <DiscountLine label="Labor Discount"
        percent={exactTotals?.activityDiscountPercentage ?? proposal.activityDiscountPercentage}
        amount={exactTotals?.activityDiscountAmount ?? proposal.activityDiscountAmount}
        currencyCode={currencyCode} />
      <DiscountLine label="Materials Discount"
        percent={exactTotals?.productDiscountPercentage ?? proposal.productDiscountPercentage}
        amount={exactTotals?.productDiscountAmount ?? proposal.productDiscountAmount}
        currencyCode={currencyCode} />
      <SummaryLine label="Final Total" value={formatProposalMoney(total, currencyCode)} final />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, padding: 12, gap: 8 },
  title: { fontSize: 16, fontWeight: "700", marginBottom: 4 },
  line: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", justifyContent: "space-between", gap: 6 },
  label: { flexGrow: 1, flexShrink: 1, flexBasis: 135, fontSize: 14 },
  amount: { maxWidth: "100%", marginLeft: "auto", textAlign: "right", fontSize: 14, fontVariant: ["tabular-nums"] },
  finalLine: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 4, paddingTop: 10 },
  finalLabel: { flexGrow: 1, fontSize: 15, fontWeight: "700" },
  finalAmount: { fontSize: 22, fontWeight: "700" },
});
