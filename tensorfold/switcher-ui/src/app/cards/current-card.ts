import { Component, input } from '@angular/core';
import { Status } from '../api';

@Component({
  selector: 'app-current-card',
  template: `
    <div class="card">
      <b>Serving:</b> <code>{{ s().served || '(nothing yet)' }}</code>
      <span [class]="s().ready ? 'ok' : 'bad'">{{ s().phase }}</span><br>
      <span class="mut">configured model <code>{{ s().model }}</code>
        @if (s().drafter) { drafter <code>{{ s().drafter }}</code> }
        &middot; {{ s().requests }} request(s) running</span>
      @if (s().result) { <br><b>Last switch:</b> {{ s().result }} }
      @if (s().reason) { <pre class="why">{{ s().reason }}</pre> }
    </div>`,
})
export class CurrentCard { readonly s = input.required<Status>(); }
