import { Component, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Api, Confirm, Me, Refresh, Toasts } from './core';
import { Icon } from './ui';
import { GlobalSearch } from './search';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon, GlobalSearch],
  template: `
    <aside class="side">
      <div class="brand"><span class="logo"><ic n="helm" [size]="20" /></span><span>Cluster Admin<small>k3s · Turing Pi</small></span></div>
      <nav>
        @for (n of nav; track n.path) {
          <a [routerLink]="n.path" routerLinkActive="active"><ic [n]="n.icon" [size]="17" />{{ n.label }}</a>
        }
      </nav>
      <div class="side-foot">
        @if (me(); as m) {
          <div class="mode" [class.ro]="m.mode === 'readonly'" [title]="m.mode === 'readonly' ? 'Changes are disabled on the server' : 'Restart, scale, cordon and kubectl writes are enabled; RBAC still limits them'">
            <ic [n]="m.mode === 'readonly' ? 'lock' : 'pencil'" [size]="14" /> {{ m.mode === 'readonly' ? 'Read-only' : 'Read-write' }}
          </div>
          <div class="who"><ic n="user" [size]="14" /> {{ m.user }}</div>
          <div class="muted small">Kubernetes {{ m.kubernetes || '?' }}</div>
        }
      </div>
    </aside>
    <section class="main">
      <header class="top">
        <global-search />
        <span class="grow"></span>
        <span class="muted small">Auto-refresh</span>
        <select (change)="refresh.set(+$any($event.target).value)" aria-label="Auto refresh interval">
          @for (o of refresh.options; track o) { <option [value]="o" [selected]="o === refresh.seconds()">{{ o ? 'every ' + o + 's' : 'off' }}</option> }
        </select>
        <button class="btn" (click)="refresh.now()"><ic n="refresh" [size]="14" /> Refresh</button>
      </header>
      <main><router-outlet /></main>
    </section>

    <div class="toasts" aria-live="polite">
      @for (t of toasts.items(); track t.id) { <div class="toast" [class.err]="!t.ok">{{ t.text }}</div> }
    </div>
    @if (confirm.pending(); as c) {
      <div class="modal-bg" (click)="confirm.answer(false)">
        <div class="modal" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
          <h3>{{ c.title }}</h3>
          <p>{{ c.body }}</p>
          <div class="row end">
            <button class="btn" (click)="confirm.answer(false)">Cancel</button>
            <button class="btn" [class.danger]="c.danger" [class.primary]="!c.danger" (click)="confirm.answer(true)">Confirm</button>
          </div>
        </div>
      </div>
    }
  `,
})
export class App {
  protected refresh = inject(Refresh);
  protected toasts = inject(Toasts);
  protected confirm = inject(Confirm);
  protected me = signal<Me | null>(null);
  protected nav = [
    { path: '/overview', label: 'Overview', icon: 'overview' }, { path: '/nodes', label: 'Nodes', icon: 'nodes' },
    { path: '/pods', label: 'Pods', icon: 'pods' }, { path: '/workloads', label: 'Workloads', icon: 'workloads' },
    { path: '/events', label: 'Events', icon: 'events' }, { path: '/network', label: 'Network', icon: 'network' },
    { path: '/storage', label: 'Storage', icon: 'storage' }, { path: '/terminal', label: 'kubectl', icon: 'terminal' },
    { path: '/audit', label: 'Audit log', icon: 'audit' },
  ];
  constructor() { inject(Api).me().subscribe({ next: (m) => this.me.set(m), error: () => undefined }); }
}
