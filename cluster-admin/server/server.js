import express from 'express';
import fs from 'node:fs';
import { checkServices } from './health.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { k8s, cached, optional, clearCache, parseCpu, parseMem, K8sError } from './k8s.js';
import { runKubectl, MODE } from './kubectl.js';
import { spec } from './openapi.js';
import swaggerUi from 'swagger-ui-dist';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '512kb' }));

// ---- who is calling, and an audit trail -------------------------------------------------------------------------
const audit = [];
// With AUDIT_FILE set, entries are also appended there (JSON lines) and the last 300 are reloaded at start-up,
// so the audit log survives a restart. Without it the log lives in memory only (it is always printed to stdout too).
const AUDIT_FILE = process.env.AUDIT_FILE || '';
if (AUDIT_FILE) {
  try {
    const lines = fs.readFileSync(AUDIT_FILE, 'utf8').split('\n').filter(Boolean).slice(-300);
    for (const l of lines) { try { audit.push(JSON.parse(l)); } catch { /* skip a torn line */ } }
    fs.writeFileSync(AUDIT_FILE, audit.map((e) => JSON.stringify(e) + '\n').join(''));   // trim the file to what was kept
  } catch (e) { if (e.code !== 'ENOENT') console.error('audit file not readable:', e.message); }
}
const who = (req) => req.get('x-forwarded-email') || req.get('x-forwarded-user') || req.get('x-forwarded-preferred-username') || 'anonymous';
function record(req, action, detail, ok) {
  const e = { time: new Date().toISOString(), user: who(req), action, detail, ok };
  audit.push(e); if (audit.length > 300) audit.shift();
  console.log(JSON.stringify({ audit: e }));
  if (AUDIT_FILE) fs.appendFile(AUDIT_FILE, JSON.stringify(e) + '\n', (err) => { if (err) console.error('audit file write failed:', err.message); });
}
// Browsers cannot send application/json cross-site without a preflight, so requiring it blocks CSRF on the POST routes.
app.use((req, res, next) => {
  if (req.method === 'POST' && !req.is('application/json')) return res.status(415).json({ error: 'application/json required' });
  next();
});
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  const status = e instanceof K8sError ? e.status : 500;
  res.status(status).json({ error: e.message });
});
const needWrite = (res) => { if (MODE !== 'readwrite') { res.status(403).json({ error: 'console is read-only (ADMIN_MODE=readonly)' }); return false; } return true; };
const NAME = /^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/;
const okName = (s) => typeof s === 'string' && s.length <= 253 && NAME.test(s);

// ---- helpers ----------------------------------------------------------------------------------------------------
const age = (ts) => (ts ? Math.max(0, Math.floor((Date.now() - Date.parse(ts)) / 1000)) : 0);

// Same wording kubectl prints in the STATUS column.
function podStatus(p) {
  let reason = p.status?.phase || 'Unknown';
  if (p.status?.reason) reason = p.status.reason;
  const init = p.status?.initContainerStatuses || [];
  for (let i = 0; i < init.length; i++) {
    const s = init[i].state || {};
    if (s.terminated && s.terminated.exitCode === 0) continue;
    if (s.terminated) return `Init:${s.terminated.reason || `ExitCode:${s.terminated.exitCode}`}`;
    if (s.waiting && s.waiting.reason && s.waiting.reason !== 'PodInitializing') return `Init:${s.waiting.reason}`;
    return `Init:${i}/${init.length}`;
  }
  const cs = p.status?.containerStatuses || [];
  let running = false;
  for (let i = cs.length - 1; i >= 0; i--) {
    const s = cs[i].state || {};
    if (s.waiting?.reason) reason = s.waiting.reason;
    else if (s.terminated?.reason) reason = s.terminated.reason;
    else if (s.terminated) reason = `ExitCode:${s.terminated.exitCode}`;
    else if (s.running) running = true;
  }
  if (reason === 'Completed' && running) reason = 'Running';
  if (p.metadata.deletionTimestamp) reason = p.status?.reason === 'NodeLost' ? 'Unknown' : 'Terminating';
  return reason;
}
const HEALTHY_STATUS = new Set(['Running', 'Succeeded', 'Completed']);

