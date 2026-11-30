export type InsuranceCoverage = 'Building' | 'Contents' | 'Both';
export type InsuranceRequestStatus = 'Submitted' | 'InProgress' | 'PolicyIssued' | 'ClosedWithoutPolicy';
export type InsurancePolicyState = 'Upcoming' | 'Current' | 'Expired' | 'Voided';
export type PolicyView = 'all' | 'current' | 'upcoming' | 'history';
export type RequestFilter = InsuranceRequestStatus | 'all' | 'open';

export const coverageLabels: Readonly<Record<InsuranceCoverage, string>> = {
  Building: 'Building',
  Contents: 'Home contents',
  Both: 'Building and home contents'
};

export const requestStatusLabels: Readonly<Record<InsuranceRequestStatus, string>> = {
  Submitted: 'Submitted',
  InProgress: 'In progress',
  PolicyIssued: 'Policy issued',
  ClosedWithoutPolicy: 'Closed without a policy'
};

export interface PolicyInput {
  insurer: string;
  policyNumber: string;
  coverage: InsuranceCoverage;
  coverageDescription: string | null;
  startDate: string;
  endDate: string;
  claimsPhone: string | null;
}

export interface InsurancePolicy extends PolicyInput {
  id: string;
  siteId: string;
  state: InsurancePolicyState;
  hasDocument: boolean;
  voidedAt: string | null;
}

export interface InsuranceRequest {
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
  takenAt: string | null;
  closedAt: string | null;
}

export interface DashboardInsuranceRequest {
  siteName: string;
  submittedByUserId: string;
  takenByUserId: string | null;
  closedByUserId: string | null;
  request: InsuranceRequest;
}

export interface ExpiringPolicy {
  siteName: string;
  policy: InsurancePolicy;
}

export interface InsurancePage<T> {
  items: readonly T[];
  filteredCount: number;
  totalCount: number;
}

export type RequestTransition =
  | { status: 'InProgress' | 'ClosedWithoutPolicy' }
  | { status: 'PolicyIssued'; policyId: string }
  | { status: 'PolicyIssued'; policy: PolicyInput };

export interface InsuranceSite {
  id: string;
  numberId: number;
  name: string;
  address: string;
}
