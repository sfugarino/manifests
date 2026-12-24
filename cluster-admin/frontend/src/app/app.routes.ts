import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'overview' },
  { path: 'overview', title: 'Overview', loadComponent: () => import('./pages/overview').then((m) => m.Overview) },
  { path: 'nodes', title: 'Nodes', loadComponent: () => import('./pages/nodes').then((m) => m.Nodes) },
  { path: 'pods', title: 'Pods', loadComponent: () => import('./pages/pods').then((m) => m.Pods) },
  { path: 'workloads', title: 'Workloads', loadComponent: () => import('./pages/workloads').then((m) => m.Workloads) },
  { path: 'events', title: 'Events', loadComponent: () => import('./pages/events').then((m) => m.Events) },
  { path: 'network', title: 'Network', loadComponent: () => import('./pages/network').then((m) => m.Network) },
  { path: 'storage', title: 'Storage', loadComponent: () => import('./pages/storage').then((m) => m.StoragePage) },
  { path: 'terminal', title: 'kubectl', loadComponent: () => import('./pages/terminal').then((m) => m.Terminal) },
  { path: 'audit', title: 'Audit log', loadComponent: () => import('./pages/audit').then((m) => m.Audit) },
  { path: '**', redirectTo: 'overview' },
];
