import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { injectQuery } from '@tanstack/angular-query-experimental';

import { AuthSessionService } from '../../core/auth/services/auth-session.service';
import { WorkPlansService } from './work-plans.service';

@Component({
  selector: 'app-work-plan-list',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main>
      @if (siteId()) {
        <a routerLink="/manage-sites">Manage Sites</a>
        <h1>Work Plans</h1>
      } @else {
        <h1>My Work Plans</h1>
      }

      @if (plans.isPending()) {
        <p role="status">Loading work plans…</p>
      } @else if (plans.isError()) {
        <p role="alert">Work plans could not be loaded.</p>
        <button type="button" (click)="plans.refetch()">Retry</button>
      } @else if (plans.data(); as entries) {
        @if (entries.length === 0) {
          <p>{{ siteId() ? 'This site has no accepted proposals.' : 'You have no assigned work plans.' }}</p>
        } @else {
          <ul>
            @for (plan of entries; track plan.proposalId) {
              <li>
                <a [routerLink]="['/sites', plan.siteId, 'work-plans', plan.proposalId]">
                  {{ plan.siteName }} · Proposal #{{ plan.number }} · Revision {{ plan.revision }}
                </a>
                <span> · {{ plan.status }}</span>
                @if (plan.agreement; as agreement) {
                  <span> · Original {{ agreement.originalAgreedTotal }} {{ plan.currency }}
                    · Approved supplements {{ agreement.approvedPriceDelta }} {{ plan.currency }}
                    · Current {{ agreement.currentAgreedTotal }} {{ plan.currency }}</span>
                } @else if (plan.agreedTotal !== null) {
                  <span> · {{ plan.agreedTotal }} {{ plan.currency }}</span>
                }
              </li>
            }
          </ul>
        }
      }
    </main>
  `,
  styles: `
    main { max-width: 70rem; margin: 0 auto; padding: 1.5rem; }
    li { padding: .6rem 0; }
  `
})
export class WorkPlanListPage {
  private readonly route = inject(ActivatedRoute);
  private readonly service = inject(WorkPlansService);
  private readonly userId = inject(AuthSessionService).userId;
  private readonly parameters = toSignal(this.route.paramMap, { initialValue: this.route.snapshot.paramMap });
  readonly siteId = () => this.parameters().get('siteId');
  readonly plans = injectQuery(() => {
    const siteId = this.siteId();
    return {
      queryKey: ['work-plans', 'list', siteId, this.userId()] as const,
      queryFn: () => this.service.list(siteId)
    };
  });
}
