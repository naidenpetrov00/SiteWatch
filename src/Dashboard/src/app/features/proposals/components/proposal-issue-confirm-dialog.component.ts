import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

import { DialogActionBarComponent } from '../../../shared/ui/dialog-action-bar/dialog-action-bar.component';
import { DialogShellComponent } from '../../../shared/ui/dialog-shell/dialog-shell.component';

import { ProposalRevisionReview } from '../models/proposal.models';
import { ProposalChangeRequestComponent } from './proposal-change-request.component';

export interface ProposalIssueConfirmDialogData {
  proposalNumber: number;
  revisionNumber: number;
  review?: ProposalRevisionReview;
  discard?: boolean;
}

@Component({
  selector: 'app-proposal-issue-confirm-dialog',
  imports: [DialogActionBarComponent, DialogShellComponent, ProposalChangeRequestComponent],
  template: `
    <app-dialog-shell
      eyebrow="Proposal Lifecycle"
      [title]="actionLabel"
    >
      <p>Proposal #{{ data.proposalNumber }} · Revision {{ data.revisionNumber }}</p>
      @let review = data.review;
      @if (data.discard) {
        <p>The draft will remain in history as Discarded. A new draft can use this revision number.</p>
      } @else if (review) {
        <p>Base revision {{ review.baseRevisionNumber }} · {{ review.baseStatus }}</p>
        <dl>
          <dt>Valid Until</dt><dd>{{ review.validUntil }}</dd>
          <dt>Public Notes</dt><dd>{{ review.publicNotes || '—' }}</dd>
          <dt>Payment Terms</dt><dd>{{ review.paymentTerms || '—' }}</dd>
          <dt>Change Summary</dt><dd>{{ review.changeSummary }}</dd>
          <dt>New Total</dt><dd>{{ review.commercialTotals.total }} EUR</dd>
        </dl>
        @if (review.warnings.length) {
          <section aria-labelledby="revision-issue-warnings">
            <h3 id="revision-issue-warnings">Warnings</h3>
            <ul>
              @for (warning of review.warnings; track $index) {
                <li>{{ warning }}</li>
              }
            </ul>
          </section>
        }
        @if (review.linkedRequest; as change) {
          <app-proposal-change-request [request]="change" />
          @if (change.status !== 'Open') {
            <p>This request is closed. Confirm that you still want to issue this revision.</p>
          }
        }
        @if (review.latestRequest; as change) {
          @if (change.id !== review.linkedRequest?.id) {
            <app-proposal-change-request [request]="change" />
          }
        }
      } @else {
        <p>Issuance stores the permanent PDF and makes this revision immutable.</p>
      }
      <app-dialog-action-bar
        dialog-shell-actions
        cancelLabel="Cancel"
        [submitLabel]="actionLabel"
        (cancel)="cancel()"
        (submit)="confirm()"
      />
    </app-dialog-shell>
  `,
  styles: ['dd { white-space: pre-wrap; overflow-wrap: anywhere; }'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ProposalIssueConfirmDialogComponent {
  private readonly dialogRef = inject(
    MatDialogRef<ProposalIssueConfirmDialogComponent>
  );
  readonly data = inject<ProposalIssueConfirmDialogData>(MAT_DIALOG_DATA);

  get actionLabel(): string {
    if (this.data.discard) return 'Discard Revision Draft';
    return this.data.review ? 'Issue Revision' : 'Issue Proposal';
  }

  cancel(): void {
    this.dialogRef.close(false);
  }

  confirm(): void {
    this.dialogRef.close(true);
  }
}
