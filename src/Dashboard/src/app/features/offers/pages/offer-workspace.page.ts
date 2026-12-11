import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  Injector,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import {
  OfferArchiveConfirmDialogComponent,
  OfferArchiveConfirmDialogData
} from '../components/offer-archive-confirm-dialog/offer-archive-confirm-dialog.component';
import { OfferActivityBrowserComponent } from '../components/offer-activity-browser/offer-activity-browser.component';
import { OfferPricingMatrixComponent } from '../components/offer-pricing-matrix/offer-pricing-matrix.component';
import { OfferCommercialSummaryComponent } from '../components/offer-commercial-summary/offer-commercial-summary.component';
import {
  OfferManualItemDialogComponent,
  OfferManualItemDialogData
} from '../components/offer-manual-item-dialog/offer-manual-item-dialog.component';
import { OfferManualItemsComponent } from '../components/offer-manual-items/offer-manual-items.component';
import { OfferSelectedActivitiesComponent } from '../components/offer-selected-activities/offer-selected-activities.component';
import { OfferManualItem, OfferManualItemKind } from '../models/offer.models';
import { OffersService } from '../services/offers.service';
import { getOfferError } from '../utils/offer-error';
import { ProposalsService } from '../../proposals/services/proposals.service';
import { getProposalError } from '../../proposals/utils/proposal-error';
import { ProposalChangeRequestComponent } from '../../proposals/components/proposal-change-request.component';
import { ProposalReviewDialogComponent, ProposalReviewDialogData } from '../../proposals/components/proposal-review-dialog.component';
import { OfferUnsavedEditsDialogComponent, UnsavedEditsChoice } from '../components/offer-unsaved-edits-dialog/offer-unsaved-edits-dialog.component';
import { DOCUMENT } from '@angular/common';

