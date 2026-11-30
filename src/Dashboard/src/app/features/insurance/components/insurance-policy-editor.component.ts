import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { RouterLink } from '@angular/router';
import { injectQuery } from '@tanstack/angular-query-experimental';

import { DialogShellComponent } from '../../../shared/ui/dialog-shell/dialog-shell.component';
import { insuranceError, isInsuranceConflict } from '../insurance-errors';
import { InsurancePolicy } from '../insurance.models';
import { InsuranceService } from '../insurance.service';
import { InsurancePolicyFormComponent, InsurancePolicySubmission } from './insurance-policy-form.component';
import { InsurancePolicyPdfComponent } from './insurance-policy-pdf.component';

export interface InsurancePolicyEditorData {
  siteId: string;
  siteName?: string;
  policy?: InsurancePolicy;
}

@Component({
  selector: 'app-insurance-policy-editor',
  imports: [
    DialogShellComponent, InsurancePolicyFormComponent, InsurancePolicyPdfComponent,
    MatButtonModule, MatDialogModule, RouterLink
  ],
  template: `
    <app-dialog-shell [title]="data.policy ? 'Edit Insurance Policy' : 'Register Insurance Policy'"
      [subtitle]="data.siteName ?? null" [closeDisabled]="busy()">
      @if (saved(); as policy) {
        <p class="insurance-message" role="status">
          Policy saved.
          <a [routerLink]="['/sites', data.siteId, 'insurance', 'policies', policy.id]" mat-dialog-close>
            View policy {{ policy.policyNumber }}
          </a>
        </p>
        @if (pdf(); as file) {
          <app-insurance-policy-pdf [siteId]="data.siteId" [policyId]="policy.id" [initialFile]="file" />
        }
      } @else {
        @if (error()) {
          <p class="insurance-message insurance-error" role="alert">{{ error() }}</p>
        }
        @if (conflict()) {
          @if (latest(); as current) {
            <p class="insurance-message" role="status">
              Current record: {{ current.state }} · {{ current.insurer }} · {{ current.policyNumber }} ·
              {{ current.startDate }} – {{ current.endDate }}
              @if (!refreshRequired() && current.state !== 'Voided') {
                The form now shows the latest values. Reapply your correction before saving.
              }
            </p>
          }
          @if (refreshRequired() && !busy()) {
            <button mat-stroked-button type="button" [disabled]="currentPolicy.isFetching()"
              (click)="refreshPolicy()">Refresh policy</button>
          }
        }
        <app-insurance-policy-form [initial]="latest() ?? data.policy" [allowPdf]="!data.policy" [busy]="busy()"
          [blocked]="refreshRequired() || latest()?.state === 'Voided'" (saved)="save($event)" />
      }
    </app-dialog-shell>
  `,
  styleUrl: '../insurance.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class InsurancePolicyEditorComponent {
  private readonly insurance = inject(InsuranceService);
  private readonly dialog = inject(MatDialogRef<InsurancePolicyEditorComponent>);
  readonly data = inject<InsurancePolicyEditorData>(MAT_DIALOG_DATA);
  readonly busy = signal(false);
  readonly conflict = signal(false);
  readonly refreshRequired = signal(false);
  readonly error = signal('');
  readonly saved = signal<InsurancePolicy | null>(null);
  readonly latest = signal<InsurancePolicy | null>(null);
  readonly pdf = signal<File | null>(null);
  readonly currentPolicy = injectQuery(() => this.insurance.policyOptions(this.data.siteId, this.data.policy?.id ?? ''));

  async save(submission: InsurancePolicySubmission): Promise<void> {
    if (this.busy() || this.saved() || this.refreshRequired() || this.latest()?.state === 'Voided') return;

    this.busy.set(true);
    this.dialog.disableClose = true;
    this.error.set('');
    try {
      const policy = this.data.policy
        ? await this.insurance.updatePolicy(this.data.siteId, this.data.policy.id, submission.policy)
        : await this.insurance.registerPolicy(this.data.siteId, submission.policy);
      if (this.data.policy) {
        this.dialog.close();
      } else {
        this.pdf.set(submission.file);
        this.saved.set(policy);
      }
    } catch (error) {
      this.error.set(insuranceError(error, 'The policy could not be saved.'));
      if (isInsuranceConflict(error)) {
        this.conflict.set(true);
        await this.refreshPolicy();
      }
    } finally {
      this.busy.set(false);
      this.dialog.disableClose = false;
    }
  }

  async refreshPolicy(): Promise<void> {
    if (!this.data.policy) {
      await this.insurance.refreshPolicies(this.data.siteId);
      return;
    }
    this.refreshRequired.set(true);
    const [result] = await Promise.all([
      this.currentPolicy.refetch(),
      this.insurance.refreshPolicies(this.data.siteId)
    ]);
    if (result.isSuccess) {
      // Refresh the form even if the query reused an identical cached object.
      this.latest.set({ ...result.data });
      this.error.set('The policy changed while you were editing.');
      this.refreshRequired.set(false);
    }
  }
}
