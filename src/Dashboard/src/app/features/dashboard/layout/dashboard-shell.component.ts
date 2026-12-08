import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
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
  readonly insuranceOnly = inject(AuthSessionService).isInsuranceOnly;
  readonly isWorker = inject(AuthSessionService).isWorker;
  protected readonly theme = inject(ThemePreferenceService);
  protected readonly themeOptions = [
    { value: 'system', label: 'System' },
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' }
  ] as const;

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
