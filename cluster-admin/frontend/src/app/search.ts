import { Component, ElementRef, HostListener, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { Subject, of } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, switchMap } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Api, SearchHit } from './core';
import { Icon } from './ui';

/** Header search box: finds pods, workloads, services, nodes and claims and jumps to the page that lists them. Press / or Ctrl+K to focus. */
@Component({
  selector: 'global-search',
  imports: [Icon],
  template: `
    <div class="gsearch">
      <label class="search"><ic n="search" [size]="15" />
        <input #box type="search" placeholder="Search the cluster…  ( / )" autocomplete="off" aria-label="Search the cluster" role="combobox" aria-autocomplete="list"
          [attr.aria-expanded]="open() && hits().length > 0" [value]="text()"
          (input)="type($any($event.target).value)" (focus)="open.set(true)" (blur)="close()" (keydown)="key($event)" /></label>
      @if (open() && text().trim().length >= 2) {
        <ul class="gresults" role="listbox">
          @for (h of hits(); track h.kind + h.sub + h.title; let i = $index) {
            <li role="option" [class.on]="i === cur()" [attr.aria-selected]="i === cur()" (mousedown)="go(h)" (mouseenter)="cur.set(i)">
              <span class="tag">{{ h.kind }}</span><span class="mono strong">{{ h.title }}</span><span class="muted small">{{ h.sub }}</span>
            </li>
          } @empty { <li class="muted small none">{{ busy() ? 'Searching…' : 'Nothing found.' }}</li> }
        </ul>
      }
    </div>`,
})
export class GlobalSearch {
  private api = inject(Api); private router = inject(Router);
  private box = viewChild.required<ElementRef<HTMLInputElement>>('box');
  protected text = signal(''); protected hits = signal<SearchHit[]>([]); protected cur = signal(0);
  protected open = signal(false); protected busy = signal(false);
  private typed = new Subject<string>();
  constructor() {
    this.typed.pipe(debounceTime(150), distinctUntilChanged(), switchMap((q) => {
      if (q.trim().length < 2) { this.busy.set(false); return of([] as SearchHit[]); }
      this.busy.set(true);
      return this.api.search(q.trim()).pipe(catchError(() => of([] as SearchHit[])));
    }), takeUntilDestroyed()).subscribe((h) => { this.hits.set(h); this.cur.set(0); this.busy.set(false); });
  }
  @HostListener('window:keydown', ['$event']) hotkey(e: KeyboardEvent) {
    const t = e.target as HTMLElement; const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable;
    if ((e.key === '/' && !typing && !e.ctrlKey && !e.metaKey) || (e.key.toLowerCase() === 'k' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); this.box().nativeElement.focus(); this.box().nativeElement.select(); }
  }
  type(v: string) { this.text.set(v); this.open.set(true); this.typed.next(v); }
  close() { setTimeout(() => this.open.set(false), 120); }
  key(e: KeyboardEvent) {
    const n = this.hits().length;
    if (e.key === 'ArrowDown' && n) { e.preventDefault(); this.cur.set((this.cur() + 1) % n); }
    else if (e.key === 'ArrowUp' && n) { e.preventDefault(); this.cur.set((this.cur() - 1 + n) % n); }
    else if (e.key === 'Enter' && n) { e.preventDefault(); this.go(this.hits()[this.cur()]); }
    else if (e.key === 'Escape') { this.open.set(false); this.box().nativeElement.blur(); }
  }
  go(h: SearchHit) {
    this.open.set(false); this.box().nativeElement.blur();
    this.router.navigate([h.path], { queryParams: { q: h.q, show: h.show ?? null } });
  }
}
