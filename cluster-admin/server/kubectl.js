// Runs kubectl for the web console. No shell is involved: the line is tokenised here and passed as an argv array,
// so quoting tricks and `;`/`&&` have no special meaning. `| grep|head|tail|wc` is handled in-process.
import { spawn } from 'node:child_process';

export const MODE = (process.env.ADMIN_MODE || 'readwrite').toLowerCase(); // readonly | readwrite
const TIMEOUT_MS = Number(process.env.KUBECTL_TIMEOUT_MS || 60000);
const MAX_OUT = 1024 * 1024;

const READ_VERBS = new Set(['get', 'describe', 'logs', 'top', 'explain', 'api-resources', 'api-versions', 'version',
  'cluster-info', 'events', 'diff', 'kustomize']);
const NEVER_VERBS = new Set(['edit', 'attach', 'port-forward', 'proxy', 'plugin', 'config', 'cp', 'completion', 'alpha', 'debug']);
// Flags that would change who kubectl acts as or where it connects.
const IDENTITY_FLAGS = ['--kubeconfig', '--token', '--as', '--as-group', '--as-uid', '--server', '-s', '--certificate-authority',
  '--client-certificate', '--client-key', '--insecure-skip-tls-verify', '--username', '--password', '--context', '--cluster', '--user',
  '--tls-server-name', '--cache-dir', '--kuberc'];

export function tokenize(line) {
  const out = []; let cur = ''; let q = null; let has = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === q) q = null;
      else if (c === '\\' && q === '"' && i + 1 < line.length) cur += line[++i];
      else cur += c;
    } else if (c === '"' || c === "'") { q = c; has = true; }
    else if (/\s/.test(c)) { if (cur || has) out.push(cur); cur = ''; has = false; }
    else if (c === '\\' && i + 1 < line.length) { cur += line[++i]; has = true; }
    else { cur += c; has = true; }
    if (c === '|' && !q) { /* handled by splitPipes before tokenising */ }
  }
  if (q) throw new Error('unterminated quote');
  if (cur || has) out.push(cur);
  return out;
}

function splitPipes(line) {
  const parts = []; let cur = ''; let q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { cur += c; if (c === q) q = null; }
    else if (c === '"' || c === "'") { q = c; cur += c; }
    else if (c === '|') { parts.push(cur); cur = ''; }
    else cur += c;
  }
  parts.push(cur);
  return parts.map((p) => p.trim());
}

function validate(args) {
  if (!args.length) throw new Error('empty command');
  // The verb is the first bare word that is not the value of a global flag such as -n.
  const VALUE_FLAGS = new Set(['-n', '--namespace', '-v', '--v', '--request-timeout', '--profile', '--profile-output', '--log-flush-frequency']);
  let verb;
  for (let i = 0; i < args.length; i++) {
    if (VALUE_FLAGS.has(args[i])) { i++; continue; }
    if (args[i].startsWith('-')) continue;
    verb = args[i]; break;
  }
  if (!verb) throw new Error('no kubectl verb given');
  for (const a of args) {
    const name = a.split('=')[0];
    if (IDENTITY_FLAGS.includes(name)) throw new Error(`flag ${name} is not allowed`);
  }
  if (NEVER_VERBS.has(verb)) throw new Error(`"kubectl ${verb}" is not available in the web console`);
  if (args.includes('-w') || args.includes('--watch') || args.includes('--watch-only'))
    throw new Error('watching is not supported; re-run the command or use the auto-refreshing pages');
  if (verb === 'logs' && (args.includes('-f') || args.includes('--follow')))
    throw new Error('--follow is not supported; use the Pods page log viewer or --tail');
  if (verb === 'exec' && args.some((a) => a === '-i' || a === '-t' || a === '-it' || a === '-ti' || a === '--stdin' || a === '--tty'))
    throw new Error('exec cannot be interactive here; run a single command: exec POD -- ls /');
  if (MODE === 'readonly' && !READ_VERBS.has(verb) && !(verb === 'auth' && args.includes('can-i')))
    throw new Error(`console is read-only: "${verb}" needs ADMIN_MODE=readwrite`);
  return verb;
}

