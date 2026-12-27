import { Component, inject } from '@angular/core';
import { Api, livePoll } from '../core';
import { Chip, PageHead, StateBox } from '../ui';

@Component({
  selector: 'page-network',
  imports: [Chip, PageHead, StateBox],
  template: `
    <page-head title="Network" sub="LoadBalancer and NodePort services, sorted by external address" />
    <state-box [error]="p.error()" [loading]="p.loading() && !p.data()" />
    @if (p.data(); as rows) {
      <div class="tablewrap">
        <table>
          <thead><tr><th>External address</th><th>Service</th><th>Namespace</th><th>Type</th><th>Ports</th><th>Traffic policy</th></tr></thead>
          <tbody>
            @for (s of rows; track s.namespace + s.name) {
              <tr>
                <td class="mono strong">
                  @if (s.urls.length) { @for (u of s.urls; track u.url; let last = $last) { <a [href]="u.url" target="_blank" rel="noopener noreferrer">{{ u.host }}</a>@if (!last) {, } } }
                  @else if (s.external) { {{ s.external }} } @else { <span class="muted">–</span> }
                </td>
                <td class="wrap">{{ s.name }}</td><td>{{ s.namespace }}</td>
                <td><chip [text]="s.type" [kind]="s.type === 'LoadBalancer' && !s.external ? 'warn' : 'muted'" /></td>
                <td class="mono small">{{ s.ports }}</td><td class="muted">{{ s.policy }}</td>
              </tr>
            } @empty { <tr><td colspan="6" class="empty">No LoadBalancer or NodePort services.</td></tr> }
          </tbody>
        </table>
      </div>
    }
  `,
})
export class Network { protected p = livePoll(() => inject(Api).services()); }
