import { Routes } from '@angular/router';
import type { OfferWorkspacePage } from './features/offers/pages/offer-workspace.page';
import type { ProposalDetailsPage } from './features/proposals/pages/proposal-details.page';

import { authGuard } from './features/identity/guards/auth.guard';
import { dashboardAccessGuard } from './features/identity/guards/dashboard-access.guard';
import { guestGuard } from './features/identity/guards/guest.guard';

export const routes: Routes = [
  {
    path: 'insurance/sign-in',
    title: 'Insurance Sign In',
    data: { insuranceOnly: true },
    canMatch: [guestGuard],
    loadComponent: () =>
      import('./features/identity/pages/login.page').then((m) => m.LoginPage)
  },
  {
    path: 'sign-in',
    title: 'Sign In',
    canMatch: [guestGuard],
    loadComponent: () =>
      import('./features/identity/pages/login.page').then(
        (m) => m.LoginPage
      )
  },
  {
    canMatch: [authGuard],
    canActivateChild: [dashboardAccessGuard],
    path: '',
    loadComponent: () =>
      import('./features/dashboard/layout/dashboard-shell.component').then(
        (m) => m.DashboardShellComponent
      ),
    children: [
      {
        path: '',
        pathMatch: 'full',
        title: 'Home Page',
        loadComponent: () =>
          import('./features/home/pages/home.page').then((m) => m.HomePage)
      },
      {
        path: 'invoices/drafts/:invoiceId/review',
        title: 'Review Invoice',
        loadComponent: () =>
          import('./features/invoices/pages/invoice-draft-review.page').then((m) => m.InvoiceDraftReviewPage)
      },
      {
        path: 'invoices',
        title: 'Invoices',
        loadComponent: () =>
          import('./features/invoices/pages/invoices.page').then(
            (m) => m.InvoicesPage
          )
      },
      {
        path: 'scan-invoice',
        pathMatch: 'full',
        redirectTo: 'invoices'
      },
      {
        path: 'manage-sites',
        title: 'Manage Sites',
        loadComponent: () =>
          import('./features/sites/pages/manage-sites.page').then(
            (m) => m.ManageSitesPage
          )
      },
      {
        path: 'insurance',
        data: { insurance: true },
        loadChildren: () =>
          import('./features/insurance/insurance.routes').then((m) => m.INSURANCE_ROUTES)
      },
      {
        path: 'sites/:siteId/insurance',
        data: { insurance: true },
        loadChildren: () =>
          import('./features/insurance/insurance.routes').then((m) => m.SITE_INSURANCE_ROUTES)
      },
      {
        path: 'my-work-plans',
        title: 'My Work Plans',
        data: { workerWorkPlans: true },
        loadComponent: () =>
          import('./features/work-plans/work-plan-list.page').then((m) => m.WorkPlanListPage)
      },
      {
        path: 'sites/:siteId/work-plans/:proposalId',
        title: 'Work Plan',
        data: { workerWorkPlans: true },
        loadComponent: () =>
          import('./features/work-plans/work-plan.page').then((m) => m.WorkPlanPage)
      },
      {
        path: 'sites/:siteId/work-plans',
        title: 'Work Plans',
        loadComponent: () =>
          import('./features/work-plans/work-plan-list.page').then((m) => m.WorkPlanListPage)
      },
      {
        path: 'sites/:siteId/proposals/:proposalId',
        canDeactivate: [(page: ProposalDetailsPage) => page.canLeave()],
        title: 'Proposal Details',
        loadComponent: () =>
          import('./features/proposals/pages/proposal-details.page').then(
            (m) => m.ProposalDetailsPage
          )
      },
      {
        path: 'sites/:siteId/offers/:offerId',
        canDeactivate: [(page: OfferWorkspacePage) => page.canLeave()],
        title: 'Offer Workspace',
        loadComponent: () =>
          import('./features/offers/pages/offer-workspace.page').then(
            (m) => m.OfferWorkspacePage
          )
      },
      {
        path: 'sites/:siteId/offers',
        title: 'Site Offers',
        loadComponent: () =>
          import('./features/offers/pages/site-offers.page').then(
            (m) => m.SiteOffersPage
          )
      },
      {
        path: 'manage-sites/:siteId/media',
        title: 'Site Media & Files',
        loadComponent: () =>
          import('./features/sites/pages/site-media.page').then(
            (m) => m.SiteMediaPage
          )
      },
      {
        path: 'manage-issues',
        title: 'Manage Issues',
        loadComponent: () =>
          import('./features/issues/pages/manage-issues.page').then(
            (m) => m.ManageIssuesPage
          )
      },
      {
        path: 'manage-users',
        title: 'Manage Users',
        loadComponent: () =>
          import('./features/users/pages/manage-users.page').then(
            (m) => m.ManageUsersPage
          )
      },
      {
        path: 'manage-persons/:personId',
        title: 'Person Details',
        loadComponent: () =>
          import('./features/persons/pages/person-detail.page').then(
            (m) => m.PersonDetailPage
          )
      },
      {
        path: 'manage-persons',
        title: 'Manage Persons',
        loadComponent: () =>
          import('./features/persons/pages/manage-persons.page').then(
            (m) => m.ManagePersonsPage
          )
      },
      {
        path: 'territorial-structure',
        title: 'Manage Territorial Structure',
        loadComponent: () =>
          import('./features/territorial-structure/pages/manage-territorial-structure.page').then(
            (m) => m.ManageTerritorialStructurePage
          )
      },
      {
        path: 'manage-products/:productId',
        title: 'Product Retailer Listings',
        loadComponent: () =>
          import('./features/products/pages/product-detail.page').then(
            (m) => m.ProductDetailPage
          )
      },
      {
        path: 'manage-products',
        title: 'Manage Products',
        loadComponent: () =>
          import('./features/products/pages/manage-products.page').then(
            (m) => m.ManageProductsPage
          )
      },
      {
        path: 'manage-retailers/:retailerId',
        title: 'Retailer Product Listings',
        loadComponent: () =>
          import('./features/retailers/pages/retailer-detail.page').then(
            (m) => m.RetailerDetailPage
          )
      },
      {
        path: 'manage-retailers',
        title: 'Manage Retailers',
        loadComponent: () =>
          import('./features/retailers/pages/manage-retailers.page').then(
            (m) => m.ManageRetailersPage
          )
      },
      {
        path: 'manage-activities',
        title: 'Manage Activities',
        loadComponent: () =>
          import('./features/activities/pages/manage-activities.page').then(
            (m) => m.ManageActivitiesPage
          )
      },
      {
        path: 'asset-tracking',
        loadChildren: () =>
          import('./features/asset-tracking/asset-tracking.routes').then(
            (m) => m.ASSET_TRACKING_ROUTES
          )
      },
      {
        path: 'manage-cameras',
        title: 'Manage Cameras',
        loadComponent: () =>
          import('./features/cameras/pages/manage-cameras.page').then(
            (m) => m.ManageCamerasPage
          )
      }
    ]
  }
];