function applyFilters(text, stages) {
  let lines = text.split('\n');
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  for (const st of stages) {
    const t = tokenize(st);
    const cmd = t[0];
    if (cmd === 'grep') {
      let inv = false; let ic = false; let pat;
      for (const a of t.slice(1)) {
        if (a === '-v') inv = true; else if (a === '-i') ic = true; else if (a === '-iv' || a === '-vi') { inv = ic = true; }
        else pat = a;
      }
      if (pat === undefined) throw new Error('grep: pattern missing');
      let re; try { re = new RegExp(pat, ic ? 'i' : ''); } catch { throw new Error('grep: bad pattern'); }
      lines = lines.filter((l) => re.test(l) !== inv);
    } else if (cmd === 'head' || cmd === 'tail') {
      let n = 10;
      for (let i = 1; i < t.length; i++) {
        if (t[i] === '-n') n = parseInt(t[++i], 10); else if (/^-\d+$/.test(t[i])) n = -parseInt(t[i], 10);
      }
      if (!Number.isFinite(n) || n < 0) throw new Error(`${cmd}: bad count`);
      lines = cmd === 'head' ? lines.slice(0, n) : lines.slice(Math.max(0, lines.length - n));
    } else if (cmd === 'wc' && (t[1] === '-l' || t.length === 1)) {
      lines = [String(lines.length)];
    } else if (cmd === 'sort') {
      lines = [...lines].sort();
    } else {
      throw new Error(`only grep, head, tail, sort and wc -l can follow a pipe (got "${cmd}")`);
    }
  }
  return lines.join('\n') + (lines.length ? '\n' : '');
}

export function runKubectl(line, stdin) {
  return new Promise((resolve) => {
    const started = Date.now();
    let argv; let stages; let verb;
    try {
      const [first, ...rest] = splitPipes(line.trim());
      stages = rest;
      argv = tokenize(first);
      if (argv[0] === 'kubectl' || argv[0] === 'k') argv.shift();
      verb = validate(argv);
      if (stages.length) applyFilters('', stages); // validate the filters before running anything
    } catch (e) {
      return resolve({ ok: false, exitCode: 2, stdout: '', stderr: `${e.message}\n`, ms: 0, verb: null });
    }
    const child = spawn('kubectl', argv, {
      env: { PATH: process.env.PATH, HOME: '/tmp', KUBERNETES_SERVICE_HOST: process.env.KUBERNETES_SERVICE_HOST,
        KUBERNETES_SERVICE_PORT: process.env.KUBERNETES_SERVICE_PORT, KUBECONFIG: process.env.KUBECONFIG_DEV || '' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = ''; let stderr = ''; let truncated = false; let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, TIMEOUT_MS);
    const add = (which) => (d) => {
      if (stdout.length + stderr.length > MAX_OUT) { truncated = true; return; }
      if (which === 'o') stdout += d; else stderr += d;
    };
    child.stdout.on('data', add('o'));
    child.stderr.on('data', add('e'));
    child.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, exitCode: 127, stdout: '', stderr: `cannot run kubectl: ${e.message}\n`, ms: Date.now() - started, verb }); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try { if (stages.length && code === 0) stdout = applyFilters(stdout, stages); } catch (e) { stderr += `${e.message}\n`; }
      if (truncated) stderr += '\n[output truncated at 1 MiB]\n';
      if (timedOut) stderr += `\n[killed after ${TIMEOUT_MS / 1000}s]\n`;
      resolve({ ok: code === 0 && !timedOut, exitCode: timedOut ? 124 : code, stdout, stderr, ms: Date.now() - started, verb });
    });
    if (stdin) child.stdin.write(stdin.slice(0, 256 * 1024));
    child.stdin.end();
  });
}