function summarisePod(p, usage) {
  const cs = p.status?.containerStatuses || [];
  const owner = p.metadata.ownerReferences?.[0];
  const u = usage?.get(`${p.metadata.namespace}/${p.metadata.name}`);
  return {
    namespace: p.metadata.namespace, name: p.metadata.name, node: p.spec.nodeName || '', phase: p.status?.phase,
    status: podStatus(p), ready: `${cs.filter((c) => c.ready).length}/${p.spec.containers.length}`,
    restarts: cs.reduce((n, c) => n + (c.restartCount || 0), 0), age: age(p.metadata.creationTimestamp),
    ip: p.status?.podIP || '', owner: owner ? `${owner.kind}/${owner.name}` : '',
    cpu: u?.cpu ?? null, memory: u?.memory ?? null,
  };
}

async function podUsage() {
  const m = await optional('/apis/metrics.k8s.io/v1beta1/pods', 5000);
  if (!m) return null;
  const map = new Map();
  for (const it of m.items) {
    let cpu = 0; let memory = 0;
    for (const c of it.containers) { cpu += parseCpu(c.usage.cpu); memory += parseMem(c.usage.memory); }
    map.set(`${it.metadata.namespace}/${it.metadata.name}`, { cpu, memory });
  }
  return map;
}

function summariseNode(n, pods, usage) {
  const conds = Object.fromEntries((n.status.conditions || []).map((c) => [c.type, c.status]));
  const roles = Object.keys(n.metadata.labels || {}).filter((k) => k.startsWith('node-role.kubernetes.io/')).map((k) => k.split('/')[1]);
  const ready = conds.Ready === 'True';
  const pressure = ['MemoryPressure', 'DiskPressure', 'PIDPressure', 'NetworkUnavailable'].filter((t) => conds[t] === 'True');
  const alloc = n.status.allocatable || {};
  const u = usage?.get(n.metadata.name);
  const mine = pods.filter((p) => p.spec.nodeName === n.metadata.name && !['Succeeded', 'Failed'].includes(p.status?.phase));
  const requests = { cpu: 0, memory: 0 };
  for (const p of mine) for (const c of p.spec.containers) {
    requests.cpu += parseCpu(c.resources?.requests?.cpu); requests.memory += parseMem(c.resources?.requests?.memory);
  }
  return {
    name: n.metadata.name, roles: roles.length ? roles : ['worker'], ready, pressure, unschedulable: !!n.spec.unschedulable,
    version: n.status.nodeInfo.kubeletVersion, arch: n.status.nodeInfo.architecture, os: n.status.nodeInfo.osImage,
    kernel: n.status.nodeInfo.kernelVersion, runtime: n.status.nodeInfo.containerRuntimeVersion,
    ip: (n.status.addresses || []).find((a) => a.type === 'InternalIP')?.address || '', age: age(n.metadata.creationTimestamp),
    cpuAllocatable: parseCpu(alloc.cpu), memAllocatable: parseMem(alloc.memory), podCapacity: Number(alloc.pods || 0),
    pods: mine.length, cpuUsage: u?.cpu ?? null, memUsage: u?.memory ?? null, cpuRequests: requests.cpu, memRequests: requests.memory,
    taints: (n.spec.taints || []).map((t) => `${t.key}${t.value ? `=${t.value}` : ''}:${t.effect}`),
    gpu: Number(alloc['nvidia.com/gpu'] || 0),
  };
}

async function nodeUsage() {
  const m = await optional('/apis/metrics.k8s.io/v1beta1/nodes', 5000);
  if (!m) return null;
  return new Map(m.items.map((it) => [it.metadata.name, { cpu: parseCpu(it.usage.cpu), memory: parseMem(it.usage.memory) }]));
}

// ---- read APIs --------------------------------------------------------------------------------------------------
app.get('/healthz', (_req, res) => res.send('ok'));

