import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, model } from '@angular/core';
import { MatAutocompleteModule, MatAutocompleteSelectedEvent } from '@angular/material/autocomplete';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { injectQuery } from '@tanstack/angular-query-experimental';

import { insuranceError } from '../insurance-errors';
import { InsuranceSite } from '../insurance.models';
import { InsuranceService } from '../insurance.service';

@Component({
  selector: 'app-insurance-site-picker',
  imports: [MatAutocompleteModule, MatFormFieldModule, MatInputModule],
  template: `
    <mat-form-field appearance="outline" class="insurance-selection">
      <mat-label>Site</mat-label>
      <input matInput [value]="term()" [matAutocomplete]="siteOptions"
        (input)="changeTerm($event)" placeholder="All sites" autocomplete="off" />
      <mat-autocomplete #siteOptions="matAutocomplete" [displayWith]="siteName"
        (optionSelected)="selectSite($event)">
        @if (sites.isError()) {
          <mat-option class="sw-picker-message sw-picker-message--error" disabled>{{ errorMessage() }}</mat-option>
        } @else {
          @for (site of options(); track site.id) {
            <mat-option [value]="site">{{ site.name }}{{ site.address ? ' · ' + site.address : '' }}</mat-option>
          } @empty {
            <mat-option class="sw-picker-message" disabled>{{ sites.isFetching() ? 'Loading sites…' : 'No matching sites' }}</mat-option>
          }
        }
      </mat-autocomplete>
      @if (sites.isError()) {
        <mat-hint role="alert">{{ errorMessage() }}</mat-hint>
      }
    </mat-form-field>
  `,
  styleUrl: '../insurance.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class InsuranceSitePickerComponent {
  private readonly insurance = inject(InsuranceService);
  readonly sites = injectQuery(() => this.insurance.managedSitesOptions());

  readonly site = model<InsuranceSite | null>(null);
  readonly term = linkedSignal(() => this.site()?.name ?? '');
  readonly options = computed(() => {
    if (this.sites.isError()) return [];
    const sites = this.sites.data() ?? [];
    if (this.site()) return sites;
    const term = this.term().trim().toLowerCase();
    return sites.filter(site =>
      String(site.numberId) === term || `${site.name} ${site.address}`.toLowerCase().includes(term)
    );
  });
  readonly errorMessage = computed(() =>
    insuranceError(this.sites.error(), 'The sites could not be loaded.')
  );
  readonly siteName = (site: InsuranceSite | null) => site?.name ?? '';

  changeTerm(event: Event): void {
    const term = (event.target as HTMLInputElement).value;
    if (this.site()) this.site.set(null);
    this.term.set(term);
  }

  selectSite(event: MatAutocompleteSelectedEvent): void {
    this.site.set(event.option.value as InsuranceSite);
  }
}
