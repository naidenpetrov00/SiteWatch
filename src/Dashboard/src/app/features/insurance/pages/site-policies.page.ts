import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatTabsModule } from '@angular/material/tabs';
import { RouterLink } from '@angular/router';
import { injectQuery } from '@tanstack/angular-query-experimental';

import { InsurancePolicyEditorComponent, InsurancePolicyEditorData } from '../components/insurance-policy-editor.component';
import { insuranceError } from '../insurance-errors';
import { PolicyView, coverageLabels } from '../insurance.models';
import { injectInsuranceSiteContext } from '../insurance-site-context';
import { InsuranceService } from '../insurance.service';

@Component({
  selector: 'app-site-policies',
  imports: [MatButtonModule, MatTabsModule, RouterLink],
  templateUrl: './site-policies.page.html',
  styleUrl: '../insurance.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class SitePoliciesPage {
  private readonly insurance = inject(InsuranceService);
  private readonly dialog = inject(MatDialog);
  readonly siteId = input('');
  readonly site = injectInsuranceSiteContext(this.siteId);
  readonly views: readonly { value: PolicyView; label: string; empty: string }[] = [
    { value: 'current', label: 'Current', empty: 'This site has no current policies.' },
    { value: 'upcoming', label: 'Upcoming', empty: 'This site has no upcoming policies.' },
    { value: 'history', label: 'History', empty: 'This site has no expired or voided policies.' }
  ];
  readonly index = signal(0);
  readonly view = computed(() => this.views[this.index()]);
  readonly policies = injectQuery(() => this.insurance.policiesOptions(this.siteId(), this.view().value));
  readonly coverageLabels = coverageLabels;
  readonly loadError = computed(() => insuranceError(this.policies.error(), 'The site policies could not be loaded.'));

  register(): void {
    if (!this.site.canManage() || !this.siteId() || this.policies.isError()) return;
    this.dialog.open<InsurancePolicyEditorComponent, InsurancePolicyEditorData>(InsurancePolicyEditorComponent, {
      data: { siteId: this.siteId(), siteName: this.site.name() },
      width: '44rem',
      maxWidth: 'calc(100vw - 2rem)',
      autoFocus: 'first-heading'
    });
  }
}
