import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, AgePipe, livePoll } from '../core';
import { Chip, Icon, PageHead, StateBox } from '../ui';

@Component({
  selector: 'page-events',
  imports: [FormsModule, AgePipe, Chip, Icon, PageHead, StateBox],
  template: `
    <page-head title="Events" sub="Most recent 300 cluster events" />
    <div class="toolbar">
      <label class="search"><ic n="search" [size]="15" /><input type="search" placeholder="Filter by object, reason, message…" [ngModel]="text()" (ngModelChange)="text.set($event)" aria-label="Filter events" /></label>
      <div class="seg" role="group" aria-label="Type">
        <button [class.on]="warn()" (click)="warn.set(true); p.reload()">Warnings</button>
        <button [class.on]="!warn()" (click)="warn.set(false); p.reload()">All events</button>
      </div>
    </div>
    <state-box [error]="p.error()" [loading]="p.loading() && !p.data()" />
    @if (p.data()) {
      <div class="tablewrap">
        <table>
          <thead><tr><th>Type</th><th>Reason</th><th>Object</th><th>Message</th><th class="num">Count</th><th class="num">Age</th></tr></thead>
          <tbody>
            @for (e of rows(); track $index) {
              <tr><td><chip [text]="e.type" [kind]="e.type === 'Warning' ? 'warn' : 'muted'" /></td><td class="nowrap">{{ e.reason }}</td>
                <td class="mono small wrap"><span class="muted">{{ e.namespace }}</span> {{ e.object }}</td><td class="wrap">{{ e.message }}</td>
                <td class="num">{{ e.count }}</td><td class="num nowrap">{{ e.age | age }}</td></tr>
            } @empty { <tr><td colspan="6" class="empty">{{ warn() ? 'No warning events. 🎉' : 'No events.' }}</td></tr> }
          </tbody>
        </table>
      </div>
    }
  `,
})
export class Events {
  private api = inject(Api);
  q = input<string>();
  constructor() { effect(() => { const q = this.q(); if (q) this.text.set(q); }); }
  protected warn = signal(true); protected text = signal('');
  protected p = livePoll(() => this.api.events(this.warn()));
  protected rows = computed(() => { const t = this.text().toLowerCase(); return (this.p.data() ?? []).filter((e) => !t || `${e.object} ${e.reason} ${e.message} ${e.namespace}`.toLowerCase().includes(t)); });
}
