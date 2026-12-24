import { AfterViewChecked, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, Me, Toasts, errMsg } from '../core';
import { Icon, PageHead } from '../ui';

interface Entry { cmd: string; stdout: string; stderr: string; code: number | null; ms: number; running: boolean }

const VERBS = ['get', 'describe', 'logs', 'top', 'events', 'explain', 'api-resources', 'version', 'cluster-info', 'auth can-i', 'rollout status', 'rollout restart', 'rollout history',
  'scale', 'delete', 'apply', 'cordon', 'uncordon', 'drain', 'taint', 'label', 'annotate', 'patch', 'exec', 'create', 'run', 'wait', 'diff'];
const RESOURCES = ['pods', 'nodes', 'deployments', 'statefulsets', 'daemonsets', 'services', 'ingress', 'configmaps', 'pvc', 'pv', 'namespaces', 'events', 'jobs', 'cronjobs', 'endpoints', 'storageclass'];

@Component({
  selector: 'page-terminal',
  imports: [FormsModule, Icon, PageHead],
  template: `
    <page-head title="kubectl" sub="Runs kubectl inside the cluster with this app's ServiceAccount. No shell: pipes support grep, head, tail, sort and wc -l.">
      <button class="btn" (click)="clear()"><ic n="trash" [size]="14" /> Clear</button>
      <button class="btn" (click)="copy()" [disabled]="!entries().length"><ic n="copy" [size]="14" /> Copy</button>
      <button class="btn" (click)="download()" [disabled]="!entries().length"><ic n="download" [size]="14" /> Save</button>
    </page-head>

    <div class="row" style="margin-bottom:12px">
      @for (s of snippets; track s.cmd) { <button class="btn sm" (click)="useSnippet(s.cmd)" [title]="s.cmd">{{ s.label }}</button> }
    </div>

    <div class="card" style="padding:0;overflow:hidden">
      <div #screen class="screen" role="log" aria-live="polite">
        @if (!entries().length) {
          <div class="muted">Type a command below. Examples: <span class="mono">get pods -A | grep -v Running</span> · <span class="mono">top nodes</span> · <span class="mono">describe node turing-six</span>. Press ↑ for history, Tab to complete.</div>
        }
        @for (e of entries(); track $index) {
          <div class="entry">
            <div class="cmdline"><span class="prompt">$ kubectl</span> {{ e.cmd }}
              <span class="meta">@if (e.running) { running… } @else { exit {{ e.code }} · {{ e.ms }} ms }</span></div>
            @if (e.stdout) { <pre class="out">{{ e.stdout }}</pre> }
            @if (e.stderr) { <pre class="out errtxt">{{ e.stderr }}</pre> }
          </div>
        }
      </div>
      <form class="prompt-row" (ngSubmit)="run()">
        <span class="prompt">$ kubectl</span>
        <input #cmd name="cmd" [(ngModel)]="line" (keydown)="key($event)" placeholder="get pods -n kube-system" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="kubectl command" />
        <button type="button" class="btn sm" (click)="showStdin.set(!showStdin())" title="Provide stdin, e.g. for apply -f -">stdin</button>
        <button class="btn primary" type="submit" [disabled]="busy() || !line.trim()"><ic n="play" [size]="13" /> Run</button>
      </form>
      @if (showStdin()) {
        <textarea class="stdin" [(ngModel)]="stdin" name="stdin" rows="6" placeholder="YAML or text passed on stdin (use  apply -f -  to read it)" spellcheck="false" aria-label="stdin"></textarea>
      }
    </div>
    @if (me()?.mode === 'readonly') { <p class="muted small mt"><ic n="lock" [size]="13" /> Read-only mode: only get, describe, logs, top, events and similar commands run.</p> }
  `,
  styles: [`
    .screen { background: #070a0e; min-height: 340px; max-height: calc(100vh - 360px); overflow: auto; padding: 14px 16px; display: flex; flex-direction: column; gap: 14px; color: #d5dfec; }
    .entry pre.out { border: 0; padding: 4px 0 0; background: transparent; max-height: 480px; }
    .cmdline { font: 13px var(--mono); } .meta { float: right; color: #6f7f92; font-size: 12px; }
    .prompt { color: #5ea1ff; font: 600 13px var(--mono); white-space: nowrap; }
    .prompt-row { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-top: 1px solid var(--line); background: var(--panel); }
    .prompt-row input { flex: 1; border: 0; background: transparent; font: 14px var(--mono); padding: 6px 0; } .prompt-row input:focus { outline: none; }
    .stdin { width: 100%; border: 0; border-top: 1px solid var(--line); border-radius: 0; font: 12.5px var(--mono); background: var(--panel2); resize: vertical; }
  `],
})
export class Terminal implements AfterViewChecked {
  private api = inject(Api); private toast = inject(Toasts);
  private screen = viewChild<ElementRef<HTMLElement>>('screen');
  protected entries = signal<Entry[]>([]); protected busy = signal(false); protected showStdin = signal(false); protected me = signal<Me | null>(null);
  protected line = ''; protected stdin = '';
  private history: string[] = JSON.parse(localStorage.getItem('kubectl-history') || '[]'); private pos = -1; private stick = false;
  protected snippets = [
    { label: 'Nodes', cmd: 'get nodes -o wide' }, { label: 'Top nodes', cmd: 'top nodes' }, { label: 'Top pods (memory)', cmd: 'top pods -A --sort-by=memory | head -n 15' },
    { label: 'Problem pods', cmd: 'get pods -A | grep -v -E "Running|Completed"' }, { label: 'Recent warnings', cmd: 'get events -A --field-selector type=Warning --sort-by=.lastTimestamp | tail -n 20' },
    { label: 'LoadBalancers', cmd: 'get svc -A | grep LoadBalancer' }, { label: 'PVCs', cmd: 'get pvc -A' }, { label: 'Who am I', cmd: 'auth whoami' },
  ];
  constructor() { this.api.me().subscribe({ next: (m) => this.me.set(m), error: () => undefined }); }
  ngAfterViewChecked() { if (this.stick) { const el = this.screen()?.nativeElement; if (el) el.scrollTop = el.scrollHeight; this.stick = false; } }
  useSnippet(c: string) { this.line = c; this.run(); }
  run() {
    const c = this.line.trim(); if (!c || this.busy()) return;
    this.history = [c, ...this.history.filter((h) => h !== c)].slice(0, 100); localStorage.setItem('kubectl-history', JSON.stringify(this.history)); this.pos = -1;
    this.line = '';
    if (c === 'clear') return this.clear();
    const entry: Entry = { cmd: c.replace(/^kubectl\s+/, ''), stdout: '', stderr: '', code: null, ms: 0, running: true };
    this.entries.update((l) => [...l, entry]); this.busy.set(true); this.stick = true;
    const done = (patch: Partial<Entry>) => { this.entries.update((l) => l.map((e) => (e === entry ? { ...e, ...patch, running: false } : e))); this.busy.set(false); this.stick = true; };
    this.api.kubectl(c, this.showStdin() ? this.stdin : undefined).subscribe({
      next: (r) => done({ stdout: r.stdout, stderr: r.stderr, code: r.exitCode, ms: r.ms }), error: (e) => done({ stderr: errMsg(e), code: -1 }),
    });
  }
  key(ev: KeyboardEvent) {
    if (ev.key === 'ArrowUp') { ev.preventDefault(); if (this.pos < this.history.length - 1) this.line = this.history[++this.pos]; }
    else if (ev.key === 'ArrowDown') { ev.preventDefault(); this.line = this.pos > 0 ? this.history[--this.pos] : ((this.pos = -1), ''); }
    else if (ev.key === 'Tab') { ev.preventDefault(); this.complete(); }
    else if (ev.key === 'l' && ev.ctrlKey) { ev.preventDefault(); this.clear(); }
  }
  private complete() {
    const m = /^(.*?)(\S*)$/.exec(this.line); if (!m) return;
    const [, head, word] = m; if (!word) return;
    const pool = head.trim() === '' ? VERBS : RESOURCES;
    const hits = pool.filter((x) => x.startsWith(word)); if (hits.length === 1) this.line = head + hits[0] + ' ';
    else if (hits.length > 1) this.toast.show(hits.join('   '));
  }
  clear() { this.entries.set([]); }
  private text() { return this.entries().map((e) => `$ kubectl ${e.cmd}\n${e.stdout}${e.stderr}`).join('\n'); }
  copy() { navigator.clipboard?.writeText(this.text()).then(() => this.toast.show('Session copied')); }
  download() {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([this.text()], { type: 'text/plain' }));
    a.download = `kubectl-session-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.txt`; a.click(); URL.revokeObjectURL(a.href);
  }
}
