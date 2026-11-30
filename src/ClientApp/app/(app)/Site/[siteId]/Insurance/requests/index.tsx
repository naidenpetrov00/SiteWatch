import { useLocalSearchParams } from "expo-router";

import { InsuranceRequestsScreen } from "@/features/sites/insurance/components/InsuranceRequestsScreen";
import { InsuranceNotice, InsurancePage } from "@/features/sites/insurance/components/InsuranceUi";
import { parseInsuranceRouteId } from "@/features/sites/insurance/presentation";

export default function InsuranceRequestsRoute() {
  const params = useLocalSearchParams();
  const siteId = parseInsuranceRouteId(params.siteId);
  return siteId ? (
    <InsuranceRequestsScreen siteId={siteId} />
  ) : (
    <InsurancePage><InsuranceNotice message="Insurance requests for this site are unavailable." /></InsurancePage>
  );
}
