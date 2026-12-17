import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import type { ProposalDetails } from '../models/proposal.models';
import { formatProposalMoney } from '../utils/proposal-money';

type ProposalBreakdownPricing = Pick<ProposalDetails,
  'exactTotals' |
  'activitySubtotalBeforeDiscount' |
  'activityDiscountAmount' |
  'activityDiscountPercentage' |
  'productSubtotalBeforeDiscount' |
  'productDiscountAmount' |
  'productDiscountPercentage'
>;

@Component({
  selector: 'app-proposal-breakdown-summary',
  templateUrl: './proposal-breakdown-summary.component.html',
  styleUrl: './proposal-breakdown-summary.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ProposalBreakdownSummaryComponent {
  readonly pricing = input.required<ProposalBreakdownPricing>();
  readonly total = input.required<string>();

  protected readonly formatMoney = formatProposalMoney;
}
