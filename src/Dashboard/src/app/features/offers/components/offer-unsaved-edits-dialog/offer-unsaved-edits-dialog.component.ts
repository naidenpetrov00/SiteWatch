import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

import { DialogShellComponent } from '../../../../shared/ui/dialog-shell/dialog-shell.component';

export type UnsavedEditsChoice = 'save' | 'discard';

@Component({
  selector: 'app-offer-unsaved-edits-dialog',
  imports: [DialogShellComponent, MatButtonModule],
  template: `
    <app-dialog-shell title="Unsaved changes">
      <p>{{ data }}</p>
      <div dialog-shell-actions class="actions">
        <button mat-button type="button" (click)="ref.close()">Stay</button>
        <button mat-stroked-button type="button" (click)="ref.close('discard')">Discard and continue</button>
        <button mat-flat-button type="button" (click)="ref.close('save')">Save and continue</button>
      </div>
    </app-dialog-shell>
  `,
  styles: ['.actions { display: flex; flex-wrap: wrap; gap: .5rem; justify-content: flex-end; width: 100%; }'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class OfferUnsavedEditsDialogComponent {
  readonly ref = inject(MatDialogRef<OfferUnsavedEditsDialogComponent, UnsavedEditsChoice>);
  readonly data = inject<string>(MAT_DIALOG_DATA);
}
