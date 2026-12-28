import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, ServiceHealth, ServiceInfo, livePoll } from '../core';
import { Chip, Icon, PageHead, StateBox } from '../ui';

@Component({
  selector: 'page-network',
  imports: [FormsModule, Chip, Icon, PageHead, StateBox],
  template: `
    <page-head title="Network" [sub]="summary()" />
    <div class="toolbar">
      <label class="search"><ic n="search" [size]="15" />
        <input type="search" placeholder="Filter by name, namespace, address…" [ngModel]="text()" (ngModelChange)="text.set($event)" aria-label="Filter services" /></label>
      <div class="seg" role="group" aria-label="Status filter">
        <button [class.on]="!problems()" (click)="problems.set(false)">All</button>
        <button [class.on]="problems()" (click)="problems.set(true)">Down or expiring</button>
      </div>
    </div>
    <state-box [error]="p.error()" [loading]="p.loading() && !p.data()" />
    @if (p.data()) {
      <div class="tablewrap">
        <table>
          <thead><tr><th>External address</th><th>Service</th><th>Namespace</th><th>Status</th><th>Certificate</th><th>Type</th><th>Ports</th><th>Traffic policy</th></tr></thead>
          <tbody>
            @for (s of rows(); track s.namespace + s.name) {
              <tr>
                <td class="mono strong">
                  @if (s.urls.length) { @for (u of s.urls; track u.url; let last = $last) { <a [href]="u.url" target="_blank" rel="noopener noreferrer">{{ u.host }}</a>@if (!last) {, } } }
                  @else if (s.external) { {{ s.external }} } @else { <span class="muted">–</span> }
                </td>
                <td class="wrap">{{ s.name }}</td><td>{{ s.namespace }}</td>
                <td>
                  @if (health(s); as h) { <chip [text]="label(h)" [kind]="h.state === 'up' ? 'ok' : h.state === 'restricted' ? 'muted' : h.state === 'partial' ? 'warn' : 'bad'" [title]="detail(h)" /> }
                  @else if (hp.loading()) { <span class="muted small">checking…</span> } @else { <span class="muted">–</span> }
                </td>
                <td>
                  @if (health(s)?.cert; as c) { <chip [text]="c.days < 0 ? 'expired' : c.days + ' days'" [kind]="c.days < 3 ? 'bad' : c.days < 14 ? 'warn' : 'ok'" [title]="'Expires ' + c.expires.slice(0, 10)" /> }
                  @else { <span class="muted">–</span> }
                </td>
                <td><chip [text]="s.type" [kind]="s.type === 'LoadBalancer' && !s.external ? 'warn' : 'muted'" /></td>
                <td class="mono small">{{ s.ports }}</td><td class="muted">{{ s.policy }}</td>
              </tr>
            } @empty { <tr><td colspan="8" class="empty">No services match.</td></tr> }
          </tbody>
        </table>
      </div>
      <p class="muted small mt">Status is a TCP connect from this pod to each port of the address shown (certificates are read from ports 443 and 8443 without being verified). Checked at most every 30 seconds.</p>
    }
  `,
})
export class Network {
  protected p = livePoll(() => inject(Api).services());
  protected hp = livePoll(() => inject(Api).serviceHealth());
  q = input<string>();
  protected text = signal(''); protected problems = signal(false);
  constructor() { effect(() => { const q = this.q(); if (q) this.text.set(q); }); }
  protected health = (s: ServiceInfo): ServiceHealth | undefined => this.hp.data()?.[`${s.namespace}/${s.name}`];
  protected label = (h: ServiceHealth) => (h.state === 'up' ? 'Reachable' : h.state === 'down' ? 'Unreachable' : h.state === 'restricted' ? 'Policy-restricted' : `${h.ports.filter((x) => x.up).length}/${h.ports.length} ports`);
  protected detail = (h: ServiceHealth) => (h.state === 'restricted' ? 'This console is not allowed through the NetworkPolicy on these pods, so the check cannot tell.\n' : '') + h.ports.map((x) => `${x.port}: ${x.up ? x.ms + ' ms' : x.error || 'down'}`).join('\n');
  protected rows = computed(() => {
    const t = this.text().toLowerCase();
    return (this.p.data() ?? []).filter((s) => {
      const h = this.health(s);
      return (!this.problems() || (h && (h.state === 'down' || h.state === 'partial' || (h.cert && h.cert.days < 14))))
        && (!t || `${s.name} ${s.namespace} ${s.external} ${s.type}`.toLowerCase().includes(t));
    });
  });
  protected summary = computed(() => {
    const n = this.p.data()?.length ?? 0; const h = this.hp.data();
    if (!h) return 'LoadBalancer and NodePort services, sorted by external address';
    const down = (this.p.data() ?? []).filter((s) => { const x = this.health(s); return x && (x.state === 'down' || x.state === 'partial'); }).length;
    const shut = (this.p.data() ?? []).filter((s) => this.health(s)?.state === 'restricted').length;
    return `${n} services, ${down ? down + ' with unreachable ports' : 'none unreachable'}${shut ? `, ${shut} behind a NetworkPolicy (not checkable)` : ''}`;
  });
}
