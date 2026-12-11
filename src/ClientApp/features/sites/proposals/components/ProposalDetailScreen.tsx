import { useCallback, useMemo, useRef, useState } from "react";
import { Alert, FlatList, Modal, Pressable, RefreshControl, Text, TextInput, useWindowDimensions, View, type LayoutChangeEvent } from "react-native";
import { isAxiosError } from "axios";
import { useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";

import { Colors } from "@/config/constants/Colors";
import { useColorPalette } from "@/hooks/useColorPalette";
import { proposalKeys, useClientProposal, useDecideSupplement, useProposalChangeRequest, useRespondToProposal, useShareProposalPdf } from "../api";
import type { ClientProposalDetails, ClientSupplement, ProposalChangeRequest, ProposalManualItem, ProposalResponseDecision, SupplementDecision } from "../types";
import { formatProposalDateOnly, formatProposalTimestamp } from "../formatters";
import styles from "./ProposalScreens.styles";

const unavailable = "—";
const quantity = (value: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 8 }).format(value);
const money = (value: number | string, currencyCode: string | null | undefined) => {
  if (typeof value === "string") return `${value} ${currencyCode ?? "EUR"}`;
  if (typeof currencyCode !== "string" || !currencyCode.trim()) {
    return `${quantity(value)} (currency unavailable)`;
  }

  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: currencyCode }).format(value);
  } catch {
    return `${quantity(value)} (${currencyCode})`;
  }
};
const optionalText = (value: string | null | undefined) =>
  typeof value === "string" && value.trim() ? value : unavailable;
const optionalQuantity = (value: number | null, unit: string | null) =>
  value === null ? unavailable : `${quantity(value)}${unit ? ` ${unit}` : ""}`;
const optionalMoney = (value: number | null, currencyCode: string | null) =>
  value === null || !currencyCode ? unavailable : money(value, currencyCode);
const signedMoney = (value: string, currency: string) => {
  const sign = !value.startsWith("-") && /[1-9]/.test(value) ? "+" : "";
  return `${sign}${money(value, currency)}`;
};
const workingDays = (days: number) => `${days > 0 ? "+" : ""}${days} working day${Math.abs(days) === 1 ? "" : "s"}`;
const getProposalConflict = (error: unknown) => {
  if (isAxiosError<{ title?: string; detail?: string }>(error) &&
      error.response?.status === 409 && error.response.data?.title === "Proposal conflict") {
    return error.response.data;
  }
  return undefined;
};
const DetailRow = ({ label, value }: { label: string; value: string }) => {
  const palette = useColorPalette();
  return <View style={styles.row}><Text style={[styles.rowLabel, { color: palette.icon }]}>{label}</Text><Text selectable style={[styles.rowValue, { color: palette.text }]}>{value}</Text></View>;
};

const changeRequestStatus: Record<ProposalChangeRequest["status"], string> = {
  Open: "Open",
  Withdrawn: "Withdrawn",
  ResolvedByClarification: "Resolved with clarification",
  ResolvedByRevision: "Resolved with an issued revision",
  ClosedByRejection: "Closed by rejection",
};

type ProposalAction = ProposalResponseDecision | "RequestChanges" | "WithdrawRequest";

type PendingProposalAction =
  | { decision: Exclude<ProposalAction, "WithdrawRequest"> }
  | { decision: "WithdrawRequest"; requestId: string };

const actionLabels: Record<ProposalAction, string> = {
  Accepted: "Accept Proposal",
  Rejected: "Reject Proposal",
  RequestChanges: "Request Changes",
  WithdrawRequest: "Withdraw Request",
};

function ChangeRequests({ requests }: { requests: readonly ProposalChangeRequest[] }) {
  const palette = useColorPalette();
  return (
    <View style={[styles.section, { borderColor: `${palette.secondary}55` }]}>
      <Text style={[styles.sectionTitle, { color: palette.text }]}>Change Requests</Text>
      {requests.map((request) => (
        <View key={request.id} style={styles.item}>
          <Text style={[styles.text, { color: palette.text }]}>{request.authorDisplayName}</Text>
          <Text style={[styles.muted, { color: palette.secondary }]}>
            {formatProposalTimestamp(request.requestedAt)} · Revision {request.revisionNumber} · {changeRequestStatus[request.status]}
          </Text>
          <DetailRow label="Requested changes" value={request.comment} />
          {request.clarification ? <DetailRow label="Clarification" value={request.clarification} /> : null}
        </View>
      ))}
    </View>
  );
}

