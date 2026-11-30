import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { injectQuery } from '@tanstack/angular-query-experimental';

import { insuranceError, isInsuranceConflict, validateInsurancePdf } from '../insurance-errors';
import { InsuranceService } from '../insurance.service';

@Component({
  selector: 'app-insurance-policy-pdf',
  imports: [MatButtonModule],
  template: `
    @if (showUpload() && policyQuery.data()?.state !== 'Voided') {
      <label class="insurance-file-field">
        {{ policyQuery.data()?.hasDocument ? 'Replacement PDF' : 'Original PDF' }}
        <input type="file" accept="application/pdf,.pdf" [disabled]="uploading()" (change)="selectFile($event)" />
      </label>
      @if (file(); as selectedFile) {
        <p>Selected file: {{ selectedFile.name }}</p>
      }
      <button mat-stroked-button type="button" (click)="upload()"
        [disabled]="!file() || uploading() || !!fileError() || refreshRequired()">
        {{ uploading() ? 'Uploading…' : uploadFailed() ? 'Retry PDF upload' : policyQuery.data()?.hasDocument ? 'Replace PDF' : 'Upload PDF' }}
      </button>
    } @else if (showUpload() && policyQuery.data()?.state === 'Voided') {
      <p class="insurance-message" role="status">The policy is voided. Its document is available in history.</p>
    }
    @if (showDownload() && policyQuery.data()?.hasDocument && !policyQuery.isError()) {
      <button mat-stroked-button type="button" (click)="download()" [disabled]="downloading()">
        {{ downloading() ? 'Downloading…' : 'Download PDF' }}
      </button>
    }
    @if (success()) {
      <p class="insurance-message" role="status">PDF uploaded.</p>
    }
    @if (fileError() || error()) {
      <p class="insurance-message insurance-error" role="alert">
        @if (uploadFailed() && initialFile()) {
          <strong>Policy saved. PDF upload failed.</strong>
        }
        {{ fileError() || error() }}
      </p>
    }
    @if (refreshRequired() && !uploading()) {
      <button mat-stroked-button type="button" (click)="refreshPolicy()" [disabled]="policyQuery.isFetching()">
        Refresh policy
      </button>
    }
  `,
  styleUrl: '../insurance.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class InsurancePolicyPdfComponent implements OnInit {
  private readonly insurance = inject(InsuranceService);
  readonly siteId = input.required<string>();
  readonly policyId = input.required<string>();
  readonly initialFile = input<File | null>(null);
  readonly showUpload = input(true);
  readonly showDownload = input(false);
  readonly uploading = signal(false);
  readonly downloading = signal(false);
  readonly refreshRequired = signal(false);
  readonly uploadFailed = signal(false);
  readonly success = signal(false);
  readonly file = signal<File | null>(null);
  readonly error = signal('');
  readonly policyQuery = injectQuery(() => this.insurance.policyOptions(this.siteId(), this.policyId()));
  readonly fileError = computed(() => {
    const file = this.file();
    return file ? validateInsurancePdf(file) : '';
  });

  ngOnInit(): void {
    const initial = this.initialFile();
    if (initial) {
      this.file.set(initial);
      void this.upload();
    }
  }

  selectFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.file.set(input.files?.[0] ?? null);
    input.value = '';
    this.success.set(false);
  }

  async upload(): Promise<void> {
    const file = this.file();
    if (!file || this.uploading() || this.fileError() || this.refreshRequired() || !this.showUpload()
      || this.policyQuery.data()?.state === 'Voided') return;

    this.uploading.set(true);
    this.error.set('');
    this.uploadFailed.set(false);
    try {
      await this.insurance.uploadPdf(this.siteId(), this.policyId(), file);
      this.file.set(null);
      this.success.set(true);
    } catch (error) {
      this.uploadFailed.set(true);
      this.error.set(insuranceError(error, 'The PDF could not be uploaded.'));
      if (isInsuranceConflict(error)) {
        this.refreshRequired.set(true);
        await this.refreshPolicy();
      }
    } finally {
      this.uploading.set(false);
    }
  }

  async refreshPolicy(): Promise<void> {
    const [refreshed] = await Promise.all([
      this.policyQuery.refetch(),
      this.insurance.refreshPolicies(this.siteId())
    ]);
    this.refreshRequired.set(!refreshed.isSuccess);
  }

  async download(): Promise<void> {
    const policy = this.policyQuery.data();
    if (!policy?.hasDocument || this.downloading()) return;
    this.downloading.set(true);
    this.error.set('');
    try {
      const blob = await this.insurance.downloadPdf(this.siteId(), this.policyId());
      const url = URL.createObjectURL(blob);
      try {
        const link = document.createElement('a');
        link.href = url;
        const safeNumber = policy.policyNumber.replace(/[^a-z0-9_-]/gi, '_');
        link.download = `policy-${safeNumber || policy.id}.pdf`;
        link.click();
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (error) {
      this.error.set(insuranceError(error, 'The PDF could not be downloaded.'));
    } finally {
      this.downloading.set(false);
    }
  }
}
