import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { MoneyPipe, PercentPipe } from '../../shared/ui/money.pipe';
import { PlColorDirective } from '../../shared/ui/pl-color.directive';
import { PortfolioSummaryRow } from './overview-calc';

@Component({
  selector: 'app-portfolio-summary-card',
  imports: [MoneyPipe, PercentPipe, PlColorDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './portfolio-summary-card.html',
  styleUrl: './portfolio-summary-card.scss',
})
export class PortfolioSummaryCard {
  readonly summary = input.required<PortfolioSummaryRow>();
  readonly total = input(false);
}
