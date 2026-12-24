// Minimal Kubernetes API client. In a pod it uses the ServiceAccount token and CA; for local development set
// K8S_API=http://127.0.0.1:8001 (kubectl proxy).
import https from 'node:https';
import http from 'node:http';
import fs from 'node:fs';

const SA = '/var/run/secrets/kubernetes.io/serviceaccount';
const devApi = process.env.K8S_API;
const host = process.env.KUBERNETES_SERVICE_HOST;
const port = process.env.KUBERNETES_SERVICE_PORT || '443';
const ca = !devApi && fs.existsSync(`${SA}/ca.crt`) ? fs.readFileSync(`${SA}/ca.crt`) : undefined;

export class K8sError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function k8s(path, { method = 'GET', body, contentType = 'application/json', text = false } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { Accept: text ? 'text/plain' : 'application/json' };
    let mod = https;
    const opts = { method, headers, path, timeout: 20000 };
    if (devApi) {
      const u = new URL(devApi);
      mod = u.protocol === 'http:' ? http : https;
      opts.hostname = u.hostname; opts.port = u.port;
    } else {
      opts.hostname = host; opts.port = port; opts.ca = ca;
      headers.Authorization = `Bearer ${fs.readFileSync(`${SA}/token`, 'utf8').trim()}`;
    }
    const payload = body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body));
    if (payload !== undefined) { headers['Content-Type'] = contentType; headers['Content-Length'] = Buffer.byteLength(payload); }
    const req = mod.request(opts, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode >= 400) {
          let msg = raw;
          try { msg = JSON.parse(raw).message || raw; } catch { /* keep raw */ }
          return reject(new K8sError(res.statusCode, msg));
        }
        if (text) return resolve(raw);
        try { resolve(raw ? JSON.parse(raw) : {}); } catch { resolve(raw); }
      });
    });
    req.on('timeout', () => req.destroy(new K8sError(504, 'Kubernetes API timed out')));
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

// Short cache so several open tabs do not multiply the load on the API server.
const cache = new Map();
export async function cached(path, ttlMs = 3000) {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.t < ttlMs) return hit.v;
  const v = await k8s(path);
  cache.set(path, { t: Date.now(), v });
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return v;
}

export const clearCache = () => cache.clear();

// Optional APIs (metrics-server may be down): resolve to null instead of failing the whole page.
export async function optional(path, ttlMs = 3000) {
  try { return await cached(path, ttlMs); } catch { return null; }
}

export function parseCpu(q) {
  if (q == null) return 0;
  const s = String(q);
  if (s.endsWith('n')) return parseFloat(s) / 1e9;
  if (s.endsWith('u')) return parseFloat(s) / 1e6;
  if (s.endsWith('m')) return parseFloat(s) / 1e3;
  return parseFloat(s);
}

const MEM = { Ki: 1024, Mi: 1024 ** 2, Gi: 1024 ** 3, Ti: 1024 ** 4, k: 1e3, K: 1e3, M: 1e6, G: 1e9, T: 1e12 };
export function parseMem(q) {
  if (q == null) return 0;
  const m = /^([0-9.]+)([A-Za-z]*)$/.exec(String(q));
  if (!m) return 0;
  return parseFloat(m[1]) * (MEM[m[2]] || 1);
}
