// OpenAPI description of the console's API, served at /api/openapi.json and shown by Swagger UI at /api/docs.
// Keep it in step with the routes in server.js.
const ns = { name: 'namespace', in: 'path', required: true, schema: { type: 'string' }, example: 'cluster-admin' };
const pod = { name: 'name', in: 'path', required: true, schema: { type: 'string' }, example: 'cluster-admin-0' };
const json = (schema) => ({ 'application/json': { schema } });
const ok = (description, schema) => ({ description, content: json(schema || { type: 'object' }) });
const err = { description: 'Error', content: json({ $ref: '#/components/schemas/Error' }) };
const arrOf = (ref) => ({ type: 'array', items: { $ref: `#/components/schemas/${ref}` } });
const list = (summary, tag, description, schema, parameters) => ({ get: { summary, tags: [tag], description, parameters, responses: { 200: ok('OK', schema), '4XX': err, '5XX': err } } });

export const spec = {
  openapi: '3.0.3',
  info: {
    title: 'Cluster Admin API',
    version: '1.0.0',
    description: 'The API behind the Cluster Admin console. It reads the cluster with the pod\'s ServiceAccount, so what it can see or change is limited by that ServiceAccount\'s RBAC.\n\n'
      + '**Try it out is live.** The POST operations really restart, scale and delete things (when `ADMIN_MODE=readwrite`), and every one is written to the audit log under your sign-in. POST bodies must be `application/json`.',
  },
  servers: [{ url: '/' }],
  tags: [
    { name: 'Session', description: 'Who you are and how the console is configured' },
    { name: 'Read', description: 'Cluster state (cached for a few seconds)' },
    { name: 'Write', description: 'Changes; refused with 403 when the console is read-only' },
    { name: 'Audit', description: 'What was done through the console since it started' },
  ],
  paths: {
    '/healthz': { get: { summary: 'Liveness check', tags: ['Session'], responses: { 200: { description: 'ok', content: { 'text/plain': { schema: { type: 'string', example: 'ok' } } } } } } },
    '/api/me': list('Current user and mode', 'Session', 'The signed-in email (from oauth2-proxy), `readwrite` or `readonly`, and the Kubernetes version.', { $ref: '#/components/schemas/Me' }),
    '/api/overview': list('Cluster health', 'Read', 'Health state (`healthy`, `degraded`, `critical`), open issues, node and pod counts, capacity and a summary per node.', { $ref: '#/components/schemas/Overview' }),
    '/api/nodes': list('Nodes', 'Read', 'Ready state, pressure, CPU and memory against allocatable, pod counts, taints and GPU count.', { type: 'object', properties: { metrics: { type: 'boolean' }, items: { type: 'array', items: { type: 'object' } } } }),
    '/api/namespaces': list('Namespace names', 'Read', 'Sorted list of namespace names.', { type: 'array', items: { type: 'string' } }),
    '/api/pods': list('Pods', 'Read', 'All pods, or one namespace. `cpu` and `memory` are null without metrics-server.', { type: 'object', properties: { metrics: { type: 'boolean' }, items: arrOf('PodSummary') } },
      [{ name: 'namespace', in: 'query', schema: { type: 'string' }, example: 'monitoring' }]),
    '/api/pods/{namespace}/{name}': { get: { summary: 'One pod in detail', tags: ['Read'], description: 'Containers, last termination reason, resources, conditions and the latest 30 events.', parameters: [ns, pod], responses: { 200: ok('OK'), 400: err, '5XX': err } } },
    '/api/pods/{namespace}/{name}/logs': { get: { summary: 'Pod logs', tags: ['Read'], description: 'Plain text with timestamps; ANSI colour codes are removed.',
      parameters: [ns, pod,
        { name: 'container', in: 'query', schema: { type: 'string' } },
        { name: 'tail', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 5000, default: 200 }, description: 'Number of lines from the end' },
        { name: 'previous', in: 'query', schema: { type: 'boolean', default: false }, description: 'Logs of the previous container instance' }],
      responses: { 200: { description: 'Log text', content: { 'text/plain': { schema: { type: 'string' } } } }, 400: err, '5XX': err } } },
    '/api/workloads': list('Workloads', 'Read', 'Deployments, StatefulSets, DaemonSets and CronJobs with ready and desired counts and images.', arrOf('Workload')),
    '/api/events': list('Events', 'Read', 'The latest 300 events, newest first.', arrOf('Event'),
      [{ name: 'type', in: 'query', schema: { type: 'string', enum: ['Warning'] }, description: 'Only warnings' }]),
    '/api/services': list('LoadBalancer and NodePort services', 'Read', 'Sorted by external address. `urls` lists a browser link per external address when the service has a web port.', { type: 'array', items: { type: 'object' } }),
    '/api/services/health': list('Service health', 'Read', 'Per `namespace/name`: `state` (`up`, `partial`, `down` or `restricted`, meaning the probe failed, the service has ready backends and a NetworkPolicy shields them from this console; a service with no ready backends is `down`), each TCP port with its connect time, and the soonest certificate expiry (`cert.days`) for ports 443 and 8443. Probed from the pod on the external address, cached for 30 seconds.', { type: 'object' }),
    '/api/search': list('Search', 'Read', 'Pods, workloads, services, nodes and volume claims whose name, namespace or address contains `q` (at least 2 characters). Up to 30 results; `path` and `q` say which page shows the item.', { type: 'array', items: { type: 'object' } },
      [{ name: 'q', in: 'query', required: true, schema: { type: 'string', minLength: 2 }, description: 'Text to look for' }]),
    '/api/storage': list('Storage', 'Read', 'PersistentVolumeClaims, volume phases and storage classes.', { type: 'object' }),
    '/api/audit': list('Audit log', 'Audit', 'Up to 300 most recent actions and kubectl commands, newest first. Stored on a volume (`AUDIT_FILE`), so it survives restarts; every entry is also written to the pod log.', arrOf('AuditEntry')),
    '/api/actions': { post: { summary: 'Run an action', tags: ['Write'],
      description: 'One of: `restart` (Deployment, StatefulSet or DaemonSet), `scale` (Deployment or StatefulSet, 0 to 50), `delete-pod`, `cordon` (a node), `suspend-cron`, `run-cron`.',
      requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/Action' }, examples: {
        restart: { summary: 'Restart a Deployment', value: { action: 'restart', kind: 'Deployment', namespace: 'cluster-admin', name: 'cluster-admin' } },
        scale: { summary: 'Scale a Deployment', value: { action: 'scale', kind: 'Deployment', namespace: 'default', name: 'example', replicas: 2 } },
        deletePod: { summary: 'Delete a pod', value: { action: 'delete-pod', namespace: 'default', name: 'example-abc12' } },
        cordon: { summary: 'Cordon a node', value: { action: 'cordon', name: 'turing-one', cordon: true } },
        suspend: { summary: 'Suspend a CronJob', value: { action: 'suspend-cron', namespace: 'default', name: 'nightly', suspend: true } },
        run: { summary: 'Run a CronJob now', value: { action: 'run-cron', namespace: 'default', name: 'nightly' } },
      } } } },
      responses: { 200: ok('Done', { type: 'object', properties: { ok: { type: 'boolean' } } }), 400: err, 403: err, 415: err, '5XX': err } } },
    '/api/kubectl': { post: { summary: 'Run a kubectl command', tags: ['Write'],
      description: 'Runs `kubectl` in the cluster with the console\'s ServiceAccount. Write the arguments only, without the leading `kubectl`. Recorded in the audit log.',
      requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['command'], properties: {
        command: { type: 'string', maxLength: 4000, example: 'get nodes -o wide' }, stdin: { type: 'string', description: 'Optional input, for example a manifest for `apply -f -`' } } } } } },
      responses: { 200: ok('Result', { type: 'object', description: 'Output and exit status of the command' }), 400: err, 403: err, 415: err, '5XX': err } } },
  },
  components: {
    schemas: {
      Error: { type: 'object', properties: { error: { type: 'string' } } },
      Me: { type: 'object', properties: { user: { type: 'string', example: 'admin@localhost' }, mode: { type: 'string', enum: ['readwrite', 'readonly'] }, kubernetes: { type: 'string', nullable: true, example: 'v1.37.2+k3s1' } } },
      Overview: { type: 'object', properties: {
        state: { type: 'string', enum: ['healthy', 'degraded', 'critical'] },
        issues: { type: 'array', items: { type: 'object', properties: { severity: { type: 'string', enum: ['warning', 'critical'] }, kind: { type: 'string' }, name: { type: 'string' }, message: { type: 'string' } } } },
        apiServer: { type: 'boolean' },
        nodes: { type: 'object', properties: { total: { type: 'integer' }, ready: { type: 'integer' }, cordoned: { type: 'integer' } } },
        pods: { type: 'object' }, workloads: { type: 'object' }, warnings: { type: 'object', properties: { lastHour: { type: 'integer' } } },
        capacity: { type: 'object', nullable: true }, nodeList: { type: 'array', items: { type: 'object' } } } },
      PodSummary: { type: 'object', properties: {
        namespace: { type: 'string' }, name: { type: 'string' }, node: { type: 'string' }, phase: { type: 'string' }, status: { type: 'string', example: 'Running' },
        ready: { type: 'string', example: '1/1' }, restarts: { type: 'integer' }, age: { type: 'integer', description: 'Seconds' }, ip: { type: 'string' }, owner: { type: 'string' },
        cpu: { type: 'number', nullable: true, description: 'Cores' }, memory: { type: 'number', nullable: true, description: 'Bytes' } } },
      Workload: { type: 'object', properties: {
        kind: { type: 'string', enum: ['Deployment', 'StatefulSet', 'DaemonSet', 'CronJob'] }, namespace: { type: 'string' }, name: { type: 'string' },
        desired: { type: 'integer' }, ready: { type: 'integer' }, updated: { type: 'integer' }, images: { type: 'array', items: { type: 'string' } },
        age: { type: 'integer' }, scalable: { type: 'boolean' }, schedule: { type: 'string' }, suspended: { type: 'boolean' } } },
      Event: { type: 'object', properties: { type: { type: 'string' }, reason: { type: 'string' }, message: { type: 'string' }, count: { type: 'integer' }, namespace: { type: 'string' }, object: { type: 'string' }, age: { type: 'integer' } } },
      AuditEntry: { type: 'object', properties: { time: { type: 'string', format: 'date-time' }, user: { type: 'string' }, action: { type: 'string', enum: ['action', 'kubectl'] }, detail: { type: 'string' }, ok: { type: 'boolean' } } },
      Action: { type: 'object', required: ['action', 'name'], properties: {
        action: { type: 'string', enum: ['restart', 'scale', 'delete-pod', 'cordon', 'suspend-cron', 'run-cron'] },
        kind: { type: 'string', enum: ['Deployment', 'StatefulSet', 'DaemonSet'], description: 'For restart and scale' },
        namespace: { type: 'string', description: 'Not used for cordon' }, name: { type: 'string' },
        replicas: { type: 'integer', minimum: 0, maximum: 50, description: 'For scale' },
        cordon: { type: 'boolean', description: 'For cordon: true cordons, false uncordons' },
        suspend: { type: 'boolean', description: 'For suspend-cron: true suspends, false resumes' } } },
    },
  },
};
