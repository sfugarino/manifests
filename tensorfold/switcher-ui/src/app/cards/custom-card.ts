import { Component, input, output, signal } from '@angular/core';

@Component({
  selector: 'app-custom-card',
  template: `
    <div class="card"><b>Any Hugging Face model</b>
      <p class="mut">Repo id, optionally <code>&#64;revision</code>. The drafter is optional (e.g. a DFlash drafter, or the model itself for MTP models).</p>
      <p><input type="text" placeholder="org/model[@revision]" [value]="model()" (input)="model.set($any($event.target).value.trim())"></p>
      <p><input type="text" placeholder="drafter org/model[@revision] (optional)" [value]="drafter()" (input)="drafter.set($any($event.target).value.trim())"></p>
      <label><input type="checkbox" [checked]="force()" (change)="force.set($any($event.target).checked)"> switch even if requests are running</label>
      <p><button [disabled]="busy() || !model()" (click)="pick.emit({ model: model(), drafter: drafter(), force: force() })">Switch</button></p>
    </div>`,
})
export class CustomCard {
  readonly busy = input(false);
  readonly pick = output<{ model: string; drafter: string; force: boolean }>();
  protected readonly model = signal('');
  protected readonly drafter = signal('');
  protected readonly force = signal(false);
}
