import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

import { packageUnitLabel } from '../../offers/utils/offer-quantity';
import type { ProposalBreakdownMaterial } from '../models/proposal.models';
import { formatProposalMoney } from '../utils/proposal-money';

@Component({
  selector: 'app-proposal-material-list',
  imports: [MatIconModule],
  templateUrl: './proposal-material-list.component.html',
  styleUrl: './proposal-material-list.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ProposalMaterialListComponent {
  readonly materials = input.required<readonly ProposalBreakdownMaterial[]>();

  protected readonly formatMoney = formatProposalMoney;
  protected readonly unitLabel = packageUnitLabel;
}
