import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

import { packageUnitLabel } from '../../offers/utils/offer-quantity';
import type { ProposalBreakdown } from '../models/proposal.models';
import { formatProposalMoney } from '../utils/proposal-money';
import { ProposalMaterialListComponent } from './proposal-material-list.component';

@Component({
  selector: 'app-proposal-breakdown',
  imports: [MatIconModule, ProposalMaterialListComponent],
  templateUrl: './proposal-breakdown.component.html',
  styleUrl: './proposal-breakdown.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ProposalBreakdownComponent {
  readonly breakdown = input.required<ProposalBreakdown>();

  protected readonly firstExpandableActivityId = computed(() =>
    this.breakdown().activities.find(activity => activity.sections.length > 0)?.id
  );
  protected readonly formatMoney = formatProposalMoney;
  protected readonly unitLabel = packageUnitLabel;
}
