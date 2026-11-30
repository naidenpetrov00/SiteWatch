import { useLocalSearchParams } from "expo-router";

import InsurancePoliciesScreen from "@/features/sites/insurance/components/InsurancePoliciesScreen";
import { InsuranceNotice, InsurancePage } from "@/features/sites/insurance/components/InsuranceUi";
import { parseInsuranceRouteId } from "@/features/sites/insurance/presentation";

export default function InsuranceRoute() {
  const params = useLocalSearchParams();
  const siteId = parseInsuranceRouteId(params.siteId);
  return siteId ? (
    <InsurancePoliciesScreen siteId={siteId} />
  ) : (
    <InsurancePage><InsuranceNotice message="This site is unavailable." /></InsurancePage>
  );
}
