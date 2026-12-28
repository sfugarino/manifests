import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, AgePipe, livePoll } from '../core';
import { Chip, Icon, PageHead, StateBox } from '../ui';

@Component({
  selector: 'page-storage',
  imports: [FormsModule, AgePipe, Chip, Icon, PageHead, StateBox],
  template: `
    <page-head title="Storage" sub="Persistent volume claims and storage classes" />
    <state-box [error]="p.error()" [loading]="p.loading() && !p.data()" />
    @if (p.data(); as s) {
      <div class="grid g4">
        <div class="card stat"><span class="l">Claims</span><span class="v">{{ s.claims.length }}</span></div>
        <div class="card stat" [class.ok]="!unbound(s.claims.length)" [class.warn]="unbound(s.claims.length)"><span class="l">Not bound</span><span class="v">{{ s.claims.length - bound() }}</span></div>
        <div class="card stat"><span class="l">Volumes</span><span class="v">{{ s.volumes.total }}</span>
          <span class="s">@for (k of keys(s.volumes.byPhase); track k; let last = $last) { {{ s.volumes.byPhase[k] }} {{ k }}@if (!last) { · } }</span></div>
        <div class="card stat"><span class="l">Storage classes</span><span class="v">{{ s.classes.length }}</span>
          <span class="s">@for (c of s.classes; track c.name) { {{ c.name }}{{ c.default ? ' (default)' : '' }} }</span></div>
      </div>
      <div class="toolbar mt">
        <label class="search"><ic n="search" [size]="15" />
          <input type="search" placeholder="Filter claims by name, namespace, class…" [ngModel]="text()" (ngModelChange)="text.set($event)" aria-label="Filter claims" /></label>
        <div class="seg"><button [class.on]="unboundOnly()" (click)="unboundOnly.set(!unboundOnly())">Not bound only</button></div>
      </div>
      <div class="tablewrap">
        <table>
          <thead><tr><th>Claim</th><th>Namespace</th><th>Status</th><th>Capacity</th><th>Class</th><th>Access</th><th>Volume</th><th>Age</th></tr></thead>
          <tbody>
            @for (c of rows(); track c.namespace + c.name) {
              <tr><td class="strong wrap">{{ c.name }}</td><td>{{ c.namespace }}</td><td><chip [text]="c.status" /></td><td>{{ c.capacity }}</td><td>{{ c.storageClass }}</td>
                <td class="muted">{{ c.modes }}</td><td class="mono small muted wrap">{{ c.volume }}</td><td>{{ c.age | age }}</td></tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
})
export class StoragePage {
  protected p = livePoll(() => inject(Api).storage());
  q = input<string>();
  protected text = signal(''); protected unboundOnly = signal(false);
  constructor() { effect(() => { const q = this.q(); if (q) this.text.set(q); }); }
  protected rows = computed(() => {
    const t = this.text().toLowerCase();
    return (this.p.data()?.claims ?? []).filter((c) => (!this.unboundOnly() || c.status !== 'Bound') && (!t || `${c.name} ${c.namespace} ${c.storageClass} ${c.volume}`.toLowerCase().includes(t)));
  });
  protected keys = (o: Record<string, number>) => Object.keys(o);
  protected bound = () => this.p.data()?.claims.filter((c) => c.status === 'Bound').length ?? 0;
  protected unbound = (total: number) => total - this.bound() > 0;
}
