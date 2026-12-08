import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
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
      } @else if (plan.isError()) {
        <p role="alert">{{ loadError() }}</p>
        <button type="button" (click)="plan.refetch()">Retry</button>
      } @else if (plan.data(); as current) {
        <header>
          <h1>{{ current.summary.siteName }} Work Plan</h1>
          <p>Proposal #{{ current.summary.number }} · Revision {{ current.summary.revision }} · {{ current.summary.status }}</p>
          @if (current.summary.agreement; as agreement) {
            <p>Original agreed total {{ agreement.originalAgreedTotal }} {{ current.summary.currency }}
              · Approved supplements {{ agreement.approvedPriceDelta }} {{ current.summary.currency }}
              · Current agreed total {{ agreement.currentAgreedTotal }} {{ current.summary.currency }}</p>
            <p>Total change in working days {{ agreement.workingDaysDelta }}</p>
          } @else if (current.summary.agreedTotal !== null) {
            <p>Agreed total {{ current.summary.agreedTotal }} {{ current.summary.currency }}</p>
          }
        </header>
        @if (isAdmin() && current.materials !== null) {
          <app-work-plan-supplements [plan]="current" />
          <mat-tab-group [preserveContent]="true">
            <mat-tab label="Execution">
              <app-work-plan-execution [plan]="current" [isAdmin]="true" />
            </mat-tab>
            <mat-tab label="Purchasing">
              <app-work-plan-purchasing [plan]="current" />
            </mat-tab>
          </mat-tab-group>
        } @else {
          <app-work-plan-execution [plan]="current" [isAdmin]="false" />
        }
      }
    </main>
  `,
  styles: `
    main { max-width: 90rem; margin: 0 auto; padding: 1.5rem; }
    header { margin: 1rem 0; }
    header p { margin: .25rem 0; }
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

  loadError(): string {
    return getOfferError(this.plan.error(), 'The Work Plan could not be loaded.');
  }
}
