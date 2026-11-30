import { useLocalSearchParams } from "expo-router";

import { InsuranceRequestScreen } from "@/features/sites/insurance/components/InsuranceRequestsScreen";
import { InsuranceNotice, InsurancePage } from "@/features/sites/insurance/components/InsuranceUi";
import { parseInsuranceRouteId } from "@/features/sites/insurance/presentation";

export default function InsuranceRequestRoute() {
  const params = useLocalSearchParams();
  const siteId = parseInsuranceRouteId(params.siteId);
  const requestId = parseInsuranceRouteId(params.requestId);
  return siteId && requestId ? (
    <InsuranceRequestScreen siteId={siteId} requestId={requestId} />
  ) : (
    <InsurancePage><InsuranceNotice message="This insurance request is unavailable." /></InsurancePage>
  );
}
