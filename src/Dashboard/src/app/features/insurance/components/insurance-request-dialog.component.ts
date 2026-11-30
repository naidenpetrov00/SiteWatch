import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { RouterLink } from '@angular/router';
import { injectQuery } from '@tanstack/angular-query-experimental';

import { DialogShellComponent } from '../../../shared/ui/dialog-shell/dialog-shell.component';
import { insuranceError, isInsuranceConflict } from '../insurance-errors';
import { coverageLabels, RequestTransition, requestStatusLabels } from '../insurance.models';
import { InsuranceService } from '../insurance.service';
import { InsurancePolicyFormComponent, InsurancePolicySubmission } from './insurance-policy-form.component';
import { InsurancePolicyPdfComponent } from './insurance-policy-pdf.component';

interface InsuranceRequestDialogData {
  siteId: string;
  requestId: string;
}

@Component({
  selector: 'app-insurance-request-dialog',
  imports: [
    DatePipe, DialogShellComponent, InsurancePolicyFormComponent, InsurancePolicyPdfComponent,
    MatButtonModule, MatDialogModule, MatFormFieldModule, MatInputModule, RouterLink
  ],
  templateUrl: './insurance-request-dialog.component.html',
  styleUrl: '../insurance.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class InsuranceRequestDialogComponent {
  private readonly insurance = inject(InsuranceService);
  private readonly dialog = inject(MatDialogRef<InsuranceRequestDialogComponent>);
  readonly data = inject<InsuranceRequestDialogData>(MAT_DIALOG_DATA);
  readonly requestQuery = injectQuery(() => this.insurance.requestOptions(this.data.siteId, this.data.requestId));
  readonly request = computed(() => this.requestQuery.data()?.request);
  readonly renewal = injectQuery(() =>
    this.insurance.policyOptions(this.data.siteId, this.request()?.renewalOfPolicyId ?? '')
  );
  readonly mode = signal<'existing' | 'new' | null>(null);
  readonly candidates = injectQuery(() => ({
    ...this.insurance.policiesOptions(this.data.siteId, 'all'),
    enabled: this.mode() === 'existing' && this.request()?.status === 'InProgress'
  }));
  readonly availablePolicies = computed(() => (this.candidates.data() ?? []).filter(policy =>
    policy.state !== 'Voided' && policy.id !== this.request()?.renewalOfPolicyId
  ));
  readonly selectedPolicyId = signal('');
  readonly busy = signal(false);
  readonly refreshRequired = signal(false);
  readonly error = signal('');
  readonly savedPolicyId = signal<string | null>(null);
  readonly resultPolicyId = computed(() => this.request()?.resultPolicyId ?? this.savedPolicyId());
  readonly uploadTarget = signal<{ policyId: string; file: File } | null>(null);
  readonly coverageLabels = coverageLabels;
  readonly statusLabels = requestStatusLabels;
  readonly loadError = computed(() =>
    insuranceError(this.requestQuery.error(), 'The request could not be loaded.')
  );
  readonly candidatesError = computed(() =>
    insuranceError(this.candidates.error(), 'The policies for this site could not be loaded.')
  );

  takeRequest(): void {
    void this.transition({ status: 'InProgress' });
  }

  closeWithoutPolicy(): void {
    void this.transition({ status: 'ClosedWithoutPolicy' });
  }

  selectExistingPolicy(event: Event): void {
    this.selectedPolicyId.set((event.target as HTMLSelectElement).value);
  }

  useExistingPolicy(): void {
    const policyId = this.selectedPolicyId();
    if (!this.candidates.isError() && this.availablePolicies().some(policy => policy.id === policyId)) {
      void this.transition({ status: 'PolicyIssued', policyId });
    }
  }

  useNewPolicy(submission: InsurancePolicySubmission): void {
    void this.transition({ status: 'PolicyIssued', policy: submission.policy }, submission.file);
  }

  async refreshRequest(): Promise<void> {
    const [result] = await Promise.all([
      this.requestQuery.refetch(),
      this.insurance.refreshRequestQueue(),
      this.insurance.refreshPolicies(this.data.siteId)
    ]);
    this.refreshRequired.set(!result.isSuccess);
    if (result.data?.request.status !== 'InProgress') this.mode.set(null);
  }

  private async transition(transition: RequestTransition, file: File | null = null): Promise<void> {
    const status = this.request()?.status;
    const expected = transition.status === 'InProgress' ? 'Submitted' : 'InProgress';
    if (this.busy() || this.refreshRequired() || this.requestQuery.isError() || status !== expected) return;

    this.busy.set(true);
    this.dialog.disableClose = true;
    this.error.set('');
    try {
      const result = await this.insurance.changeRequest(this.data.siteId, this.data.requestId, transition);
      this.mode.set(null);
      this.savedPolicyId.set(result.request.resultPolicyId);
      if (file && result.request.resultPolicyId) {
        this.uploadTarget.set({ policyId: result.request.resultPolicyId, file });
      }
    } catch (error) {
      this.error.set(insuranceError(error, 'The request status could not be changed.'));
      if (isInsuranceConflict(error)) {
        this.refreshRequired.set(true);
        this.selectedPolicyId.set('');
        await this.refreshRequest();
      }
    } finally {
      this.busy.set(false);
      this.dialog.disableClose = false;
    }
  }
}
