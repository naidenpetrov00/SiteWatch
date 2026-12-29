import {
  afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, effect, ElementRef,
  inject, input, OnInit, signal, viewChild
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { firstValueFrom } from 'rxjs';
import {
  AnnotationMode, getDocument, GlobalWorkerOptions, type PDFDocumentLoadingTask, type PDFDocumentProxy,
  type RenderTask, version
} from 'pdfjs-dist/legacy/build/pdf.mjs';

import { InvoiceDraftsService } from '../services/invoice-drafts.service';

@Component({
  selector: 'app-invoice-draft-pdf',
  imports: [MatButtonModule],
  template: `
    <header class="document-header">
      <h2>Original document</h2>
      <p class="filename">{{ fileName() }}</p>
    </header>
    <div class="document-toolbar" role="group" aria-label="PDF controls">
      <div class="document-control-group" role="group" aria-label="Pages">
        <button mat-button type="button" [disabled]="page() <= 1" (click)="movePage(-1)">Previous</button>
        <span class="document-page-counter" aria-live="polite">
          @if (pageCount()) { {{ page() }} / {{ pageCount() }} } @else { Page }
        </span>
        <button mat-button type="button" [disabled]="page() >= pageCount()" (click)="movePage(1)">Next</button>
      </div>
      <div class="document-control-group" role="group" aria-label="Zoom">
        <button mat-button type="button" aria-label="Zoom out"
          [disabled]="!pageCount() || zoom() <= 0.75" (click)="changeZoom(-0.25)">−</button>
        <button mat-button type="button" [disabled]="!pageCount()" (click)="zoom.set(1)">Fit width</button>
        <button mat-button type="button" aria-label="Zoom in"
          [disabled]="!pageCount() || zoom() >= 3" (click)="changeZoom(0.25)">+</button>
      </div>
    </div>
    <div #viewport class="document-viewport" role="region" aria-label="PDF preview" tabindex="0"
      [attr.aria-busy]="loading() || rendering()">
      @if (error(); as message) {
        <div class="document-message">
          <p role="alert">{{ message }}</p>
          <button mat-stroked-button type="button" (click)="load()">Retry preview</button>
        </div>
      } @else if (loading()) {
        <p class="document-message" role="status">Loading the original PDF…</p>
      }
      <div class="document-sheet" [hidden]="!!error() || loading() || !pageCount()">
        <canvas #canvas role="img" [attr.aria-label]="'Page ' + page() + ' of ' + pageCount()"></canvas>
      </div>
    </div>
  `,
  styleUrl: './invoice-draft-pdf.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class InvoiceDraftPdfComponent implements OnInit {
  private readonly drafts = inject(InvoiceDraftsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly viewport = viewChild.required<ElementRef<HTMLDivElement>>('viewport');
  private readonly canvas = viewChild<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly pdf = signal<PDFDocumentProxy | null>(null);
  private readonly viewportWidth = signal(0);
  private loadingTask?: PDFDocumentLoadingTask;
  private renderTask?: RenderTask;
  private renderRevision = 0;

  readonly invoiceId = input.required<string>();
  readonly fileName = input.required<string>();
  protected readonly loading = signal(true);
  protected readonly rendering = signal(false);
  protected readonly error = signal('');
  protected readonly page = signal(1);
  protected readonly pageCount = computed(() => this.pdf()?.numPages ?? 0);
  protected readonly zoom = signal(1);

  constructor() {
    afterNextRender(() => {
      const observer = new ResizeObserver(([entry]) => {
        if (entry.contentRect.width > 0) {
          this.viewportWidth.set(entry.contentRect.width);
        }
      });
      observer.observe(this.viewport().nativeElement);
      this.destroyRef.onDestroy(() => observer.disconnect());
    });

    effect(() => {
      const pdf = this.pdf();
      const canvas = this.canvas()?.nativeElement;
      const width = this.viewportWidth();
      const page = this.page();
      const zoom = this.zoom();
      if (pdf && canvas && width > 0) {
        void this.render(pdf, canvas, width, page, zoom);
      }
    });

    this.destroyRef.onDestroy(() => this.releasePdf());
  }

  ngOnInit(): void {
    void this.load();
  }

  protected async load(): Promise<void> {
    this.releasePdf();
    this.loading.set(true);
    this.error.set('');
    try {
      const bytes = await firstValueFrom(this.drafts.loadPdf(this.invoiceId()).pipe(takeUntilDestroyed(this.destroyRef)));
      const assets = new URL('pdfjs/', document.baseURI);
      GlobalWorkerOptions.workerSrc = new URL(`pdf.worker.min.mjs?v=${version}`, assets).href;
      this.loadingTask = getDocument({
        data: new Uint8Array(bytes),
        cMapUrl: new URL('cmaps/', assets).href,
        cMapPacked: true,
        iccUrl: new URL('iccs/', assets).href,
        standardFontDataUrl: new URL('standard_fonts/', assets).href,
        wasmUrl: new URL('wasm/', assets).href
      });
      const pdf = await this.loadingTask.promise;
      if (!this.destroyRef.destroyed) {
        this.page.set(1);
        this.pdf.set(pdf);
      }
    } catch (error) {
      if (!this.destroyRef.destroyed) {
        this.error.set(error instanceof Error && error.name === 'PasswordException'
          ? 'This PDF is password protected and cannot be previewed.'
          : 'The original PDF could not be displayed.');
      }
    } finally {
      if (!this.destroyRef.destroyed) {
        this.loading.set(false);
      }
    }
  }

  protected movePage(offset: number): void {
    this.page.update((current) => Math.min(this.pageCount(), Math.max(1, current + offset)));
    this.viewport().nativeElement.scrollTo(0, 0);
  }

  protected changeZoom(offset: number): void {
    this.zoom.update((current) => Math.min(3, Math.max(0.75, current + offset)));
  }

  private async render(
    pdf: PDFDocumentProxy, canvas: HTMLCanvasElement, width: number, pageNumber: number, zoom: number
  ): Promise<void> {
    const revision = ++this.renderRevision;
    this.renderTask?.cancel();
    this.rendering.set(true);
    try {
      const page = await pdf.getPage(pageNumber);
      if (revision !== this.renderRevision) return;

      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: (width / base.width) * zoom });
      const pixelScale = Math.min(window.devicePixelRatio || 1,
        4096 / Math.max(viewport.width, viewport.height),
        Math.sqrt(8_000_000 / (viewport.width * viewport.height)));
      canvas.width = Math.max(1, Math.floor(viewport.width * pixelScale));
      canvas.height = Math.max(1, Math.floor(viewport.height * pixelScale));
      canvas.style.width = `${viewport.width}px`;
      canvas.style.height = `${viewport.height}px`;
      this.renderTask = page.render({
        canvas, viewport, annotationMode: AnnotationMode.DISABLE,
        transform: [pixelScale, 0, 0, pixelScale, 0, 0]
      });
      await this.renderTask.promise;
    } catch {
      if (revision === this.renderRevision) {
        this.error.set('This page could not be displayed.');
      }
    } finally {
      if (revision === this.renderRevision) {
        this.rendering.set(false);
      }
    }
  }

  private releasePdf(): void {
    this.renderRevision++;
    this.renderTask?.cancel();
    this.renderTask = undefined;
    if (this.loadingTask) {
      void this.loadingTask.destroy().catch(() => undefined);
      this.loadingTask = undefined;
    }
    this.pdf.set(null);
    this.rendering.set(false);
  }
}
