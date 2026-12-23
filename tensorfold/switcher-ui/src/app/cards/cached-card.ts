import { Component, input, output } from '@angular/core';
import { Status } from '../api';

@Component({
  selector: 'app-cached-card',
  template: `
    <div class="card"><b>Downloaded models</b>
      <p class="mut">The active model and drafter can't be removed. A removed model downloads again the next time you switch to it.</p>
      @for (c of s().cached; track c.repo) {
        <div class="row">
          <span><code>{{ c.repo }}</code> <span class="mut">{{ gb(c.size) }}</span></span>
          @if (c.active) { <span class="mut">active</span> }
          @else { <button class="danger" [disabled]="s().busy" (click)="remove.emit(c.repo)">Delete</button> }
        </div>
      } @empty { <span class="mut">none</span> }
    </div>`,
})
export class CachedCard {
  readonly s = input.required<Status>();
  readonly remove = output<string>();
  protected gb(n: number) { return (n / 1073741824).toFixed(1) + ' GB'; }
}
