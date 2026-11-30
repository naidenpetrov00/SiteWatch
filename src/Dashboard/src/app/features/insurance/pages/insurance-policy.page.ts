import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, TemplateRef, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { RouterLink } from '@angular/router';
import { injectQuery } from '@tanstack/angular-query-experimental';
import { firstValueFrom } from 'rxjs';

import { InsurancePolicyEditorComponent, InsurancePolicyEditorData } from '../components/insurance-policy-editor.component';
import { InsurancePolicyPdfComponent } from '../components/insurance-policy-pdf.component';
import { insuranceError, isInsuranceConflict } from '../insurance-errors';
import { InsurancePolicy, coverageLabels } from '../insurance.models';
import { injectInsuranceSiteContext } from '../insurance-site-context';
import { InsuranceService } from '../insurance.service';

@Component({
  selector: 'app-insurance-policy',
  imports: [DatePipe, InsurancePolicyPdfComponent, MatButtonModule, MatDialogModule, RouterLink],
  templateUrl: './insurance-policy.page.html',
  styleUrl: '../insurance.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class InsurancePolicyPage {
  private readonly insurance = inject(InsuranceService);
  private readonly dialog = inject(MatDialog);
  readonly siteId = input('');
  readonly policyId = input('');
  readonly site = injectInsuranceSiteContext(this.siteId);
  readonly policy = injectQuery(() => this.insurance.policyOptions(this.siteId(), this.policyId()));
  readonly coverageLabels = coverageLabels;
  readonly busy = signal(false);
  readonly refreshRequired = signal(false);
  readonly error = signal('');
  readonly loadError = computed(() => insuranceError(this.policy.error(), 'The policy could not be loaded.'));
  readonly canEdit = computed(() => this.site.canManage() && this.policy.data()?.state !== 'Voided'
    && !this.policy.isError() && !this.refreshRequired());

  edit(policy: InsurancePolicy): void {
    if (!this.canEdit() || this.busy()) return;
    this.dialog.open<InsurancePolicyEditorComponent, InsurancePolicyEditorData>(InsurancePolicyEditorComponent, {
      data: { siteId: policy.siteId, siteName: this.site.name(), policy },
      width: '44rem',
      maxWidth: 'calc(100vw - 2rem)',
      autoFocus: 'first-heading'
    });
  }

  async confirmVoid(template: TemplateRef<unknown>, policy: InsurancePolicy): Promise<void> {
    if (!this.canEdit() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const confirmation = this.dialog.open(template, {
        data: policy,
        width: '28rem',
        autoFocus: 'dialog'
      });
      if (await firstValueFrom(confirmation.afterClosed()) === true) {
        await this.insurance.voidPolicy(policy.siteId, policy.id);
      }
    } catch (error) {
      this.error.set(insuranceError(error, 'The policy could not be voided.'));
      if (isInsuranceConflict(error)) {
        this.refreshRequired.set(true);
        await this.refreshPolicy();
      }
    } finally {
      this.busy.set(false);
    }
  }

  async refreshPolicy(): Promise<void> {
    const [result] = await Promise.all([
      this.policy.refetch(),
      this.insurance.refreshPolicies(this.siteId())
    ]);
    this.refreshRequired.set(!result.isSuccess);
  }
}