@Component({
  selector: 'app-offer-workspace-page',
  imports: [
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    OfferActivityBrowserComponent,
    OfferCommercialSummaryComponent,
    OfferManualItemsComponent,
    OfferPricingMatrixComponent,
    OfferSelectedActivitiesComponent,
    ProposalChangeRequestComponent,
    ReactiveFormsModule,
    RouterLink
  ],
  templateUrl: './offer-workspace.page.html',
  styleUrl: './offer-workspace.page.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class OfferWorkspacePage {
  private readonly offersService = inject(OffersService);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);
  private readonly dialog = inject(MatDialog);
  private readonly formBuilder = inject(FormBuilder);
  private readonly proposalsService = inject(ProposalsService);
  private readonly router = inject(Router);
  private configuredOfferId: string | null = null;
  private reviewedFromUrl: string | null = null;
  private revisionRefreshKey = '';
  private navigationDecision: Promise<boolean> | null = null;

  readonly review = input<string>();
  readonly compareOpen = signal(false);
  readonly productChanging = signal(false);
  readonly pricingFocus = signal<string | undefined>(undefined);
  readonly catalogueOpen = signal(false);
  readonly savingEdits = signal(false);
  readonly reviewOpen = signal(false);
  readonly compare = computed(() => this.pricingMatrix()?.comparison());
  readonly compareButton = viewChild('compareButton', { read: ElementRef<HTMLButtonElement> });
  readonly backFromCompare = viewChild('backFromCompare', { read: ElementRef<HTMLButtonElement> });
  readonly activityBrowser = viewChild(OfferActivityBrowserComponent);
  readonly catalogue = viewChild<ElementRef<HTMLElement>>('catalogue');
  readonly readiness = computed(() => this.offersService.finalizationReadinessQuery.data());
  readonly changedRows = computed(() => new Set(
    this.revisionDraft()?.difference?.positions.flatMap(position => position.currentId ? [position.currentId] : []) ?? []
  ));

  readonly siteId = input.required<string>();
  readonly offerId = input.required<string>();
  readonly offer = computed(() => this.offersService.offerDetailsQuery.data());
  readonly pricing = computed(() => this.offersService.pricingMatrixQuery.data());
  readonly pricingState = computed<'loading' | 'ready' | 'error'>(() => {
    if (this.pricing()) return 'ready';
    return this.offersService.pricingMatrixQuery.isError() ? 'error' : 'loading';
  });
  readonly selectedPriceByProductLineId = computed<ReadonlyMap<string, boolean>>(
    () => new Map(
      this.pricing()?.products.map(
        (row) => [row.offerProductLineId, row.selectedPrice !== null] as const
      ) ?? []
    )
  );
  readonly isDraft = computed(() => this.offer()?.status === 'Draft');
  readonly manualActivities = computed(() => this.offer()?.manualItems?.filter(item => item.kind === 'activity') ?? []);
  readonly manualProducts = computed(() => this.offer()?.manualItems?.filter(item => item.kind === 'product') ?? []);
  readonly isManualItemMutating = computed(() =>
    this.offersService.saveManualItemMutation.isPending() || this.offersService.removeManualItemMutation.isPending()
  );
  readonly pricingMatrix = viewChild(OfferPricingMatrixComponent);
  readonly commercialSummary = viewChild(OfferCommercialSummaryComponent);
  readonly selectedActivities = viewChild(OfferSelectedActivitiesComponent);
  readonly editorsLocked = computed(() => this.savingEdits() || this.isSaving()
    || !!this.selectedActivities()?.isMutating() || !!this.commercialSummary()?.isMutating()
    || !!this.pricingMatrix()?.isMutating());
  readonly pageMessage = signal<string | null>(null);
  readonly pageError = signal<string | null>(null);
  readonly proposals = computed(
    () => this.proposalsService.historyQuery.data() ?? []
  );
  readonly activeProposalDraft = computed(() =>
    this.proposals().find(proposal => proposal.status === 'Draft')
  );
  readonly latestProposal = computed(() =>
    this.proposals().find(proposal => proposal.issuedAt !== null)
  );
  readonly revisionDraft = computed(() => {
    const draft = this.proposalsService.detailQuery.data();
    return draft?.id === this.offer()?.revisionProposalId ? draft : undefined;
  });
  readonly canReview = computed(() => {
    const offer = this.offer();
    return !!offer && (offer.revisionProposalId ? offer.status === 'Draft' :
      offer.status !== 'Archived' && this.proposalsService.historyQuery.isSuccess() && !this.latestProposal());
  });
  readonly metadataForm = this.formBuilder.group({
    title: ['', [Validators.maxLength(200)]],
    notes: ['', [Validators.maxLength(2000)]]
  });

  constructor() {
    effect(() =>
      this.offersService.configureDetails(this.siteId(), this.offerId())
    );
    effect(() =>
      this.proposalsService.configureHistory(this.siteId(), this.offer()?.revisionProposalId
        ? this.revisionDraft()?.historyOfferId ?? '' : this.offerId())
    );
    effect(() => {
      const offer = this.offer();
      if (offer && this.review() === '1' && this.canReview() && this.reviewedFromUrl !== offer.id) {
        this.reviewedFromUrl = offer.id;
        untracked(() => void this.openReview());
      }
    });
    effect(() => {
      const offer = this.offer();
      if (!offer?.revisionProposalId) return;
      const key = `${offer.id}/${offer.lastModified}`;
      if (this.revisionRefreshKey !== key) {
        this.revisionRefreshKey = key;
        void this.proposalsService.refreshDetail(this.siteId(), offer.revisionProposalId);
      }
    });
    effect(() => {
      const revisionId = this.offer()?.revisionProposalId;
      if (revisionId) {
        this.proposalsService.configureDetail(this.siteId(), revisionId);
      }
    });
    effect(() => {
      const offer = this.offer();
      if (!offer) {
        return;
      }

      if (
        this.configuredOfferId !== offer.id ||
        !this.metadataForm.dirty ||
        offer.status !== 'Draft'
      ) {
        this.metadataForm.reset(
          {
            title: offer.title ?? '',
            notes: offer.notes ?? ''
          },
          { emitEvent: false }
        );
      }
      this.configuredOfferId = offer.id;
      if (offer.status === 'Draft') {
        this.metadataForm.enable({ emitEvent: false });
      } else {
        this.metadataForm.disable({ emitEvent: false });
      }
    });
  }

  async saveMetadata(): Promise<void> {
    if (
      !this.isDraft() ||
      this.metadataForm.invalid ||
      this.offersService.updateOfferMutation.isPending()
    ) {
      this.metadataForm.markAllAsTouched();
      return;
    }

    this.clearFeedback();
    const value = this.metadataForm.getRawValue();
    try {
      await this.offersService.updateOffer({
        siteId: this.siteId(),
        offerId: this.offerId(),
        title: normalizeOptional(value.title),
        notes: normalizeOptional(value.notes)
      });
      this.metadataForm.markAsPristine();
      this.pageMessage.set('Offer metadata saved.');
    } catch (error) {
      this.pageError.set(getOfferError(error));
    }
  }

  async confirmArchive(): Promise<void> {
    const offer = this.offer();
    if (!offer || offer.revisionProposalId || offer.status === 'Archived' || !await this.resolveUnsaved()) {
      return;
    }

    this.clearFeedback();
    const dialogRef = this.dialog.open<
      OfferArchiveConfirmDialogComponent,
      OfferArchiveConfirmDialogData,
      boolean
    >(OfferArchiveConfirmDialogComponent, {
      autoFocus: false,
      ariaLabel: `Archive Offer ${offer.numberId}`,
      width: '32rem',
      maxWidth: 'calc(100vw - 2rem)',
      data: { offerNumber: offer.numberId }
    });
    if (!(await firstValueFrom(dialogRef.afterClosed()))) {
      return;
    }

    try {
      await this.offersService.archiveOffer(this.siteId(), this.offerId());
      this.pageMessage.set('Offer archived.');
    } catch (error) {
      this.pageError.set(getOfferError(error));
    }
  }

  onActivityAdded(activityId: string): void {
    this.catalogueOpen.set(false);
    this.pageError.set(null);
    this.pageMessage.set('Activity added.');
    afterNextRender(() => this.focusActivityEditor(activityId), { injector: this.injector });
  }

  async openManualItemDialog(item?: OfferManualItem, kind: OfferManualItemKind = 'activity'): Promise<void> {
    if (!this.isDraft() || this.isManualItemMutating() || this.isFinalizing()) return;

    const dialogRef = this.dialog.open<OfferManualItemDialogComponent, OfferManualItemDialogData, boolean>(
      OfferManualItemDialogComponent, {
        ariaLabel: item ? `Edit ${item.name}` : kind === 'product' ? 'Add Material' : 'Add Manual Activity',
        width: '32rem',
        maxWidth: 'calc(100vw - 2rem)',
        closeOnNavigation: false,
        data: { siteId: this.siteId(), offerId: this.offerId(), item, kind }
      }
    );
    if (await firstValueFrom(dialogRef.afterClosed())) {
      this.pageError.set(null);
      this.pageMessage.set('Manual item saved.');
    }
  }

  async removeManualItem(item: OfferManualItem): Promise<void> {
    if (!this.isDraft() || this.isManualItemMutating() || this.isFinalizing()) return;

    this.clearFeedback();
    try {
      await this.offersService.removeManualItemMutation.mutateAsync({
        siteId: this.siteId(), offerId: this.offerId(), itemId: item.id
      });
      this.pageMessage.set('Manual item removed.');
    } catch (error) {
      this.pageError.set(getOfferError(error, 'The manual item could not be removed.'));
    }
  }

  async openReview(): Promise<void> {
    const offer = this.offer();
    if (!offer || !this.canReview() || this.reviewOpen() || !await this.resolveUnsaved() || this.reviewOpen()) return;
    this.reviewOpen.set(true);
    this.clearFeedback();
    const ref = this.dialog.open<ProposalReviewDialogComponent, ProposalReviewDialogData, string>(
      ProposalReviewDialogComponent, {
        width: '42rem', maxWidth: 'calc(100vw - 2rem)', closeOnNavigation: false,
        data: offer.revisionProposalId
          ? { siteId: offer.siteId, proposalId: offer.revisionProposalId, revision: true }
          : { siteId: offer.siteId, offerId: offer.id }
      });
    const issued = await firstValueFrom(ref.afterClosed());
    this.reviewOpen.set(false);
    if (issued) await this.openProposal(issued);
  }

  async showComparison(targetId?: string): Promise<void> {
    if (!await this.resolveUnsaved()) return;
    this.clearFeedback();
    this.pricingFocus.set(targetId);
    this.compareOpen.set(true);
    afterNextRender(() => {
      if (!this.compareOpen()) return;
      if (!targetId || !this.focusPricingRow(targetId)) this.backFromCompare()?.nativeElement.focus();
    }, { injector: this.injector });
  }

  async closeComparison(): Promise<void> {
    if (!await this.resolveUnsaved()) return;
    this.compareOpen.set(false);
    afterNextRender(() => {
      if (!this.compareOpen()) this.compareButton()?.nativeElement.focus();
    }, { injector: this.injector });
  }

  private focusPricingRow(targetId: string): boolean {
    const row = this.document.getElementById(targetId);
    row?.focus();
    return !!row;
  }

  async chooseProduct(requirementId: string, clear = false): Promise<void> {
    if (!this.isDraft() || this.productChanging() || this.compare()?.busy() || this.editorsLocked()) return;
    const requirement = this.offer()?.activities.flatMap(activity => activity.sections)
      .flatMap(section => section.productRequirements).find(item => item.id === requirementId);
    const activities = this.selectedActivities();
    if (!requirement || !activities) return;
    this.productChanging.set(true);
    this.clearFeedback();
    try {
      const saved = clear ? await activities.confirmClearProduct(requirement) : await activities.openProductSelection(requirement);
      if (saved) await this.compare()?.refreshAfterProductChange();
      else if (activities.errorMessage()) this.pageError.set(activities.errorMessage());
    } finally {
      this.productChanging.set(false);
    }
  }

  showCatalogue(): void {
    this.catalogueOpen.set(true);
    requestAnimationFrame(() => this.catalogue()?.nativeElement.querySelector('input')?.focus());
  }

  focusActivitySection(sectionId: string): void {
    const activity = this.offer()?.activities.find(item => item.sections.some(section => section.id === sectionId));
    if (activity) this.focusActivityEditor(activity.id, sectionId);
  }

  private focusActivityEditor(activityId: string, sectionId?: string): void {
    const element = this.document.getElementById(`activity-${activityId}`) as HTMLDetailsElement | null;
    if (!element) return;
    element.open = true;
    const target = sectionId ? this.document.getElementById(`activity-section-${sectionId}`) : element;
    const inputs = sectionId ? '[name$="-price"], [role="combobox"]' : 'input, [role="combobox"]';
    (target?.querySelector<HTMLElement>(inputs) ?? element.querySelector<HTMLElement>('summary'))?.focus();
  }

  async linkRevisionRequest(proposalId: string, requestId: string): Promise<void> {
    this.clearFeedback();
    try {
      await this.proposalsService.linkChangeRequest(this.siteId(), proposalId, requestId);
    } catch (error) {
      this.pageError.set(getProposalError(error));
    }
  }

  async downloadPdf(proposalId: string): Promise<void> {
    this.clearFeedback();
    try {
      await this.proposalsService.downloadPdf(this.siteId(), proposalId);
    } catch (error) {
      this.pageError.set(getProposalError(error));
    }
  }

  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsavedEdits() || this.savingEdits()) event.preventDefault();
  }

  canLeave(): Promise<boolean> {
    return this.reviewOpen() || this.dialog.openDialogs.some(ref => ref.componentInstance instanceof OfferManualItemDialogComponent)
      ? Promise.resolve(false) : this.resolveUnsaved();
  }

  private resolveUnsaved(): Promise<boolean> {
    if (this.savingEdits() || this.isSaving() || this.isArchiving() || this.isFinalizing()
      || this.productChanging() || this.compare()?.busy() || this.pricingMatrix()?.isMutating()
      || this.commercialSummary()?.isMutating() || this.selectedActivities()?.isMutating()
      || this.isManualItemMutating() || this.offersService.addActivityMutation.isPending()
      || this.activityBrowser()?.loadingActivityId()) {
      this.pageError.set('Wait for the current change to finish.');
      return Promise.resolve(false);
    }
    if (this.navigationDecision) return this.navigationDecision;
    if (!this.hasUnsavedEdits()) return Promise.resolve(true);

    this.navigationDecision = this.confirmUnsaved().finally(() => this.navigationDecision = null);
    return this.navigationDecision;
  }

  editorSaveStatus(): string {
    if (this.editorsLocked() || this.isManualItemMutating()) return 'Saving…';
    if (!this.hasUnsavedEdits()) return 'Saved';
    if (this.pageError() || this.selectedActivities()?.errorMessage() || this.commercialSummary()?.error()
      || this.pricingMatrix()?.cellErrors().size) return 'Save failed';
    return 'Unsaved changes';
  }

  private hasUnsavedEdits(): boolean {
    return this.metadataForm.dirty || this.pricingMatrix()?.hasUnsavedEdits() === true
      || this.commercialSummary()?.hasUnsavedEdits() === true || this.selectedActivities()?.hasUnsavedEdits() === true
      || this.compare()?.hasUnsavedEdits() === true;
  }

  private async confirmUnsaved(): Promise<boolean> {
    const result = await firstValueFrom(this.dialog.open<
      OfferUnsavedEditsDialogComponent, string, UnsavedEditsChoice
    >(OfferUnsavedEditsDialogComponent, {
      width: '34rem', maxWidth: 'calc(100vw - 2rem)', closeOnNavigation: false,
      data: this.compareOpen() ? 'Apply reviewed retailer selections before continuing, or discard your choices.'
        : 'Save your offer edits before continuing, or discard them.'
    }).afterClosed());
    if (!result) return false;
    if (result === 'discard') {
      const offer = this.offer();
      this.metadataForm.reset({ title: offer?.title ?? '', notes: offer?.notes ?? '' });
      this.selectedActivities()?.discardEdits();
      this.commercialSummary()?.discardEdits();
      this.pricingMatrix()?.discardEdits();
      this.compare()?.discardEdits();
      return true;
    }

    this.savingEdits.set(true);
    try {
      const comparison = this.compare();
      if (this.compareOpen() && this.pricingMatrix()?.hasUnsavedEdits()) {
        if (await this.pricingMatrix()?.saveEdits() === false) return false;
        if (comparison?.hasUnsavedEdits()) {
          this.pageError.set('Review the updated retailer selections before continuing.');
          return false;
        }
      }
      if (comparison?.hasUnsavedEdits()) {
        if (!comparison.canApply()) {
          this.pageError.set('Review the retailer selections before saving them.');
          return false;
        }
        return await comparison.apply();
      }

      if (this.metadataForm.dirty) await this.saveMetadata();
      if (this.metadataForm.dirty || await this.selectedActivities()?.saveEdits() === false) return false;
      if (this.commercialSummary()?.hasUnsavedEdits()) await this.commercialSummary()?.save();
      if (this.commercialSummary()?.hasUnsavedEdits()) return false;
      const pricesSaved = await this.pricingMatrix()?.saveEdits();
      return pricesSaved !== false && !this.hasUnsavedEdits();
    } finally {
      if (this.hasUnsavedEdits() && !this.pageError() && !this.compare()?.feedback()) {
        this.pageError.set('Some edits could not be saved.');
      }
      this.savingEdits.set(false);
    }
  }

  readonly isStartingRevision = signal(false);

  async startRevision(baseId: string): Promise<void> {
    if (this.offer()?.revisionProposalId || this.isStartingRevision()) {
      return;
    }

    this.clearFeedback();
    this.isStartingRevision.set(true);
    try {
      const draft = await this.proposalsService.startRevision(this.siteId(), baseId);
      const detail = await this.proposalsService.fetchProposal(this.siteId(), draft.id);
      if (detail.workingOfferId) {
        await this.router.navigate(['/sites', this.siteId(), 'offers', detail.workingOfferId]);
      } else {
        await this.openProposal(draft.id);
      }
    } catch (error) {
      this.pageError.set(getProposalError(error));
    } finally {
      this.isStartingRevision.set(false);
    }
  }

  async openProposal(proposalId: string): Promise<void> {
    await this.router.navigate([
      '/sites',
      this.siteId(),
      'proposals',
      proposalId
    ]);
  }

  isLoadingProposals(): boolean {
    return this.proposalsService.historyQuery.isPending();
  }

  hasProposalLoadError(): boolean {
    return this.proposalsService.historyQuery.isError();
  }

  formatMoney(value: number | string | null | undefined): string {
    if (value == null) return 'Unavailable';
    if (typeof value === 'string') return `${value} EUR`;
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: 'EUR'
    }).format(value);
  }

  isLoading(): boolean {
    return this.offersService.offerDetailsQuery.isPending();
  }

  hasLoadError(): boolean {
    return this.offersService.offerDetailsQuery.isError();
  }

  isSaving(): boolean {
    return this.offersService.updateOfferMutation.isPending();
  }

  isArchiving(): boolean {
    return this.offersService.archiveOfferMutation.isPending();
  }

  isFinalizing(): boolean {
    return this.offersService.finalizeOfferMutation.isPending();
  }

  formatDateTime(value: string): string {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(new Date(value));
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
