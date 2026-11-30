import { useRouter } from "expo-router";
import { useCallback } from "react";
import { FlatList, View } from "react-native";

import LoadingState from "@/components/app/LoadingState";
import { useColorPalette } from "@/hooks/useColorPalette";
import { useInsuranceRequest, useInsuranceRequests } from "../api";
import { formatRequestDate } from "../presentation";
import { coverageLabels, requestStatusLabels } from "../types";
import {
  InsuranceAction,
  InsuranceNotice,
  InsurancePage,
  InsuranceRow,
  InsuranceSummary,
  InsuranceText,
  insuranceListStyles as styles,
} from "./InsuranceUi";

export function InsuranceRequestAccessState({
  requests,
}: {
  requests: ReturnType<typeof useInsuranceRequests>;
}) {
  if (requests.isError) {
    return (
      <InsurancePage>
        <InsuranceNotice message="Could not load insurance requests." retry={requests.refetch} />
      </InsurancePage>
    );
  }
  if (requests.data === null) {
    return (
      <InsurancePage>
        <InsuranceNotice message="Insurance requests for this site are unavailable." />
      </InsurancePage>
    );
  }
  return <LoadingState label="Checking access to insurance requests..." />;
}

export function InsuranceRequestsScreen({ siteId }: { siteId: string }) {
  const colors = useColorPalette();
  const router = useRouter();
  const requests = useInsuranceRequests(siteId);

  const openRequest = useCallback((requestId: string) => {
    router.push({
      pathname: "/Site/[siteId]/Insurance/requests/[requestId]",
      params: { siteId, requestId },
    });
  }, [router, siteId]);

  if (!requests.canRequest) return <InsuranceRequestAccessState requests={requests} />;

  return (
    <FlatList
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      data={requests.data}
      keyExtractor={(request) => request.id}
      refreshing={requests.isRefetching}
      onRefresh={requests.refetch}
      ListEmptyComponent={<InsuranceNotice message="You have no insurance requests for this site." />}
      ItemSeparatorComponent={ListSeparator}
      renderItem={({ item }) => (
        <InsuranceSummary
          title={item.renewalOfPolicyId ? "Renewal request" : "Quote request"}
          status={requestStatusLabels[item.status]}
          onPress={() => openRequest(item.id)}
        >
          <InsuranceText>{coverageLabels[item.coverage]} · {formatRequestDate(item.submittedAt)}</InsuranceText>
        </InsuranceSummary>
      )}
    />
  );
}

function ListSeparator() {
  return <View style={styles.separator} />;
}

export function InsuranceRequestScreen({
  siteId,
  requestId,
}: {
  siteId: string;
  requestId: string;
}) {
  const requests = useInsuranceRequests(siteId);
  const request = useInsuranceRequest(siteId, requestId, requests.canRequest);

  if (!requests.canRequest) return <InsuranceRequestAccessState requests={requests} />;
  if (request.isPending) return <LoadingState label="Loading request..." />;
  if (request.isError) {
    return (
      <InsurancePage>
        <InsuranceNotice message="Could not load this request." retry={request.refetch} />
      </InsurancePage>
    );
  }

  const item = request.data;
  if (!item) {
    return (
      <InsurancePage>
        <InsuranceNotice message="This insurance request is unavailable." />
      </InsurancePage>
    );
  }

  const refresh = async () => {
    const access = await requests.refetch();
    if (access.isSuccess && access.data !== null) await request.refetch();
  };

  return (
    <InsurancePage
      refreshing={requests.isRefetching || request.isRefetching}
      onRefresh={() => void refresh()}
    >
      <InsuranceSummary
        title={item.renewalOfPolicyId ? "Renewal request" : "Quote request"}
        status={requestStatusLabels[item.status]}
      >
        <InsuranceRow label="Site address" value={item.siteAddress} />
        <InsuranceRow label="Coverage" value={coverageLabels[item.coverage]} />
        <InsuranceRow label="Contact phone" value={item.contactPhone} />
        <InsuranceRow label="Submitted" value={formatRequestDate(item.submittedAt)} />
        {item.note ? <InsuranceRow label="Note" value={item.note} /> : null}
      </InsuranceSummary>
      {item.status === "PolicyIssued" && item.resultPolicyId ? (
        <>
          {item.resultPolicyState === "Voided" ? <InsuranceText>Policy voided</InsuranceText> : null}
          <InsuranceAction
            label="View policy"
            href={{
              pathname: "/Site/[siteId]/Insurance/policies/[policyId]",
              params: { siteId, policyId: item.resultPolicyId },
            }}
          />
        </>
      ) : null}
    </InsurancePage>
  );
}
