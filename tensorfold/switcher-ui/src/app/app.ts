import { Component, inject, signal } from '@angular/core';
import { Api } from './api';
import { CurrentCard } from './cards/current-card';
import { PresetsCard } from './cards/presets-card';
import { CustomCard } from './cards/custom-card';
import { CachedCard } from './cards/cached-card';
import { ProgressCard } from './cards/progress-card';

@Component({
  selector: 'app-root',
  imports: [CurrentCard, PresetsCard, CustomCard, CachedCard, ProgressCard],
  template: `
    <h1>TensorFold models</h1>
    @if (api.loggedIn() === false) {
      <form class="card" (submit)="login($event)">
        <p><input type="password" name="token" placeholder="token" autofocus
                  [value]="token()" (input)="token.set($any($event.target).value)"></p>
        <button [disabled]="!token()">Log in</button>
        @if (failed()) { <p class="bad">wrong token</p> }
      </form>
    } @else if (api.status(); as s) {
      <app-current-card [s]="s" />
      <app-presets-card [s]="s" (pick)="go($event.model, $event.drafter)" />
      <app-custom-card [busy]="s.busy" (pick)="go($event.model, $event.drafter, $event.force)" />
      <app-cached-card [s]="s" (remove)="remove($event)" />
      <app-progress-card [log]="s.log" />
    } @else {
      <div class="card">loading... @if (api.error()) { <span class="bad">{{ api.error() }}</span> }</div>
    }
  `,
})
export class App {
  protected readonly api = inject(Api);
  protected readonly token = signal('');
  protected readonly failed = signal(false);

  constructor() { this.api.refresh(); }

  protected async login(ev: Event) {
    ev.preventDefault();
    this.failed.set(!(await this.api.login(this.token())));
  }

  protected async go(model: string, drafter: string, force = false) {
    if (!model || !confirm(`Switch to ${model}? Replies in progress are cut off and the engine restarts.`)) return;
    const err = await this.api.switchTo(model, drafter, force);
    if (err) alert(err);
  }

  protected async remove(repo: string) {
    if (!confirm(`Delete ${repo} from disk? It will download again if you switch to it later.`)) return;
    const err = await this.api.remove(repo);
    if (err) alert(err);
  }
}
