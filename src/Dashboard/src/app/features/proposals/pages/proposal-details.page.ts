import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { OfferManualItemsComponent } from '../../offers/components/offer-manual-items/offer-manual-items.component';
import {
  ProposalIssueConfirmDialogComponent,
  ProposalIssueConfirmDialogData
} from '../components/proposal-issue-confirm-dialog.component';
import { ProposalsService } from '../services/proposals.service';
import { getProposalError } from '../utils/proposal-error';

import { ProposalChangeRequestComponent } from '../components/proposal-change-request.component';
import { ProposalDetails } from '../models/proposal.models';

@Component({
  selector: 'app-proposal-details-page',
  imports: [
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    OfferManualItemsComponent,
    ProposalChangeRequestComponent,
    ReactiveFormsModule,
    RouterLink
  ],
  templateUrl: './proposal-details.page.html',
  styleUrl: './proposal-details.page.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ProposalDetailsPage {
  private readonly proposalsService = inject(ProposalsService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private configuredProposalId: string | null = null;

  readonly siteId = input.required<string>();
  readonly proposalId = input.required<string>();
  readonly proposal = computed(() => this.proposalsService.detailQuery.data());
  readonly manualActivities = computed(() => this.proposal()?.manualItems?.filter(item => item.kind === 'activity') ?? []);
  readonly manualProducts = computed(() => this.proposal()?.manualItems?.filter(item => item.kind === 'product') ?? []);
  readonly isDraft = computed(() => this.proposal()?.status === 'Draft');
  readonly workflowPending = signal(false);
  private readonly openClarificationRequestId = computed(() => {
    const proposal = this.proposal();
    return proposal?.canStartRevision ? proposal.openChangeRequest?.id ?? null : null;
  });
  readonly clarificationRequestId = signal<string | null>(null);
  readonly clarification = this.formBuilder.nonNullable.control('', [Validators.required, Validators.maxLength(2000)]);
  readonly earliestRevisionDate = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Sofia', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
  readonly pageMessage = signal<string | null>(null);
  readonly pageError = signal<string | null>(null);
  readonly metadataForm = this.formBuilder.group({
    validUntil: [''],
    publicNotes: ['', Validators.maxLength(2000)],
    paymentTerms: ['', Validators.maxLength(2000)],
    changeSummary: ['', Validators.maxLength(500)]
  });

  constructor() {
    effect(() =>
      this.proposalsService.configureDetail(this.siteId(), this.proposalId())
    );
    effect(() => {
      const proposal = this.proposal();
      if (!proposal) {
        return;
      }

      if (
        this.configuredProposalId !== proposal.id ||
        !this.metadataForm.dirty ||
        proposal.status !== 'Draft'
      ) {
        this.metadataForm.reset(
          {
            validUntil: proposal.validUntil ?? '',
            publicNotes: proposal.publicNotes ?? '',
            paymentTerms: proposal.paymentTerms ?? '',
            changeSummary: proposal.changeSummary ?? ''
          },
          { emitEvent: false }
        );
      }
      this.configuredProposalId = proposal.id;
      if (proposal.status === 'Draft') {
        this.metadataForm.enable({ emitEvent: false });
      } else {
        this.metadataForm.disable({ emitEvent: false });
      }
    });
    effect(() => {
      const requestId = this.clarificationRequestId();
      if (requestId && requestId !== this.openClarificationRequestId()) {
        this.cancelClarification();
      }
    });
  }

  async saveMetadata(): Promise<void> {
    if (!this.isDraft() || this.metadataForm.invalid || this.isSaving() || this.workflowPending()) {
      this.metadataForm.markAllAsTouched();
      return;
    }

    this.clearFeedback();
    const value = this.metadataForm.getRawValue();
    try {
      await this.proposalsService.updateMetadata({
        siteId: this.siteId(),
        proposalId: this.proposalId(),
        validUntil: value.validUntil || null,
        publicNotes: normalizeOptional(value.publicNotes),
        paymentTerms: normalizeOptional(value.paymentTerms),
        changeSummary: normalizeOptional(value.changeSummary)
      });
      this.metadataForm.markAsPristine();
      this.pageMessage.set('Proposal metadata saved.');
    } catch (error) {
      this.pageError.set(getProposalError(error));
    }
  }

  async confirmIssue(): Promise<void> {
    const proposal = this.proposal();
    if (!proposal || !this.isDraft() || this.isSaving()) return;

    if (this.metadataForm.dirty) {
      this.pageError.set('Save the Proposal metadata before issuing.');
      return;
    }
    if (!proposal.validUntil) {
      this.pageError.set('Set and save a validity date before issuing.');
      return;
    }

    await this.runWorkflow(async () => {
      const review = proposal.revisionNumber > 1
        ? await this.proposalsService.reviewRevision(proposal.siteId, proposal.id)
        : undefined;
      if (review?.blockingReasons.length) {
        this.pageError.set(review.blockingReasons.join(' '));
        return;
      }

      if (await this.confirm({
        proposalNumber: proposal.numberId, revisionNumber: proposal.revisionNumber, review
      })) {
        await this.proposalsService.issue(proposal.siteId, proposal.id, review?.version, proposal.workingOfferId);
        this.pageMessage.set('Proposal issued and PDF stored.');
      }
    });
  }

  async startRevision(proposal: ProposalDetails): Promise<void> {
    await this.runWorkflow(async () => {
      const baseId = proposal.baseProposalId && proposal.status === 'Draft' ? proposal.baseProposalId : proposal.id;
      const requestId = proposal.canStartRevision && !proposal.activeRevisionDraftId
        ? proposal.openChangeRequest?.id : undefined;
      const draft = await this.proposalsService.startRevision(proposal.siteId, baseId, requestId);
      await this.router.navigate(['/sites', proposal.siteId, 'proposals', draft.id]);
    });
  }

  async linkChangeRequest(proposal: ProposalDetails, requestId: string): Promise<void> {
    await this.runWorkflow(() => this.proposalsService.linkChangeRequest(proposal.siteId, proposal.id, requestId));
  }

  beginClarification(requestId: string): void {
    if (requestId !== this.openClarificationRequestId() || this.workflowPending()) return;

    this.clarification.reset();
    this.clarificationRequestId.set(requestId);
  }

  cancelClarification(): void {
    this.clarificationRequestId.set(null);
    this.clarification.reset();
  }

  async clarifyChanges(proposal: ProposalDetails, requestId: string): Promise<void> {
    if (requestId !== this.clarificationRequestId() || requestId !== this.openClarificationRequestId()) return;

    const comment = this.clarification.value;
    if (this.clarification.invalid || !comment.trim()) {
      this.clarification.markAsTouched();
      return;
    }

    await this.runWorkflow(async () => {
      await this.proposalsService.clarifyChanges(proposal.siteId, proposal.id, requestId, comment);
      this.cancelClarification();
      this.pageMessage.set('Clarification sent and request resolved.');
    });
  }

  async discardRevision(proposal: ProposalDetails): Promise<void> {
    await this.runWorkflow(async () => {
      if (await this.confirm({
        proposalNumber: proposal.numberId, revisionNumber: proposal.revisionNumber, discard: true
      })) {
        await this.proposalsService.discardRevision(proposal.siteId, proposal.id, proposal.workingOfferId);
        this.pageMessage.set('Revision draft discarded.');
      }
    });
  }

  private confirm(data: ProposalIssueConfirmDialogData): Promise<boolean | undefined> {
    return firstValueFrom(this.dialog.open<
      ProposalIssueConfirmDialogComponent,
      ProposalIssueConfirmDialogData,
      boolean
    >(ProposalIssueConfirmDialogComponent, {
      autoFocus: false,
      width: '34rem',
      maxWidth: 'calc(100vw - 2rem)',
      data
    }).afterClosed());
  }

  private async runWorkflow(action: () => Promise<void>): Promise<void> {
    if (this.workflowPending()) return;

    this.workflowPending.set(true);
    this.clearFeedback();
    try {
      await action();
    } catch (error) {
      this.pageError.set(getProposalError(error));
      await this.proposalsService.refreshSite(this.siteId());
    } finally {
      this.workflowPending.set(false);
    }
  }

  async downloadPdf(): Promise<void> {
    const proposal = this.proposal();
    if (!proposal?.hasPdf || proposal.status === 'Draft') {
      return;
    }

    this.clearFeedback();
    try {
      await this.proposalsService.downloadPdf(this.siteId(), this.proposalId());
    } catch (error) {
      this.pageError.set(
        getProposalError(error, 'The Proposal PDF could not be downloaded.')
      );
    }
  }

  isLoading(): boolean {
    return this.proposalsService.detailQuery.isPending();
  }

  hasLoadError(): boolean {
    return this.proposalsService.detailQuery.isError();
  }

  isSaving(): boolean {
    return this.proposalsService.updateMetadataMutation.isPending();
  }

  isIssuing(): boolean {
    return this.proposalsService.issueMutation.isPending();
  }

  formatDateTime(value: string): string {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(new Date(value));
  }

  formatDate(value: string): string {
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(
      new Date(`${value}T00:00:00`)
    );
  }

  formatMoney(value: number | string): string {
    if (typeof value === 'string') return `${value} EUR`;
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: 'EUR'
    }).format(value);
  }

  formatQuantity(value: number): string {
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: 8 }).format(value);
  }

  private clearFeedback(): void {
    this.pageMessage.set(null);
    this.pageError.set(null);
  }
}

function normalizeOptional(value: string | null): string | null {
  const normalized = value?.trim() ?? '';
  return normalized.length > 0 ? normalized : null;
}
