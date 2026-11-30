import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import LoadingState from "@/components/app/LoadingState";
import { useGetSitesByUserId } from "@/features/sites/api/get-sites-by-user";
import { useColorPalette } from "@/hooks/useColorPalette";
import {
  insuranceErrorStatus,
  useInsurancePolicy,
  useInsuranceRequests,
  useSubmitInsuranceRequest,
} from "../api";
import { coverageLabels, type InsuranceCoverage } from "../types";
import { InsuranceRequestAccessState } from "./InsuranceRequestsScreen";
import {
  InsuranceAction,
  InsuranceNotice,
  InsurancePage,
  InsuranceRow,
  InsuranceText,
} from "./InsuranceUi";

const coverageOptions: InsuranceCoverage[] = ["Building", "Contents", "Both"];
const MAX_PHONE_LENGTH = 64;
const MAX_NOTE_LENGTH = 2000;

export default function NewInsuranceRequestScreen({
  siteId,
  renewalOfPolicyId,
}: {
  siteId: string;
  renewalOfPolicyId?: string;
}) {
  const colors = useColorPalette();
  const router = useRouter();
  const requests = useInsuranceRequests(siteId);
  const sites = useGetSitesByUserId();
  const site = sites.data?.find((item) => item.id === siteId);
  const policy = useInsurancePolicy(siteId, renewalOfPolicyId, requests.canRequest);
  const submit = useSubmitInsuranceRequest(siteId);
  const submitting = useRef(false);
  const [coverage, setCoverage] = useState<InsuranceCoverage>();
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [validationError, setValidationError] = useState("");
  const selectedCoverage = coverage ?? policy.data?.coverage;
  const uncertainSubmission = submit.isError && insuranceErrorStatus(submit.error) === undefined;

  if (!requests.canRequest) return <InsuranceRequestAccessState requests={requests} />;
  if (sites.isPending || (renewalOfPolicyId && policy.isPending)) {
    return <LoadingState label="Loading request form..." />;
  }
  if (!site) {
    return (
      <InsurancePage>
        <InsuranceNotice
          message={sites.isError ? "Could not load the site." : "This site is unavailable."}
          retry={sites.isError ? sites.refetch : undefined}
        />
      </InsurancePage>
    );
  }
  if (renewalOfPolicyId && (policy.isError || !policy.data || policy.data.state === "Voided")) {
    return (
      <InsurancePage>
        <InsuranceNotice
          message={policy.isError ? "Could not load the policy." : "This policy is unavailable for renewal."}
          retry={policy.isError ? policy.refetch : undefined}
        />
      </InsurancePage>
    );
  }

  const handleSubmit = () => {
    if (submitting.current || requests.isFetching || policy.isFetching) return;
    const contactPhone = phone.trim();
    if (!selectedCoverage) {
      setValidationError("Select the coverage you need.");
      return;
    }
    if (!/^[0-9+(). -]+$/.test(contactPhone) || contactPhone.replace(/\D/g, "").length < 5) {
      setValidationError("Enter a phone number containing at least five digits.");
      return;
    }

    setValidationError("");
    submitting.current = true;
    submit.mutate(
      { coverage: selectedCoverage, contactPhone, note: note.trim() || undefined, renewalOfPolicyId },
      {
        onSuccess: (request) => {
          if (!request) return;
          router.replace({
            pathname: "/Site/[siteId]/Insurance/requests/[requestId]",
            params: { siteId, requestId: request.id },
          });
        },
        onError: (error) => {
          if (renewalOfPolicyId && insuranceErrorStatus(error) === 409) void policy.refetch();
        },
        onSettled: () => {
          submitting.current = false;
        },
      },
    );
  };

  return (
    <InsurancePage
      refreshing={requests.isRefetching || sites.isRefetching || policy.isRefetching}
      onRefresh={() => {
        void requests.refetch();
        void sites.refetch();
        if (renewalOfPolicyId) void policy.refetch();
      }}
    >
      <View style={styles.fields}>
        <InsuranceRow label="Site" value={site.name} />
        <InsuranceRow label="Address" value={site.address} />
        {policy.data ? <InsuranceRow label="Policy number" value={policy.data.policyNumber} /> : null}
      </View>
      <View style={styles.fields} accessibilityRole="radiogroup">
        <Text style={[styles.label, { color: colors.text }]}>Coverage</Text>
        {coverageOptions.map((option) => {
          const checked = option === selectedCoverage;
          return (
            <Pressable
              key={option}
              accessibilityRole="radio"
              accessibilityState={{ checked, disabled: submit.isPending }}
              disabled={submit.isPending}
              onPress={() => {
                setCoverage(option);
                setValidationError("");
              }}
              style={({ pressed }) => [
                styles.option,
                {
                  borderColor: checked ? colors.primary : colors.secondary,
                  opacity: pressed ? 0.6 : 1,
                },
              ]}
            >
              <Ionicons
                accessible={false}
                name={checked ? "radio-button-on" : "radio-button-off"}
                color={checked ? colors.primary : colors.icon}
                size={20}
              />
              <InsuranceText>{coverageLabels[option]}</InsuranceText>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.fields}>
        <Text style={[styles.label, { color: colors.text }]}>Contact phone</Text>
        <TextInput
          accessibilityLabel="Contact phone"
          autoComplete="tel"
          editable={!submit.isPending}
          keyboardType="phone-pad"
          maxLength={MAX_PHONE_LENGTH}
          onChangeText={(value) => {
            setPhone(value);
            setValidationError("");
          }}
          style={[styles.input, { color: colors.text, borderColor: colors.secondary }]}
          value={phone}
        />
        <InsuranceText>Our team will call you at this number about your request.</InsuranceText>
      </View>
      <View style={styles.fields}>
        <Text style={[styles.label, { color: colors.text }]}>Note (optional)</Text>
        <TextInput
          accessibilityLabel="Note (optional)"
          editable={!submit.isPending}
          maxLength={MAX_NOTE_LENGTH}
          multiline
          onChangeText={setNote}
          style={[styles.input, styles.note, { color: colors.text, borderColor: colors.secondary }]}
          value={note}
        />
      </View>
      {validationError ? <InsuranceNotice message={validationError} /> : null}
      {uncertainSubmission ? (
        <InsuranceNotice message="Could not confirm submission. Check My requests before trying again." />
      ) : submit.isError ? (
        <InsuranceNotice message="Could not submit your request. Please try again." />
      ) : null}
      {uncertainSubmission ? (
        <InsuranceAction
          label="My requests"
          onPress={() =>
            router.push({ pathname: "/Site/[siteId]/Insurance/requests", params: { siteId } })
          }
        />
      ) : null}
      <InsuranceAction
        label={submit.isPending ? "Submitting..." : "Submit request"}
        busy={submit.isPending}
        disabled={submit.isPending || requests.isFetching || policy.isFetching}
        onPress={handleSubmit}
      />
    </InsurancePage>
  );
}

const styles = StyleSheet.create({
  fields: { gap: 8 },
  label: { fontSize: 15, fontWeight: "700" },
  input: { minHeight: 44, padding: 12, borderWidth: 1, borderRadius: 10 },
  note: { minHeight: 96, textAlignVertical: "top" },
  option: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 10,
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
  },
});
