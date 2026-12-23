import { Component, input, output } from '@angular/core';
import { Preset, Status } from '../api';

@Component({
  selector: 'app-presets-card',
  template: `
    <div class="card"><b>Presets</b>
      @for (p of s().presets; track p.name) {
        <div class="row">
          <span><b>{{ p.name }}</b> <span class="mut">{{ p.note }}</span><br>
            <code>{{ p.model }}</code>@if (p.drafter) { + <code>{{ p.drafter }}</code> }</span>
          <button [disabled]="s().busy || active(p)" (click)="pick.emit(p)">{{ active(p) ? 'Active' : 'Switch' }}</button>
        </div>
      }
    </div>`,
})
export class PresetsCard {
  readonly s = input.required<Status>();
  readonly pick = output<Preset>();
  protected active(p: Preset) { return p.model === this.s().model && p.drafter === this.s().drafter; }
}
