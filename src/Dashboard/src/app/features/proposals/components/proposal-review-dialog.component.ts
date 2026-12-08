import { ChangeDetectionStrategy, Component, HostListener, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

import { DialogShellComponent } from '../../../shared/ui/dialog-shell/dialog-shell.component';
import { formatExactEuro } from '../../../shared/purchasing/exact-euro';
import type { InitialProposalFields, InitialProposalReview, OfferDetails } from '../../offers/models/offer.models';
import { OffersService } from '../../offers/services/offers.service';
import type { ProposalDetails, ProposalRevisionReview } from '../models/proposal.models';
import { ProposalsService } from '../services/proposals.service';
import { getProposalError } from '../utils/proposal-error';

export interface ProposalReviewDialogData {
  siteId: string;
  offerId?: string;
  proposalId?: string;
  revision?: boolean;
}

@Component({
  selector: 'app-proposal-review-dialog',
  imports: [DialogShellComponent, ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule],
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
  readonly error = signal('');
  readonly message = signal('');
  readonly confirmDiscard = signal(false);
  readonly offer = signal<OfferDetails | null>(null);
  readonly proposal = signal<ProposalDetails | null>(null);
  readonly preparation = signal<InitialProposalReview | null>(null);
  readonly revisionReview = signal<ProposalRevisionReview | null>(null);
  readonly initialWarnings = signal<readonly string[]>([]);
  readonly money = formatExactEuro;
  readonly form = inject(FormBuilder).nonNullable.group({
    validUntil: ['', Validators.required],
    paymentTerms: ['', Validators.maxLength(2000)],
    publicNotes: ['', Validators.maxLength(2000)],
    changeSummary: ['', Validators.maxLength(500)]
  });
  private loadedFormId: string | undefined;
  private preparedFields: InitialProposalFields | null = null;
  private knownProposalId: string | undefined = this.data.proposalId;

  constructor() {
    this.ref.disableClose = true;
    void this.run(() => this.reload());
  }

  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent): void {
    if (this.form.dirty || this.busy()) event.preventDefault();
  }

  previewIsCurrent(): boolean {
    return this.preparation() !== null &&
      JSON.stringify(this.preparedFields) === JSON.stringify(this.fields());
  }

  preview(): void {
    void this.run(() => this.loadPreparation());
  }

  prepare(): void {
    const offer = this.offer();
    const review = this.preparation();
    const recipient = review?.recipient;
    if (!offer || !review || !recipient || review.blockingReasons.length || !this.previewIsCurrent()) return;

    const fields = this.fields();
    this.preparation.set(null);
    void this.run(async () => {
      if (offer.status === 'Draft') {
        await this.offers.finalizeOffer(offer.siteId, offer.id, review.version, fields);
      }
      const draft = await this.proposals.create(offer.siteId, offer.id, recipient.version, fields);
      this.knownProposalId = draft.id;
      await this.reload();
    }, true);
  }

  save(): void {
    const proposal = this.proposal();
    if (!proposal || !this.form.dirty || this.form.invalid) return;

    const fields = this.fields();
    void this.run(async () => {
      await this.proposals.updateMetadata({
        siteId: proposal.siteId,
        proposalId: proposal.id,
        ...fields,
        changeSummary: this.form.controls.changeSummary.value.trim() || null
      });
      await this.reload();
    }, true);
  }

  canIssue(): boolean {
    const proposal = this.proposal();
    if (this.busy() || this.form.dirty || this.form.invalid || !proposal || proposal.status !== 'Draft') return false;
    const review = this.revisionReview();
    return proposal.revisionNumber === 1 ? !!proposal.initialReviewVersion :
      !!review && review.blockingReasons.length === 0;
  }

  issue(): void {
    const proposal = this.proposal();
    const version = this.revisionReview()?.version ?? proposal?.initialReviewVersion;
    if (!proposal || !version || !this.canIssue()) return;

    void this.run(async () => {
      await this.proposals.issue(proposal.siteId, proposal.id, version, proposal.workingOfferId);
      await this.reload();
    }, true);
  }

  retry(): void {
    void this.run(() => this.reload());
  }

  close(): void {
    if (this.form.dirty) this.confirmDiscard.set(true);
    else this.ref.close();
  }

  discardAndClose(): void {
    this.ref.close();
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
        this.revisionReview.set(null);
        this.preparation.set(null);
        this.proposal.set(null);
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
    const saved = this.savedFields(proposal);
    const entered = this.form.getRawValue();
    if (!this.form.dirty || (!this.loadedFormId && !offerId) ||
      (entered.validUntil === saved.validUntil && entered.paymentTerms.trim() === saved.paymentTerms &&
        entered.publicNotes.trim() === saved.publicNotes && entered.changeSummary.trim() === saved.changeSummary)) {
      this.form.reset(saved);
    }
    this.loadedFormId = proposal.id;
    if (proposal.status === 'Draft' && proposal.revisionNumber > 1) {
      this.revisionReview.set(await this.proposals.reviewRevision(siteId, id));
    } else if (proposal.status === 'Draft') {
      const readiness = await this.offers.fetchReadiness(siteId, proposal.sourceOfferId);
      this.initialWarnings.set(readiness.warnings);
    }
  }

  private async loadPreparation(): Promise<void> {
    if (!this.data.offerId) return;
    const fields = this.fields();
    this.preparation.set(await this.offers.reviewInitialProposal(this.data.siteId, this.data.offerId, fields));
    this.preparedFields = fields;
  }

  private fields(): InitialProposalFields {
    const { validUntil, paymentTerms, publicNotes } = this.form.getRawValue();
    return { validUntil: validUntil || null, paymentTerms: paymentTerms.trim() || null, publicNotes: publicNotes.trim() || null };
  }

  private savedFields(proposal: ProposalDetails) {
    return {
      validUntil: proposal.validUntil ?? '',
      paymentTerms: proposal.paymentTerms ?? '',
      publicNotes: proposal.publicNotes ?? '',
      changeSummary: proposal.changeSummary ?? ''
    };
  }
}
