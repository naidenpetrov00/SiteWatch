export const coverageLabels = {
  Building: "Building",
  Contents: "Contents",
  Both: "Both",
} as const;

export const policyStateLabels = {
  Current: "Current",
  Upcoming: "Upcoming",
  Expired: "Expired",
  Voided: "Voided",
} as const;

export const requestStatusLabels = {
  Submitted: "Submitted",
  InProgress: "In progress",
  PolicyIssued: "Policy issued",
  ClosedWithoutPolicy: "Closed without policy",
} as const;

export type InsuranceCoverage = keyof typeof coverageLabels;
export type InsurancePolicyState = keyof typeof policyStateLabels;
export type InsuranceRequestStatus = keyof typeof requestStatusLabels;

export type InsurancePolicy = {
  id: string;
  siteId: string;
  insurer: string;
  policyNumber: string;
  coverage: InsuranceCoverage;
  coverageDescription: string | null;
  startDate: string;
  endDate: string;
  claimsPhone: string | null;
  state: InsurancePolicyState;
  hasDocument: boolean;
};

export type InsuranceRequest = {
  id: string;
  siteId: string;
  siteAddress: string;
  coverage: InsuranceCoverage;
  contactPhone: string;
  note: string | null;
  status: InsuranceRequestStatus;
  renewalOfPolicyId: string | null;
  resultPolicyId: string | null;
  resultPolicyState: InsurancePolicyState | null;
  submittedAt: string;
};

export type SubmitInsuranceRequest = {
  coverage: InsuranceCoverage;
  contactPhone: string;
  note?: string;
  renewalOfPolicyId?: string;
};
