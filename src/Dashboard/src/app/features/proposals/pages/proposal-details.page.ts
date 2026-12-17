import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { OfferManualItemsComponent } from '../../offers/components/offer-manual-items/offer-manual-items.component';
import { ProposalBreakdownComponent } from '../components/proposal-breakdown.component';
import { ProposalBreakdownSummaryComponent } from '../components/proposal-breakdown-summary.component';
import {
  ProposalIssueConfirmDialogComponent,
  ProposalIssueConfirmDialogData
} from '../components/proposal-issue-confirm-dialog.component';
import { ProposalsService } from '../services/proposals.service';
import { getProposalError } from '../utils/proposal-error';
import { formatProposalMoney } from '../utils/proposal-money';

import { ProposalChangeRequestComponent } from '../components/proposal-change-request.component';
import { ProposalReviewDialogComponent, ProposalReviewDialogData } from '../components/proposal-review-dialog.component';
import { ProposalDetails } from '../models/proposal.models';

@Component({
  selector: 'app-proposal-details-page',
  imports: [
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    NgTemplateOutlet,
    OfferManualItemsComponent,
    ProposalBreakdownComponent,
    ProposalBreakdownSummaryComponent,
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
  private reviewedFromUrl: string | null = null;

  readonly siteId = input.required<string>();
  readonly proposalId = input.required<string>();
  readonly review = input<string>();
  readonly proposal = computed(() => this.proposalsService.detailQuery.data());
  readonly manualActivities = computed(() => this.proposal()?.manualItems?.filter(item => item.kind === 'activity') ?? []);
  readonly manualProducts = computed(() => this.proposal()?.manualItems?.filter(item => item.kind === 'product') ?? []);
  readonly isDraft = computed(() => this.proposal()?.status === 'Draft');
  readonly workflowPending = signal(false);
  readonly reviewOpen = signal(false);
  readonly history = computed(() => this.proposalsService.historyQuery.data() ?? []);
  readonly changedPositions = computed(() => new Map(
    this.proposal()?.difference?.positions.flatMap(position => position.currentId ? [[position.currentId, position.kind] as const] : []) ?? []
  ));
  readonly changedIds = computed(() => new Set(this.changedPositions().keys()));
  private readonly openClarificationRequestId = computed(() => {
    const proposal = this.proposal();
    return proposal?.canStartRevision ? proposal.openChangeRequest?.id ?? null : null;
  });
  readonly clarificationRequestId = signal<string | null>(null);
  readonly clarification = this.formBuilder.nonNullable.control('', [Validators.required, Validators.maxLength(2000)]);
  readonly pageMessage = signal<string | null>(null);
  readonly pageError = signal<string | null>(null);

  constructor() {
    effect(() => this.proposalsService.configureDetail(this.siteId(), this.proposalId()));
    effect(() => {
      const current = this.proposal();
      const offerId = current?.historyOfferId ?? current?.sourceOfferId;
      if (offerId) this.proposalsService.configureHistory(this.siteId(), offerId);
    });
    effect(() => {
      const proposal = this.proposal();
      if (this.review() === '1' && proposal?.status === 'Draft' && this.reviewedFromUrl !== proposal.id) {
        this.reviewedFromUrl = proposal.id;
        untracked(() => void this.openReview());
      }
    });
    effect(() => {
      const requestId = this.clarificationRequestId();
      if (requestId && requestId !== this.openClarificationRequestId()) this.cancelClarification();
    });
  }

  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent): void {
    if (this.clarification.dirty || this.workflowPending()) event.preventDefault();
  }

  canLeave(): boolean {
    if (this.reviewOpen()) return false;
    return !this.clarification.dirty || window.confirm('Discard the unsent clarification and leave this proposal?');
  }

  async openReview(): Promise<void> {
    const proposal = this.proposal();
    if (!proposal || proposal.status !== 'Draft' || this.workflowPending()
      || this.reviewOpen() || (proposal.revisionNumber > 1 && !proposal.workingOfferId)) return;

    this.clearFeedback();
    this.reviewOpen.set(true);
    try {
      const issued = await firstValueFrom(this.dialog.open<
        ProposalReviewDialogComponent, ProposalReviewDialogData, string
      >(ProposalReviewDialogComponent, {
        width: '42rem', maxWidth: 'calc(100vw - 2rem)', closeOnNavigation: false,
        data: { siteId: proposal.siteId, proposalId: proposal.id, revision: proposal.revisionNumber > 1 }
      }).afterClosed());
      if (issued) this.pageMessage.set('Proposal issued and PDF stored.');
    } finally {
      this.reviewOpen.set(false);
    }
  }

  async startRevision(proposal: ProposalDetails): Promise<void> {
    await this.runWorkflow(async () => {
      const baseId = proposal.baseProposalId && proposal.status === 'Draft' ? proposal.baseProposalId : proposal.id;
      const requestId = proposal.canStartRevision && !proposal.activeRevisionDraftId
        ? proposal.openChangeRequest?.id : undefined;
      const draft = await this.proposalsService.startRevision(proposal.siteId, baseId, requestId);
      const detail = await this.proposalsService.fetchProposal(proposal.siteId, draft.id);
      if (detail.workingOfferId) {
        await this.router.navigate(['/sites', proposal.siteId, 'offers', detail.workingOfferId]);
      } else {
        await this.router.navigate(['/sites', proposal.siteId, 'proposals', draft.id]);
      }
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

  async downloadPdf(proposalId: string): Promise<void> {
    this.clearFeedback();
    try {
      await this.proposalsService.downloadPdf(this.siteId(), proposalId);
    } catch (error) {
      this.pageError.set(getProposalError(error, 'The Proposal PDF could not be downloaded.'));
    }
  }

  isHistoryLoading(): boolean {
    return this.proposalsService.historyQuery.isPending();
  }

  hasHistoryError(): boolean {
    return this.proposalsService.historyQuery.isError();
  }

  isLoading(): boolean {
    return this.proposalsService.detailQuery.isPending();
  }

  hasLoadError(): boolean {
    return this.proposalsService.detailQuery.isError();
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

  protected readonly formatMoney = formatProposalMoney;

  formatQuantity(value: number): string {
    return new Intl.NumberFormat(undefined, { maximumFractionDigits: 8 }).format(value);
  }

  private clearFeedback(): void {
    this.pageMessage.set(null);
    this.pageError.set(null);
  }
}