function ManualItemRow({ item, currencyCode, isOriginal }: {
  item: ProposalManualItem;
  currencyCode: string;
  isOriginal: boolean;
}) {
  const palette = useColorPalette();
  return (
    <View style={[styles.section, { borderColor: `${palette.secondary}55` }]}>
      <Text style={[styles.sectionTitle, { color: palette.text }]}>{item.name}</Text>
      {isOriginal ? <Text style={[styles.muted, { color: palette.secondary }]}>Original Revision</Text> : null}
      <DetailRow label="Quantity" value={`${item.quantity} ${item.unit}`} />
      <DetailRow label="Unit price" value={`${item.unitPrice} ${currencyCode}`} />
      <DetailRow label="Total" value={`${item.lineTotal} ${currencyCode}`} />
    </View>
  );
}

const supplementChangeLabels: Record<ClientSupplement["changes"][number]["action"], string> = {
  Add: "Added",
  Remove: "Removed",
  CorrectQuantity: "Quantity change",
  Reference: "Affected",
};

function SupplementChanges({ item }: { item: ClientSupplement }) {
  const palette = useColorPalette();
  return item.changes.map((change) => {
    const row = change.after ?? change.before!;
    const amount = change.action === "CorrectQuantity" && change.before
      ? `${change.before.quantity} → ${row.quantity}` : row.quantity;
    return (
      <View key={`${row.id}/${change.action}`} style={[styles.supplementChange, { borderColor: `${palette.text}26` }]}>
        <Text selectable style={[styles.positionName, { color: palette.text }]}>{row.name}</Text>
        {row.section ? <Text selectable style={[styles.muted, { color: palette.text }]}>{row.section}</Text> : null}
        <Text style={[styles.muted, { color: palette.text }]}>{supplementChangeLabels[change.action]} · {row.kind}</Text>
        <Text selectable style={[styles.text, { color: palette.text }]}>{amount} {row.unit}</Text>
        {row.packageSize !== null ? (
          <Text style={[styles.muted, { color: palette.text }]}>{row.packageSize} {row.packageUnit} per package</Text>
        ) : null}
      </View>
    );
  });
}

function SentTerms({ item, currency }: { item: ClientSupplement; currency: string }) {
  const palette = useColorPalette();
  return (
    <View style={styles.supplementStack}>
      <Text style={[styles.muted, { color: palette.text }]}>Sent {formatProposalTimestamp(item.sentAt)}</Text>
      <DetailRow label="Agreed Total at Send" value={money(item.totalAtSend, currency)} />
      <DetailRow label="Proposed Total at Send" value={money(item.proposedTotal, currency)} />
      <DetailRow label="Net Price Change" value={signedMoney(item.priceDelta, currency)} />
      <DetailRow label="Change in Working Days" value={workingDays(item.workingDaysDelta ?? 0)} />
    </View>
  );
}

function SupplementHistoryRow({ item, currency }: { item: ClientSupplement; currency: string }) {
  const palette = useColorPalette();
  const [expanded, setExpanded] = useState(false);
  return (
    <View style={[styles.historyRow, { borderColor: `${palette.text}26` }]}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }} style={styles.disclosure}
        onPress={() => setExpanded(value => !value)}>
        <Text style={[styles.positionName, { color: palette.text }]}>Supplement · {item.status}</Text>
        <Text style={[styles.muted, { color: palette.icon }]}>
          {item.closedAt
            ? formatProposalTimestamp(item.closedAt)
            : `Sent ${formatProposalTimestamp(item.sentAt)}`}
        </Text>
        {!expanded ? (
          <Text numberOfLines={2} ellipsizeMode="tail" style={[styles.muted, { color: palette.icon }]}>{item.reason}</Text>
        ) : null}
        <Text style={[styles.disclosureLabel, { color: palette.text }]}>{expanded ? "Hide details" : "Show details"}</Text>
      </Pressable>
      {expanded ? (
        <View style={styles.supplementStack}>
          <Text selectable style={[styles.text, { color: palette.text }]}>{item.reason}</Text>
          <SupplementChanges item={item} />
          <SentTerms item={item} currency={currency} />
        </View>
      ) : null}
    </View>
  );
}

