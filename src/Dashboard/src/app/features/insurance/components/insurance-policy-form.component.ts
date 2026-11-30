import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output, signal } from '@angular/core';
import { FormField, form, maxLength, required } from '@angular/forms/signals';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

import { validateInsurancePdf } from '../insurance-errors';
import { InsuranceCoverage, PolicyInput, coverageLabels } from '../insurance.models';

export interface InsurancePolicySubmission {
  policy: PolicyInput;
  file: File | null;
}

interface PolicyFormModel {
  insurer: string;
  policyNumber: string;
  coverage: InsuranceCoverage | '';
  coverageDescription: string;
  startDate: string;
  endDate: string;
  claimsPhone: string;
}

@Component({
  selector: 'app-insurance-policy-form',
  imports: [FormField, MatButtonModule, MatFormFieldModule, MatInputModule],
  template: `
    <form (submit)="save($event)" novalidate>
      <div class="insurance-fields">
        <mat-form-field appearance="outline">
          <mat-label>Insurer</mat-label>
          <input matInput [formField]="fields.insurer" />
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Policy number</mat-label>
          <input matInput [formField]="fields.policyNumber" />
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Coverage</mat-label>
          <select matNativeControl [formField]="fields.coverage">
            <option value="">Select coverage</option>
            @for (coverage of coverageOptions; track coverage) {
              <option [value]="coverage">{{ coverageLabels[coverage] }}</option>
            }
          </select>
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Claims phone (optional)</mat-label>
          <input matInput type="tel" [formField]="fields.claimsPhone" />
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Starts on</mat-label>
          <input matInput type="date" [formField]="fields.startDate" />
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Ends on</mat-label>
          <input matInput type="date" [formField]="fields.endDate" />
        </mat-form-field>
      </div>
      <mat-form-field appearance="outline" class="insurance-full-width">
        <mat-label>Coverage description (optional)</mat-label>
        <textarea matInput rows="3" [formField]="fields.coverageDescription"></textarea>
      </mat-form-field>
      @if (dateError()) {
        <p class="insurance-message insurance-error" role="alert">{{ dateError() }}</p>
      }
      @if (attempted() && fields().invalid()) {
        <ul class="insurance-message insurance-error" role="alert">
          @for (error of fields().errorSummary(); track $index) {
            <li>{{ error.message }}</li>
          }
        </ul>
      }
      @if (allowPdf()) {
        <label class="insurance-file-field">
          Original PDF (optional, up to 100 MiB)
          <input type="file" accept="application/pdf,.pdf" (change)="selectFile($event)" [disabled]="busy()" />
        </label>
        @if (fileError()) {
          <p class="insurance-message insurance-error" role="alert">{{ fileError() }}</p>
        }
      }
      <button mat-flat-button type="submit" [disabled]="busy() || blocked()">
        {{ busy() ? 'Saving…' : submitLabel() }}
      </button>
    </form>
  `,
  styleUrl: '../insurance.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class InsurancePolicyFormComponent {
  readonly initial = input<PolicyInput>();
  readonly initialCoverage = input<InsuranceCoverage>();
  readonly allowPdf = input(false);
  readonly busy = input(false);
  readonly blocked = input(false);
  readonly submitLabel = input('Save policy');
  readonly saved = output<InsurancePolicySubmission>();

  readonly coverageLabels = coverageLabels;
  readonly coverageOptions = ['Building', 'Contents', 'Both'] as const;
  private readonly model = linkedSignal<PolicyFormModel>(() => {
    const initial = this.initial();
    return {
      insurer: initial?.insurer ?? '',
      policyNumber: initial?.policyNumber ?? '',
      coverage: initial?.coverage ?? this.initialCoverage() ?? '',
      coverageDescription: initial?.coverageDescription ?? '',
      claimsPhone: initial?.claimsPhone ?? '',
      startDate: initial?.startDate ?? '',
      endDate: initial?.endDate ?? ''
    };
  });
  readonly fields = form(this.model, paths => {
    required(paths.insurer, { message: 'Enter the insurer.' });
    maxLength(paths.insurer, 200, { message: 'The insurer can have up to 200 characters.' });
    required(paths.policyNumber, { message: 'Enter the policy number.' });
    maxLength(paths.policyNumber, 100, { message: 'The policy number can have up to 100 characters.' });
    required(paths.coverage, { message: 'Select the coverage.' });
    required(paths.startDate, { message: 'Enter the start date.' });
    required(paths.endDate, { message: 'Enter the end date.' });
    maxLength(paths.coverageDescription, 2000, { message: 'The description can have up to 2,000 characters.' });
    maxLength(paths.claimsPhone, 64, { message: 'The claims phone can have up to 64 characters.' });
  });
  readonly attempted = signal(false);
  readonly fileError = signal('');
  private readonly file = signal<File | null>(null);
  readonly dateError = computed(() => {
    const { startDate, endDate } = this.model();
    return startDate && endDate && startDate > endDate ? 'The end date cannot be before the start date.' : '';
  });

  selectFile(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0] ?? null;
    this.fileError.set(file ? validateInsurancePdf(file) : '');
    this.file.set(file);
  }

  save(event: Event): void {
    event.preventDefault();
    this.attempted.set(true);
    if (this.busy() || this.blocked() || this.fields().invalid() || this.dateError() || this.fileError()) return;

    const { insurer, policyNumber, coverage, coverageDescription, startDate, endDate, claimsPhone } = this.model();
    if (!coverage) return;
    this.saved.emit({
      policy: {
        insurer: insurer.trim(),
        policyNumber: policyNumber.trim(),
        coverage,
        coverageDescription: coverageDescription.trim() || null,
        startDate,
        endDate,
        claimsPhone: claimsPhone.trim() || null
      },
      file: this.file()
    });
  }
}
