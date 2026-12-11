import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatTabsModule } from '@angular/material/tabs';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { injectQuery } from '@tanstack/angular-query-experimental';

import { AuthSessionService } from '../../core/auth/services/auth-session.service';
import { getOfferError } from '../offers/utils/offer-error';
import { WorkPlanExecutionComponent } from './work-plan-execution.component';
import { WorkPlanPurchasingComponent } from './work-plan-purchasing.component';
import { WorkPlanSupplementsComponent } from './work-plan-supplements.component';
import { WorkPlansService } from './work-plans.service';

@Component({
  selector: 'app-work-plan',
  imports: [MatTabsModule, RouterLink, WorkPlanExecutionComponent, WorkPlanPurchasingComponent, WorkPlanSupplementsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      @if (isAdmin()) {
        <a [routerLink]="['/sites', parameters().get('siteId'), 'work-plans']">Work Plans</a>
      } @else {
        <a routerLink="/my-work-plans">My Work Plans</a>
      }
      @if (plan.isPending()) {
        <p role="status">Loading work plan…</p>
      } @else if (plan.isError() && (!plan.data() || accessLost())) {
        <p role="alert">{{ loadError() }}</p>
        <button type="button" (click)="plan.refetch()">Retry</button>
      } @else if (plan.data(); as current) {
        @if (plan.isError()) {
          <p role="alert">The Work Plan could not be refreshed.</p>
          <button type="button" (click)="plan.refetch()">Retry refresh</button>
        }
        @for (item of [current]; track item.summary.proposalId) {
          <header class="plan-header">
            <div>
              <h1>{{ item.summary.siteName }} Work Plan</h1>
              <p>Proposal #{{ item.summary.number }} · Revision {{ item.summary.revision }}
                · <span class="status">{{ item.summary.status }}</span></p>
            </div>
            @if (item.summary.agreement?.currentAgreedTotal ?? item.summary.agreedTotal; as total) {
              <div class="agreement">
                <span>Current agreed total</span>
                <strong>{{ total }} {{ item.summary.currency }}</strong>
              </div>
            }
          </header>
          @if (isAdmin() && item.materials !== null) {
            <mat-tab-group [preserveContent]="true" [selectedIndex]="tab()" (selectedIndexChange)="tab.set($event)">
              <mat-tab label="Execution">
                <app-work-plan-execution [plan]="item" [isAdmin]="true" (supplementSelected)="openSupplement($event)" />
              </mat-tab>
              <mat-tab label="Purchasing">
                <app-work-plan-purchasing [plan]="item" [active]="tab() === 1" (supplementSelected)="openSupplement($event)" />
              </mat-tab>
              <mat-tab>
                <ng-template mat-tab-label>
                  Supplements
                  @if (hasPendingSupplement()) {
                    <span class="pending" aria-label="Awaiting client response" title="Awaiting client response">Pending</span>
                  }
                </ng-template>
                <app-work-plan-supplements [plan]="item" [selectedSupplement]="selectedSupplement()" />
              </mat-tab>
            </mat-tab-group>
          } @else {
            <app-work-plan-execution [plan]="item" [isAdmin]="false" />
          }
        }
      }
    </main>
  `,
  styles: `
    main { min-inline-size: 0; max-width: 90rem; margin: 0 auto; padding: clamp(.75rem, 3vw, 1.5rem); }
    .plan-header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: end; gap: 1rem; margin-block: 1rem; }
    h1 { margin: 0; overflow-wrap: anywhere; }
    header p { margin: .35rem 0 0; color: var(--mat-sys-on-surface-variant); }
    .agreement { display: grid; gap: .15rem; }
    .agreement strong { font-size: 1.35rem; font-variant-numeric: tabular-nums; }
    .status { color: var(--mat-sys-on-surface); font-weight: 650; }
    .pending { margin-inline-start: .45rem; font-size: .75rem; color: var(--mat-sys-on-tertiary-container); background: var(--mat-sys-tertiary-container); padding: .15rem .4rem; border-radius: .3rem; }
  `
})
export class WorkPlanPage {
  private readonly route = inject(ActivatedRoute);
  private readonly service = inject(WorkPlansService);
  private readonly session = inject(AuthSessionService);
  readonly isAdmin = this.session.isAdministrator;
  readonly parameters = toSignal(this.route.paramMap, { initialValue: this.route.snapshot.paramMap });
  readonly plan = injectQuery(() => {
    const siteId = this.parameters().get('siteId') ?? '';
    const proposalId = this.parameters().get('proposalId') ?? '';
    const isAdmin = this.isAdmin();
    return {
      queryKey: ['work-plans', 'detail', siteId, proposalId, this.session.userId(), isAdmin] as const,
      queryFn: () => this.service.get(siteId, proposalId, isAdmin),
      enabled: !!siteId && !!proposalId,
      retry: false
    };
  });

  readonly accessLost = computed(() => {
    const error = this.plan.error();
    return error instanceof HttpErrorResponse && [401, 403, 404].includes(error.status);
  });
  readonly tab = signal(0);
  readonly selectedSupplement = signal<{ id: string } | null>(null);
  readonly history = injectQuery(() => {
    const details = this.plan.data();
    const { siteId, proposalId } = details?.summary ?? { siteId: '', proposalId: '' };
    return {
      queryKey: ['work-plans', 'supplements', siteId, proposalId] as const,
      queryFn: () => this.service.supplements(siteId, proposalId),
      enabled: this.isAdmin() && !!details && details.materials !== null
    };
  });

  readonly hasPendingSupplement = computed(() => this.history.data()?.some(item => item.details.status === 'Pending') ?? false);

  openSupplement(id: string): void {
    this.selectedSupplement.set({ id });
    this.tab.set(2);
  }

  loadError(): string {
    return getOfferError(this.plan.error(), 'The Work Plan could not be loaded.');
  }
}
