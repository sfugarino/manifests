import { Component, inject } from '@angular/core';
import { Api, livePoll } from '../core';
import { Chip, PageHead, StateBox } from '../ui';

@Component({
  selector: 'page-audit',
  imports: [Chip, PageHead, StateBox],
  template: `
    <page-head title="Audit log" sub="Changes and kubectl commands made through this console since the pod started (last 300). Also written to the pod log." />
    <state-box [error]="p.error()" [loading]="p.loading() && !p.data()" />
    @if (p.data(); as rows) {
      <div class="tablewrap">
        <table>
          <thead><tr><th>Time</th><th>User</th><th>Type</th><th>Detail</th><th>Result</th></tr></thead>
          <tbody>
            @for (e of rows; track e.time + e.detail) {
              <tr><td class="nowrap">{{ e.time.slice(0, 19).replace('T', ' ') }}</td><td>{{ e.user }}</td><td class="muted">{{ e.action }}</td>
                <td class="mono small wrap">{{ e.detail }}</td><td><chip [text]="e.ok ? 'OK' : 'Failed'" [kind]="e.ok ? 'ok' : 'bad'" /></td></tr>
            } @empty { <tr><td colspan="5" class="empty">Nothing yet.</td></tr> }
          </tbody>
        </table>
      </div>
    }
  `,
})
export class Audit { protected p = livePoll(() => inject(Api).audit()); }
