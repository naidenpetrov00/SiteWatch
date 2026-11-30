import { useLocalSearchParams } from "expo-router";

import InsurancePolicyScreen from "@/features/sites/insurance/components/InsurancePolicyScreen";
import { InsuranceNotice, InsurancePage } from "@/features/sites/insurance/components/InsuranceUi";
import { parseInsuranceRouteId } from "@/features/sites/insurance/presentation";

export default function InsurancePolicyRoute() {
  const params = useLocalSearchParams();
  const siteId = parseInsuranceRouteId(params.siteId);
  const policyId = parseInsuranceRouteId(params.policyId);
  return siteId && policyId ? (
    <InsurancePolicyScreen siteId={siteId} policyId={policyId} />
  ) : (
    <InsurancePage><InsuranceNotice message="This policy is unavailable." /></InsurancePage>
  );
}
