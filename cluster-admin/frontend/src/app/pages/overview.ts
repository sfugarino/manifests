import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api, AgePipe, BytesPipe, CpuPipe, livePoll, pct, statusClass } from '../core';
import { Chip, Gauge, Icon, MeterBar, PageHead, StateBox } from '../ui';

@Component({
  selector: 'page-overview',
  imports: [RouterLink, BytesPipe, CpuPipe, Chip, Gauge, Icon, MeterBar, PageHead, StateBox],
  template: `
    <page-head title="Cluster overview" sub="Live health of nodes, workloads and the control plane" />
    <state-box [error]="p.error()" [loading]="p.loading() && !d()" />
    @if (d(); as o) {
      <div class="banner" [class]="o.state">
        <span class="bi"><ic [n]="o.state === 'healthy' ? 'ok' : o.state === 'degraded' ? 'warn' : 'bad'" [size]="34" /></span>
        <div class="grow">
          <div class="big">{{ o.state === 'healthy' ? 'All systems healthy' : o.state === 'degraded' ? 'Cluster degraded' : 'Cluster needs attention' }}</div>
          <div class="muted">
            @if (o.issues.length) { {{ o.issues.length }} open {{ o.issues.length === 1 ? 'issue' : 'issues' }} · }
            API server {{ o.apiServer ? 'ready' : 'not ready' }} · {{ o.nodes.ready }}/{{ o.nodes.total }} nodes ready
          </div>
        </div>
      </div>

      <div class="grid g4">
        <div class="card stat" [class.ok]="o.nodes.ready === o.nodes.total" [class.bad]="o.nodes.ready < o.nodes.total">
          <span class="l">Nodes ready</span><span class="v">{{ o.nodes.ready }}/{{ o.nodes.total }}</span>
          <span class="s">{{ o.nodes.cordoned ? o.nodes.cordoned + ' cordoned' : 'none cordoned' }}</span>
        </div>
        <div class="card stat" [class.ok]="healthyPods() === o.pods.total" [class.warn]="healthyPods() < o.pods.total">
          <span class="l">Pods healthy</span><span class="v">{{ healthyPods() }}/{{ o.pods.total }}</span>
          <span class="s">{{ o.pods.total - healthyPods() }} not running</span>
        </div>
        <div class="card stat" [class.ok]="!o.warnings.lastHour" [class.warn]="o.warnings.lastHour">
          <span class="l">Warning events · 1h</span><span class="v">{{ o.warnings.lastHour }}</span>
          <a routerLink="/events" class="s">View events →</a>
        </div>
        <div class="card stat">
          <span class="l">Workloads</span><span class="v">{{ o.workloads.deployments + o.workloads.statefulsets + o.workloads.daemonsets }}</span>
          <span class="s">{{ o.workloads.deployments }} deploy · {{ o.workloads.statefulsets }} sts · {{ o.workloads.daemonsets }} ds</span>
        </div>
      </div>

      <div class="grid g2 mt">
        <div class="card">
          <h2>Cluster capacity</h2>
          @if (o.capacity; as c) {
            <div class="row" style="gap:28px">
              <gauge [value]="pct(c.cpuUsage, c.cpuAllocatable)" label="CPU" [sub]="(c.cpuUsage | cpu) + ' of ' + (c.cpuAllocatable | cpu)" />
              <gauge [value]="pct(c.memUsage, c.memAllocatable)" label="Memory" [sub]="(c.memUsage | bytes) + ' of ' + (c.memAllocatable | bytes)" />
            </div>
          } @else { <p class="muted">metrics-server is not responding, so usage is unavailable.</p> }
        </div>
        <div class="card">
          <h2>Pods by status</h2>
          <div class="stack">
            @for (s of statuses(); track s.name) { <i [class]="s.cls" [style.flex]="s.count" [title]="s.name + ': ' + s.count"></i> }
          </div>
          <div class="legend">
            @for (s of statuses(); track s.name) { <span><i class="dot" [class]="s.cls"></i><b>{{ s.count }}</b> {{ s.name }}</span> }
          </div>
          @if (o.pods.restartsTop.length) {
            <h2 class="mt">Most restarts</h2>
            @for (r of o.pods.restartsTop; track r.name) {
              <div class="row between small"><a routerLink="/pods" [queryParams]="{q: r.name}" class="mono">{{ r.namespace }}/{{ r.name }}</a><b>{{ r.restarts }}</b></div>
            }
          }
        </div>
      </div>

      @if (o.issues.length) {
        <div class="card mt">
          <h2>Open issues</h2>
          <table>
            <tbody>
              @for (i of o.issues; track i.kind + i.name) {
                <tr><td style="width:110px"><chip [text]="i.severity === 'critical' ? 'Critical' : 'Warning'" [kind]="i.severity === 'critical' ? 'bad' : 'warn'" /></td>
                  <td class="muted" style="width:110px">{{ i.kind }}</td><td class="mono wrap">{{ i.name }}</td><td>{{ i.message }}</td></tr>
              }
            </tbody>
          </table>
        </div>
      }

      <h2 class="mt">Nodes</h2>
      <div class="grid g3">
        @for (n of o.nodeList; track n.name) {
          <a class="card node-card" routerLink="/nodes" style="color:inherit;text-decoration:none">
            <header>
              <span class="strong">{{ n.name }}</span>
              <chip [text]="n.ready ? (n.unschedulable ? 'Cordoned' : 'Ready') : 'NotReady'" [kind]="!n.ready ? 'bad' : n.unschedulable ? 'warn' : 'ok'" />
            </header>
            <span class="muted small">{{ n.arch }} · {{ n.roles.join(', ') }} · {{ n.pods }} pods{{ n.gpu ? ' · GPU' : '' }}</span>
            <div class="barlabel"><span>CPU</span><b>{{ n.cpuUsage === null ? '–' : (n.cpuUsage | cpu) }} · {{ pct(n.cpuUsage, n.cpuAllocatable) }}%</b></div>
            <meter-bar [value]="pct(n.cpuUsage, n.cpuAllocatable)" />
            <div class="barlabel"><span>Memory</span><b>{{ n.memUsage === null ? '–' : (n.memUsage | bytes) }} · {{ pct(n.memUsage, n.memAllocatable) }}%</b></div>
            <meter-bar [value]="pct(n.memUsage, n.memAllocatable)" />
            @for (x of n.pressure; track x) { <chip [text]="x" kind="bad" /> }
          </a>
        }
      </div>
    }
  `,
})
export class Overview {
  protected p = livePoll(() => inject(Api).overview());
  protected d = this.p.data;
  protected pct = pct;
  protected healthyPods = computed(() => {
    const s = this.d()?.pods.byStatus ?? {};
    return Object.entries(s).filter(([k]) => statusClass(k) === 'ok').reduce((n, [, v]) => n + v, 0);
  });
  protected statuses = computed(() =>
    Object.entries(this.d()?.pods.byStatus ?? {}).map(([name, count]) => ({ name, count, cls: statusClass(name) }))
      .sort((a, b) => ({ ok: 0, warn: 1, bad: 2, muted: 3 }[a.cls] - { ok: 0, warn: 1, bad: 2, muted: 3 }[b.cls]) || b.count - a.count));
}
