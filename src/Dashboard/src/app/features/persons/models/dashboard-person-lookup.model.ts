export interface DashboardPersonLookup {
  id: string;
  displayName: string;
  firstName: string | null;
  middleName: string | null;
  lastName: string | null;
  companyName: string | null;
  eik?: string | null;
}