function PendingSupplementCard({ item, proposalReference, currentTotal, currency, stacked, busy, notice, onDecision, onLayout }: {
  item: ClientSupplement;
  proposalReference: string;
  currentTotal: string;
  currency: string;
  stacked: boolean;
  busy: boolean;
  notice?: string;
  onDecision: (item: ClientSupplement, decision: SupplementDecision) => void;
  onLayout?: (event: LayoutChangeEvent) => void;
}) {
  const palette = useColorPalette();
  const [showTerms, setShowTerms] = useState(false);
  const priceChanged = /[1-9]/.test(item.priceDelta);
  const days = item.workingDaysDelta ?? 0;
  return (
    <View onLayout={onLayout} style={[styles.section, { borderColor: palette.primary, backgroundColor: `${palette.primary}14` }]}>
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: palette.text }]}>Supplement awaiting your response</Text>
      <Text style={[styles.muted, { color: palette.text }]}>{proposalReference}</Text>
      {notice ? <Text accessibilityLiveRegion="polite" style={[styles.text, { color: palette.text }]}>{notice}</Text> : null}
      <View style={[styles.supplementImpact, { borderColor: `${palette.text}26` }]}>
        {priceChanged || days !== 0 ? (
          <>
            <Text style={[styles.muted, { color: palette.text }]}>Current Agreed Total → Proposed Total</Text>
            <Text selectable style={[styles.positionName, { color: palette.text }]}>
              {currentTotal} → {money(item.proposedTotal, currency)}
            </Text>
            <Text selectable style={[styles.text, { color: palette.text }]}>Net Price Change · {signedMoney(item.priceDelta, currency)}</Text>
            {days !== 0 ? <Text style={[styles.text, { color: palette.text }]}>Change in Working Days · {workingDays(days)}</Text> : null}
          </>
        ) : (
          <>
            <Text selectable style={[styles.text, { color: palette.text }]}>Current Agreed Total · {currentTotal}</Text>
            <Text style={[styles.positionName, { color: palette.text }]}>No price or schedule change</Text>
          </>
        )}
      </View>
      <Text selectable style={[styles.text, { color: palette.text }]}>{item.reason}</Text>
      <View style={styles.changeList}><SupplementChanges item={item} /></View>
      <View style={stacked ? styles.decisionStack : styles.decisionRow}>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy}
          onPress={() => onDecision(item, "Approved")}
          style={[styles.button, !stacked && styles.decisionButton, { backgroundColor: palette.primary, opacity: busy ? 0.6 : 1 }]}>
          <Text style={[styles.buttonText, { color: Colors.light.text }]}>Approve</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy}
          onPress={() => onDecision(item, "Declined")}
          style={[styles.button, !stacked && styles.decisionButton, styles.secondaryButton, { borderColor: palette.icon, opacity: busy ? 0.6 : 1 }]}>
          <Text style={[styles.buttonText, { color: palette.text }]}>Decline</Text>
        </Pressable>
      </View>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: showTerms }} style={styles.disclosure}
        onPress={() => setShowTerms(value => !value)}>
        <Text style={[styles.disclosureLabel, { color: palette.text }]}>{showTerms ? "Hide amounts at send" : "View amounts at send"}</Text>
      </Pressable>
      {showTerms ? <SentTerms item={item} currency={currency} /> : null}
    </View>
  );
}

