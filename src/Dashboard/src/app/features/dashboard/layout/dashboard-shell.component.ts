import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild
} from '@angular/core';
import {
  IsActiveMatchOptions,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet
} from '@angular/router';

import { CdkMenu, CdkMenuModule } from '@angular/cdk/menu';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatToolbarModule } from '@angular/material/toolbar';

import { AuthSessionService } from '../../../core/auth/services/auth-session.service';
import { ThemePreferenceService } from '../../../core/theme/theme-preference.service';
import { IdentityAuthService } from '../../identity/services/identity-auth.service';

interface DashboardNavigationLink {
  path: string;
  label: string;
  exact?: boolean;
  icon?: string;
}

interface DashboardNavigationGroup {
  label: string;
  links: readonly DashboardNavigationLink[];
}

@Component({
  selector: 'app-dashboard-shell',
  imports: [
    CdkMenuModule,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    MatButtonModule,
    MatIconModule,
    MatToolbarModule
  ],
  templateUrl: './dashboard-shell.component.html',
  styleUrl: './dashboard-shell.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class DashboardShellComponent {
  private readonly exactMatchOptions: IsActiveMatchOptions = {
    paths: 'exact',
    matrixParams: 'ignored',
    queryParams: 'ignored',
    fragment: 'ignored'
  };

  private readonly router = inject(Router);
  private readonly identityAuthService = inject(IdentityAuthService);
  private readonly navigationToggle = viewChild.required('navigationToggle', {
    read: ElementRef<HTMLButtonElement>
  });
  readonly insuranceOnly = inject(AuthSessionService).isInsuranceOnly;
  readonly isWorker = inject(AuthSessionService).isWorker;
  protected readonly mobileNavigationOpen = signal(false);
  protected readonly insuranceLink = { path: '/insurance', label: 'Insurance' };
  protected readonly workPlansLink = { path: '/my-work-plans', label: 'My Work Plans' };
  protected readonly invoiceNavigation: DashboardNavigationGroup = {
    label: 'Invoice Management',
    links: [
      { path: '/invoices', label: 'Invoices', exact: true, icon: 'receipt_long' },
      { path: '/scan-invoice', label: 'Scan Invoice', exact: true }
    ]
  };
  protected readonly sitesNavigation: DashboardNavigationGroup = {
    label: 'Sites Management',
    links: [
      { path: '/manage-sites', label: 'Manage Sites', exact: true },
      { path: '/manage-issues', label: 'Manage Issues', exact: true },
      this.insuranceLink
    ]
  };
  protected readonly administrationNavigation: DashboardNavigationGroup = {
    label: 'Administration',
    links: [
      { path: '/asset-tracking', label: 'Asset Tracking' },
      { path: '/manage-users', label: 'Manage Users', exact: true },
      { path: '/manage-persons', label: 'Manage Persons', exact: true },
      { path: '/territorial-structure', label: 'Territorial Structure', exact: true },
      { path: '/manage-products', label: 'Manage Products', exact: true },
      { path: '/manage-retailers', label: 'Manage Retailers', exact: true },
      { path: '/manage-activities', label: 'Manage Activities', exact: true },
      { path: '/manage-cameras', label: 'Manage Cameras', exact: true }
    ]
  };
  protected readonly mobileNavigationGroups = computed<readonly DashboardNavigationGroup[]>(() =>
    this.insuranceOnly()
      ? [{
          label: '',
          links: this.isWorker() ? [this.insuranceLink, this.workPlansLink] : [this.insuranceLink]
        }]
      : [this.invoiceNavigation, this.sitesNavigation, this.administrationNavigation]
  );
  protected readonly theme = inject(ThemePreferenceService);
  protected readonly themeOptions = [
    { value: 'system', label: 'System' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' }
  ] as const;

  protected openMobileNavigation(panel: HTMLDialogElement): void {
    panel.showModal();
    this.mobileNavigationOpen.set(true);
  }

  protected onMobileNavigationClosed(panel: HTMLDialogElement): void {
    if (panel.open) {
      return;
    }

    this.mobileNavigationOpen.set(false);
    const toggle = this.navigationToggle().nativeElement;
    if (toggle.getClientRects().length > 0) {
      toggle.focus();
    }
  }

  protected closeMobileNavigationOnResize(panel: HTMLDialogElement): void {
    if (panel.open && this.navigationToggle().nativeElement.getClientRects().length === 0) {
      panel.close();
    }
  }

  protected onMobileNavigationLink(event: MouseEvent, panel: HTMLDialogElement): void {
    if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      panel.close();
    }
  }

  protected moveThemeFocus(event: Event, menu: CdkMenu, nextIndex: number): void {
    event.preventDefault();
    event.stopPropagation();
    const optionCount = this.themeOptions.length;
    menu.setActiveMenuItem((nextIndex + optionCount) % optionCount);
  }

  async logOut(): Promise<void> {
    const signIn = this.insuranceOnly() ? '/insurance/sign-in' : '/sign-in';
    this.identityAuthService.logOut();
    await this.router.navigateByUrl(signIn);
  }

  isInvoiceManagementActive(): boolean {
    return (
      this.router.isActive('/invoices', this.exactMatchOptions) ||
      this.router.isActive('/scan-invoice', this.exactMatchOptions)
    );
  }

  isSitesManagementActive(): boolean {
    return (
      this.router.isActive('/manage-sites', this.exactMatchOptions) ||
      this.router.isActive('/manage-issues', this.exactMatchOptions) ||
      this.router.url.startsWith('/insurance') ||
      this.router.url.startsWith('/sites/')
    );
  }

  isAdministrationActive(): boolean {
    return (
      this.router.isActive('/manage-users', this.exactMatchOptions) ||
      this.router.isActive('/manage-persons', this.exactMatchOptions) ||
      this.router.isActive('/territorial-structure', this.exactMatchOptions) ||
      this.router.isActive('/manage-products', this.exactMatchOptions) ||
      this.router.isActive('/manage-retailers', this.exactMatchOptions) ||
      this.router.isActive('/manage-activities', this.exactMatchOptions) ||
      this.router.url.startsWith('/asset-tracking') ||
      this.router.isActive('/manage-cameras', this.exactMatchOptions)
    );
  }
}
