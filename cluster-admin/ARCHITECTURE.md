# Cluster Admin: architecture

How a request travels through the console, where each piece lives, and what is cached or stored. For setup and day-to-day
use see [README.md](README.md).

## Request path

```mermaid
flowchart LR
  B[Browser] -->|HTTP, LAN address| LB[MetalLB LoadBalancer<br/>cluster-admin-portal]
  LB --> OP[oauth2-proxy<br/>allowed-emails ConfigMap]
  OP -.->|sign-in redirect| KC[Keycloak<br/>realm homelab]
  OP -->|X-Forwarded-Email| API[cluster-admin pod<br/>Express API + Angular files]
  API -->|ServiceAccount token| K8S[Kubernetes API]
  API -->|metrics.k8s.io| MS[metrics-server]
  API -->|kubectl child process| K8S
  API -->|TCP / TLS connect| SVC[LoadBalancer addresses<br/>of the other apps]
  API -->|append| PVC[(Longhorn volume<br/>audit.jsonl)]
```

- Only the oauth2-proxy pods may reach the API pod (NetworkPolicy `cluster-admin-ingress`). Nothing else exposes port 8080.
- The proxy passes the signed-in email on as `X-Forwarded-Email`. The API records it in the audit log and shows it in the sidebar.
- The API pod's egress is open, so it can reach every Service address to run the health checks.

## One pod, two halves

| Part | Where | Role |
|---|---|---|
| Angular front end | `frontend/`, built into `server/public` by the Dockerfile | Pages, filters, the header search. It only talks to `/api/*` and holds no credentials |
| Node API | `server/` | Reads the cluster, shapes the data, runs actions and kubectl, keeps the audit log, serves the static files |

Data flows one way: the browser polls (`livePoll` in `core.ts`, one shared timer, default 10 s), the API answers from the
Kubernetes API, and nothing is pushed.

## The API

| File | Responsibility |
|---|---|
| `server.js` | Routes. Each read route combines several Kubernetes lists into the shape a page needs (for example `/api/overview` computes the health banner) |
| `k8s.js` | Minimal Kubernetes REST client. `cached(path, ttl)` keeps each list for 3 seconds by default, so one page refresh does not fan out into dozens of API calls. `clearCache()` runs after every write |
| `health.js` | Service reachability and TLS certificate expiry (below) |
| `kubectl.js` | Runs `kubectl` for the terminal page after rejecting identity flags (`--as`, `--token`, `--kubeconfig` and similar) |
| `openapi.js` | The OpenAPI description behind Swagger UI at `/api/docs` |

### Service health checks

`GET /api/services/health` probes every TCP port of each LoadBalancer and NodePort Service from inside the pod:

1. Connect to the Service's external address (its cluster IP when it has none), 2.5 second timeout, 24 probes at a time.
2. On ports 443 and 8443 finish a TLS handshake and read the certificate's expiry date. The certificate is not verified:
   the goal is the expiry date, not trust.
3. For Services behind a Gateway API gateway the handshake sends the gateway's hostname as SNI.
4. Results are cached for 30 seconds and shared by every open browser.

A Service is `up` (all ports connect), `partial`, `down` or `restricted`. **Restricted** means the probe failed and an ingress
NetworkPolicy in that namespace selects the Service's pods and the Service has at least one ready endpoint: the console is deliberately not allowed through (Ollama, ComfyUI,
Longhorn UI and the Kubernetes MCP server), so a failure says nothing about the service. A Service with no ready endpoints is always `down`. The policies were not loosened for this.

### Global search

`GET /api/search?q=` matches pods, workloads, services, nodes and volume claims by name, namespace or address (at least two
characters, at most 30 results) from the same cached lists. The header box (`search.ts`, focus with `/` or `Ctrl+K`)
navigates to the page that lists the match with `?q=` set, and for pods `?show=namespace/name`, which opens the detail drawer.
Nodes, Pods, Workloads, Events, Network and Storage read `?q=` when the page opens, so those links also work as bookmarks. Typing in a page's own filter box does not update the address.

## Permissions

Three ClusterRoles are bound to the `cluster-admin` ServiceAccount (details in the README):

- **View** (Kubernetes' built-in `view` role, `cluster-admin-console-view`): namespaced reads such as pods, services, events and workloads. It excludes Secrets.
- **Reader** (`cluster-admin-console-reader`): what `view` lacks: nodes, volumes, storage classes, CRDs, metrics, Gateways and NetworkPolicies.
- **Writer** (`cluster-admin-console-writer`): delete pods, evict, exec, patch nodes and workloads, create and delete Jobs, patch CronJobs. Remove its binding and set
  `ADMIN_MODE=readonly` for a view-only console.

Every action and kubectl command is appended to `/data/audit.jsonl` (1 GiB Longhorn volume `cluster-admin-audit`) and printed to
the pod log. The last 300 entries are reloaded at start-up. The volume is ReadWriteOnce, so the Deployment uses `Recreate`.

## Build and release

`build.sh <tag>` builds the arm64 image (Angular build, then a small Node image with kubectl) and pushes it to the in-cluster registry
through a temporary port-forward. Nodes pull it as `localhost:30500/cluster-admin:<tag>`. Deploying is a tag change in
`cluster-admin.yaml` and `kubectl apply`. There is no CI yet.