function ProposalSection({ section, proposal }: { section: string; proposal: ClientProposalDetails }) {
  const palette = useColorPalette();
  const sectionStyle = [styles.section, { borderColor: `${palette.secondary}55` }];
  const isOriginal = proposal.status === "Accepted";
  if (section === "identity") return <View style={sectionStyle}><Text style={[styles.sectionTitle, { color: palette.text }]}>Proposal</Text><DetailRow label="Number" value={`#${proposal.numberId} · Revision ${proposal.revisionNumber}`} /><DetailRow label="Status" value={proposal.openChangeRequestId ? "Changes Requested" : proposal.status} /><DetailRow label="Issued" value={formatProposalTimestamp(proposal.issuedAt)} /><DetailRow label="Valid until" value={formatProposalDateOnly(proposal.validUntil)} /><DetailRow label="Site" value={`#${proposal.siteNumberId} · ${proposal.siteName}`} /><DetailRow label="Address" value={proposal.siteAddress} /><DetailRow label="Recipient" value={proposal.recipientDisplayName} /><DetailRow label="Email" value={proposal.recipientEmail} /></View>;
  if (section === "interaction") return <View style={sectionStyle}><Text style={[styles.sectionTitle, { color: palette.text }]}>Response</Text><DetailRow label="First viewed" value={proposal.firstViewedAt ? formatProposalTimestamp(proposal.firstViewedAt) : "Not viewed"} /><DetailRow label="Responded" value={proposal.respondedAt ? formatProposalTimestamp(proposal.respondedAt) : "Awaiting response"} /><DetailRow label="Comment" value={proposal.responseComment ?? "No comment provided"} /></View>;
  if (section === "changeRequests") return <ChangeRequests requests={proposal.changeRequests ?? []} />;
  if (section === "activities") return <View style={sectionStyle}><Text style={[styles.sectionTitle, { color: palette.text }]}>{isOriginal ? "Original Revision Activities" : "Activities"}</Text>{proposal.activities.map((activity) => <View key={activity.id} style={styles.item}><Text style={[styles.text, { color: palette.text, fontWeight: "700" }]}>#{activity.activityNumberId} · {optionalText(activity.name)}</Text><DetailRow label="Description" value={optionalText(activity.description)} />{activity.sections.map((item) => <Text key={item.id} style={[styles.muted, { color: palette.secondary }]}>{optionalText(item.name)}: Requested {quantity(item.requestedMeasurement)} {optionalText(item.measurementUnit)} · Basis {quantity(item.basisQuantity)} · {item.pricingMode === "free" ? "Free" : optionalMoney(item.priceAmount, proposal.currencyCode)} · Total {money(item.calculatedTotal, proposal.currencyCode)}</Text>)}</View>)}</View>;
  if (section === "products") return <View style={sectionStyle}><Text style={[styles.sectionTitle, { color: palette.text }]}>{isOriginal ? "Original Revision Products" : "Products"}</Text>{proposal.products.map((product) => <View key={product.id} style={[styles.item, { borderBottomColor: `${palette.secondary}44` }]}><Text style={[styles.text, { color: palette.text, fontWeight: "700" }]}>#{product.productNumberId} · {optionalText(product.title)}</Text><DetailRow label="Category" value={optionalText(product.category)} /><DetailRow label="Brand" value={optionalText(product.brand)} /><DetailRow label="Model" value={optionalText(product.model)} /><DetailRow label="Package" value={optionalQuantity(product.packageQuantity, product.packageUnit)} /><DetailRow label="Selected retailer" value={optionalText(product.selectedRetailerDisplayName)} /><DetailRow label="Selected price" value={product.selectedPriceAmount === null ? "No selected price" : optionalMoney(product.selectedPriceAmount, product.selectedPriceCurrencyCode)} /><DetailRow label="Selected price currency" value={optionalText(product.selectedPriceCurrencyCode)} /><DetailRow label="Selected price basis" value={optionalText(product.selectedPriceBasis)} /><DetailRow label="Required quantity" value={quantity(product.requiredQuantity)} /><DetailRow label="Optional quantity" value={quantity(product.optionalQuantity)} />{product.isOptionalPriceExcluded ? <Text style={styles.warningText}>Optional product — no selected price; it is not included in the proposal total.</Text> : null}<DetailRow label="Required total" value={optionalMoney(product.requiredTotal, proposal.currencyCode)} /><DetailRow label="Optional total" value={optionalMoney(product.optionalTotal, proposal.currencyCode)} /></View>)}</View>;
  if (section === "terms") return <View style={sectionStyle}><Text style={[styles.sectionTitle, { color: palette.text }]}>Notes &amp; payment</Text><DetailRow label="Public notes" value={proposal.publicNotes ?? "—"} /><DetailRow label="Payment terms" value={proposal.paymentTerms ?? "—"} /></View>;
  const { exactTotals: exact, currencyCode } = proposal;
  return (
    <View style={sectionStyle}>
      <Text style={[styles.sectionTitle, { color: palette.text }]}>
        {isOriginal ? "Original Revision Commercial Summary" : "Commercial summary"}
      </Text>
      <DetailRow label="Activities subtotal" value={money(exact?.activitySubtotalBeforeDiscount ?? proposal.activitySubtotalBeforeDiscount, currencyCode)} />
      <DetailRow
        label={`Activity discount (${exact?.activityDiscountPercentage ?? proposal.activityDiscountPercentage}%)`}
        value={`−${money(exact?.activityDiscountAmount ?? proposal.activityDiscountAmount, currencyCode)}`}
      />
      <DetailRow label="Activities total" value={money(exact?.activityTotalAfterDiscount ?? proposal.activityTotalAfterDiscount, currencyCode)} />
      <DetailRow label="Products subtotal" value={money(exact?.productSubtotalBeforeDiscount ?? proposal.productSubtotalBeforeDiscount, currencyCode)} />
      <DetailRow
        label={`Product discount (${exact?.productDiscountPercentage ?? proposal.productDiscountPercentage}%)`}
        value={`−${money(exact?.productDiscountAmount ?? proposal.productDiscountAmount, currencyCode)}`}
      />
      <DetailRow label="Products total" value={money(exact?.productTotalAfterDiscount ?? proposal.productTotalAfterDiscount, currencyCode)} />
      <DetailRow label={isOriginal ? "Original revision total" : "Proposal total"}
        value={money(exact?.total ?? proposal.total, currencyCode)} />
    </View>
  );
}

type ProposalDetailItem = string | ProposalManualItem | { supplement: ClientSupplement };

export default function ProposalDetailScreen({ siteId, proposalId, reviewSupplement }: {
  siteId?: string;
  proposalId?: string;
  reviewSupplement?: boolean;
}) {
  const palette = useColorPalette();
  const { fontScale, width } = useWindowDimensions();
  const stacked = fontScale >= 1.25 || width < 360;
  const query = useClientProposal(siteId, proposalId);
  const response = useRespondToProposal();
  const supplementResponse = useDecideSupplement();
  const changeRequest = useProposalChangeRequest();
  const share = useShareProposalPdf();
  const queryClient = useQueryClient();
  const [pendingAction, setPendingAction] = useState<PendingProposalAction | null>(null);
  const [comment, setComment] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [supplementNotice, setSupplementNotice] = useState<{ id: string; message: string } | null>(null);
  const [checkingSupplement, setCheckingSupplement] = useState(false);
  const submittingSupplement = useRef(false);
  const detailList = useRef<FlatList<ProposalDetailItem>>(null);
  const revealedSupplement = useRef<string | null>(null);
  const { isEnabled, refetch } = query;
  useFocusEffect(useCallback(() => {
    if (isEnabled) void refetch();
  }, [isEnabled, refetch]));
  const proposal = query.data;
  const decision = pendingAction?.decision ?? null;
  const openRequestId = proposal?.openChangeRequestId;
  const withdrawalChanged = pendingAction?.decision === "WithdrawRequest" && pendingAction.requestId !== openRequestId;
  const manualItems = proposal?.manualItems;
  const agreement = proposal?.agreement;
  const pendingSupplement = agreement?.supplements.find(item => item.status === "Pending");
  const supplementHistory = useMemo(() => agreement?.supplements.filter(item => item.status !== "Pending") ?? [], [agreement]);
  const hasRequests = Boolean(proposal?.changeRequests?.length);
  const isMutating = response.isPending || changeRequest.isPending;
  const sections = useMemo<ProposalDetailItem[]>(() => [
    ...(agreement && (supplementHistory.length || !pendingSupplement)
      ? ["supplementHistory", ...supplementHistory.map((supplement) => ({ supplement }))]
      : []),
    "identity",
    "interaction",
    ...(hasRequests ? ["changeRequests"] : []),
    "activities",
    ...(manualItems?.filter(item => item.kind === "activity") ?? []),
    "products",
    ...(manualItems?.filter(item => item.kind === "product") ?? []),
    "terms",
    "totals"
  ], [agreement, hasRequests, manualItems, pendingSupplement, supplementHistory]);

  const revealPendingSupplement = useCallback((event: LayoutChangeEvent) => {
    if (!reviewSupplement || !pendingSupplement || revealedSupplement.current === pendingSupplement.id) return;
    revealedSupplement.current = pendingSupplement.id;
    const offset = event.nativeEvent.layout.y;
    requestAnimationFrame(() => detailList.current?.scrollToOffset({ offset, animated: false }));
  }, [pendingSupplement, reviewSupplement]);

  const confirmSupplement = useCallback((item: ClientSupplement, decision: SupplementDecision) => {
    if (!siteId || !proposalId || !proposal || submittingSupplement.current) return;
    const approve = decision === "Approved";
    const label = approve ? "Approve Supplement" : "Decline Supplement";
    Alert.alert(label, approve
      ? `Confirm the proposed total of ${money(item.proposedTotal, proposal.currencyCode)} and a change of ${workingDays(item.workingDaysDelta ?? 0)}.`
      : "The current agreement will stay in effect.", [
      { text: "Cancel", style: "cancel" },
      {
        text: approve ? "Approve" : "Decline",
        style: approve ? "default" : "destructive",
        onPress: async () => {
          if (submittingSupplement.current) return;
          submittingSupplement.current = true;
          setSupplementNotice(null);
          try {
            const saved = await supplementResponse.mutateAsync({ siteId, proposalId, supplementId: item.id, decision });
            const updated = saved.supplements.find(supplement => supplement.id === item.id);
            if (updated) {
              const closed = updated.closedAt ? ` ${formatProposalTimestamp(updated.closedAt)}.` : "";
              setSupplementNotice({ id: item.id, message: `Decision saved: ${updated.status}.${closed}` });
              detailList.current?.scrollToOffset({ offset: 0, animated: false });
            }
          } catch (error) {
            setCheckingSupplement(true);
            const [latest] = await Promise.all([
              refetch(),
              queryClient.invalidateQueries({ queryKey: proposalKeys.site(siteId), exact: true, refetchType: "all" }),
            ]);
            const updated = latest.isSuccess ? latest.data?.agreement?.supplements.find(supplement => supplement.id === item.id) : undefined;
            const conflict = isAxiosError(error) && error.response?.status === 409;
            const message = updated
              ? updated.status === "Pending"
                ? `${conflict ? "The supplement changed." : "The response could not be saved."} Current status: Awaiting your response.`
                : `Current status: ${updated.status}.${updated.closedAt ? ` ${formatProposalTimestamp(updated.closedAt)}.` : ""}`
              : latest.isSuccess
                ? "This supplement is no longer available."
                : "The supplement status could not be refreshed. Pull down to try again.";
            setSupplementNotice({ id: item.id, message });
            if (updated && updated.status !== "Pending") {
              detailList.current?.scrollToOffset({ offset: 0, animated: false });
            }
          } finally {
            setCheckingSupplement(false);
            submittingSupplement.current = false;
          }
        },
      },
    ]);
  }, [proposal, proposalId, queryClient, refetch, siteId, supplementResponse.mutateAsync]);

  const openAction = (action: PendingProposalAction) => {
    setComment("");
    setMessage(null);
    setPendingAction(action);
  };

  const confirm = async () => {
    if (!pendingAction || !siteId || !proposalId || isMutating || withdrawalChanged) return;
    setMessage(null);
    try {
      if (pendingAction.decision === "RequestChanges") {
        if (!comment.trim()) return;
        await changeRequest.mutateAsync({ siteId, proposalId, action: "request", comment });
      } else if (pendingAction.decision === "WithdrawRequest") {
        await changeRequest.mutateAsync({ siteId, proposalId, action: "withdraw", requestId: pendingAction.requestId });
      } else {
        await response.mutateAsync({ siteId, proposalId, decision: pendingAction.decision, comment: comment.trim() ? comment : null });
      }
      setPendingAction(null);
      setComment("");
    } catch (error) {
      setPendingAction(null);
      const conflict = getProposalConflict(error);
      if (conflict) {
        await queryClient.invalidateQueries({ queryKey: proposalKeys.site(siteId), refetchType: "all" });
        setMessage(conflict.detail ?? "The Proposal changed. The latest server state has been loaded.");
      } else {
        await query.refetch();
        setMessage("The action could not be saved. The latest state has been loaded.");
      }
    }
  };

  if (query.isPending) return <View style={styles.centered}><Text style={{ color: palette.text }}>Loading Proposal…</Text></View>;
  const accessLost = isAxiosError(query.error) && [401, 403, 404].includes(query.error.response?.status ?? 0);
  if (!proposal || !siteId || !proposalId || accessLost) return <View style={styles.centered}><Text style={styles.error}>This Proposal is unavailable or your Site access has changed.</Text><Pressable style={[styles.button, { backgroundColor: palette.primary }]} onPress={() => query.refetch()}><Text style={[styles.buttonText, { color: Colors.light.text }]}>Try again</Text></Pressable></View>;

  const proposalReference = `Proposal #${proposal.numberId} · Revision ${proposal.revisionNumber}`;
  const currentTotal = money(agreement?.totals.currentAgreedTotal ?? proposal.currentAgreedTotal ?? proposal.exactTotals?.total ?? proposal.total, proposal.currencyCode);

  return <>
    <FlatList
      ref={detailList}
      style={[styles.screen, { backgroundColor: palette.background }]}
      contentContainerStyle={styles.content}
      data={sections}
      keyExtractor={(item) => typeof item === "string" ? item : "supplement" in item ? item.supplement.id : item.id}
      renderItem={({ item }) => {
        if (typeof item !== "string") {
          return "supplement" in item
            ? <SupplementHistoryRow item={item.supplement} currency={proposal.currencyCode} />
            : <ManualItemRow item={item} currencyCode={proposal.currencyCode} isOriginal={proposal.status === "Accepted"} />;
        }
        if (item === "supplementHistory") {
          return (
            <Text accessibilityRole="header" style={[styles.sectionTitle, { color: palette.text }]}>
              {supplementHistory.length ? "Supplement History" : "No supplements yet."}
            </Text>
          );
        }
        return <ProposalSection section={item} proposal={proposal} />;
      }}
      refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={query.refetch} tintColor={palette.primary} />}
      ListHeaderComponent={
        <View style={styles.detailHeader}>
          <Text style={[styles.title, { color: palette.text }]}>{proposalReference}</Text>
          {proposal.status === "Accepted" ? (
            <>
              <View style={[styles.cardHeader, stacked && styles.stackedHeader]}>
                <Text style={[styles.text, { color: palette.text }]}>{proposal.siteName}</Text>
                <Text style={[styles.status, { color: palette.text }, !stacked && [styles.statusPill, { backgroundColor: `${palette.text}12` }]]}>Accepted</Text>
              </View>
              <View style={[styles.agreementSummary, { borderColor: `${palette.text}26` }]}>
                <View style={[styles.cardHeader, stacked && styles.stackedHeader]}>
                  <Text style={[styles.muted, { color: palette.text }]}>Current Agreed Total</Text>
                  <Text selectable style={[styles.agreedAmount, { color: palette.text }]}>
                    {currentTotal}
                  </Text>
                </View>
                {agreement?.totals.workingDaysDelta ? (
                  <Text style={[styles.muted, { color: palette.text }]}>
                    Total Change in Working Days · {workingDays(agreement.totals.workingDaysDelta)}
                  </Text>
                ) : null}
              </View>
              {pendingSupplement ? (
                <PendingSupplementCard key={pendingSupplement.id} item={pendingSupplement} currency={proposal.currencyCode}
                  proposalReference={proposalReference} currentTotal={currentTotal} stacked={stacked}
                  busy={supplementResponse.isPending || checkingSupplement}
                  notice={supplementNotice?.id === pendingSupplement.id ? supplementNotice.message : undefined}
                  onDecision={confirmSupplement} onLayout={revealPendingSupplement} />
              ) : null}
              {supplementNotice && supplementNotice.id !== pendingSupplement?.id ? (
                <Text accessibilityLiveRegion="polite" style={[styles.text, { color: palette.text }]}>{supplementNotice.message}</Text>
              ) : null}
            </>
          ) : null}
          {proposal.changeSummary ? (
            <View style={[styles.section, { borderColor: `${palette.secondary}55` }]}>
              <Text style={[styles.sectionTitle, { color: palette.text }]}>What changed</Text>
              <Text selectable style={[styles.text, { color: palette.text }]}>{proposal.changeSummary}</Text>
              <DetailRow label="New total" value={money(proposal.exactTotals?.total ?? proposal.total, proposal.currencyCode)} />
            </View>
          ) : null}
          {proposal.excludesUnpricedOptionalItems ? (
            <View style={styles.warning}>
              <Text style={styles.warningText}>The total excludes {proposal.unpricedOptionalItemCount} unpriced optional item{proposal.unpricedOptionalItemCount === 1 ? "" : "s"}.</Text>
            </View>
          ) : null}
          {proposal.supersededByRevisionNumber ? (
            <View style={styles.warning}>
              <Text style={styles.warningText}>Superseded by revision {proposal.supersededByRevisionNumber}. This revision remains available for reference.</Text>
            </View>
          ) : null}
          {proposal.openChangeRequestId ? (
            <Text style={[styles.status, { color: palette.text }]}>Changes Requested</Text>
          ) : proposal.canReject && !proposal.canAccept ? (
            <Text style={[styles.status, { color: palette.icon }]}>Acceptance period ended</Text>
          ) : null}
          {message ? <Text style={styles.error}>{message}</Text> : null}
          <View style={stacked ? styles.decisionStack : styles.actions}>
            {(proposal.canAccept ?? proposal.canRespond) ? (
              <Pressable style={[styles.button, { backgroundColor: palette.primary }]} onPress={() => openAction({ decision: "Accepted" })}>
                <Text style={[styles.buttonText, { color: Colors.light.text }]}>Accept</Text>
              </Pressable>
            ) : null}
            {(proposal.canReject ?? proposal.canRespond) ? (
              <Pressable style={[styles.button, styles.dangerButton]} onPress={() => openAction({ decision: "Rejected" })}>
                <Text style={[styles.buttonText, { color: "#fff" }]}>Reject</Text>
              </Pressable>
            ) : null}
            {proposal.canRequestChanges ? (
              <Pressable style={[styles.button, styles.secondaryButton, { borderColor: palette.primary }]} onPress={() => openAction({ decision: "RequestChanges" })}>
                <Text style={[styles.buttonText, { color: palette.text }]}>Request Changes</Text>
              </Pressable>
            ) : null}
            {proposal.canWithdrawRequest && openRequestId ? (
              <Pressable style={[styles.button, styles.secondaryButton, { borderColor: palette.primary }]}
                onPress={() => openAction({ decision: "WithdrawRequest", requestId: openRequestId })}>
                <Text style={[styles.buttonText, { color: palette.text }]}>Withdraw Request</Text>
              </Pressable>
            ) : null}
            {proposal.hasPdf ? (
              <Pressable accessibilityRole="button" disabled={share.isPending} style={[styles.button, styles.secondaryButton, { borderColor: palette.primary }]}
                onPress={() => share.mutate({ siteId, proposalId }, { onError: () => setMessage("The PDF could not be downloaded or shared.") })}>
                <Text style={[styles.buttonText, { color: palette.text }]}>
                  {share.isPending ? "Preparing…" : proposal.status === "Accepted" ? "Original Proposal PDF" : "Share / Save PDF"}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      }
    />
    <Modal visible={decision !== null} animationType="slide" presentationStyle="formSheet"
      onRequestClose={() => { if (!isMutating) setPendingAction(null); }}>
      {decision ? (
        <View style={[styles.modal, { backgroundColor: palette.background }]}>
          <Text style={[styles.modalTitle, { color: palette.text }]}>{actionLabels[decision]}</Text>
          <Text style={[styles.text, { color: palette.text }]}>
            {decision === "RequestChanges" ? "Describe what you want to change. You can accept the proposal after the request is resolved or withdrawn."
              : withdrawalChanged ? "The open request changed. Close this confirmation and select Withdraw Request again."
              : decision === "WithdrawRequest" ? "This closes your request. You can accept the current proposal while it is valid."
              : "This response is final and cannot be changed."}
          </Text>
          {decision !== "WithdrawRequest" ? (
            <>
              <TextInput multiline maxLength={2000}
                accessibilityLabel={decision === "RequestChanges" ? "Requested changes" : "Optional comment"}
                placeholder={decision === "RequestChanges" ? "Describe the changes" : "Optional comment"}
                placeholderTextColor={palette.placeholderText} value={comment} onChangeText={setComment}
                editable={!isMutating} style={[styles.input, { color: palette.text, borderColor: palette.secondary }]} />
              <Text style={[styles.counter, { color: palette.secondary }]}>{comment.length}/2000</Text>
            </>
          ) : null}
          <View style={styles.actions}>
            <Pressable disabled={isMutating} style={[styles.button, styles.secondaryButton, { borderColor: palette.secondary }]} onPress={() => setPendingAction(null)}>
              <Text style={[styles.buttonText, { color: palette.text }]}>{withdrawalChanged ? "Close" : "Cancel"}</Text>
            </Pressable>
            {!withdrawalChanged ? (
              <Pressable disabled={isMutating || (decision === "RequestChanges" && !comment.trim())}
                style={[styles.button, { backgroundColor: decision === "Rejected" ? "#b91c1c" : palette.primary }]} onPress={confirm}>
                <Text style={[styles.buttonText, { color: palette.contrastText }]}>{isMutating ? "Saving…" : actionLabels[decision]}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
    </Modal>
  </>;
}
