import { ChangeDetectionStrategy, Component } from '@angular/core';
import { MatTabsModule } from '@angular/material/tabs';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-insurance-shell',
  imports: [MatTabsModule, RouterLink, RouterLinkActive, RouterOutlet],
  template: `
    <h1>Insurance</h1>
    <nav mat-tab-nav-bar [tabPanel]="panel" aria-label="Insurance navigation">
      <a mat-tab-link routerLink="requests" routerLinkActive #requests="routerLinkActive"
        [active]="requests.isActive">Requests</a>
      <a mat-tab-link routerLink="expiring" routerLinkActive #expiring="routerLinkActive"
        [active]="expiring.isActive">Expiring Policies</a>
    </nav>
    <mat-tab-nav-panel #panel>
      <router-outlet />
    </mat-tab-nav-panel>
  `,
  styleUrl: '../insurance.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class InsuranceShellPage {}