app.get('/api/me', wrap(async (req, res) => {
  const v = await optional('/version', 60000);
  res.json({ user: who(req), mode: MODE, kubernetes: v?.gitVersion || null });
}));

app.get('/api/overview', wrap(async (_req, res) => {
  const [nodesRaw, podsRaw, deps, sts, dss, pvcs, events, readyz, nUse] = await Promise.all([
    cached('/api/v1/nodes'), cached('/api/v1/pods'), cached('/apis/apps/v1/deployments'), cached('/apis/apps/v1/statefulsets'),
    cached('/apis/apps/v1/daemonsets'), cached('/api/v1/persistentvolumeclaims'),
    cached('/api/v1/events?fieldSelector=type%3DWarning', 10000),
    k8s('/readyz', { text: true }).catch((e) => `fail: ${e.message}`), nodeUsage(),
  ]);
  const nodes = nodesRaw.items.map((n) => summariseNode(n, podsRaw.items, nUse));
  const pods = podsRaw.items.map((p) => summarisePod(p));
  const byStatus = {};
  for (const p of pods) byStatus[p.status] = (byStatus[p.status] || 0) + 1;
  const issues = [];
  for (const n of nodes) {
    if (!n.ready) issues.push({ severity: 'critical', kind: 'Node', name: n.name, message: 'node is NotReady' });
    for (const t of n.pressure) issues.push({ severity: 'warning', kind: 'Node', name: n.name, message: t });
  }
  for (const p of pods) {
    if (HEALTHY_STATUS.has(p.status) || p.status.startsWith('Init:') && p.age < 300) continue;
    if (p.status === 'ContainerCreating' || p.status === 'PodInitializing') { if (p.age < 300) continue; }
    if (p.status === 'Pending' && p.age < 120) continue;
    issues.push({ severity: ['Failed', 'Error', 'CrashLoopBackOff', 'OOMKilled', 'Unknown'].includes(p.status) ? 'critical' : 'warning',
      kind: 'Pod', name: `${p.namespace}/${p.name}`, message: p.status });
  }
  const notReady = (list, kind, want, have) => {
    for (const d of list.items) {
      const w = want(d); const h = have(d);
      if (w > 0 && h < w) issues.push({ severity: h === 0 ? 'critical' : 'warning', kind, name: `${d.metadata.namespace}/${d.metadata.name}`, message: `${h}/${w} ready` });
    }
  };
  notReady(deps, 'Deployment', (d) => d.spec.replicas ?? 1, (d) => d.status.readyReplicas || 0);
  notReady(sts, 'StatefulSet', (d) => d.spec.replicas ?? 1, (d) => d.status.readyReplicas || 0);
  notReady(dss, 'DaemonSet', (d) => d.status.desiredNumberScheduled || 0, (d) => d.status.numberReady || 0);
  for (const c of pvcs.items) if (c.status.phase !== 'Bound') issues.push({ severity: 'warning', kind: 'PVC', name: `${c.metadata.namespace}/${c.metadata.name}`, message: c.status.phase });
  if (readyz.trim() !== 'ok') issues.push({ severity: 'critical', kind: 'API server', name: 'readyz', message: readyz.slice(0, 120) });

  const hourAgo = Date.now() - 3600_000;
  const recentWarnings = events.items.filter((e) => Date.parse(e.lastTimestamp || e.eventTime || e.metadata.creationTimestamp) > hourAgo);
  const state = issues.some((i) => i.severity === 'critical') ? 'critical' : issues.length ? 'degraded' : 'healthy';
  const sum = (arr, f) => arr.reduce((a, n) => a + (f(n) || 0), 0);
  res.json({
    state, issues, apiServer: readyz.trim() === 'ok',
    nodes: { total: nodes.length, ready: nodes.filter((n) => n.ready).length, cordoned: nodes.filter((n) => n.unschedulable).length },
    pods: { total: pods.length, byStatus, restartsTop: [...pods].sort((a, b) => b.restarts - a.restarts).slice(0, 5).filter((p) => p.restarts > 0) },
    workloads: {
      deployments: deps.items.length, statefulsets: sts.items.length, daemonsets: dss.items.length,
    },
    warnings: { lastHour: recentWarnings.length },
    capacity: nUse ? {
      cpuUsage: sum(nodes, (n) => n.cpuUsage), cpuAllocatable: sum(nodes, (n) => n.cpuAllocatable),
      memUsage: sum(nodes, (n) => n.memUsage), memAllocatable: sum(nodes, (n) => n.memAllocatable),
    } : null,
    nodeList: nodes,
  });
}));

