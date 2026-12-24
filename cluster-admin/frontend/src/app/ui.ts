import { Component, computed, input } from '@angular/core';
import { statusClass } from './core';

const PATHS: Record<string, string> = {
  overview: 'M3 3h7v9H3z M14 3h7v5h-7z M14 12h7v9h-7z M3 16h7v5H3z',
  nodes: 'M3 4h18v6H3z M3 14h18v6H3z M7 7h.01 M7 17h.01',
  pods: 'M21 8l-9-5-9 5v8l9 5 9-5z M3 8l9 5 9-5 M12 13v8',
  workloads: 'M12 2l10 5-10 5L2 7z M2 12l10 5 10-5 M2 17l10 5 10-5',
  events: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9 M10.3 21a1.9 1.9 0 0 0 3.4 0',
  network: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M2 12h20 M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20',
  storage: 'M12 3c4.97 0 9 1.34 9 3s-4.03 3-9 3-9-1.34-9-3 4.03-3 9-3 M3 6v12c0 1.66 4.03 3 9 3s9-1.34 9-3V6 M3 12c0 1.66 4.03 3 9 3s9-1.34 9-3',
  terminal: 'M4 17l6-6-6-6 M12 19h8',
  audit: 'M9 2h6a1 1 0 0 1 1 1v2H8V3a1 1 0 0 1 1-1z M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2 M9 12h6 M9 16h6',
  refresh: 'M21 12a9 9 0 1 1-3-6.7 M21 3v6h-6',
  lock: 'M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4',
  pencil: 'M12 20h9 M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  x: 'M18 6L6 18 M6 6l12 12',
  search: 'M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16 M21 21l-4.3-4.3',
  warn: 'M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z M12 9v4 M12 17h.01',
  ok: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M8 12l3 3 5-6',
  bad: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M15 9l-6 6 M9 9l6 6',
  trash: 'M3 6h18 M8 6V4h8v2 M19 6l-1 14H6L5 6 M10 11v6 M14 11v6',
  link: 'M15 3h6v6 M10 14L21 3 M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',
  shield: 'M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z',
  cpu: 'M6 6h12v12H6z M9 2v4 M15 2v4 M9 18v4 M15 18v4 M2 9h4 M2 15h4 M18 9h4 M18 15h4',
  copy: 'M8 8h12v12H8z M4 16V4h12',
  download: 'M12 3v12 M7 10l5 5 5-5 M4 21h16',
  plus: 'M12 5v14 M5 12h14',
  minus: 'M5 12h14',
  play: 'M6 4l14 8-14 8z',
  pause: 'M7 4h3v16H7z M14 4h3v16h-3z',
  helm: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M12 7v10 M7 12h10 M8.5 8.5l7 7 M15.5 8.5l-7 7',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21a8 8 0 0 1 16 0',
  gpu: 'M3 7h18v10H3z M7 11h4v2H7z M16 12h.01 M3 20h4 M17 20h4',
};

@Component({
  selector: 'ic',
  template: `<svg [attr.width]="size()" [attr.height]="size()" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path [attr.d]="d()" /></svg>`,
  styles: [':host{display:inline-flex;vertical-align:-3px;flex:none}'],
})
export class Icon {
  n = input.required<string>();
  size = input(16);
  d = computed(() => PATHS[this.n()] ?? '');
}

@Component({
  selector: 'chip',
  template: `<span class="chip" [class]="cls()"><i class="dot" [class]="cls()"></i>{{ text() }}</span>`,
})
export class Chip {
  text = input.required<string>();
  kind = input<'ok' | 'warn' | 'bad' | 'muted' | ''>('');
  cls = computed(() => this.kind() || statusClass(this.text()));
}

@Component({
  selector: 'gauge',
  template: `
    <div class="gauge">
      <svg viewBox="0 0 80 80" width="84" height="84" role="img" [attr.aria-label]="label() + ' ' + value() + ' percent'">
        <circle cx="40" cy="40" r="32" class="track" />
        <circle cx="40" cy="40" r="32" class="val" [class]="tone()" [attr.stroke-dasharray]="dash()" transform="rotate(-90 40 40)" />
        <text x="40" y="45" text-anchor="middle" class="num">{{ value() }}%</text>
      </svg>
      <div class="gl"><b>{{ label() }}</b><span class="muted small">{{ sub() }}</span></div>
    </div>`,
  styles: [`
    .gauge{display:flex;align-items:center;gap:12px}
    .track{fill:none;stroke:var(--track);stroke-width:8}
    .val{fill:none;stroke-width:8;stroke-linecap:round;transition:stroke-dasharray .4s}
    .val.ok{stroke:var(--accent)} .val.warn{stroke:var(--warn)} .val.bad{stroke:var(--bad)}
    .num{fill:var(--text);font:600 17px system-ui}
    .gl{display:flex;flex-direction:column;gap:2px}
  `],
})
export class Gauge {
  value = input.required<number>();
  label = input('');
  sub = input('');
  dash = computed(() => `${(2 * Math.PI * 32 * Math.min(100, this.value())) / 100} 999`);
  tone = computed(() => (this.value() >= 90 ? 'bad' : this.value() >= 75 ? 'warn' : 'ok'));
}

@Component({
  selector: 'meter-bar',
  template: `<div class="mb"><div class="bar"><i [class]="tone()" [style.width.%]="value()"></i></div></div>`,
  styles: [`.mb{min-width:70px}`],
})
export class MeterBar {
  value = input.required<number>();
  tone = computed(() => (this.value() >= 90 ? 'max' : this.value() >= 75 ? 'hi' : ''));
}

@Component({
  selector: 'page-head',
  template: `
    <div class="ph">
      <div><h1>{{ title() }}</h1>@if (sub()) { <p class="muted">{{ sub() }}</p> }</div>
      <div class="row"><ng-content /></div>
    </div>`,
  styles: [`.ph{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;margin-bottom:18px;flex-wrap:wrap}
    h1{margin:0;font-size:22px;font-weight:650;letter-spacing:-.01em} p{margin:2px 0 0;font-size:13px}`],
})
export class PageHead {
  title = input.required<string>();
  sub = input('');
}

@Component({
  selector: 'state-box',
  imports: [Icon],
  template: `
    @if (error()) { <div class="errbox"><ic n="warn" /> {{ error() }}</div> }
    @if (loading()) { <div class="skeleton"><i></i><i></i><i></i></div> }`,
})
export class StateBox {
  error = input<string | null>(null);
  loading = input(false);
}
