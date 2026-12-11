import { ChangeDetectionStrategy, Component, HostListener, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, ValidatorFn, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';

import { DialogActionBarComponent } from '../../../../shared/ui/dialog-action-bar/dialog-action-bar.component';
import { DialogShellComponent } from '../../../../shared/ui/dialog-shell/dialog-shell.component';
import { OfferManualItem, OfferManualItemKind } from '../../models/offer.models';
import { OffersService } from '../../services/offers.service';
import { getOfferError } from '../../utils/offer-error';

export interface OfferManualItemDialogData {
  siteId: string;
  offerId: string;
  item?: OfferManualItem;
  kind?: OfferManualItemKind;
}

@Component({
  selector: 'app-offer-manual-item-dialog',
  imports: [
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    DialogActionBarComponent,
    DialogShellComponent
  ],
  templateUrl: './offer-manual-item-dialog.component.html',
  styles: `form { display: grid; gap: .75rem; }`,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class OfferManualItemDialogComponent {
  readonly data = inject<OfferManualItemDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<OfferManualItemDialogComponent, boolean>);
  private readonly offersService = inject(OffersService);
  private readonly formBuilder = inject(FormBuilder).nonNullable;

  readonly formId = 'offer-manual-item-form';
  readonly errorMessage = signal<string | null>(null);
  readonly isSaving = this.offersService.saveManualItemMutation.isPending;
  readonly form = this.formBuilder.group({
    kind: this.formBuilder.control<OfferManualItemKind>(this.data.item?.kind ?? this.data.kind ?? 'activity'),
    name: [this.data.item?.name ?? '', [nonblank(), Validators.maxLength(200)]],
    quantity: [this.data.item?.quantity ?? '', [Validators.required, decimalInput(4, false)]],
    unit: [this.data.item?.unit ?? '', [nonblank(), Validators.maxLength(32)]],
    unitPrice: [this.data.item?.unitPrice ?? '', [Validators.required, decimalInput(2, true)]]
  }, { validators: manualItemPrice() });

  constructor() {
    this.dialogRef.disableClose = true;
  }

  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent): void {
    if (this.form.dirty || this.isSaving()) event.preventDefault();
  }

  readonly close = (): void => {
    if (this.isSaving()) return;
    if (!this.form.dirty || window.confirm('Discard the changes to this item?')) this.dialogRef.close(false);
  };

  async submit(): Promise<void> {
    if (this.form.invalid || this.isSaving()) {
      this.form.markAllAsTouched();
      return;
    }

    const value = this.form.getRawValue();
    this.errorMessage.set(null);
    try {
      await this.offersService.saveManualItemMutation.mutateAsync({
        siteId: this.data.siteId,
        offerId: this.data.offerId,
        itemId: this.data.item?.id,
        item: {
          kind: value.kind,
          name: value.name.trim(),
          quantity: normalizeDecimal(value.quantity),
          unit: value.unit.trim(),
          unitPrice: normalizeDecimal(value.unitPrice)
        }
      });
      this.dialogRef.close(true);
    } catch (error) {
      this.errorMessage.set(getOfferError(error, 'The manual item could not be saved.'));
    }
  }
}

function nonblank(): ValidatorFn {
  return control => control.value?.trim() ? null : { required: true };
}

function normalizeDecimal(value: string): string {
  return value.trim().replace(',', '.').replace(/^\./, '0.');
}

function scaledDecimal(value: string, scale: number): bigint | null {
  const normalized = normalizeDecimal(value);
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;

  const [whole, fraction = ''] = normalized.split('.');
  const significantWhole = whole.replace(/^0+(?=\d)/, '');
  if (significantWhole.length > 18 - scale || fraction.length > scale) return null;

  return BigInt(significantWhole + fraction.padEnd(scale, '0'));
}

function decimalInput(scale: number, allowZero: boolean): ValidatorFn {
  return control => {
    const scaled = scaledDecimal(control.value, scale);
    return scaled !== null && (allowZero || scaled > 0n) ? null : { decimal: true };
  };
}

function manualItemPrice(): ValidatorFn {
  return form => {
    const quantity = scaledDecimal(form.get('quantity')?.value ?? '', 4);
    const price = scaledDecimal(form.get('unitPrice')?.value ?? '', 2);
    if (quantity === null || quantity === 0n || price === null) return null;
    if (price === 0n && form.get('kind')?.value === 'product') return { zeroProductPrice: true };

    // Quantity has four decimal places and price is already in cents.
    const totalInCents = (quantity * price + 5000n) / 10000n;
    if (price > 0n && totalInCents === 0n) return { belowMinimum: true };
    return totalInCents > 999999999999999999n ? { totalOutOfRange: true } : null;
  };
}
