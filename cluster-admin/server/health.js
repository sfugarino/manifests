// Reachability and TLS-certificate checks for Services that have an address outside the pod network.
import net from 'node:net';
import tls from 'node:tls';

const TIMEOUT_MS = 2500;
const TLS_PORTS = new Set([443, 8443]);

/** Connect to host:port. With `useTls` also complete a handshake and read the certificate (not verified: expiry is the point). */
export function probe(host, port, { useTls = false, servername } = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let done = false;
    const finish = (r) => { if (!done) { done = true; try { sock.destroy(); } catch { /* already closed */ } resolve({ ms: Date.now() - t0, ...r }); } };
    const opts = { host, port, timeout: TIMEOUT_MS };
    const sock = useTls
      ? tls.connect({ ...opts, rejectUnauthorized: false, ...(servername ? { servername } : {}) }, () => {
        const c = sock.getPeerCertificate();
        const expires = c && c.valid_to ? new Date(c.valid_to) : null;
        finish({ up: true, cert: expires && !Number.isNaN(expires.getTime()) ? { expires: expires.toISOString(), days: Math.floor((expires - Date.now()) / 86400000) } : null });
      })
      : net.connect(opts, () => finish({ up: true }));
    sock.on('timeout', () => finish({ up: false, error: 'timeout' }));
    sock.on('error', (e) => finish({ up: false, error: e.code || e.message }));
  });
}

/** Run `fn` over `items` with at most `limit` in flight. */
async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const n = i++; out[n] = await fn(items[n]); }
  }));
  return out;
}

/**
 * Probe every TCP port of each service on its external address (its cluster IP when it has none).
 * Returns { 'namespace/name': { state: 'up'|'partial'|'down'|'restricted', ports: [...], cert: {expires, days} | null } }.
 */
export async function checkServices(services, gatewayHost, restricted = () => false) {
  const jobs = [];
  for (const s of services) {
    const addr = (s.status.loadBalancer?.ingress || []).map((i) => i.ip || i.hostname).find(Boolean) || s.spec.clusterIP;
    if (!addr || addr === 'None') continue;
    const host = gatewayHost(s);
    for (const p of (s.spec.ports || []).filter((x) => x.protocol === 'TCP')) {
      jobs.push({ key: `${s.metadata.namespace}/${s.metadata.name}`, addr, port: p.port, useTls: TLS_PORTS.has(p.port), servername: host });
    }
  }
  const results = await pool(jobs, 24, (j) => probe(j.addr, j.port, j).then((r) => ({ ...j, ...r })));
  const out = {};
  for (const r of results) {
    const e = (out[r.key] ||= { state: 'up', ports: [], cert: null });
    e.ports.push({ port: r.port, up: r.up, ms: r.ms, ...(r.error ? { error: r.error } : {}) });
    if (r.cert && (!e.cert || r.cert.days < e.cert.days)) e.cert = r.cert;
  }
  for (const e of Object.values(out)) {
    const up = e.ports.filter((p) => p.up).length;
    e.state = up === e.ports.length ? 'up' : up === 0 ? 'down' : 'partial';
  }
  // A failed probe to a pod that a NetworkPolicy shields from this namespace says nothing about the service.
  for (const s of services) {
    const e = out[`${s.metadata.namespace}/${s.metadata.name}`];
    if (e && e.state !== 'up' && restricted(s)) e.state = 'restricted';
  }
  return out;
}
