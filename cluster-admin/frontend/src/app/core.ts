import { Injectable, Pipe, PipeTransform, inject, signal, DestroyRef } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Observable, Subject, merge, timer, of, EMPTY } from 'rxjs';
import { catchError, switchMap, startWith } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

// ---- API types ----------------------------------------------------------------------------------------------------
export interface Me { user: string; mode: 'readonly' | 'readwrite'; kubernetes: string | null }
export interface Issue { severity: 'critical' | 'warning'; kind: string; name: string; message: string }
export interface NodeInfo {
  name: string; roles: string[]; ready: boolean; pressure: string[]; unschedulable: boolean; version: string; arch: string; os: string;
  kernel: string; runtime: string; ip: string; age: number; cpuAllocatable: number; memAllocatable: number; podCapacity: number; pods: number;
  cpuUsage: number | null; memUsage: number | null; cpuRequests: number; memRequests: number; taints: string[]; gpu: number;
}
export interface Overview {
  state: 'healthy' | 'degraded' | 'critical'; issues: Issue[]; apiServer: boolean;
  nodes: { total: number; ready: number; cordoned: number };
  pods: { total: number; byStatus: Record<string, number>; restartsTop: Pod[] };
  workloads: { deployments: number; statefulsets: number; daemonsets: number };
  warnings: { lastHour: number };
  capacity: { cpuUsage: number; cpuAllocatable: number; memUsage: number; memAllocatable: number } | null;
  nodeList: NodeInfo[];
}
export interface Pod {
  namespace: string; name: string; node: string; phase: string; status: string; ready: string; restarts: number; age: number; ip: string;
  owner: string; cpu: number | null; memory: number | null;
}
export interface ContainerInfo {
  name: string; image: string; ready?: boolean; restarts?: number; state: string; reason?: string; message?: string; exitCode?: number | null;
  lastReason?: string; lastExit?: number | null; resources: { requests?: Record<string, string>; limits?: Record<string, string> };
}
export interface PodDetail extends Pod {
  labels: Record<string, string>; containers: ContainerInfo[]; initContainers: string[];
  conditions: { type: string; status: string; reason: string }[]; qos: string; serviceAccount: string;
  events: { type: string; reason: string; message: string; count: number; age: number }[];
}
export interface Workload {
  kind: string; namespace: string; name: string; desired: number; ready: number; updated: number; images: string[]; age: number;
  scalable: boolean; schedule?: string; suspended?: boolean; lastRun?: number | null;
}
export interface EventInfo { type: string; reason: string; message: string; count: number; namespace: string; object: string; age: number }
export interface ServiceInfo { namespace: string; name: string; type: string; clusterIP: string; external: string; ports: string; policy: string; urls: { host: string; url: string }[] }
export interface PortHealth { port: number; up: boolean; ms: number; error?: string }
export interface ServiceHealth { state: 'up' | 'partial' | 'down' | 'restricted'; ports: PortHealth[]; cert: { expires: string; days: number } | null }
export interface SearchHit { kind: string; title: string; sub: string; path: string; q: string; show?: string }
export interface Storage {
  claims: { namespace: string; name: string; status: string; capacity: string; storageClass: string; volume: string; modes: string; age: number }[];
  volumes: { total: number; byPhase: Record<string, number> };
  classes: { name: string; provisioner: string; default: boolean }[];
}
export interface KubectlResult { ok: boolean; exitCode: number; stdout: string; stderr: string; ms: number }
export interface AuditEntry { time: string; user: string; action: string; detail: string; ok: boolean }

// ---- services -----------------------------------------------------------------------------------------------------
@Injectable({ providedIn: 'root' })
export class Api {
  private http = inject(HttpClient);
  me = () => this.http.get<Me>('/api/me');
  overview = () => this.http.get<Overview>('/api/overview');
  nodes = () => this.http.get<{ metrics: boolean; items: NodeInfo[] }>('/api/nodes');
  namespaces = () => this.http.get<string[]>('/api/namespaces');
  pods = (ns?: string) => this.http.get<{ metrics: boolean; items: Pod[] }>('/api/pods', { params: ns ? { namespace: ns } : {} });
  pod = (ns: string, name: string) => this.http.get<PodDetail>(`/api/pods/${ns}/${name}`);
  logs = (ns: string, name: string, container: string, tail: number, previous: boolean) =>
    this.http.get(`/api/pods/${ns}/${name}/logs`, { params: { container, tail, previous }, responseType: 'text' });
  workloads = () => this.http.get<Workload[]>('/api/workloads');
  events = (warningsOnly: boolean) => this.http.get<EventInfo[]>('/api/events', { params: warningsOnly ? { type: 'Warning' } : {} });
  services = () => this.http.get<ServiceInfo[]>('/api/services');
  serviceHealth = () => this.http.get<Record<string, ServiceHealth>>('/api/services/health');
  search = (q: string) => this.http.get<SearchHit[]>('/api/search', { params: { q } });
  storage = () => this.http.get<Storage>('/api/storage');
  audit = () => this.http.get<AuditEntry[]>('/api/audit');
  action = (body: Record<string, unknown>) => this.http.post<{ ok: boolean }>('/api/actions', body);
  kubectl = (command: string, stdin?: string) => this.http.post<KubectlResult>('/api/kubectl', { command, stdin });
}

