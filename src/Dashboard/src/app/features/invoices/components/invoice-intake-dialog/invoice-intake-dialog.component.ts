import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';

import { InvoiceDraftsService, invoiceDraftUploadError } from '../../services/invoice-drafts.service';

const MAX_FILE_SIZE = 20 * 1024 * 1024;
const MAX_PHOTOS = 20;
const PHOTO_TYPES = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif'
} as const;
const SUPPORTED_PHOTO_TYPES = new Set<string>(Object.values(PHOTO_TYPES));

interface SelectedPhoto {
  id: number;
  file: File;
  previewUrl: string | null;
  previewState: 'local' | 'loading' | 'ready' | 'error';
}

export type InvoiceIntakeResult = 'manual' | 'submitted';

@Component({
  selector: 'app-invoice-intake-dialog',
  imports: [MatButtonModule, MatDialogModule, MatIconModule],
  templateUrl: './invoice-intake-dialog.component.html',
  styleUrl: './invoice-intake-dialog.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class InvoiceIntakeDialogComponent {
  private readonly drafts = inject(InvoiceDraftsService);
  private readonly dialog = inject<MatDialogRef<InvoiceIntakeDialogComponent, InvoiceIntakeResult>>(MatDialogRef);
  private readonly destroyRef = inject(DestroyRef);
  private submissionKey: string | undefined;
  private nextPhotoId = 0;

  protected readonly photos = signal<readonly SelectedPhoto[]>([]);
  protected readonly pdf = signal<File | null>(null);
  protected readonly pending = signal(false);
  protected readonly error = signal('');
  protected readonly hasSelection = computed(() => this.pdf() !== null || this.photos().length > 0);

  constructor() {
    this.destroyRef.onDestroy(() => {
      for (const photo of this.photos()) {
        this.revokePreview(photo);
      }
    });
  }

  protected choosePdf(input: HTMLInputElement): void {
    const file = this.takeFiles(input)[0];
    if (!file || this.pending() || this.photos().length) {
      return;
    }

    const declaredType = file.type.toLowerCase();
    const hasPdfExtension = /\.pdf$/i.test(file.name);
    if (declaredType !== 'application/pdf' &&
        !(this.isGenericType(declaredType) && hasPdfExtension)) {
      this.error.set('Choose a PDF file.');
      return;
    }

    if (!file.size || file.size > MAX_FILE_SIZE) {
      this.error.set('Choose a non-empty PDF of up to 20 MB.');
      return;
    }

    this.pdf.set(this.withType(file, 'application/pdf'));
    this.selectionChanged();
  }

  protected addPhotos(input: HTMLInputElement): void {
    const files = this.takeFiles(input);
    if (!files.length || this.pending() || this.pdf()) {
      return;
    }

    const current = this.photos();
    if (current.length + files.length > MAX_PHOTOS) {
      this.error.set('Choose up to 20 photos.');
      return;
    }

    const totalSize = current.reduce((bytes, photo) => bytes + photo.file.size, 0)
      + files.reduce((bytes, file) => bytes + file.size, 0);
    if (totalSize > MAX_FILE_SIZE) {
      this.error.set('The photos cannot exceed 20 MB in total.');
      return;
    }

    const accepted: File[] = [];
    for (const file of files) {
      const type = this.photoType(file);
      if (!file.size || !type) {
        this.error.set(`Choose a non-empty supported photo. "${file.name}" could not be added.`);
        return;
      }
      accepted.push(this.withType(file, type));
    }

    this.photos.set([...current, ...accepted.map((file): SelectedPhoto => ({
      id: this.nextPhotoId++,
      file,
      previewUrl: URL.createObjectURL(file),
      previewState: 'local'
    }))]);
    this.selectionChanged();
  }

  protected movePhoto(index: number, offset: number): void {
    const next = index + offset;
    const ordered = [...this.photos()];
    if (this.pending() || next < 0 || next >= ordered.length) {
      return;
    }

    [ordered[index], ordered[next]] = [ordered[next], ordered[index]];
    this.photos.set(ordered);
    this.selectionChanged();
  }

  protected removePhoto(photo: SelectedPhoto): void {
    if (this.pending()) {
      return;
    }

    this.photos.update((photos) => photos.filter((item) => item.id !== photo.id));
    this.revokePreview(photo);
    this.selectionChanged();
  }

  protected removePdf(): void {
    if (!this.pending()) {
      this.pdf.set(null);
      this.selectionChanged();
    }
  }

  protected async previewFailed(photo: SelectedPhoto): Promise<void> {
    if (photo.previewState === 'local') {
      await this.fetchPreview(photo);
    } else if (photo.previewState === 'ready') {
      this.revokePreview(photo);
      this.updatePreview(photo.id, null, 'error');
    }
  }

  protected async fetchPreview(photo: SelectedPhoto): Promise<void> {
    this.updatePreview(photo.id, null, 'loading');
    this.revokePreview(photo);
    try {
      const thumbnail = await this.drafts.preview(photo.file);
      if (!this.destroyRef.destroyed && this.photos().some((item) => item.id === photo.id)) {
        this.updatePreview(photo.id, URL.createObjectURL(thumbnail), 'ready');
      }
    } catch {
      if (!this.destroyRef.destroyed) {
        this.updatePreview(photo.id, null, 'error');
      }
    }
  }

  protected async submit(): Promise<void> {
    const pdf = this.pdf();
    const photos = this.photos().map((photo) => photo.file);
    if (this.pending() || (!pdf && !photos.length)) {
      return;
    }

    this.pending.set(true);
    this.dialog.disableClose = true;
    this.error.set('');
    try {
      // getRandomValues also works when developing against the Dashboard over a local HTTP connection.
      this.submissionKey ??= Array.from(crypto.getRandomValues(new Uint8Array(16)),
        (value) => value.toString(16).padStart(2, '0')).join('');
      await this.drafts.submit(pdf ? { pdf } : { photos }, this.submissionKey);
      this.dialog.close('submitted');
    } catch (error) {
      this.error.set(invoiceDraftUploadError(error));
    } finally {
      this.dialog.disableClose = false;
      this.pending.set(false);
    }
  }

  private takeFiles(input: HTMLInputElement): File[] {
    const files = Array.from(input.files ?? []);
    input.value = '';
    return files;
  }

  private photoType(file: File): string | undefined {
    const mime = file.type.toLowerCase();
    if (SUPPORTED_PHOTO_TYPES.has(mime)) {
      return mime;
    }

    if (mime === 'image/jpg') {
      return 'image/jpeg';
    }

    if (this.isGenericType(mime)) {
      const extension = file.name.split('.').pop()?.toLowerCase();
      if (extension && Object.hasOwn(PHOTO_TYPES, extension)) {
        return PHOTO_TYPES[extension as keyof typeof PHOTO_TYPES];
      }
    }
    return undefined;
  }

  private isGenericType(type: string): boolean {
    return !type || type === 'application/octet-stream';
  }

  private withType(file: File, type: string): File {
    return file.type === type ? file : new File([file], file.name, { type, lastModified: file.lastModified });
  }

  private selectionChanged(): void {
    this.submissionKey = undefined;
    this.error.set('');
  }

  private updatePreview(id: number, previewUrl: string | null, previewState: SelectedPhoto['previewState']): void {
    this.photos.update((photos) => photos.map((photo) =>
      photo.id === id ? { ...photo, previewUrl, previewState } : photo));
  }

  private revokePreview(photo: SelectedPhoto): void {
    if (photo.previewUrl) {
      URL.revokeObjectURL(photo.previewUrl);
    }
  }
}
