import { useMutation } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef } from "react";

import LoadingState from "@/components/app/LoadingState";
import { useAuth } from "@/store/auth_context";
import { useInsurancePolicy, useInsuranceRequests } from "../api";
import { InsurancePdfError, shareInsurancePdf } from "../document";
import { formatPolicyDate } from "../presentation";
import { coverageLabels, policyStateLabels } from "../types";
import {
  InsuranceAction,
  InsuranceNotice,
  InsurancePage,
  InsuranceRow,
  InsuranceSummary,
} from "./InsuranceUi";

export default function InsurancePolicyScreen({
  siteId,
  policyId,
}: {
  siteId: string;
  policyId: string;
}) {
  const { accessToken } = useAuth();
  const policy = useInsurancePolicy(siteId, policyId);
  const requests = useInsuranceRequests(siteId);
  const shareScope = useRef<symbol | null>(null);

  useFocusEffect(useCallback(() => {
    shareScope.current = accessToken ? Symbol() : null;
    return () => {
      shareScope.current = null;
    };
  }, [accessToken, policyId, siteId]));

  const pdf = useMutation({
    mutationFn: async () => {
      const scope = shareScope.current;
      if (!accessToken || !scope) return;
      const isCurrent = () => shareScope.current === scope;
      try {
        await shareInsurancePdf(siteId, policyId, accessToken, isCurrent);
      } catch (error) {
        if (isCurrent() && error instanceof InsurancePdfError && [401, 403, 404].includes(error.status)) {
          void policy.refetch();
        }
        throw error;
      }
    },
  });

  if (policy.isPending) return <LoadingState label="Loading policy..." />;

  const item = policy.data;
  if (!item) {
    return (
      <InsurancePage>
        {policy.isError ? (
          <InsuranceNotice message="Could not load the policy." retry={policy.refetch} />
        ) : (
          <InsuranceNotice message="This policy is unavailable." />
        )}
      </InsurancePage>
    );
  }

  return (
    <InsurancePage
      refreshing={policy.isRefetching || requests.isRefetching}
      onRefresh={() => {
        void policy.refetch();
        void requests.refetch();
      }}
    >
      <InsuranceSummary title={item.insurer} status={policyStateLabels[item.state]}>
        <InsuranceRow label="Policy number" value={item.policyNumber} />
        <InsuranceRow label="Coverage" value={coverageLabels[item.coverage]} />
        {item.coverageDescription ? (
          <InsuranceRow label="Coverage details" value={item.coverageDescription} />
        ) : null}
        <InsuranceRow label="Start date" value={formatPolicyDate(item.startDate)} />
        <InsuranceRow label="End date" value={formatPolicyDate(item.endDate)} />
        {item.claimsPhone ? <InsuranceRow label="Claims phone" value={item.claimsPhone} /> : null}
      </InsuranceSummary>
      {item.hasDocument ? (
        <InsuranceAction
          label={pdf.isPending ? "Preparing PDF..." : "Share / Save PDF"}
          disabled={pdf.isPending}
          busy={pdf.isPending}
          onPress={() => pdf.mutate()}
        />
      ) : null}
      {pdf.isError ? <InsuranceNotice message="The PDF could not be downloaded or shared." /> : null}
      {requests.canRequest && item.state !== "Voided" ? (
        <InsuranceAction
          label="Request renewal"
          href={{
            pathname: "/Site/[siteId]/Insurance/requests/new",
            params: { siteId, renewalOfPolicyId: policyId },
          }}
        />
      ) : null}
      {requests.isError ? (
        <InsuranceNotice
          message="Could not check access to insurance requests."
          retry={requests.refetch}
        />
      ) : null}
    </InsurancePage>
  );
}