app.get('/api/nodes', wrap(async (_req, res) => {
  const [nodes, pods, use] = await Promise.all([cached('/api/v1/nodes'), cached('/api/v1/pods'), nodeUsage()]);
  res.json({ metrics: !!use, items: nodes.items.map((n) => summariseNode(n, pods.items, use)) });
}));

app.get('/api/namespaces', wrap(async (_req, res) => {
  const ns = await cached('/api/v1/namespaces', 10000);
  res.json(ns.items.map((n) => n.metadata.name).sort());
}));

app.get('/api/pods', wrap(async (req, res) => {
  const ns = req.query.namespace && okName(String(req.query.namespace)) ? `/namespaces/${req.query.namespace}` : '';
  const [pods, usage] = await Promise.all([cached(`/api/v1${ns}/pods`), podUsage()]);
  res.json({ metrics: !!usage, items: pods.items.map((p) => summarisePod(p, usage)) });
}));

app.get('/api/pods/:ns/:name', wrap(async (req, res) => {
  const { ns, name } = req.params;
  if (!okName(ns) || !okName(name)) return res.status(400).json({ error: 'bad name' });
  const [p, ev] = await Promise.all([
    k8s(`/api/v1/namespaces/${ns}/pods/${name}`),
    k8s(`/api/v1/namespaces/${ns}/events?fieldSelector=${encodeURIComponent(`involvedObject.name=${name},involvedObject.kind=Pod`)}`),
  ]);
  const specs = new Map(p.spec.containers.map((c) => [c.name, c]));
  const containers = (p.status.containerStatuses || []).map((c) => {
    const st = c.state || {}; const k = Object.keys(st)[0] || 'unknown';
    return {
      name: c.name, image: c.image, ready: c.ready, restarts: c.restartCount, state: k,
      reason: st[k]?.reason || '', message: st[k]?.message || '', exitCode: st[k]?.exitCode ?? null,
      lastReason: c.lastState?.terminated?.reason || '', lastExit: c.lastState?.terminated?.exitCode ?? null,
      resources: specs.get(c.name)?.resources || {},
    };
  });
  res.json({
    ...summarisePod(p), labels: p.metadata.labels || {}, containers: containers.length ? containers : p.spec.containers.map((c) => ({ name: c.name, image: c.image, state: 'pending', resources: c.resources || {} })),
    initContainers: (p.spec.initContainers || []).map((c) => c.name),
    conditions: (p.status.conditions || []).map((c) => ({ type: c.type, status: c.status, reason: c.reason || '' })),
    qos: p.status.qosClass, serviceAccount: p.spec.serviceAccountName,
    events: ev.items.sort((a, b) => Date.parse(b.lastTimestamp || b.metadata.creationTimestamp) - Date.parse(a.lastTimestamp || a.metadata.creationTimestamp))
      .slice(0, 30).map((e) => ({ type: e.type, reason: e.reason, message: e.message, count: e.count || 1, age: age(e.lastTimestamp || e.metadata.creationTimestamp) })),
  });
}));

