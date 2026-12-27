import { Component, inject } from '@angular/core';
import { Api, AgePipe, livePoll } from '../core';
import { Chip, PageHead, StateBox } from '../ui';

@Component({
  selector: 'page-storage',
  imports: [AgePipe, Chip, PageHead, StateBox],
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
      <div class="tablewrap mt">
        <table>
          <thead><tr><th>Claim</th><th>Namespace</th><th>Status</th><th>Capacity</th><th>Class</th><th>Access</th><th>Volume</th><th>Age</th></tr></thead>
          <tbody>
            @for (c of s.claims; track c.namespace + c.name) {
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
  protected keys = (o: Record<string, number>) => Object.keys(o);
  protected bound = () => this.p.data()?.claims.filter((c) => c.status === 'Bound').length ?? 0;
  protected unbound = (total: number) => total - this.bound() > 0;
}
