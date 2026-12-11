import { memo, useCallback, useMemo } from "react";
import { Pressable, RefreshControl, SectionList, Text, useWindowDimensions, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";

import { Colors } from "@/config/constants/Colors";
import { useColorPalette } from "@/hooks/useColorPalette";
import { useClientProposals } from "../api";
import type { ClientProposalSummary } from "../types";
import { formatProposalDateOnly, formatProposalTimestamp } from "../formatters";
import styles from "./ProposalScreens.styles";

const money = (value: number | string, currency: string) => typeof value === "string"
  ? `${value} ${currency}`
  : new Intl.NumberFormat(undefined, { style: "currency", currency }).format(value);

function reviewAction(proposal: ClientProposalSummary) {
  if (proposal.supersededByRevisionNumber != null) return null;
  if (proposal.status === "Accepted" && proposal.hasPendingSupplement) return "supplement";
  // An issued revision can still be rejected after the acceptance period or with an open request.
  return proposal.status === "Issued" ? "proposal" : null;
}

const ProposalCard = memo(function ProposalCard({ proposal, siteId, stacked }: {
  proposal: ClientProposalSummary;
  siteId: string;
  stacked: boolean;
}) {
  const palette = useColorPalette();
  const router = useRouter();
  const { id, numberId, revisionNumber, status, canRespond, currencyCode, hasOpenChangeRequest } = proposal;
  const action = reviewAction(proposal);
  const reviewSupplement = action === "supplement";
  const reason = action === "proposal"
    ? hasOpenChangeRequest ? "Changes Requested" : canRespond ? null : "Acceptance period ended"
    : null;
  const open = useCallback(() => {
    router.push({
      pathname: "/Site/[siteId]/Proposals/[proposalId]",
      params: { siteId, proposalId: id, ...(reviewSupplement ? { review: "supplement" } : {}) },
    });
  }, [id, reviewSupplement, router, siteId]);

  return (
    <Pressable
      accessibilityRole="button"
      onPress={open}
      style={({ pressed }) => [
        styles.card,
        {
          borderColor: reviewSupplement ? palette.primary : `${palette.text}33`,
          backgroundColor: reviewSupplement ? `${palette.primary}14` : palette.background,
          opacity: pressed ? 0.8 : 1,
        },
      ]}
    >
      <View style={[styles.cardHeader, stacked && styles.stackedHeader]}>
        <Text style={[styles.title, { color: palette.text }]}>Proposal #{numberId} · Rev {revisionNumber}</Text>
        <Text style={[styles.status, { color: palette.text }, !stacked && [styles.statusPill, { backgroundColor: `${palette.text}12` }]]}>
          {hasOpenChangeRequest && !reason ? "Changes Requested" : status}
        </Text>
      </View>
      <Text style={[styles.text, { color: palette.text }]}>
        {status === "Accepted"
          ? proposal.currentAgreedTotal === undefined
            ? `Original proposal total · ${money(proposal.exactTotal ?? proposal.total, currencyCode)}`
            : `Current agreed total · ${money(proposal.currentAgreedTotal, currencyCode)}`
          : money(proposal.exactTotal ?? proposal.total, currencyCode)}
      </Text>
      {action ? (
        <View style={[styles.reviewActionRow, stacked && styles.stackedHeader]}>
          <View style={[styles.reviewBadge, stacked && styles.reviewBadgeWide, {
            backgroundColor: reviewSupplement ? palette.primary : `${palette.text}12`,
          }]}>
            <Text style={[styles.reviewLabel, { color: reviewSupplement ? Colors.light.text : palette.text }]}>
              {reviewSupplement ? "Review supplement" : "Review proposal"}
            </Text>
          </View>
          {reason ? <Text style={[styles.muted, styles.reviewReason, { color: palette.icon }]}>{reason}</Text> : null}
        </View>
      ) : null}
      <View style={styles.dateGroup}>
        <Text style={[styles.muted, { color: palette.icon }]}>Issued {formatProposalTimestamp(proposal.issuedAt)}</Text>
        <Text style={[styles.muted, { color: palette.icon }]}>Valid until {formatProposalDateOnly(proposal.validUntil)}</Text>
      </View>
      {proposal.supersededByRevisionNumber ? <Text style={[styles.muted, { color: palette.icon }]}>Superseded by revision {proposal.supersededByRevisionNumber}</Text> : null}
    </Pressable>
  );
});

export default function ProposalListScreen({ siteId }: { siteId?: string }) {
  const palette = useColorPalette();
  const { fontScale, width } = useWindowDimensions();
  const stacked = fontScale >= 1.25 || width < 360;
  const query = useClientProposals(siteId);
  const { isEnabled, refetch } = query;
  useFocusEffect(useCallback(() => {
    if (isEnabled) void refetch();
  }, [isEnabled, refetch]));
  const sections = useMemo(() => {
    const supplements: ClientProposalSummary[] = [];
    const responses: ClientProposalSummary[] = [];
    const other: ClientProposalSummary[] = [];
    for (const proposal of query.data ?? []) {
      const action = reviewAction(proposal);
      if (action === "supplement") supplements.push(proposal);
      else if (action === "proposal") responses.push(proposal);
      else other.push(proposal);
    }
    const needsResponse = [...supplements, ...responses];
    return [
      ...(needsResponse.length ? [{ key: "response", title: "Needs your response", data: needsResponse }] : []),
      ...(other.length ? [{ key: "other", title: "Other Proposals", data: other }] : []),
    ];
  }, [query.data]);
  const renderItem = useCallback(({ item }: { item: ClientProposalSummary }) => (
    <ProposalCard proposal={item} siteId={siteId!} stacked={stacked} />
  ), [siteId, stacked]);

  if (query.isPending) {
    return <View style={styles.centered}><Text style={{ color: palette.text }}>Loading Proposals…</Text></View>;
  }
  if (query.isError || !siteId) {
    return <View style={styles.centered}><Text style={[styles.text, { color: palette.text }]}>Proposals could not be loaded. Access may have changed.</Text><Pressable style={[styles.button, { backgroundColor: palette.primary }]} onPress={() => query.refetch()}><Text style={[styles.buttonText, { color: Colors.light.text }]}>Try again</Text></Pressable></View>;
  }

  return (
    <SectionList
      style={[styles.screen, { backgroundColor: palette.background }]}
      contentContainerStyle={sections.length ? styles.content : styles.centered}
      sections={sections}
      stickySectionHeadersEnabled={false}
      keyExtractor={(item) => item.id}
      renderItem={renderItem}
      renderSectionHeader={({ section }) => (
        <Text accessibilityRole="header" style={[styles.sectionTitle, styles.listSectionTitle, { color: palette.text }]}>{section.title}</Text>
      )}
      ListEmptyComponent={<Text style={[styles.text, { color: palette.icon }]}>No issued Proposals are addressed to you for this Site.</Text>}
      refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={query.refetch} tintColor={palette.primary} />}
    />
  );
}