app.get('/api/pods/:ns/:name/logs', wrap(async (req, res) => {
  const { ns, name } = req.params;
  if (!okName(ns) || !okName(name)) return res.status(400).json({ error: 'bad name' });
  const q = new URLSearchParams({ tailLines: String(Math.min(Math.max(parseInt(req.query.tail, 10) || 200, 1), 5000)), timestamps: 'true' });
  if (req.query.container && okName(String(req.query.container))) q.set('container', String(req.query.container));
  if (req.query.previous === 'true') q.set('previous', 'true');
  const text = await k8s(`/api/v1/namespaces/${ns}/pods/${name}/log?${q}`, { text: true });
  res.type('text/plain').send(text.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')); // drop ANSI colour codes
}));

app.get('/api/workloads', wrap(async (_req, res) => {
  const [deps, sts, dss, crons] = await Promise.all([
    cached('/apis/apps/v1/deployments'), cached('/apis/apps/v1/statefulsets'), cached('/apis/apps/v1/daemonsets'), cached('/apis/batch/v1/cronjobs'),
  ]);
  const images = (t) => (t.spec.template.spec.containers || []).map((c) => c.image);
  const out = [];
  for (const d of deps.items) out.push({ kind: 'Deployment', namespace: d.metadata.namespace, name: d.metadata.name, desired: d.spec.replicas ?? 1, ready: d.status.readyReplicas || 0, updated: d.status.updatedReplicas || 0, images: images(d), age: age(d.metadata.creationTimestamp), scalable: true });
  for (const d of sts.items) out.push({ kind: 'StatefulSet', namespace: d.metadata.namespace, name: d.metadata.name, desired: d.spec.replicas ?? 1, ready: d.status.readyReplicas || 0, updated: d.status.updatedReplicas || 0, images: images(d), age: age(d.metadata.creationTimestamp), scalable: true });
  for (const d of dss.items) out.push({ kind: 'DaemonSet', namespace: d.metadata.namespace, name: d.metadata.name, desired: d.status.desiredNumberScheduled || 0, ready: d.status.numberReady || 0, updated: d.status.updatedNumberScheduled || 0, images: images(d), age: age(d.metadata.creationTimestamp), scalable: false });
  for (const c of crons.items) out.push({ kind: 'CronJob', namespace: c.metadata.namespace, name: c.metadata.name, desired: 0, ready: 0, updated: 0, images: (c.spec.jobTemplate.spec.template.spec.containers || []).map((x) => x.image), age: age(c.metadata.creationTimestamp), scalable: false, schedule: c.spec.schedule, suspended: !!c.spec.suspend, lastRun: c.status?.lastScheduleTime ? age(c.status.lastScheduleTime) : null });
  res.json(out.sort((a, b) => a.namespace.localeCompare(b.namespace) || a.name.localeCompare(b.name)));
}));

app.get('/api/events', wrap(async (req, res) => {
  const warn = req.query.type === 'Warning' ? '?fieldSelector=type%3DWarning' : '';
  const ev = await cached(`/api/v1/events${warn}`, 5000);
  const t = (e) => Date.parse(e.lastTimestamp || e.eventTime || e.metadata.creationTimestamp);
  res.json(ev.items.sort((a, b) => t(b) - t(a)).slice(0, 300).map((e) => ({
    type: e.type, reason: e.reason, message: e.message, count: e.count || e.series?.count || 1, namespace: e.metadata.namespace,
    object: `${e.involvedObject.kind}/${e.involvedObject.name}`, age: age(new Date(t(e)).toISOString()),
  })));
}));

// Browser links for a service's external addresses: only for ports that normally speak HTTP, https preferred.
// A Service in front of a Gateway API gateway only answers to the gateway's hostname, so link to that instead of the IP.
const WEB_PORTS = new Set([80, 443, 8080, 8090, 8091, 8188, 8200, 8443, 9001, 11434]);
const HTTPS_PORTS = new Set([443, 8443]);
function serviceUrls(s, gwHost) {
  const ports = (s.spec.ports || []).filter((p) => p.protocol === 'TCP' && WEB_PORTS.has(p.port)).map((p) => p.port);
  if (!ports.length) return [];
  const port = ports.find((p) => HTTPS_PORTS.has(p)) ?? ports[0];
  const scheme = HTTPS_PORTS.has(port) ? 'https' : 'http';
  const dflt = (scheme === 'https' && port === 443) || (scheme === 'http' && port === 80);
  return (s.status.loadBalancer?.ingress || []).map((i) => i.ip || i.hostname).filter(Boolean)
    .map((h) => ({ host: h, url: `${scheme}://${gwHost || h}${dflt ? '' : `:${port}`}` }));
}

async function gatewayHosts() {
  const gw = {};
  try {
    for (const g of (await cached('/apis/gateway.networking.k8s.io/v1/gateways')).items) {
      const h = (g.spec.listeners || []).map((l) => l.hostname).find(Boolean);
      if (h) gw[`${g.metadata.namespace}/${g.metadata.name}`] = h;
    }
  } catch { /* gateways unreadable: fall back to plain IP links */ }
  return gw;
}
const gatewayOf = (gw, s) => gw[`${s.metadata.namespace}/${s.spec.selector?.['gateway.networking.k8s.io/gateway-name']}`];

app.get('/api/services', wrap(async (_req, res) => {
  const svcs = await cached('/api/v1/services');
  const gw = await gatewayHosts();
  res.json(svcs.items.filter((s) => s.spec.type !== 'ClusterIP').map((s) => ({
    namespace: s.metadata.namespace, name: s.metadata.name, type: s.spec.type, clusterIP: s.spec.clusterIP,
    external: (s.status.loadBalancer?.ingress || []).map((i) => i.ip || i.hostname).join(', '),
    ports: (s.spec.ports || []).map((p) => `${p.port}${p.nodePort ? `:${p.nodePort}` : ''}/${p.protocol}`).join(', '),
    policy: s.spec.externalTrafficPolicy || '',
    urls: serviceUrls(s, gatewayOf(gw, s)),
  })).sort((a, b) => a.external.localeCompare(b.external, undefined, { numeric: true })));
}));

// Reachability + certificate expiry per LoadBalancer/NodePort service; probes are cached for 30 s so refreshes stay cheap.
let healthCache = { at: 0, data: null, running: null };
app.get('/api/services/health', wrap(async (_req, res) => {
  if (!healthCache.data || Date.now() - healthCache.at > 30000) {
    healthCache.running ||= (async () => {
      const [svcs, gw, pols, slices] = await Promise.all([
        cached('/api/v1/services'), gatewayHosts(),
        cached('/apis/networking.k8s.io/v1/networkpolicies', 30000).then((r) => r.items).catch(() => []),
        cached('/apis/discovery.k8s.io/v1/endpointslices').then((r) => r.items).catch(() => null),
      ]);
      // Services with at least one ready endpoint. A Service with none is down, whatever the policies say.
      const ready = new Set((slices || []).filter((x) => (x.endpoints || []).some((e) => e.conditions?.ready !== false))
        .map((x) => `${x.metadata.namespace}/${x.metadata.labels?.['kubernetes.io/service-name']}`));
      const list = svcs.items.filter((s) => s.spec.type !== 'ClusterIP');
      // True when the service has backends and an ingress NetworkPolicy in its namespace selects them.
      const shielded = (s) => (!slices || ready.has(`${s.metadata.namespace}/${s.metadata.name}`)) && pols.some((p) => p.metadata.namespace === s.metadata.namespace && (p.spec.policyTypes || ['Ingress']).includes('Ingress')
        && Object.entries(p.spec.podSelector?.matchLabels || {}).every(([k, v]) => s.spec.selector?.[k] === v));
      healthCache.data = await checkServices(list, (s) => gatewayOf(gw, s), shielded);
      healthCache.at = Date.now();
    })().finally(() => { healthCache.running = null; });
    await healthCache.running;
  } else if (healthCache.running) await healthCache.running;
  res.json(healthCache.data);
}));

// Global search across pods, workloads, services, nodes and claims. `path` + `q` tell the UI where to go.
app.get('/api/search', wrap(async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  if (q.length < 2) return res.json([]);
  const [pods, deps, sts, dss, svcs, nodes, pvcs] = await Promise.all([
    cached('/api/v1/pods'), cached('/apis/apps/v1/deployments'), cached('/apis/apps/v1/statefulsets'), cached('/apis/apps/v1/daemonsets'),
    cached('/api/v1/services'), cached('/api/v1/nodes'), cached('/api/v1/persistentvolumeclaims'),
  ]);
  const hit = (...parts) => parts.join(' ').toLowerCase().includes(q);
  const out = [];
  const add = (kind, items, mk) => { for (const x of items.filter((i) => i.hit).slice(0, 8)) out.push({ kind, ...mk(x) }); };
  const m = (o) => o.metadata;
  add('Node', nodes.items.map((n) => ({ n, hit: hit(m(n).name, n.status.addresses?.map((a) => a.address).join(' ')) })), ({ n }) => ({ title: m(n).name, sub: 'node', path: '/nodes', q: m(n).name }));
  add('Pod', pods.items.map((p) => ({ p, hit: hit(m(p).name, m(p).namespace) })), ({ p }) => ({ title: m(p).name, sub: `${m(p).namespace} · ${p.status.phase}`, path: '/pods', q: m(p).name, show: `${m(p).namespace}/${m(p).name}` }));
  const wl = [['Deployment', deps], ['StatefulSet', sts], ['DaemonSet', dss]].flatMap(([k, l]) => l.items.map((w) => ({ w, k, hit: hit(m(w).name, m(w).namespace) })));
  add('Workload', wl, ({ w, k }) => ({ title: m(w).name, sub: `${m(w).namespace} · ${k}`, path: '/workloads', q: m(w).name }));
  add('Service', svcs.items.filter((s) => s.spec.type !== 'ClusterIP').map((s) => ({ s, hit: hit(m(s).name, m(s).namespace, (s.status.loadBalancer?.ingress || []).map((i) => i.ip || i.hostname).join(' ')) })),
    ({ s }) => ({ title: m(s).name, sub: `${m(s).namespace} · ${s.spec.type}`, path: '/network', q: m(s).name }));
  add('Volume claim', pvcs.items.map((c) => ({ c, hit: hit(m(c).name, m(c).namespace) })), ({ c }) => ({ title: m(c).name, sub: `${m(c).namespace} · ${c.status.phase}`, path: '/storage', q: m(c).name }));
  res.json(out.slice(0, 30));
}));

