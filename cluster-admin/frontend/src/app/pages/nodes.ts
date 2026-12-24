import { Component, inject } from '@angular/core';
import { Api, AgePipe, BytesPipe, Confirm, CpuPipe, NodeInfo, Toasts, errMsg, livePoll, pct } from '../core';
import { Chip, Icon, MeterBar, PageHead, StateBox } from '../ui';

@Component({
  selector: 'page-nodes',
  imports: [AgePipe, BytesPipe, CpuPipe, Chip, Icon, MeterBar, PageHead, StateBox],
  template: `
    <page-head title="Nodes" sub="Capacity, usage and scheduling state" />
    <state-box [error]="p.error()" [loading]="p.loading() && !p.data()" />
    @if (p.data(); as r) {
      <div class="tablewrap">
        <table>
          <thead><tr><th>Node</th><th>Status</th><th>Role</th><th>Arch</th><th style="min-width:150px">CPU</th><th style="min-width:150px">Memory</th><th class="num">Pods</th><th>Kubelet</th><th>Age</th><th></th></tr></thead>
          <tbody>
            @for (n of r.items; track n.name) {
              <tr>
                <td><div class="strong">{{ n.name }}</div><div class="muted small mono">{{ n.ip }}</div></td>
                <td>
                  <chip [text]="n.ready ? 'Ready' : 'NotReady'" [kind]="n.ready ? 'ok' : 'bad'" />
                  @if (n.unschedulable) { <chip text="Cordoned" kind="warn" /> }
                  @for (x of n.pressure; track x) { <chip [text]="x" kind="bad" /> }
                </td>
                <td>{{ n.roles.join(', ') }}</td>
                <td>{{ n.arch }}@if (n.gpu) { <span class="tag">GPU</span> }</td>
                <td><div class="small muted">{{ n.cpuUsage === null ? '–' : (n.cpuUsage | cpu) }} / {{ n.cpuAllocatable | cpu }}</div><meter-bar [value]="pct(n.cpuUsage, n.cpuAllocatable)" /></td>
                <td><div class="small muted">{{ n.memUsage === null ? '–' : (n.memUsage | bytes) }} / {{ n.memAllocatable | bytes }}</div><meter-bar [value]="pct(n.memUsage, n.memAllocatable)" /></td>
                <td class="num">{{ n.pods }}/{{ n.podCapacity }}</td>
                <td class="mono">{{ n.version }}</td>
                <td>{{ n.age | age }}</td>
                <td class="nowrap">
                  <button class="btn sm" (click)="cordon(n)" [title]="n.unschedulable ? 'Allow new pods to be scheduled' : 'Stop new pods being scheduled here'">
                    <ic n="shield" [size]="13" /> {{ n.unschedulable ? 'Uncordon' : 'Cordon' }}
                  </button>
                </td>
              </tr>
              @if (n.taints.length) {
                <tr><td colspan="10" class="muted small" style="padding-top:0">Taints: @for (t of n.taints; track t) { <span class="tag">{{ t }}</span> }</td></tr>
              }
            }
          </tbody>
        </table>
      </div>
      <p class="muted small mt">{{ r.items.length }} nodes · {{ r.items[0]?.runtime ? 'runtime ' + r.items[0].runtime : '' }}</p>
    }
  `,
})
export class Nodes {
  private api = inject(Api); private confirm = inject(Confirm); private toast = inject(Toasts);
  protected p = livePoll(() => this.api.nodes());
  protected pct = pct;
  async cordon(n: NodeInfo) {
    const on = !n.unschedulable;
    if (!(await this.confirm.ask(`${on ? 'Cordon' : 'Uncordon'} ${n.name}?`, on ? 'New pods will not be scheduled on this node. Running pods are not moved.' : 'The node will accept new pods again.'))) return;
    this.api.action({ action: 'cordon', name: n.name, cordon: on }).subscribe({
      next: () => { this.toast.show(`${n.name} ${on ? 'cordoned' : 'uncordoned'}`); this.p.reload(); },
      error: (e) => this.toast.show(errMsg(e), false),
    });
  }
}