export const errMsg = (e: unknown): string => {
  if (e instanceof HttpErrorResponse) return e.error?.error || e.error?.message || e.message;
  return e instanceof Error ? e.message : String(e);
};

/** Global auto-refresh: one timer shared by every page. */
@Injectable({ providedIn: 'root' })
export class Refresh {
  readonly options = [0, 5, 10, 30, 60];
  readonly seconds = signal<number>(Number(localStorage.getItem('refresh') ?? 10));
  readonly manual = new Subject<void>();
  private timerSub = new Subject<number>();
  readonly ticks$ = this.timerSub.pipe(
    startWith(this.seconds()),
    switchMap((s) => (s > 0 ? timer(s * 1000, s * 1000) : EMPTY)),
  );
  set(s: number) { this.seconds.set(s); localStorage.setItem('refresh', String(s)); this.timerSub.next(s); }
  now() { this.manual.next(); }
}

/** Fetch on load, on every refresh tick, and whenever reload() is called (e.g. a filter changed). */
export function livePoll<T>(fn: () => Observable<T>) {
  const refresh = inject(Refresh);
  const destroy = inject(DestroyRef);
  const data = signal<T | null>(null);
  const error = signal<string | null>(null);
  const loading = signal(true);
  const reload$ = new Subject<void>();
  merge(refresh.manual, refresh.ticks$, reload$).pipe(
    startWith(undefined),
    switchMap(() => fn().pipe(catchError((e) => { error.set(errMsg(e)); loading.set(false); return of(null as T | null); }))),
    takeUntilDestroyed(destroy),
  ).subscribe((v) => { if (v !== null) { data.set(v); error.set(null); } loading.set(false); });
  return { data, error, loading, reload: () => reload$.next() };
}

@Injectable({ providedIn: 'root' })
export class Toasts {
  readonly items = signal<{ id: number; text: string; ok: boolean }[]>([]);
  private n = 0;
  show(text: string, ok = true) {
    const id = ++this.n;
    this.items.update((l) => [...l, { id, text, ok }]);
    setTimeout(() => this.items.update((l) => l.filter((t) => t.id !== id)), ok ? 3500 : 8000);
  }
}

@Injectable({ providedIn: 'root' })
export class Confirm {
  readonly pending = signal<{ title: string; body: string; danger: boolean; resolve: (v: boolean) => void } | null>(null);
  ask(title: string, body: string, danger = false): Promise<boolean> {
    return new Promise((resolve) => this.pending.set({ title, body, danger, resolve }));
  }
  answer(v: boolean) { this.pending()?.resolve(v); this.pending.set(null); }
}

// ---- pipes --------------------------------------------------------------------------------------------------------
@Pipe({ name: 'age' })
export class AgePipe implements PipeTransform {
  transform(s: number | null | undefined): string {
    if (s == null) return '–';
    if (s < 120) return `${s}s`;
    if (s < 7200) return `${Math.floor(s / 60)}m`;
    if (s < 172800) return `${Math.floor(s / 3600)}h${Math.floor((s % 3600) / 60)}m`;
    return `${Math.floor(s / 86400)}d${Math.floor((s % 86400) / 3600)}h`;
  }
}
@Pipe({ name: 'bytes' })
export class BytesPipe implements PipeTransform {
  transform(b: number | null | undefined): string {
    if (b == null) return '–';
    const u = ['B', 'KiB', 'MiB', 'GiB', 'TiB']; let i = 0; let v = b;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)} ${u[i]}`;
  }
}
@Pipe({ name: 'cpu' })
export class CpuPipe implements PipeTransform {
  transform(c: number | null | undefined): string {
    if (c == null) return '–';
    return c >= 1 ? `${c.toFixed(c >= 10 ? 0 : 1)} cores` : `${Math.round(c * 1000)}m`;
  }
}

export const statusClass = (s: string): 'ok' | 'warn' | 'bad' | 'muted' => {
  if (['Running', 'Completed', 'Succeeded', 'Bound', 'Ready', 'Normal', 'Available'].includes(s)) return 'ok';
  if (['Pending', 'ContainerCreating', 'PodInitializing', 'Terminating', 'Released'].includes(s) || s.startsWith('Init:') && !/Error|BackOff|Crash/.test(s)) return 'warn';
  if (!s) return 'muted';
  return 'bad';
};
export const pct = (a: number | null | undefined, b: number | null | undefined) => (a != null && b ? Math.min(100, Math.round((a / b) * 100)) : 0);
