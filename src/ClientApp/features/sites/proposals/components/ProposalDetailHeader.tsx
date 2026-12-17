import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Colors } from "@/config/constants/Colors";
import { useColorPalette } from "@/hooks/useColorPalette";
import { useShareProposalPdf } from "../api";
import type { ProposalStatus } from "../types";
import proposalStyles from "./ProposalScreens.styles";

type Props = {
  numberId: number;
  revisionNumber: number;
  status: ProposalStatus;
  hasOpenChangeRequest: boolean;
  siteNumberId: number;
  siteName: string;
  hasBreakdown: boolean;
  stacked: boolean;
  hasPdf: boolean;
  siteId: string;
  proposalId: string;
};

export default function ProposalDetailHeader({
  numberId, revisionNumber, status, hasOpenChangeRequest, siteNumberId, siteName,
  hasBreakdown, stacked, hasPdf, siteId, proposalId,
}: Props) {
  const palette = useColorPalette();
  const share = useShareProposalPdf();
  const pdfError = share.isError && share.variables?.siteId === siteId && share.variables?.proposalId === proposalId;

  return (
    <View style={styles.header}>
      {hasBreakdown ? (
        <View style={styles.identity}>
          <View style={styles.titleLine}>
            <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>Proposal #{numberId}</Text>
            <Text style={[styles.status, { color: palette.text, backgroundColor: `${palette.text}12` }]}>
              {hasOpenChangeRequest ? "Changes Requested" : status}
            </Text>
          </View>
          <Text style={[proposalStyles.text, { color: palette.icon }]}>
            #{siteNumberId} · {siteName} · Revision {revisionNumber}
          </Text>
        </View>
      ) : (
        <Text accessibilityRole="header" style={[proposalStyles.title, { color: palette.text }]}>
          Proposal #{numberId} · Revision {revisionNumber}
        </Text>
      )}
      {!hasBreakdown && status === "Accepted" ? (
        <View style={[proposalStyles.cardHeader, stacked && proposalStyles.stackedHeader]}>
          <Text style={[proposalStyles.text, { color: palette.text }]}>{siteName}</Text>
          <Text style={[
            proposalStyles.status,
            { color: palette.text },
            !stacked && [proposalStyles.statusPill, { backgroundColor: `${palette.text}12` }],
          ]}>Accepted</Text>
        </View>
      ) : null}
      {hasPdf ? (
        <View style={styles.pdfAction}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ busy: share.isPending, disabled: share.isPending }}
            disabled={share.isPending}
            onPress={() => share.mutate({ siteId, proposalId })}
            style={({ pressed }) => [
              proposalStyles.button,
              styles.pdfButton,
              { backgroundColor: palette.primary, opacity: pressed || share.isPending ? 0.7 : 1 },
            ]}
          >
            <Ionicons accessible={false} name="download-outline" size={18} color={Colors.light.text} />
            <Text style={[proposalStyles.buttonText, styles.pdfLabel, { color: Colors.light.text }]}>
              {share.isPending ? "Preparing…" : "Download PDF"}
            </Text>
          </Pressable>
          {pdfError ? (
            <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.pdfError, { color: palette.text }]}>
              The PDF could not be downloaded or shared. Try again.
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { gap: 10 },
  identity: { gap: 4 },
  titleLine: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  title: { flexShrink: 1, fontSize: 23, fontWeight: "700" },
  status: { flexShrink: 1, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, fontSize: 13, fontWeight: "700" },
  pdfAction: { gap: 6 },
  pdfButton: { flexDirection: "row", alignItems: "center", gap: 8 },
  pdfLabel: { flexShrink: 1 },
  pdfError: { fontSize: 14 },
});
