import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';

import { OfferManualItem } from '../../models/offer.models';

@Component({
  selector: 'app-offer-manual-items',
  imports: [MatButtonModule],
  template: `
    @if (items().length) {
      <section [attr.aria-label]="heading()">
        <h3>{{ heading() }}</h3>
        <ul>
          @for (item of items(); track item.id) {
            <li [class.changed]="changedRows().has(item.id)">
              <div>
                <strong>{{ item.name }}</strong>
                @if (changedRows().has(item.id)) { <small> · Added in this revision</small> }
                <div>
                  {{ item.quantity }} {{ item.unit }}
                  × {{ item.unitPrice }} EUR = {{ item.lineTotal }} EUR
                </div>
              </div>
              @if (editable()) {
                <div class="actions">
                  <button mat-button type="button" [disabled]="busy()"
                    [attr.aria-label]="'Edit ' + item.name" (click)="edit.emit(item)">
                    Edit
                  </button>
                  <button mat-button type="button" [disabled]="busy()"
                    [attr.aria-label]="'Remove ' + item.name" (click)="remove.emit(item)">
                    Remove
                  </button>
                </div>
              }
            </li>
          }
        </ul>
      </section>
    }
  `,
  styles: `
    :host { display: contents; }
    section { padding: .875rem; border: 1px solid var(--mat-sys-outline-variant); border-radius: .75rem; }
    h3 { margin: 0 0 .5rem; }
    ul { list-style: none; margin: 0; padding: 0; }
    li { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem; padding: .5rem 0; overflow-wrap: anywhere; }
    li + li { border-top: 1px solid var(--mat-sys-outline-variant); }
    .changed { background: var(--mat-sys-secondary-container); color: var(--mat-sys-on-secondary-container); }
    .actions { display: flex; flex-wrap: wrap; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class OfferManualItemsComponent {
  readonly heading = input.required<string>();
  readonly items = input.required<readonly OfferManualItem[]>();
  readonly editable = input(false);
  readonly changedRows = input<ReadonlySet<string>>(new Set());
  readonly busy = input(false);
  readonly edit = output<OfferManualItem>();
  readonly remove = output<OfferManualItem>();
}
