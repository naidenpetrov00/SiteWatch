import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, input, output, signal, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';

@Component({
  selector: 'app-work-plan-dialog',
  imports: [MatButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #panel aria-labelledby="work-plan-dialog-title" (cancel)="requestClose($event)">
      <header>
        <h2 id="work-plan-dialog-title" tabindex="-1" #title>{{ heading() }}</h2>
        <button mat-button type="button" [disabled]="busy()" (click)="requestClose()">Close</button>
      </header>
      @if (confirming()) {
        <section aria-label="Unsaved changes">
          <h3 #confirmation tabindex="-1">Unsaved changes</h3>
          <p>Save your changes before closing?</p>
          <div class="actions">
            <button mat-button type="button" (click)="keepEditing()">Keep Editing</button>
            <button mat-button type="button" (click)="closed.emit()">Discard Changes</button>
            <button mat-flat-button type="button" (click)="saveAndClose()">{{ saveLabel() }}</button>
          </div>
        </section>
      }
      <div [hidden]="confirming()"><ng-content /></div>
    </dialog>
  `,
  styles: `
    dialog {
      box-sizing: border-box;
      width: min(52rem, calc(100vw - 1.5rem));
      max-height: min(88dvh, 60rem);
      overflow: auto;
      border: 1px solid var(--mat-sys-outline-variant);
      border-radius: .75rem;
      background: var(--sw-panel);
      color: var(--mat-sys-on-surface);
      padding: clamp(.85rem, 3vw, 1.5rem);
    }
    dialog::backdrop { background: color-mix(in srgb, var(--mat-sys-scrim) 58%, transparent); }
    header, .actions { display: flex; flex-wrap: wrap; align-items: start; gap: .5rem; }
    header { justify-content: space-between; padding-block-end: .75rem; }
    h2 { margin: 0; overflow-wrap: anywhere; }
  `
})
export class WorkPlanDialogComponent implements AfterViewInit, OnDestroy {
  readonly heading = input.required<string>();
  readonly busy = input(false);
  readonly dirty = input(false);
  readonly saveLabel = input('Save');
  readonly closed = output<void>();
  readonly saved = output<void>();
  readonly confirming = signal(false);
  private readonly panel = viewChild.required<ElementRef<HTMLDialogElement>>('panel');
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');
  private readonly confirmation = viewChild<ElementRef<HTMLElement>>('confirmation');
  private element?: HTMLDialogElement;
  private opener?: HTMLElement;
  private previousFocus?: HTMLElement;

  ngAfterViewInit(): void {
    this.element = this.panel().nativeElement;
    const active = this.element.ownerDocument.activeElement;
    this.opener = active instanceof HTMLElement ? active : undefined;
    this.element.showModal();
    const search = this.element.querySelector<HTMLElement>('[data-dialog-focus]');
    (search ?? this.title().nativeElement).focus();
  }

  ngOnDestroy(): void {
    const container = this.element?.parentElement?.parentElement;
    this.element?.close();
    const opener = this.opener;
    requestAnimationFrame(() => {
      if (opener?.isConnected && !opener.matches(':disabled')) {
        opener.focus();
      } else {
        container?.querySelector<HTMLElement>('[data-restore-focus]')?.focus();
      }
    });
  }

  requestClose(event?: Event): void {
    event?.preventDefault();
    if (this.busy()) return;
    if (this.confirming()) {
      this.keepEditing();
    } else if (this.dirty()) {
      const active = this.element?.ownerDocument.activeElement;
      this.previousFocus = active instanceof HTMLElement ? active : undefined;
      this.confirming.set(true);
      requestAnimationFrame(() => this.confirmation()?.nativeElement.focus());
    } else {
      this.closed.emit();
    }
  }

  keepEditing(): void {
    this.confirming.set(false);
    this.restoreEditorFocus();
  }

  saveAndClose(): void {
    this.confirming.set(false);
    this.restoreEditorFocus();
    this.saved.emit();
  }

  private restoreEditorFocus(): void {
    requestAnimationFrame(() => {
      if (!this.element?.isConnected) return;
      const previous = this.previousFocus;
      (previous?.isConnected && !previous.matches(':disabled') ? previous : this.title().nativeElement).focus();
    });
  }
}