app.get('/api/storage', wrap(async (_req, res) => {
  const [pvcs, pvs, scs] = await Promise.all([cached('/api/v1/persistentvolumeclaims'), cached('/api/v1/persistentvolumes'), cached('/apis/storage.k8s.io/v1/storageclasses', 30000)]);
  res.json({
    claims: pvcs.items.map((c) => ({
      namespace: c.metadata.namespace, name: c.metadata.name, status: c.status.phase, capacity: c.status.capacity?.storage || c.spec.resources?.requests?.storage || '',
      storageClass: c.spec.storageClassName || '', volume: c.spec.volumeName || '', modes: (c.spec.accessModes || []).join(','), age: age(c.metadata.creationTimestamp),
    })).sort((a, b) => a.namespace.localeCompare(b.namespace) || a.name.localeCompare(b.name)),
    volumes: { total: pvs.items.length, byPhase: pvs.items.reduce((m, v) => { m[v.status.phase] = (m[v.status.phase] || 0) + 1; return m; }, {}) },
    classes: scs.items.map((s) => ({ name: s.metadata.name, provisioner: s.provisioner, default: s.metadata.annotations?.['storageclass.kubernetes.io/is-default-class'] === 'true' })),
  });
}));

app.get('/api/audit', (_req, res) => res.json([...audit].reverse()));

