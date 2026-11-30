import { useLocalSearchParams } from "expo-router";

import { InsuranceNotice, InsurancePage } from "@/features/sites/insurance/components/InsuranceUi";
import NewInsuranceRequestScreen from "@/features/sites/insurance/components/NewInsuranceRequestScreen";
import { parseInsuranceRouteId } from "@/features/sites/insurance/presentation";
import { useAuth } from "@/store/auth_context";

export default function NewInsuranceRequestRoute() {
  const params = useLocalSearchParams();
  const { user } = useAuth();
  const siteId = parseInsuranceRouteId(params.siteId);
  const renewalOfPolicyId = parseInsuranceRouteId(params.renewalOfPolicyId);

  if (!siteId || (params.renewalOfPolicyId !== undefined && !renewalOfPolicyId)) {
    return (
      <InsurancePage><InsuranceNotice message="This insurance request is unavailable." /></InsurancePage>
    );
  }
  return (
    <NewInsuranceRequestScreen
      key={`${user?.id}:${siteId}:${renewalOfPolicyId ?? ""}`}
      siteId={siteId}
      renewalOfPolicyId={renewalOfPolicyId}
    />
  );
}
