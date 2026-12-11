import { ChangeDetectionStrategy, Component, computed, HostListener, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { debounceTime } from 'rxjs';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

import { DialogShellComponent } from '../../../shared/ui/dialog-shell/dialog-shell.component';
import { formatExactEuro } from '../../../shared/purchasing/exact-euro';
import type { InitialProposalFields, InitialProposalReview, OfferDetails } from '../../offers/models/offer.models';
import { OffersService } from '../../offers/services/offers.service';
import type { ProposalDetails, ProposalIssueFields, ProposalIssueReview } from '../models/proposal.models';
import { ProposalsService } from '../services/proposals.service';
import { getProposalError } from '../utils/proposal-error';
import { ProposalChangeRequestComponent } from './proposal-change-request.component';

export interface ProposalReviewDialogData {
  siteId: string;
  offerId?: string;
  proposalId?: string;
  revision?: boolean;
}

@Component({
  selector: 'app-proposal-review-dialog',
  imports: [DialogShellComponent, ProposalChangeRequestComponent, ReactiveFormsModule, MatButtonModule,
    MatFormFieldModule, MatInputModule],
  templateUrl: './proposal-review-dialog.component.html',
  styleUrl: './proposal-review-dialog.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ProposalReviewDialogComponent {
  private readonly ref = inject(MatDialogRef<ProposalReviewDialogComponent, string | undefined>);
  private readonly offers = inject(OffersService);
  private readonly proposals = inject(ProposalsService);
  readonly data = inject<ProposalReviewDialogData>(MAT_DIALOG_DATA);
  readonly busy = signal(false);
  readonly checking = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  readonly confirmDiscard = signal(false);
  readonly offer = signal<OfferDetails | null>(null);
  readonly proposal = signal<ProposalDetails | null>(null);
  readonly preparation = signal<InitialProposalReview | null>(null);
  readonly issueReview = signal<ProposalIssueReview | null>(null);
  readonly revisionReview = computed(() => this.issueReview()?.revision);
  readonly blockers = computed(() => this.issueReview()?.blockingReasons ?? this.preparation()?.blockingReasons ?? []);
  readonly warnings = computed(() => this.issueReview()?.warnings ?? this.preparation()?.readiness.warnings ?? []);
  readonly money = formatExactEuro;
  readonly form = inject(FormBuilder).nonNullable.group({
    validUntil: ['', Validators.required],
    paymentTerms: ['', Validators.maxLength(2000)],
    publicNotes: ['', Validators.maxLength(2000)],
    changeSummary: ['', Validators.maxLength(500)]
  });
  private preparedFields: InitialProposalFields | null = null;
  private preparationRequest = 0;
  private knownProposalId: string | undefined = this.data.proposalId;

  constructor() {
    this.ref.disableClose = true;
    this.form.valueChanges.pipe(debounceTime(250), takeUntilDestroyed()).subscribe(() => {
      if (!this.knownProposalId && this.data.offerId && !this.busy()) {
        void this.loadPreparation().catch(error => this.error.set(getProposalError(error)));
      }
    });
    void this.run(() => this.reload());
  }

  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent): void {
    if (this.form.dirty || this.busy()) event.preventDefault();
  }

  validDate(): boolean {
    const date = this.form.controls.validUntil.value;
    const minimum = this.issueReview()?.minimumValidUntil;
    return !!date && (!minimum || date >= minimum);
  }

  canIssue(): boolean {
    if (this.busy() || this.checking() || this.form.invalid || !this.validDate() || this.blockers().length) return false;
    const review = this.issueReview();
    if (review) return !review.revision || !!this.fields().changeSummary;
    return !!this.preparation()?.recipient && JSON.stringify(this.preparedFields) === JSON.stringify(this.initialFields());
  }

  issue(): void {
    if (!this.canIssue()) return;
    const fields = this.fields();
    const reviewed = this.issueReview();
    const prepared = this.preparation();
    const offer = this.offer();
    const offerId = this.proposal()?.workingOfferId ?? offer?.id ?? this.proposal()?.sourceOfferId;
    void this.run(async () => {
      const { siteId } = this.data;
      if (offerId) await this.offers.pauseOnlinePriceOptions(siteId, offerId);
      try {
        if (reviewed && this.knownProposalId) {
          await this.proposals.issue(siteId, this.knownProposalId, reviewed.version, offerId, fields);
        } else if (offer && prepared?.recipient) {
          const initialFields = this.initialFields();
          if (offer.status === 'Draft') {
            await this.offers.finalizeOffer(siteId, offer.id, prepared.version, initialFields);
          }
          const draft = await this.proposals.create(siteId, offer.id, prepared.recipient.version, initialFields);
          this.knownProposalId = draft.id;
          await this.reload();
          const persisted = this.issueReview();
          if (!persisted) return;
          const previousTotal = prepared.readiness.commercialTotals.exactTotals?.total ?? null;
          if (persisted.blockingReasons.length || persisted.total !== previousTotal
            || persisted.recipientUserId !== prepared.recipient.userId
            || persisted.recipientDisplayName !== prepared.recipient.displayName
            || persisted.recipientEmail !== prepared.recipient.email
            || !this.sameFields(persisted.fields, fields)
            || JSON.stringify([...persisted.warnings].sort()) !== JSON.stringify([...prepared.readiness.warnings].sort())) {
            this.message.set('The saved proposal differs from the review. Confirm the current details before issuing.');
            return;
          }
          await this.proposals.issue(siteId, draft.id, persisted.version, offer.id, fields);
        }
        await this.reload();
      } finally {
        if (offerId) await this.offers.reconcileOnlinePriceOptions(siteId, offerId);
      }
    }, true);
  }

  retry(): void {
    void this.run(() => this.reload());
  }

  differenceLabel(value: string | null): string {
    if (value === null) return 'Unavailable';
    return this.money(value === '0.00' || value.startsWith('-') ? value : `+${value}`);
  }

  readonly close = (): void => {
    if (this.busy()) return;
    if (this.form.dirty) this.confirmDiscard.set(true);
    else this.ref.close();
  };

  discardAndClose(): void {
    if (!this.busy()) this.ref.close();
  }

  private async run(action: () => Promise<void>, reconcile = false): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.message.set('');
    try {
      await action();
    } catch (error) {
      this.error.set(getProposalError(error));
      if (reconcile) {
        this.issueReview.set(null);
        this.preparation.set(null);
        try {
          await this.reload();
          this.message.set('Review the saved state before continuing.');
        } catch {
          this.error.update(message => message + ' Reload the saved state before retrying.');
        }
      }
    } finally {
      this.busy.set(false);
    }
  }

  private async reload(): Promise<void> {
    const { siteId, offerId } = this.data;
    this.issueReview.set(null);
    let id = this.knownProposalId;
    if (offerId) {
      const [offer, history] = await Promise.all([
        this.offers.fetchOffer(siteId, offerId),
        this.proposals.fetchHistory(siteId, offerId)
      ]);
      this.offer.set(offer);
      id ??= history.find(item => item.revisionNumber === 1)?.id;
    }
    if (!id) {
      await this.loadPreparation();
      return;
    }

    this.knownProposalId = id;
    const proposal = await this.proposals.fetchProposal(siteId, id);
    this.proposal.set(proposal);
    this.preparation.set(null);
    if (proposal.issuedAt && proposal.hasPdf) {
      this.form.markAsPristine();
      this.ref.close(proposal.id);
      return;
    }
    if (proposal.status !== 'Draft') return;
    const reviewed = await this.proposals.reviewIssue(siteId, id);
    const saved = reviewed.fields;
    for (const key of Object.keys(this.form.controls) as (keyof ProposalIssueFields)[]) {
      const control = this.form.controls[key];
      const savedValue = saved[key] ?? '';
      if (!control.dirty || control.value.trim() === savedValue) {
        control.reset(savedValue, { emitEvent: false });
      }
    }
    this.issueReview.set(reviewed);
  }

  private async loadPreparation(): Promise<void> {
    if (!this.data.offerId) return;
    const request = ++this.preparationRequest;
    const fields = this.initialFields();
    this.checking.set(true);
    try {
      const preview = await this.offers.reviewInitialProposal(this.data.siteId, this.data.offerId, fields);
      if (request === this.preparationRequest && !this.knownProposalId) {
        this.preparation.set(preview);
        this.preparedFields = fields;
        this.error.set('');
      }
    } catch (error) {
      if (request === this.preparationRequest) {
        this.preparation.set(null);
        throw error;
      }
    } finally {
      if (request === this.preparationRequest) this.checking.set(false);
    }
  }

  private initialFields(): InitialProposalFields {
    const { validUntil, paymentTerms, publicNotes } = this.form.getRawValue();
    return { validUntil: validUntil || null, paymentTerms: paymentTerms.trim() || null, publicNotes: publicNotes.trim() || null };
  }

  private fields(): ProposalIssueFields {
    return { ...this.initialFields(), changeSummary: this.form.controls.changeSummary.value.trim() || null };
  }

  private sameFields(left: ProposalIssueFields, right: ProposalIssueFields): boolean {
    return left.validUntil === right.validUntil && left.paymentTerms === right.paymentTerms
      && left.publicNotes === right.publicNotes && left.changeSummary === right.changeSummary;
  }
}
