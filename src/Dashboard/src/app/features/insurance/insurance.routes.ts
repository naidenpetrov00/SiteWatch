import { Routes } from '@angular/router';

import { InsuranceShellPage } from './pages/insurance-shell.page';

export const INSURANCE_ROUTES: Routes = [{
  path: '',
  component: InsuranceShellPage,
  children: [
    { path: '', pathMatch: 'full', redirectTo: 'requests' },
    {
      path: 'requests',
      title: 'Insurance Requests',
      loadComponent: () => import('./pages/insurance-requests.page').then(m => m.InsuranceRequestsPage)
    },
    {
      path: 'expiring',
      title: 'Expiring Insurance Policies',
      loadComponent: () => import('./pages/expiring-policies.page').then(m => m.ExpiringPoliciesPage)
    }
  ]
}];

export const SITE_INSURANCE_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'policies' },
  {
    path: 'policies',
    title: 'Site Insurance Policies',
    loadComponent: () => import('./pages/site-policies.page').then(m => m.SitePoliciesPage)
  },
  {
    path: 'policies/:policyId',
    title: 'Insurance Policy',
    loadComponent: () => import('./pages/insurance-policy.page').then(m => m.InsurancePolicyPage)
  }
];