// ---- write APIs (ADMIN_MODE=readwrite; RBAC is the real limit) ----------------------------------------------------
app.post('/api/actions', wrap(async (req, res) => {
  if (!needWrite(res)) return;
  const { action, kind, namespace, name, replicas, cordon } = req.body || {};
  const detail = `${action} ${kind || 'Node'} ${namespace ? `${namespace}/` : ''}${name}`;
  if (!okName(name) || (namespace && !okName(namespace))) return res.status(400).json({ error: 'bad name' });
  const plural = { Deployment: 'deployments', StatefulSet: 'statefulsets', DaemonSet: 'daemonsets' }[kind];
  try {
    if (action === 'restart' && plural) {
      await k8s(`/apis/apps/v1/namespaces/${namespace}/${plural}/${name}`, { method: 'PATCH', contentType: 'application/strategic-merge-patch+json',
        body: { spec: { template: { metadata: { annotations: { 'kubectl.kubernetes.io/restartedAt': new Date().toISOString() } } } } } });
    } else if (action === 'scale' && plural && kind !== 'DaemonSet') {
      const n = Number(replicas);
      if (!Number.isInteger(n) || n < 0 || n > 50) return res.status(400).json({ error: 'replicas must be 0-50' });
      await k8s(`/apis/apps/v1/namespaces/${namespace}/${plural}/${name}/scale`, { method: 'PATCH', contentType: 'application/merge-patch+json', body: { spec: { replicas: n } } });
    } else if (action === 'delete-pod') {
      await k8s(`/api/v1/namespaces/${namespace}/pods/${name}`, { method: 'DELETE' });
    } else if (action === 'cordon') {
      await k8s(`/api/v1/nodes/${name}`, { method: 'PATCH', contentType: 'application/merge-patch+json', body: { spec: { unschedulable: !!cordon } } });
    } else if (action === 'suspend-cron') {
      await k8s(`/apis/batch/v1/namespaces/${namespace}/cronjobs/${name}`, { method: 'PATCH', contentType: 'application/merge-patch+json', body: { spec: { suspend: !!req.body.suspend } } });
    } else if (action === 'run-cron') {
      const cj = await k8s(`/apis/batch/v1/namespaces/${namespace}/cronjobs/${name}`);
      const jobName = `${name}-manual-${Date.now().toString(36)}`.slice(0, 63);
      await k8s(`/apis/batch/v1/namespaces/${namespace}/jobs`, { method: 'POST', body: { apiVersion: 'batch/v1', kind: 'Job',
        metadata: { name: jobName, annotations: { 'cronjob.kubernetes.io/instantiate': 'manual' } }, spec: cj.spec.jobTemplate.spec } });
    } else {
      return res.status(400).json({ error: 'unknown action' });
    }
    clearCache();
    record(req, 'action', detail, true);
    res.json({ ok: true });
  } catch (e) {
    record(req, 'action', `${detail}: ${e.message}`, false);
    throw e;
  }
}));

