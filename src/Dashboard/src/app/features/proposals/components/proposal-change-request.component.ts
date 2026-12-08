import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { ProposalChangeRequest } from '../models/proposal.models';

@Component({
  selector: 'app-proposal-change-request',
  imports: [DatePipe],
  template: `
    @let change = request();
    <p>
      <strong>{{ change.authorDisplayName }}</strong>
      · {{ change.requestedAt | date:'medium' }} · Revision {{ change.revisionNumber }}
      · {{ statusLabels[change.status] }}
    </p>
    <p class="user-text">{{ change.comment }}</p>
    @if (change.clarification) {
      <p><strong>Clarification</strong></p>
      <p class="user-text">{{ change.clarification }}</p>
    }
  `,
  styles: ['.user-text { white-space: pre-wrap; overflow-wrap: anywhere; }'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ProposalChangeRequestComponent {
  readonly request = input.required<ProposalChangeRequest>();
  readonly statusLabels: Record<ProposalChangeRequest['status'], string> = {
    Open: 'Open',
    Withdrawn: 'Withdrawn',
    ResolvedByClarification: 'Resolved with clarification',
    ResolvedByRevision: 'Resolved with an issued revision',
    ClosedByRejection: 'Closed by rejection'
  };
}
