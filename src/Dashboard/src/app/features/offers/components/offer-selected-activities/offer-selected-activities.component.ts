import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked
} from '@angular/core';
import {
  AbstractControl,
  FormArray,
  FormBuilder,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { firstValueFrom } from 'rxjs';

import {
  OfferActivity,
  OfferActivityPricingMode,
  OfferActivitySection,
  OfferProductLine,
  OfferProductRequirement
} from '../../models/offer.models';
import { OffersService } from '../../services/offers.service';
import { getOfferError } from '../../utils/offer-error';
import {
  fourDecimalPlaces,
  formatOfferQuantity,
  measurementUnitLabel,
  packageUnitLabel
} from '../../utils/offer-quantity';
import {
  OfferProductSelectionDialogComponent,
  OfferProductSelectionDialogData
} from '../offer-product-selection-dialog/offer-product-selection-dialog.component';

type SectionPricingForm = FormGroup<{
  pricingMode: FormControl<OfferActivityPricingMode | null>;
  priceAmount: FormControl<number | null>;
}>;

type ActivitySectionsForm = FormGroup<{
  measurements: FormArray<FormControl<number>>;
  pricing: FormArray<SectionPricingForm>;
}>;

interface RemoveActivityDialogData {
  numberId: number;
  name: string;
}

interface ClearProductDialogData {
  productLabel: string;
  productTypeName: string;
  hasSelectedPrice: boolean;
}

@Component({
  selector: 'app-remove-offer-activity-dialog',
  imports: [MatButtonModule, MatDialogModule],
  template: `
    <h2 mat-dialog-title>Remove Activity?</h2>
    <mat-dialog-content>
      <p>
        Remove #{{ data.numberId }} · {{ data.name }} and all of its snapshotted
        requirements, selected Products, and prices from this Offer?
      </p>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [mat-dialog-close]="false">Cancel</button>
      <button mat-flat-button color="warn" type="button" [mat-dialog-close]="true">
        Remove Activity
      </button>
    </mat-dialog-actions>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
class RemoveOfferActivityDialogComponent {
  readonly data = inject<RemoveActivityDialogData>(MAT_DIALOG_DATA);
}

@Component({
  selector: 'app-clear-offer-requirement-product-dialog',
  imports: [MatButtonModule, MatDialogModule],
  template: `
    <h2 mat-dialog-title>Clear Exact Product?</h2>
    <mat-dialog-content>
      <p>
        Clear {{ data.productLabel }} from the {{ data.productTypeName }} requirement?
      </p>
      @if (data.hasSelectedPrice) {
        <p>This will also remove this requirement's selected retailer price.</p>
      }
      <p>The requirement will remain in the Offer and can be assigned again.</p>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" [mat-dialog-close]="false">Cancel</button>
      <button mat-flat-button color="warn" type="button" [mat-dialog-close]="true">
        {{ data.hasSelectedPrice ? 'Clear Product and Price' : 'Clear Product' }}
      </button>
    </mat-dialog-actions>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
class ClearOfferRequirementProductDialogComponent {
  readonly data = inject<ClearProductDialogData>(MAT_DIALOG_DATA);
}

@Component({
  selector: 'app-offer-selected-activities',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatSelectModule
  ],
  templateUrl: './offer-selected-activities.component.html',
  styleUrl: './offer-selected-activities.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class OfferSelectedActivitiesComponent {
  readonly offersService = inject(OffersService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly dialog = inject(MatDialog);
  private configuredOfferIdentity: string | null = null;
  private sectionIdsByActivity = new Map<string, readonly string[]>();

  readonly siteId = input.required<string>();
  readonly offerId = input.required<string>();
  readonly activities = input.required<readonly OfferActivity[]>();
  readonly pricingState = input.required<'loading' | 'ready' | 'error'>();
  readonly selectedPriceByProductLineId = input.required<
    ReadonlyMap<string, boolean>
  >();
  readonly editable = input(false);
  readonly changedRows = input<ReadonlySet<string>>(new Set());
  readonly forms = signal<ReadonlyMap<string, ActivitySectionsForm>>(new Map());
  readonly feedbackMessage = signal<string | null>(null);
  readonly errorMessage = signal<string | null>(null);
  readonly savingActivity = signal(false);
  readonly productRequested = output<string>();
  private readonly isWriting = computed(
    () =>
      this.offersService.updateMeasurementsMutation.isPending() ||
      this.offersService.updateActivityPricingMutation.isPending() ||
      this.offersService.removeActivityMutation.isPending() ||
      this.offersService.selectRequirementProductMutation.isPending() ||
      this.offersService.clearRequirementProductMutation.isPending()
  );

  readonly isMutating = computed(() => this.savingActivity() || this.isWriting());

  measurementUnit = measurementUnitLabel;
  formatQuantity = formatOfferQuantity;

  constructor() {
    effect(() => {
      const offerIdentity = `${this.siteId()}/${this.offerId()}`;
      const editable = this.editable();
      if (this.configuredOfferIdentity !== offerIdentity) {
        this.forms.set(new Map());
        this.sectionIdsByActivity = new Map();
        this.configuredOfferIdentity = offerIdentity;
      }

      this.reconcileForms(
        this.activities(),
        editable,
        untracked(() => this.forms())
      );
    });
  }

  hasUnsavedEdits(): boolean {
    return [...this.forms().values()].some((form) => form.dirty);
  }

  async saveEdits(): Promise<boolean> {
    if (!this.hasUnsavedEdits()) return true;
    if (!this.editable() || this.isMutating()) return false;
    this.savingActivity.set(true);
    try {
      for (const activity of this.activities()) {
        const form = this.forms().get(activity.id);
        if (form?.dirty && !await this.writeActivity(activity, form)) return false;
      }
      return !this.hasUnsavedEdits();
    } finally {
      this.savingActivity.set(false);
    }
  }

  async saveActivity(activity: OfferActivity): Promise<boolean> {
    if (!this.editable() || this.isMutating()) return false;
    this.savingActivity.set(true);
    try {
      return await this.writeActivity(activity, this.formFor(activity.id));
    } finally {
      this.savingActivity.set(false);
    }
  }

  private async writeActivity(activity: OfferActivity, form: ActivitySectionsForm): Promise<boolean> {
    if (form.invalid) {
      form.markAllAsTouched();
      return false;
    }

    // The caller holds the save lock. The awaited writes determine when to proceed.
    if (form.controls.measurements.dirty && !await this.writeMeasurements(activity, form)) return false;
    if (form.controls.pricing.dirty && !await this.writePricing(activity, form)) return false;
    return !form.dirty;
  }

  discardEdits(): void {
    this.reconcileForms(this.activities(), this.editable(), new Map());
    this.clearFeedback();
  }

  formFor(activityId: string): ActivitySectionsForm {
    const form = this.forms().get(activityId);
    if (!form) {
      throw new Error(`Missing measurement form for Offer activity ${activityId}.`);
    }
    return form;
  }

  private async writeMeasurements(activity: OfferActivity, form: ActivitySectionsForm): Promise<boolean> {
    this.clearFeedback();
    const changes = activity.sections.map((section, index) => ({
      sectionId: section.id,
      requestedMeasurement: form.controls.measurements.controls[index].getRawValue()
    }));
    try {
      await this.offersService.updateActivityMeasurements({
        siteId: this.siteId(), offerId: this.offerId(), offerActivityId: activity.id, sectionMeasurements: changes
      });
    } catch (error) {
      const saved = await this.fetchSavedSections(activity.id);
      if (!changes.every(change => saved.get(change.sectionId)?.requestedMeasurement === change.requestedMeasurement)) {
        this.errorMessage.set(getOfferError(error));
        return false;
      }
    }
    for (const control of form.controls.measurements.controls) control.markAsPristine();
    this.feedbackMessage.set(`Measurements saved for ${activity.name}.`);
    return true;
  }

  async savePricing(activity: OfferActivity): Promise<void> {
    const form = this.formFor(activity.id);
    if (!this.editable() || form.controls.pricing.invalid || this.isMutating()) {
      form.controls.pricing.markAllAsTouched();
      return;
    }
    this.savingActivity.set(true);
    try {
      await this.writePricing(activity, form);
    } finally {
      this.savingActivity.set(false);
    }
  }

  private async writePricing(activity: OfferActivity, form: ActivitySectionsForm): Promise<boolean> {
    this.clearFeedback();
    const changes = activity.sections.map((section, index) => {
      const { pricingMode, priceAmount } = form.controls.pricing.controls[index].getRawValue();
      return {
        sectionId: section.id, pricingMode,
        priceAmount: pricingMode === 'fixed' || pricingMode === 'per-measurement' ? priceAmount : null
      };
    });
    try {
      await this.offersService.updateActivitySectionPricing({
        siteId: this.siteId(), offerId: this.offerId(), offerActivityId: activity.id, sectionPricing: changes
      });
    } catch (error) {
      const saved = await this.fetchSavedSections(activity.id);
      if (!changes.every(change => {
        const section = saved.get(change.sectionId);
        return section?.pricingMode === change.pricingMode && section?.priceAmount === change.priceAmount;
      })) {
        this.errorMessage.set(getOfferError(error));
        return false;
      }
    }
    for (const pricingForm of form.controls.pricing.controls) pricingForm.markAsPristine();
    this.feedbackMessage.set(`Activity pricing saved for ${activity.name}.`);
    return true;
  }

  private async fetchSavedSections(activityId: string): Promise<ReadonlyMap<string, OfferActivitySection>> {
    const offer = await this.offersService.fetchOffer(this.siteId(), this.offerId()).catch(() => null);
    if (offer) await this.offersService.refreshOfferWorkspace(offer.siteId, offer.id).catch(() => undefined);
    const sections = offer?.activities.find(activity => activity.id === activityId)?.sections;
    return new Map(sections?.map(section => [section.id, section] as const));
  }

  onPricingModeChange(activityId: string, sectionIndex: number): void {
    const pricing = this.formFor(activityId).controls.pricing.controls[sectionIndex];
    const mode = pricing.controls.pricingMode.getRawValue();
    if (mode === 'fixed' || mode === 'per-measurement') {
      pricing.controls.priceAmount.enable({ emitEvent: false });
    } else {
      pricing.controls.priceAmount.setValue(null);
      pricing.controls.priceAmount.disable({ emitEvent: false });
    }
    pricing.updateValueAndValidity();
  }

  pricingModeLabel(mode: OfferActivityPricingMode | null): string {
    switch (mode) {
      case 'fixed': return 'Fixed section price';
      case 'per-measurement': return 'Per measurement';
      case 'free': return 'Included / free';
      default: return 'Not priced';
    }
  }

  formatCurrency(value: number | null): string {
    return value === null
      ? '—'
      : new Intl.NumberFormat(undefined, {
          style: 'currency',
          currency: 'EUR'
        }).format(value);
  }

  productIdentity(line: OfferProductLine): string {
    return [line.brand, line.model].filter(Boolean).join(' · ');
  }

  packageDescription(line: OfferProductLine): string {
    if (line.packageQuantity === null || line.packageUnit === null) {
      return 'Individual item';
    }
    return `${formatOfferQuantity(line.packageQuantity)} ${packageUnitLabel(line.packageUnit)}`;
  }

  hasSelectedPrice(line: OfferProductLine): boolean {
    return this.selectedPriceByProductLineId().get(line.id) === true;
  }

  hasAuthoritativePriceState(line: OfferProductLine): boolean {
    return (
      this.pricingState() === 'ready' &&
      this.selectedPriceByProductLineId().has(line.id)
    );
  }

  canChangeProduct(requirement: OfferProductRequirement): boolean {
    return (
      this.editable() &&
      !this.isMutating() &&
      (requirement.productLine === null ||
        this.hasAuthoritativePriceState(requirement.productLine))
    );
  }

  async openProductSelection(requirement: OfferProductRequirement): Promise<boolean> {
    if (!this.editable() || this.isMutating()) return false;
    if (
      requirement.productLine &&
      !this.hasAuthoritativePriceState(requirement.productLine)
    ) {
      this.errorMessage.set(
        'Product replacement is unavailable until selected-price state can be loaded.'
      );
      return false;
    }

    this.clearFeedback();
    const dialogRef = this.dialog.open<
      OfferProductSelectionDialogComponent,
      OfferProductSelectionDialogData,
      boolean
    >(OfferProductSelectionDialogComponent, {
      autoFocus: '.offer-product-selection__input',
      restoreFocus: true,
      width: '46rem',
      maxWidth: 'calc(100vw - 2rem)',
      ariaLabel: `${requirement.productLine ? 'Replace' : 'Select'} exact Product for ${requirement.productTypeName}`,
      data: {
        siteId: this.siteId(),
        offerId: this.offerId(),
        requirement,
        hasSelectedPrice: requirement.productLine
          ? this.hasSelectedPrice(requirement.productLine)
          : false
      }
    });
    const saved = await firstValueFrom(dialogRef.afterClosed()) === true;
    if (saved) {
      this.feedbackMessage.set(
        `Exact Product saved for ${requirement.productTypeName}.`
      );
    }
    return saved;
  }

  async confirmClearProduct(requirement: OfferProductRequirement): Promise<boolean> {
    const line = requirement.productLine;
    if (!line || !this.editable() || this.isMutating()) return false;
    if (!this.hasAuthoritativePriceState(line)) {
      this.errorMessage.set(
        'Product clearing is unavailable until selected-price state can be loaded.'
      );
      return false;
    }

    const dialogRef = this.dialog.open<
      ClearOfferRequirementProductDialogComponent,
      ClearProductDialogData,
      boolean
    >(ClearOfferRequirementProductDialogComponent, {
      autoFocus: 'dialog',
      restoreFocus: true,
      width: '34rem',
      maxWidth: 'calc(100vw - 2rem)',
      ariaLabel: `Clear exact Product from ${requirement.productTypeName} requirement`,
      data: {
        productLabel: `#${line.productNumberId} · ${line.title}`,
        productTypeName: requirement.productTypeName,
        hasSelectedPrice: this.hasSelectedPrice(line)
      }
    });
    if (!(await firstValueFrom(dialogRef.afterClosed()))) return false;

    this.clearFeedback();
    try {
      await this.offersService.clearRequirementProduct({
        siteId: this.siteId(),
        offerId: this.offerId(),
        offerRequirementId: requirement.id
      });
      this.feedbackMessage.set(
        `Exact Product cleared from ${requirement.productTypeName}.`
      );
      return true;
    } catch (error) {
      this.errorMessage.set(
        getOfferError(error, 'The Product selection could not be cleared.')
      );
      return false;
    }
  }

  async confirmRemove(activity: OfferActivity): Promise<void> {
    if (!this.editable() || this.isMutating()) return;

    const dialogRef = this.dialog.open<
      RemoveOfferActivityDialogComponent,
      RemoveActivityDialogData,
      boolean
    >(RemoveOfferActivityDialogComponent, {
      autoFocus: false,
      width: '34rem',
      maxWidth: 'calc(100vw - 2rem)',
      data: {
        numberId: activity.activityNumberId,
        name: activity.name
      }
    });
    if (!(await firstValueFrom(dialogRef.afterClosed()))) return;

    this.clearFeedback();
    try {
      await this.offersService.removeActivity({
        siteId: this.siteId(),
        offerId: this.offerId(),
        offerActivityId: activity.id
      });
      this.feedbackMessage.set(`${activity.name} was removed from the Offer.`);
    } catch (error) {
      this.errorMessage.set(getOfferError(error));
    }
  }

  private clearFeedback(): void {
    this.feedbackMessage.set(null);
    this.errorMessage.set(null);
  }

  private reconcileForms(
    activities: readonly OfferActivity[],
    editable: boolean,
    existingForms: ReadonlyMap<string, ActivitySectionsForm>
  ): void {
    const forms = new Map<string, ActivitySectionsForm>();
    const sectionIdsByActivity = new Map<string, readonly string[]>();

    for (const activity of activities) {
      const existingForm = existingForms.get(activity.id);
      const previousSectionIds = this.sectionIdsByActivity.get(activity.id) ?? [];
      const form = existingForm
        ? this.reconcileActivityForm(
            existingForm,
            previousSectionIds,
            activity,
            editable
          )
        : this.createActivityForm(activity, editable);

      forms.set(activity.id, form);
      sectionIdsByActivity.set(
        activity.id,
        activity.sections.map((section) => section.id)
      );
    }

    this.sectionIdsByActivity = sectionIdsByActivity;
    this.forms.set(forms);
  }

  private reconcileActivityForm(
    form: ActivitySectionsForm,
    previousSectionIds: readonly string[],
    activity: OfferActivity,
    editable: boolean
  ): ActivitySectionsForm {
    const controlsBySectionId = new Map<string, FormControl<number>>(
      previousSectionIds.map(
        (sectionId, index) =>
          [
            sectionId,
            form.controls.measurements.controls[index]
          ] as const
      )
    );
    const controls = activity.sections.map((section) => {
      const control = controlsBySectionId.get(section.id);
      if (!control) {
        return this.createMeasurementControl(section.requestedMeasurement, editable);
      }

      if (!editable || !control.dirty) {
        control.reset(
          { value: section.requestedMeasurement, disabled: !editable },
          { emitEvent: false }
        );
      } else if (editable) {
        control.enable({ emitEvent: false });
      } else {
        control.disable({ emitEvent: false });
      }
      return control;
    });
    const pricingControlsBySectionId = new Map<string, SectionPricingForm>(
      previousSectionIds.map(
        (sectionId, index) =>
          [sectionId, form.controls.pricing.controls[index]] as const
      )
    );
    const pricingControls = activity.sections.map((section) => {
      const pricing = pricingControlsBySectionId.get(section.id);
      if (!pricing) {
        return this.createPricingForm(
          section.pricingMode,
          section.priceAmount,
          editable
        );
      }

      if (!editable || !pricing.dirty) {
        pricing.reset(
          {
            pricingMode: section.pricingMode,
            priceAmount: section.priceAmount
          },
          { emitEvent: false }
        );
      }
      this.setPricingFormEditable(pricing, editable);
      return pricing;
    });

    if (!this.hasSameSectionOrder(previousSectionIds, activity)) {
      form.setControl('measurements', this.formBuilder.array(controls));
      form.setControl('pricing', this.formBuilder.array(pricingControls));
    }
    this.setFormEditable(form, editable);
    return form;
  }

  private createActivityForm(
    activity: OfferActivity,
    editable: boolean
  ): ActivitySectionsForm {
    return this.formBuilder.group({
      measurements: this.formBuilder.array(
        activity.sections.map((section) =>
          this.createMeasurementControl(section.requestedMeasurement, editable)
        )
      ),
      pricing: this.formBuilder.array(
        activity.sections.map((section) =>
          this.createPricingForm(
            section.pricingMode,
            section.priceAmount,
            editable
          )
        )
      )
    });
  }

  private createPricingForm(
    pricingMode: OfferActivityPricingMode | null,
    priceAmount: number | null,
    editable: boolean
  ): SectionPricingForm {
    const form = this.formBuilder.group(
      {
        pricingMode: this.formBuilder.control<OfferActivityPricingMode | null>(
          pricingMode
        ),
        priceAmount: this.formBuilder.control<number | null>(priceAmount)
      },
      { validators: pricingValidator() }
    );
    this.setPricingFormEditable(form, editable);
    return form;
  }

  private createMeasurementControl(
    value: number,
    editable: boolean
  ): FormControl<number> {
    return this.formBuilder.nonNullable.control(
      { value, disabled: !editable },
      [
        Validators.required,
        Validators.min(Number.MIN_VALUE),
        fourDecimalPlaces()
      ]
    );
  }

  private hasSameSectionOrder(
    previousSectionIds: readonly string[],
    activity: OfferActivity
  ): boolean {
    return (
      previousSectionIds.length === activity.sections.length &&
      previousSectionIds.every(
        (sectionId, index) => sectionId === activity.sections[index].id
      )
    );
  }

  private setFormEditable(form: ActivitySectionsForm, editable: boolean): void {
    if (editable) {
      form.enable({ emitEvent: false });
      for (const pricing of form.controls.pricing.controls) {
        this.setPricingFormEditable(pricing, true);
      }
    } else {
      form.disable({ emitEvent: false });
    }
  }

  private setPricingFormEditable(
    form: SectionPricingForm,
    editable: boolean
  ): void {
    if (!editable) {
      form.disable({ emitEvent: false });
      return;
    }

    form.controls.pricingMode.enable({ emitEvent: false });
    const mode = form.controls.pricingMode.getRawValue();
    if (mode === 'fixed' || mode === 'per-measurement') {
      form.controls.priceAmount.enable({ emitEvent: false });
    } else {
      form.controls.priceAmount.disable({ emitEvent: false });
    }
    form.updateValueAndValidity({ emitEvent: false });
  }
}

function pricingValidator(): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const form = control as SectionPricingForm;
    const mode = form.controls.pricingMode.getRawValue();
    const amount = form.controls.priceAmount.getRawValue();
    if (mode === null || mode === 'free') {
      return amount === null ? null : { unexpectedPriceAmount: true };
    }
    if (
      amount === null ||
      amount <= 0 ||
      amount > 9999999999999999.99 ||
      Math.abs(amount * 100 - Math.round(amount * 100)) >= 0.000001
    ) {
      return { invalidPriceAmount: true };
    }
    return null;
  };
}