app.post('/api/kubectl', wrap(async (req, res) => {
  const { command, stdin } = req.body || {};
  if (typeof command !== 'string' || !command.trim() || command.length > 4000) return res.status(400).json({ error: 'command required' });
  const r = await runKubectl(command, typeof stdin === 'string' ? stdin : '');
  record(req, 'kubectl', command.slice(0, 300), r.ok);
  res.json(r);
}));

// ---- API documentation: OpenAPI spec and a self-hosted Swagger UI (no CDN) -----------------------------------------
app.get('/api/openapi.json', (_req, res) => res.json(spec));
app.get('/api/docs/swagger-init.js', (_req, res) => res.type('js').send(
  "window.onload = () => { window.ui = SwaggerUIBundle({ url: '/api/openapi.json', dom_id: '#swagger-ui', deepLinking: true, tryItOutEnabled: false });};\n"));
app.get('/api/docs', (_req, res) => res.type('html').send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Cluster Admin API</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/api/docs/swagger-ui.css"></head>
<body><div id="swagger-ui"></div>
<script src="/api/docs/swagger-ui-bundle.js"></script><script src="/api/docs/swagger-init.js"></script></body></html>`));
app.use('/api/docs', express.static(swaggerUi.getAbsoluteFSPath(), { index: false, maxAge: '1h' }));

// ---- the Angular app ---------------------------------------------------------------------------------------------
const pub = path.join(here, 'public');
app.use(express.static(pub, { maxAge: '1h', index: 'index.html' }));
app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(pub, 'index.html')));

app.listen(PORT, () => console.log(`cluster-admin listening on :${PORT} mode=${MODE}`));
