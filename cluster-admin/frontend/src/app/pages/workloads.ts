import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, AgePipe, Confirm, Toasts, Workload, errMsg, livePoll } from '../core';
import { Chip, Icon, PageHead, StateBox } from '../ui';

@Component({
  selector: 'page-workloads',
  imports: [FormsModule, AgePipe, Chip, Icon, PageHead, StateBox],
  template: `
    <page-head title="Workloads" sub="Deployments, StatefulSets, DaemonSets and CronJobs" />
    <div class="toolbar">
      <label class="search"><ic n="search" [size]="15" /><input type="search" placeholder="Filter workloads…" [ngModel]="text()" (ngModelChange)="text.set($event)" aria-label="Filter workloads" /></label>
      <div class="seg" role="group" aria-label="Kind">
        @for (k of kinds; track k) { <button [class.on]="kind() === k" (click)="kind.set(k)">{{ k || 'All' }}</button> }
      </div>
      <div class="seg"><button [class.on]="unhealthy()" (click)="unhealthy.set(!unhealthy())">Not ready only</button></div>
    </div>
    <state-box [error]="p.error()" [loading]="p.loading() && !p.data()" />
    @if (p.data()) {
      <div class="tablewrap">
        <table>
          <thead><tr><th>Name</th><th>Namespace</th><th>Kind</th><th>Ready</th><th>Image</th><th>Age</th><th></th></tr></thead>
          <tbody>
            @for (w of rows(); track w.kind + w.namespace + w.name) {
              <tr>
                <td class="strong wrap">{{ w.name }}</td><td>{{ w.namespace }}</td><td class="muted">{{ w.kind }}</td>
                <td>
                  @if (w.kind === 'CronJob') { <chip [text]="w.suspended ? 'Suspended' : 'Scheduled'" [kind]="w.suspended ? 'warn' : 'ok'" /> <span class="mono muted small">{{ w.schedule }}</span> }
                  @else { <chip [text]="w.ready + '/' + w.desired" [kind]="w.ready >= w.desired ? 'ok' : w.ready === 0 ? 'bad' : 'warn'" /> }
                </td>
                <td class="mono small muted wrap">{{ w.images[0] }}{{ w.images.length > 1 ? ' +' + (w.images.length - 1) : '' }}</td>
                <td class="nowrap">{{ w.age | age }}</td>
                <td class="nowrap">
                  @if (w.kind === 'CronJob') {
                    <button class="btn sm" (click)="runCron(w)"><ic n="play" [size]="12" /> Run now</button>
                    <button class="btn sm" (click)="suspend(w)">{{ w.suspended ? 'Resume' : 'Suspend' }}</button>
                  } @else {
                    <button class="btn sm" (click)="restart(w)"><ic n="refresh" [size]="12" /> Restart</button>
                    @if (w.scalable) {
                      <button class="btn sm" (click)="scale(w, w.desired - 1)" [disabled]="w.desired < 1" aria-label="Scale down"><ic n="minus" [size]="12" /></button>
                      <button class="btn sm" (click)="scale(w, w.desired + 1)" aria-label="Scale up"><ic n="plus" [size]="12" /></button>
                    }
                  }
                </td>
              </tr>
            } @empty { <tr><td colspan="7" class="empty">No workloads match.</td></tr> }
          </tbody>
        </table>
      </div>
    }
  `,
})
export class Workloads {
  private api = inject(Api); private confirm = inject(Confirm); private toast = inject(Toasts);
  protected p = livePoll(() => this.api.workloads());
  protected kinds = ['', 'Deployment', 'StatefulSet', 'DaemonSet', 'CronJob'];
  q = input<string>();
  constructor() { effect(() => { const q = this.q(); if (q) this.text.set(q); }); }
  protected text = signal(''); protected kind = signal(''); protected unhealthy = signal(false);
  protected rows = computed(() => {
    const t = this.text().toLowerCase();
    return (this.p.data() ?? []).filter((w) => (!this.kind() || w.kind === this.kind()) && (!this.unhealthy() || (w.kind !== 'CronJob' && w.ready < w.desired))
      && (!t || `${w.name} ${w.namespace}`.toLowerCase().includes(t)));
  });
  private run(body: Record<string, unknown>, okMsg: string) {
    this.api.action(body).subscribe({ next: () => { this.toast.show(okMsg); this.p.reload(); }, error: (e) => this.toast.show(errMsg(e), false) });
  }
  async restart(w: Workload) {
    if (await this.confirm.ask(`Restart ${w.name}?`, `A rolling restart of ${w.kind} ${w.namespace}/${w.name} will replace its pods one by one.`))
      this.run({ action: 'restart', kind: w.kind, namespace: w.namespace, name: w.name }, `Restarting ${w.name}`);
  }
  async scale(w: Workload, n: number) {
    if (await this.confirm.ask(`Scale ${w.name} to ${n}?`, `${w.kind} ${w.namespace}/${w.name} currently has ${w.desired} replicas.`, n === 0))
      this.run({ action: 'scale', kind: w.kind, namespace: w.namespace, name: w.name, replicas: n }, `${w.name} scaled to ${n}`);
  }
  async runCron(w: Workload) {
    if (await this.confirm.ask(`Run ${w.name} now?`, 'A Job is created from the CronJob template right away.'))
      this.run({ action: 'run-cron', namespace: w.namespace, name: w.name }, `Job started from ${w.name}`);
  }
  suspend(w: Workload) { this.run({ action: 'suspend-cron', namespace: w.namespace, name: w.name, suspend: !w.suspended }, `${w.name} ${w.suspended ? 'resumed' : 'suspended'}`); }
}
