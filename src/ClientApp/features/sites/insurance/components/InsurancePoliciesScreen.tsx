import { useRouter } from "expo-router";
import { useCallback, useMemo } from "react";
import { SectionList, Text, View } from "react-native";

import LoadingState from "@/components/app/LoadingState";
import { useColorPalette } from "@/hooks/useColorPalette";
import { useInsurancePolicies, useInsuranceRequests } from "../api";
import { formatPolicyDate } from "../presentation";
import { coverageLabels, policyStateLabels } from "../types";
import {
  InsuranceAction,
  InsuranceNotice,
  InsuranceSummary,
  InsuranceText,
  insuranceListStyles as styles,
} from "./InsuranceUi";

export default function InsurancePoliciesScreen({ siteId }: { siteId: string }) {
  const colors = useColorPalette();
  const router = useRouter();
  const policies = useInsurancePolicies(siteId);
  const requests = useInsuranceRequests(siteId);
  const sections = useMemo(() => {
    const items = policies.data ?? [];
    return [
      { title: "Current", data: items.filter((policy) => policy.state === "Current") },
      { title: "Upcoming", data: items.filter((policy) => policy.state === "Upcoming") },
      {
        title: "History",
        data: items.filter((policy) => policy.state === "Expired" || policy.state === "Voided"),
      },
    ].filter((section) => section.data.length > 0);
  }, [policies.data]);

  const openPolicy = useCallback((policyId: string) => {
    router.push({
      pathname: "/Site/[siteId]/Insurance/policies/[policyId]",
      params: { siteId, policyId },
    });
  }, [router, siteId]);

  if (policies.isPending) return <LoadingState label="Loading policies..." />;

  return (
    <SectionList
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      sections={sections}
      keyExtractor={(policy) => policy.id}
      stickySectionHeadersEnabled={false}
      refreshing={policies.isRefetching || requests.isRefetching}
      onRefresh={() => {
        void policies.refetch();
        void requests.refetch();
      }}
      ListHeaderComponent={
        policies.data ? (
          <>
            {requests.canRequest ? (
              <View style={styles.actions}>
                <InsuranceAction
                  label="Request a quote"
                  href={{ pathname: "/Site/[siteId]/Insurance/requests/new", params: { siteId } }}
                />
                <InsuranceAction
                  label="My requests"
                  href={{ pathname: "/Site/[siteId]/Insurance/requests", params: { siteId } }}
                />
              </View>
            ) : null}
            {requests.isError ? (
              <InsuranceNotice
                message="Could not load access to insurance requests."
                retry={requests.refetch}
              />
            ) : null}
          </>
        ) : null
      }
      ListEmptyComponent={
        policies.isError ? (
          <InsuranceNotice message="Could not load policies." retry={policies.refetch} />
        ) : (
          <InsuranceNotice
            message={policies.data === null
              ? "Insurance policies for this site are unavailable."
              : "There are no insurance policies for this site yet."}
          />
        )
      }
      renderSectionHeader={({ section }) => (
        <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.text }]}>
          {section.title}
        </Text>
      )}
      ItemSeparatorComponent={ListSeparator}
      renderItem={({ item }) => (
        <InsuranceSummary
          title={item.insurer}
          status={policyStateLabels[item.state]}
          onPress={() => openPolicy(item.id)}
        >
          <InsuranceText>{item.policyNumber} · {coverageLabels[item.coverage]}</InsuranceText>
          <InsuranceText>{formatPolicyDate(item.startDate)} – {formatPolicyDate(item.endDate)}</InsuranceText>
        </InsuranceSummary>
      )}
    />
  );
}

function ListSeparator() {
  return <View style={styles.separator} />;
}
