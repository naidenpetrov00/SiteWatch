import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'app-home-page',
  templateUrl: './home.page.html',
  styles: `
    @media (max-width: 60rem) {
      .home-page h1 {
        margin: 0 0 0.75rem;
        font-size: clamp(1.5rem, 5vw, 2rem);
        line-height: 1.2;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class HomePage {}
