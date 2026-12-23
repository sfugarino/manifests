import { Component, input } from '@angular/core';

@Component({
  selector: 'app-progress-card',
  template: `<div class="card"><b>Progress</b><pre>{{ log().join('\n') || '(no switch yet)' }}</pre></div>`,
})
export class ProgressCard { readonly log = input.required<string[]>(); }
