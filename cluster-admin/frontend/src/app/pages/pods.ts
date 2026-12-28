import { Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, AgePipe, BytesPipe, Confirm, CpuPipe, Pod, PodDetail, Toasts, errMsg, livePoll, statusClass } from '../core';
import { Chip, Icon, PageHead, StateBox } from '../ui';

type SortKey = 'name' | 'namespace' | 'status' | 'restarts' | 'age' | 'node' | 'cpu' | 'memory';

@Component({
  selector: 'page-pods',
  imports: [FormsModule, AgePipe, BytesPipe, CpuPipe, Chip, Icon, PageHead, StateBox],
  template: `
    <page-head title="Pods" [sub]="rows().length + ' of ' + (p.data()?.items?.length ?? 0) + ' pods shown'" />
    <div class="toolbar">
      <label class="search"><ic n="search" [size]="15" />
        <input type="search" placeholder="Filter by name, node, owner…" [ngModel]="text()" (ngModelChange)="text.set($event)" aria-label="Filter pods" /></label>
      <select [ngModel]="ns()" (ngModelChange)="ns.set($event); p.reload()" aria-label="Namespace">
        <option value="">All namespaces</option>
        @for (n of namespaces(); track n) { <option [value]="n">{{ n }}</option> }
      </select>
      <div class="seg" role="group" aria-label="Status filter">
        <button [class.on]="!problems()" (click)="problems.set(false)">All</button>
        <button [class.on]="problems()" (click)="problems.set(true)">Problems only</button>
      </div>
      <div class="seg"><button [class.on]="restarted()" (click)="restarted.set(!restarted())">Restarted</button></div>
      <select [ngModel]="node()" (ngModelChange)="node.set($event)" aria-label="Node">
        <option value="">All nodes</option>
        @for (n of nodes(); track n) { <option [value]="n">{{ n }}</option> }
      </select>
    </div>
    <state-box [error]="p.error()" [loading]="p.loading() && !p.data()" />
    @if (p.data()) {
      <div class="tablewrap">
        <table>
          <thead><tr>
            @for (c of cols; track c.key) { <th class="sortable" [class.num]="c.num" (click)="sortBy(c.key)">{{ c.label }}{{ sort() === c.key ? (asc() ? ' ▲' : ' ▼') : '' }}</th> }
            <th>Ready</th>
          </tr></thead>
          <tbody>
            @for (x of rows(); track x.namespace + '/' + x.name) {
              <tr class="click" (click)="open(x)" tabindex="0" (keydown.enter)="open(x)">
                <td class="mono wrap">{{ x.name }}</td><td>{{ x.namespace }}</td><td><chip [text]="x.status" /></td>
                <td class="num" [class.err]="x.restarts > 5">{{ x.restarts }}</td><td class="num">{{ x.age | age }}</td><td>{{ x.node }}</td>
                <td class="num">{{ x.cpu === null ? '–' : (x.cpu | cpu) }}</td><td class="num">{{ x.memory === null ? '–' : (x.memory | bytes) }}</td><td>{{ x.ready }}</td>
              </tr>
            } @empty { <tr><td colspan="9" class="empty">No pods match.</td></tr> }
          </tbody>
        </table>
      </div>
    }

    @if (sel(); as s) {
      <div class="drawer-bg" (click)="close()"></div>
      <aside class="drawer" role="dialog" aria-label="Pod details">
        <div class="row between">
          <div><h1 class="mono" style="font-size:17px;margin:0">{{ s.name }}</h1><span class="muted">{{ s.namespace }}</span></div>
          <div class="row">
            <button class="btn danger sm" (click)="del(s)"><ic n="trash" [size]="13" /> Delete pod</button>
            <button class="btn ghost" (click)="close()" aria-label="Close"><ic n="x" /></button>
          </div>
        </div>
        @if (detailErr()) { <div class="errbox mt"><ic n="warn" /> {{ detailErr() }}</div> }
        @if (detail(); as d) {
          <div class="card mt">
            <dl class="kv">
              <dt>Status</dt><dd><chip [text]="d.status" /> <span class="muted">ready {{ d.ready }} · {{ d.restarts }} restarts</span></dd>
              <dt>Node</dt><dd>{{ d.node || '–' }}</dd><dt>Pod IP</dt><dd class="mono">{{ d.ip || '–' }}</dd>
              <dt>Owner</dt><dd>{{ d.owner || '–' }}</dd><dt>QoS</dt><dd>{{ d.qos }} · SA {{ d.serviceAccount }}</dd><dt>Age</dt><dd>{{ d.age | age }}</dd>
            </dl>
          </div>
          <h2 class="mt">Containers</h2>
          <div class="tablewrap" style="max-height:none"><table>
            <thead><tr><th>Name</th><th>State</th><th class="num">Restarts</th><th>Resources</th></tr></thead>
            <tbody>
              @for (c of d.containers; track c.name) {
                <tr><td><div class="strong">{{ c.name }}</div><div class="muted small mono wrap">{{ c.image }}</div></td>
                  <td><chip [text]="c.reason || c.state" [kind]="c.state === 'running' ? 'ok' : c.state === 'terminated' && c.exitCode === 0 ? 'ok' : c.state === 'waiting' ? 'warn' : 'bad'" />
                    @if (c.lastReason) { <div class="small muted">last: {{ c.lastReason }} ({{ c.lastExit }})</div> }
                    @if (c.message) { <div class="small muted wrap">{{ c.message }}</div> }</td>
                  <td class="num">{{ c.restarts ?? 0 }}</td>
                  <td class="small mono">req {{ c.resources.requests?.['cpu'] || '–' }}/{{ c.resources.requests?.['memory'] || '–' }}<br>lim {{ c.resources.limits?.['cpu'] || '–' }}/{{ c.resources.limits?.['memory'] || '–' }}</td></tr>
              }
            </tbody>
          </table></div>
          @if (d.events.length) {
            <h2 class="mt">Events</h2>
            <div class="tablewrap" style="max-height:none"><table><tbody>
              @for (e of d.events; track $index) {
                <tr><td style="width:90px"><chip [text]="e.reason" [kind]="e.type === 'Warning' ? 'warn' : 'muted'" /></td><td class="wrap">{{ e.message }}</td><td class="muted nowrap">{{ e.age | age }} ago{{ e.count > 1 ? ' ×' + e.count : '' }}</td></tr>
              }
            </tbody></table></div>
          }
          <div class="sectionhead mt"><h2 style="margin:0">Logs</h2>
            <div class="row">
              <select [ngModel]="container()" (ngModelChange)="container.set($event); loadLogs()" aria-label="Container">
                @for (c of d.containers; track c.name) { <option [value]="c.name">{{ c.name }}</option> }
              </select>
              <select [ngModel]="tail()" (ngModelChange)="tail.set(+$event); loadLogs()" aria-label="Lines">
                @for (n of [100, 200, 500, 2000]; track n) { <option [value]="n">{{ n }} lines</option> }
              </select>
              <label class="small muted"><input type="checkbox" [ngModel]="previous()" (ngModelChange)="previous.set($event); loadLogs()" /> previous</label>
              <button class="btn sm" [class.primary]="follow()" (click)="toggleFollow()"><ic [n]="follow() ? 'pause' : 'play'" [size]="12" /> {{ follow() ? 'Live' : 'Follow' }}</button>
              <button class="btn sm" (click)="copyLogs()"><ic n="copy" [size]="12" /> Copy</button>
            </div></div>
          @if (logErr()) { <div class="errbox"><ic n="warn" /> {{ logErr() }}</div> }
          <pre class="out" style="max-height:420px">{{ logs() || 'No log output.' }}</pre>
        }
      </aside>
    }
  `,
})
export class Pods {
  private api = inject(Api); private confirm = inject(Confirm); private toast = inject(Toasts); private destroy = inject(DestroyRef);
  q = input<string>();
  /** `namespace/name`: open this pod's details once the list has loaded (used by the global search). */
  show = input<string>();
  private shown = '';
  protected restarted = signal(false); protected node = signal('');
  protected nodes = computed(() => [...new Set((this.p.data()?.items ?? []).map((x) => x.node).filter(Boolean))].sort());
  protected ns = signal(''); protected text = signal(''); protected problems = signal(false);
  protected sort = signal<SortKey>('namespace'); protected asc = signal(true);
  protected namespaces = signal<string[]>([]);
  protected p = livePoll(() => this.api.pods(this.ns()));
  protected cols: { key: SortKey; label: string; num?: boolean }[] = [
    { key: 'name', label: 'Name' }, { key: 'namespace', label: 'Namespace' }, { key: 'status', label: 'Status' }, { key: 'restarts', label: 'Restarts', num: true },
    { key: 'age', label: 'Age', num: true }, { key: 'node', label: 'Node' }, { key: 'cpu', label: 'CPU', num: true }, { key: 'memory', label: 'Memory', num: true },
  ];
  protected rows = computed(() => {
    const t = this.text().toLowerCase(); const k = this.sort(); const dir = this.asc() ? 1 : -1;
    return (this.p.data()?.items ?? [])
      .filter((x) => !this.problems() || statusClass(x.status) !== 'ok')
      .filter((x) => !this.restarted() || x.restarts > 0)
      .filter((x) => !this.node() || x.node === this.node())
      .filter((x) => !t || `${x.name} ${x.namespace} ${x.node} ${x.owner} ${x.status}`.toLowerCase().includes(t))
      .sort((a, b) => {
        const av = a[k] ?? -1; const bv = b[k] ?? -1;
        return (typeof av === 'number' ? av - (bv as number) : String(av).localeCompare(String(bv))) * dir || a.name.localeCompare(b.name);
      });
  });
  // detail drawer
  protected sel = signal<Pod | null>(null); protected detail = signal<PodDetail | null>(null); protected detailErr = signal('');
  protected container = signal(''); protected tail = signal(200); protected previous = signal(false);
  protected logs = signal(''); protected logErr = signal(''); protected follow = signal(false);
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.api.namespaces().subscribe({ next: (n) => this.namespaces.set(n), error: () => undefined });
    effect(() => { const q = this.q(); if (q) this.text.set(q); });
    effect(() => {
      const want = this.show(); const items = this.p.data()?.items;
      if (!want || !items || want === this.shown) return;
      const [ns, name] = want.split('/'); const hit = items.find((x) => x.namespace === ns && x.name === name);
      if (hit) { this.shown = want; untracked(() => this.open(hit)); }
    });
    this.destroy.onDestroy(() => this.stopFollow());
  }
  sortBy(k: SortKey) { if (this.sort() === k) this.asc.update((v) => !v); else { this.sort.set(k); this.asc.set(k === 'name' || k === 'namespace' || k === 'node' || k === 'status'); } }
  open(x: Pod) {
    this.sel.set(x); this.detail.set(null); this.detailErr.set(''); this.logs.set(''); this.logErr.set(''); this.previous.set(false);
    this.api.pod(x.namespace, x.name).subscribe({
      next: (d) => { this.detail.set(d); this.container.set(d.containers[0]?.name ?? ''); this.loadLogs(); },
      error: (e) => this.detailErr.set(errMsg(e)),
    });
  }
  close() { this.stopFollow(); this.sel.set(null); }
  loadLogs() {
    const s = this.sel(); if (!s || !this.container()) return;
    this.api.logs(s.namespace, s.name, this.container(), this.tail(), this.previous()).subscribe({
      next: (t) => { this.logs.set(t); this.logErr.set(''); }, error: (e) => this.logErr.set(errMsg(e)),
    });
  }
  toggleFollow() {
    if (this.follow()) return this.stopFollow();
    this.follow.set(true); this.timer = setInterval(() => this.loadLogs(), 3000);
  }
  private stopFollow() { if (this.timer) clearInterval(this.timer); this.timer = null; this.follow.set(false); }
  copyLogs() { navigator.clipboard?.writeText(this.logs()).then(() => this.toast.show('Logs copied')); }
  async del(s: Pod) {
    if (!(await this.confirm.ask(`Delete pod ${s.name}?`, 'The pod is removed; its controller will normally create a replacement. Pods without a controller are gone for good.', true))) return;
    this.api.action({ action: 'delete-pod', namespace: s.namespace, name: s.name }).subscribe({
      next: () => { this.toast.show(`Deleted ${s.name}`); this.close(); this.p.reload(); }, error: (e) => this.toast.show(errMsg(e), false),
    });
  }
}
