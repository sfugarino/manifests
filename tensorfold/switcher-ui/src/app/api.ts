import { Injectable, signal } from '@angular/core';

export interface Preset { name: string; note: string; model: string; drafter: string; }
export interface Cached { repo: string; size: number; active: boolean; }
export interface Status {
  model: string; drafter: string; served: string; phase: string; ready: boolean; busy: boolean;
  log: string[]; result: string; reason: string; requests: number; presets: Preset[]; cached: Cached[];
}

// The switcher backend is reached through nginx at ./api/ (same origin, so the login cookie just works).
const API = 'api/';

@Injectable({ providedIn: 'root' })
export class Api {
  readonly status = signal<Status | null>(null);
  readonly loggedIn = signal<boolean | null>(null); // null until the first answer
  readonly error = signal('');
  private timer: ReturnType<typeof setTimeout> | undefined;

  async login(token: string): Promise<boolean> {
    const r = await fetch(API + 'login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
    });
    if (r.ok) { this.loggedIn.set(true); this.refresh(); }
    return r.ok;
  }

  async refresh(): Promise<void> {
    clearTimeout(this.timer);
    let busy = false;
    try {
      const r = await fetch(API + 'status');
      if (r.status === 401) { this.loggedIn.set(false); this.status.set(null); return; }
      const s = (await r.json()) as Status;
      if (!r.ok) throw new Error((s as unknown as { error: string }).error);
      this.status.set(s); this.loggedIn.set(true); this.error.set(''); busy = s.busy;
    } catch (e) {
      this.error.set(String(e));
    }
    this.timer = setTimeout(() => this.refresh(), busy ? 3000 : 6000);
  }

  async switchTo(model: string, drafter: string, force: boolean): Promise<string> {
    return this.post('switch', { model, drafter, force });
  }

  async remove(repo: string): Promise<string> {
    return this.post('delete', { repo });
  }

  private async post(path: string, body: object): Promise<string> {
    const r = await fetch(API + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    this.refresh();
    return r.ok ? '' : (j.error ?? 'request failed (' + r.status + ')');
  }
}
