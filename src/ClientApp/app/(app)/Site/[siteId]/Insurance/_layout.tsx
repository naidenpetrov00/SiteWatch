import { useQueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { useEffect } from "react";
import { AppState } from "react-native";

import { insuranceQueryKey } from "@/features/sites/insurance/api";
import { InsuranceNotice, InsurancePage } from "@/features/sites/insurance/components/InsuranceUi";
import { useAuth } from "@/store/auth_context";

export default function InsuranceLayout() {
  const { user, accessToken } = useAuth();
  const queryClient = useQueryClient();

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void queryClient.invalidateQueries({ queryKey: insuranceQueryKey });
      }
    });
    return () => subscription.remove();
  }, [queryClient]);

  if (!user || !accessToken) {
    return (
      <InsurancePage>
        <InsuranceNotice message="Sign in to view insurance." />
      </InsurancePage>
    );
  }

  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: "Insurance" }} />
      <Stack.Screen name="policies/[policyId]" options={{ title: "Policy details" }} />
      <Stack.Screen name="requests/index" options={{ title: "My requests" }} />
      <Stack.Screen name="requests/new" options={{ title: "Insurance request" }} />
      <Stack.Screen name="requests/[requestId]" options={{ title: "Request details" }} />
    </Stack>
  );
}
