import { useCallback, useMemo, useState } from "react";
import { Alert, FlatList, Modal, Pressable, RefreshControl, Text, TextInput, View } from "react-native";
import { isAxiosError } from "axios";
import { useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";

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
  return <View style={styles.row}><Text style={[styles.rowLabel, { color: palette.secondary }]}>{label}</Text><Text selectable style={[styles.rowValue, { color: palette.text }]}>{value}</Text></View>;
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

function SupplementRow({ item, currency, busy, onDecision }: {
  item: ClientSupplement;
  currency: string;
  busy: boolean;
  onDecision: (item: ClientSupplement, decision: SupplementDecision) => void;
}) {
  const palette = useColorPalette();
  return (
    <View style={[styles.section, { borderColor: `${palette.secondary}55` }]}>
      <Text style={[styles.sectionTitle, { color: palette.text }]}>{item.reason}</Text>
      <Text style={[styles.muted, { color: palette.secondary }]}>
        Sent {formatProposalTimestamp(item.sentAt)} · {item.status === "Pending" ? "Awaiting your response" : item.status}
        {item.closedAt ? ` · ${formatProposalTimestamp(item.closedAt)}` : ""}
      </Text>
      <DetailRow label="Net Price Change" value={signedMoney(item.priceDelta, currency)} />
      <DetailRow label="Agreed Total at Send" value={money(item.totalAtSend, currency)} />
      <DetailRow label="Proposed Total at Send" value={money(item.proposedTotal, currency)} />
      <DetailRow label="Change in Working Days" value={workingDays(item.workingDaysDelta ?? 0)} />
      {item.changes.map((change) => {
        const row = change.after ?? change.before!;
        const amount = change.action === "CorrectQuantity" && change.before
          ? `${change.before.quantity} → ${row.quantity}` : row.quantity;
        const packageSize = row.packageSize === null ? "" : ` · ${row.packageSize} ${row.packageUnit} per package`;
        return (
          <Text key={row.id} style={[styles.text, { color: palette.text }]}>
            {supplementChangeLabels[change.action]} · {row.kind} · {row.name}{row.section ? ` · ${row.section}` : ""} · {amount} {row.unit}{packageSize}
          </Text>
        );
      })}
      {item.status === "Pending" ? (
        <View style={styles.actions}>
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => onDecision(item, "Approved")}
            style={[styles.button, { backgroundColor: palette.primary }]}>
            <Text style={[styles.buttonText, { color: palette.contrastText }]}>Approve</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => onDecision(item, "Declined")}
            style={[styles.button, styles.secondaryButton, { borderColor: palette.secondary }]}>
            <Text style={[styles.buttonText, { color: palette.text }]}>Decline</Text>
          </Pressable>
        </View>
      ) : null}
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

export default function ProposalDetailScreen({ siteId, proposalId }: { siteId?: string; proposalId?: string }) {
  const palette = useColorPalette();
  const query = useClientProposal(siteId, proposalId);
  const response = useRespondToProposal();
  const supplementResponse = useDecideSupplement();
  const changeRequest = useProposalChangeRequest();
  const share = useShareProposalPdf();
  const queryClient = useQueryClient();
  const [pendingAction, setPendingAction] = useState<PendingProposalAction | null>(null);
  const [comment, setComment] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [supplementMessage, setSupplementMessage] = useState<string | null>(null);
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
  const hasRequests = Boolean(proposal?.changeRequests?.length);
  const isMutating = response.isPending || changeRequest.isPending;
  const sections = useMemo(() => [
    "identity",
    ...(agreement ? ["agreement", ...agreement.supplements.map((supplement) => ({ supplement }))] : []),
    "interaction",
    ...(hasRequests ? ["changeRequests"] : []),
    "activities",
    ...(manualItems?.filter(item => item.kind === "activity") ?? []),
    "products",
    ...(manualItems?.filter(item => item.kind === "product") ?? []),
    "terms",
    "totals"
  ], [agreement, hasRequests, manualItems]);

  const confirmSupplement = (item: ClientSupplement, decision: SupplementDecision) => {
    if (!siteId || !proposalId || !proposal || supplementResponse.isPending) return;
    const approve = decision === "Approved";
    const label = approve ? "Approve Supplement" : "Decline Supplement";
    Alert.alert(label, approve
      ? `Confirm the proposed total of ${money(item.proposedTotal, proposal.currencyCode)} and a change of ${workingDays(item.workingDaysDelta ?? 0)}.`
      : "The current agreement will stay in effect.", [
      { text: "Cancel", style: "cancel" },
      {
        text: approve ? "Approve" : "Decline",
        style: approve ? "default" : "destructive",
        onPress: () => {
          setSupplementMessage(null);
          void supplementResponse.mutateAsync({ siteId, proposalId, supplementId: item.id, decision }).catch(async (error: unknown) => {
            setSupplementMessage(isAxiosError(error) && error.response?.status === 409
              ? "This supplement changed. Review the latest status."
              : "The supplement response could not be saved.");
            await queryClient.invalidateQueries({ queryKey: proposalKeys.site(siteId) });
          });
        },
      },
    ]);
  };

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
  if (query.isError || !proposal || !siteId || !proposalId) return <View style={styles.centered}><Text style={styles.error}>This Proposal is unavailable or your Site access has changed.</Text><Pressable style={[styles.button, { backgroundColor: palette.primary }]} onPress={() => query.refetch()}><Text style={{ color: palette.contrastText }}>Try again</Text></Pressable></View>;

  return <>
    <FlatList
      style={[styles.screen, { backgroundColor: palette.background }]}
      contentContainerStyle={styles.content}
      data={sections}
      keyExtractor={(item) => typeof item === "string" ? item : "supplement" in item ? item.supplement.id : item.id}
      renderItem={({ item }) => {
        if (typeof item !== "string") {
          return "supplement" in item
            ? <SupplementRow item={item.supplement} currency={proposal.currencyCode} busy={supplementResponse.isPending}
                onDecision={confirmSupplement} />
            : <ManualItemRow item={item} currencyCode={proposal.currencyCode} isOriginal={proposal.status === "Accepted"} />;
        }
        if (item === "agreement" && agreement) {
          return (
            <View style={[styles.section, { borderColor: `${palette.secondary}55` }]}>
              <Text style={[styles.sectionTitle, { color: palette.text }]}>Agreement</Text>
              <DetailRow label="Original Agreed Total" value={money(agreement.totals.originalAgreedTotal, proposal.currencyCode)} />
              <DetailRow label="Current Agreed Total" value={money(agreement.totals.currentAgreedTotal, proposal.currencyCode)} />
              <DetailRow label="Total Change in Working Days" value={workingDays(agreement.totals.workingDaysDelta)} />
              <Text style={[styles.sectionTitle, { color: palette.text }]}>Supplements</Text>
              {agreement.supplements.length === 0 ? <Text style={[styles.muted, { color: palette.secondary }]}>No supplements yet.</Text> : null}
              {supplementMessage ? <Text accessibilityLiveRegion="polite" style={styles.error}>{supplementMessage}</Text> : null}
            </View>
          );
        }
        return <ProposalSection section={item} proposal={proposal} />;
      }}
      refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={query.refetch} tintColor={palette.primary} />}
      ListHeaderComponent={
        <View style={{ gap: 12 }}>
          <Text style={[styles.title, { color: palette.text }]}>Proposal #{proposal.numberId} · Revision {proposal.revisionNumber}</Text>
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
            <Text style={[styles.status, { color: palette.primary }]}>Changes Requested</Text>
          ) : proposal.canReject && !proposal.canAccept ? (
            <Text style={[styles.status, { color: palette.secondary }]}>Acceptance period ended</Text>
          ) : null}
          {message ? <Text style={styles.error}>{message}</Text> : null}
          <View style={styles.actions}>
            {(proposal.canAccept ?? proposal.canRespond) ? (
              <Pressable style={[styles.button, { backgroundColor: palette.primary }]} onPress={() => openAction({ decision: "Accepted" })}>
                <Text style={[styles.buttonText, { color: palette.contrastText }]}>Accept</Text>
              </Pressable>
            ) : null}
            {(proposal.canReject ?? proposal.canRespond) ? (
              <Pressable style={[styles.button, styles.dangerButton]} onPress={() => openAction({ decision: "Rejected" })}>
                <Text style={[styles.buttonText, { color: "#fff" }]}>Reject</Text>
              </Pressable>
            ) : null}
            {proposal.canRequestChanges ? (
              <Pressable style={[styles.button, styles.secondaryButton, { borderColor: palette.primary }]} onPress={() => openAction({ decision: "RequestChanges" })}>
                <Text style={[styles.buttonText, { color: palette.primary }]}>Request Changes</Text>
              </Pressable>
            ) : null}
            {proposal.canWithdrawRequest && openRequestId ? (
              <Pressable style={[styles.button, styles.secondaryButton, { borderColor: palette.primary }]}
                onPress={() => openAction({ decision: "WithdrawRequest", requestId: openRequestId })}>
                <Text style={[styles.buttonText, { color: palette.primary }]}>Withdraw Request</Text>
              </Pressable>
            ) : null}
            {proposal.hasPdf ? (
              <Pressable disabled={share.isPending} style={[styles.button, styles.secondaryButton, { borderColor: palette.primary }]}
                onPress={() => share.mutate({ siteId, proposalId }, { onError: () => setMessage("The PDF could not be downloaded or shared.") })}>
                <Text style={[styles.buttonText, { color: palette.primary }]}>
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
