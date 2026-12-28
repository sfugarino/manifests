# Cluster Admin

A web console for the k3s cluster: health at a glance, node and pod status, a log viewer, common day-to-day actions, and a
`kubectl` prompt. It is an Angular front end with a small Node API behind it, deployed as a single pod. Sign-in goes through
Keycloak (the same oauth2-proxy pattern as the other apps), and every change is written to an audit log.

![Cluster overview](SCREENSHOTS/overview.png)

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [How it works](#how-it-works)
- [Search and filters](#search-and-filters)
- [The kubectl prompt](#the-kubectl-prompt)
- [API and Swagger UI](#api-and-swagger-ui)
- [Permissions and safety](#permissions-and-safety)
- [Directory layout](#directory-layout)
- [Deploy](#deploy)
- [Update the app](#update-the-app)
- [Develop locally](#develop-locally)
- [Configuration](#configuration)
- [Troubleshooting](#troubleshooting)

## Features

| Page | What it shows | Actions |
|---|---|---|
| **Overview** | Health banner (healthy, degraded or critical) and the list of open issues; nodes ready; pods healthy; warning events in the last hour; cluster CPU and memory gauges; pods by status; pods with the most restarts; a card per node | Links through to the other pages |
| **Nodes** | Filter box and "not ready or cordoned"; ready state, pressure conditions, role, architecture, GPU badge, CPU and memory against allocatable, pod count, kubelet version, taints | Cordon and uncordon |
| **Pods** | Search by name, node, owner or status; namespace and node filters; "problems only" and "restarted"; sortable columns; per-pod CPU and memory. Click a pod for its containers, last termination reason, resources and events | Log viewer (choose container, 100 to 2000 lines, previous container, live follow, copy), delete pod |
| **Workloads** | Deployments, StatefulSets, DaemonSets and CronJobs with ready and desired counts and images; "not ready only" filter | Rolling restart, scale up or down, run a CronJob now, suspend or resume a CronJob |
| **Events** | Warnings or all events (latest 300), searchable | |
| **Network** | LoadBalancer and NodePort services sorted by external address, linked to the service, with a reachability check per service and certificate expiry for HTTPS ports; filter box and "down or expiring" | |
| **Storage** | PersistentVolumeClaims with status, size, class and volume, with a filter box and "not bound only"; volume phases; storage classes | |
| **kubectl** | A command prompt that runs kubectl in the cluster, with history, Tab completion, one-click snippets, a stdin box and session export | |
| **Audit log** | Who ran which action or command, when, and whether it worked | |

### Search and filters

The box at the top of every page searches pods, workloads, services, nodes and volume claims across the whole cluster by name,
namespace or address. Press `/` (or `Ctrl+K`) to focus it, `↑` `↓` to choose and `Enter` to go. A pod result opens its detail panel.
Every list page also has its own filter box. A search result opens its page already filtered (for example `/pods?q=grafana`), and you can bookmark or share such a link. Typing in a page's own filter box does not change the address.

Every page refreshes itself. The selector at the top right sets the interval (off, 5, 10, 30 or 60 seconds), and **Refresh**
fetches immediately. The light or dark theme follows the browser's setting.

### How "healthy" is decided

The banner on the Overview is computed on the server from:

- node readiness and node pressure conditions (memory, disk, PID, network)
- pods that are not running, with a grace period for pods that are still starting (5 minutes for init and container creation, 2 minutes for pending)
- Deployments, StatefulSets and DaemonSets with fewer ready replicas than they want
- PersistentVolumeClaims that are not bound
- the API server's own `/readyz` check

Any critical item (a NotReady node, a crash-looping or failed pod, a workload with zero ready replicas, an unready API server) turns
the banner red. Warnings turn it amber.

## Screenshots

### Nodes

Capacity and scheduling state for every node, with usage bars, taints and a cordon button.

![Nodes](SCREENSHOTS/nodes.png)

### Pods

Filter by text, namespace, node, problems or restarts, and sort any column. Click a row for details.

![Pods](SCREENSHOTS/pods.png)

### Pod details and logs

The side panel shows status, node, owner, containers (with the last termination reason) and events, followed by the log viewer.
The logs have ANSI colour codes removed so they read cleanly.

![Pod details](SCREENSHOTS/pod-details.png)

### Workloads

Restart a rollout, scale replicas up or down, or run a CronJob on demand. Every action asks for confirmation first.

![Workloads](SCREENSHOTS/workloads.png)

### Network

Every LoadBalancer and NodePort Service, sorted by external address. Addresses are links to the service, using the gateway
hostname where the service sits behind one. **Status** is a TCP connect from the console to each port, and **Certificate** is the days left on
HTTPS ports (amber under 14, red under 3). *Policy-restricted* means a NetworkPolicy keeps the console out, so the check can't tell. Addresses are masked as `10.0.0.xxx` here.

![Network](SCREENSHOTS/network.png)

### Storage

Claims, volume phases and storage classes (Longhorn, local-path and static) in one place.

![Storage](SCREENSHOTS/storage.png)

### kubectl

Run real kubectl commands from the browser. The buttons above the prompt run common commands in one click.

![kubectl](SCREENSHOTS/kubectl.png)

## How it works

```
 Browser ──HTTP──▶ oauth2-proxy (LoadBalancer :80) ──▶ cluster-admin Service ──▶ Node API + Angular UI
                        │                                                         │
                  Keycloak sign-in                                     ServiceAccount token
                   (realm homelab)                                                ▼
                                                              Kubernetes API  and  kubectl
```

- **Front end** (`frontend/`): Angular with standalone components, signals and lazy-loaded routes. It is built into static files and served by the API pod.
- **API** (`server/`): Express. It reads the cluster through the Kubernetes REST API using the pod's ServiceAccount token (`k8s.js`), shapes the data for the UI (`server.js`), and runs kubectl on request (`kubectl.js`).
- **Sign-in**: an oauth2-proxy in the same namespace takes the LAN address and forwards only signed-in users. It passes the user's email on as `X-Forwarded-Email`, which the audit log records.
- **Metrics**: CPU and memory come from metrics-server. If it is down, the gauges show a note and the tables show dashes instead of failing.

## The kubectl prompt

- It runs the real `kubectl` binary with the pod's ServiceAccount, so **RBAC is the limit**, not the app. See [Permissions and safety](#permissions-and-safety).
- There is **no shell**. The line is split into arguments on the server, so `;`, `&&`, `$(...)` and redirects do nothing.
- After a pipe, only `grep` (`-i`, `-v`), `head`, `tail`, `sort` and `wc -l` are understood. They run inside the server.
- **Keyboard:** `↑` and `↓` walk the history (last 100 commands, kept in the browser), `Tab` completes verbs and resource names, `Ctrl+L` clears the screen.
- **stdin:** the `stdin` button opens a box whose text is passed to kubectl, for example for `apply -f -`.
- **Export:** *Copy* puts the whole session on the clipboard and *Save* downloads it as a text file.
- Limits: 60 seconds per command and 1 MiB of output.

**Blocked on purpose:**

| Blocked | Why |
|---|---|
| `--as`, `--as-group`, `--token`, `--kubeconfig`, `--server`, `--context` and other identity or target flags | The console must always act as its own ServiceAccount |
| `edit`, `attach`, `port-forward`, `proxy`, `cp`, `debug`, `config`, `plugin` | Interactive or not useful in a browser |
| `-w` / `--watch`, `logs -f` | The pages already refresh; use the Pods log viewer to follow logs |
| `exec -it`, `exec --stdin`, `exec --tty` | No interactive terminal. `exec POD -- ls /` works |

With `ADMIN_MODE=readonly`, only `get`, `describe`, `logs`, `top`, `events`, `explain`, `api-resources`, `api-versions`, `version`,
`cluster-info`, `diff` and `auth can-i` run.

Useful examples:

```
get pods -A | grep -v Running
top pods -A --sort-by=memory | head -n 15
describe node turing-six
get events -A --field-selector type=Warning --sort-by=.lastTimestamp | tail -n 20
rollout restart deployment/open-webui -n open-webui
auth can-i delete pods -A
```

## API and Swagger UI

The console's API is documented with OpenAPI and a self-hosted Swagger UI (no CDN, so it works offline):

| Address | What |
|---|---|
| `http://<console-ip>/api/docs` | Swagger UI. Sign in through Keycloak first, then open it |
| `http://<console-ip>/api/openapi.json` | The raw OpenAPI 3 description |

`<console-ip>` stands for the LoadBalancer address set in `sso.yaml`.

Click **Try it out** on an operation to call it with your sign-in. This is live: the POST operations (`/api/actions`, `/api/kubectl`)
really restart, scale and delete, and are written to the audit log under your email. The spec is `server/openapi.js`; update it when
you add a route to `server.js`.

## Permissions and safety

The ServiceAccount `cluster-admin` (namespace `cluster-admin`) has three bindings, all defined in `cluster-admin.yaml`:

| Binding | Grants |
|---|---|
| `view` (the built-in ClusterRole) | Read most namespaced resources. **Secrets are not included.** |
| `cluster-admin-console-reader` | Read nodes, PersistentVolumes, storage classes, CSI nodes, volume attachments, CRDs and `metrics.k8s.io` |
| `cluster-admin-console-writer` | Delete pods; create evictions and `pods/exec`; patch nodes; patch and update Deployments, StatefulSets and DaemonSets and their scale; create and delete Jobs; patch CronJobs |

There is **no access to Secrets, RBAC objects or namespaces**, and no way to create new kinds of resource, so `kubectl apply` works
only on objects the writer role can already patch.

Other protections:

- **Read-only mode.** Set `ADMIN_MODE=readonly` and delete the writer binding for a view-only console.
- **Confirmation dialogs** for every action in the UI (delete, scale, restart, cordon, run).
- **CSRF.** The API only accepts `application/json` for POST requests, which browsers cannot send cross-site without a preflight, so other content types get `415`.
- **Audit log.** The last 300 actions and commands are shown on the *Audit log* page. Each entry is appended to `/data/audit.jsonl` on a 1 GiB Longhorn volume (`cluster-admin-audit`, set with `AUDIT_FILE`) and reloaded at start-up, so the log survives a restart. Every entry is also printed to the pod log as a JSON line. Because that volume is ReadWriteOnce, the Deployment uses the `Recreate` strategy: an update briefly takes the console down.
  ```
  kubectl -n cluster-admin logs deploy/cluster-admin | grep audit
  ```
- **Hardened pod.** Runs as a non-root user with a read-only root filesystem, all capabilities dropped and the runtime-default seccomp profile. Only `/tmp` is writable.
- **Network.** A NetworkPolicy lets only the oauth2-proxy pods reach the app. (Policies are not enforced on `turing-six`; the Deployment keeps the pod off that node.)
- **Sign-in.** Only the emails listed in the `oauth2-proxy-allowed-emails` ConfigMap (`sso.yaml`) get in.

> The console is a powerful tool. Anyone who can sign in can restart workloads and delete pods across the whole cluster. Keep the
> allowed-emails list short, and note that the LAN uses plain HTTP, so the session cookie is not marked `Secure`.

## Directory layout

| Path | Purpose |
|---|---|
| `frontend/` | The Angular app. `src/app/pages/` has one file per page; `core.ts` holds the API client, refresh logic and pipes; `ui.ts` has the shared icon, chip, gauge and header components; `search.ts` is the header search box; `styles.css` is the design system |
| `server/` | The Node API. `server.js` (routes, health logic, audit log, static files), `health.js` (service reachability and certificate checks), `openapi.js` (API description for Swagger UI), `k8s.js` (Kubernetes REST client), `kubectl.js` (command runner and guards) |
| `Dockerfile` | Multi-stage build: Angular build, then a small Node image with kubectl added (checksum verified) |
| `build.sh` | Builds the arm64 image and pushes it to the in-cluster registry through a temporary port-forward |
| `cluster-admin.yaml` | Namespace, ServiceAccount, RBAC, Deployment, Service and NetworkPolicy |
| `sso.yaml` | The Keycloak oauth2-proxy, its allowed-emails ConfigMap and the LoadBalancer at `<console-ip>` |
| `ARCHITECTURE.md` | Request path, caching, health checks, search, permissions and release flow |
| `SCREENSHOTS/` | Images used in this README |

## Deploy

Prerequisites: Docker with buildx on the workstation, `kubectl` access to the cluster, the private registry running
([`../docker-registry/`](../docker-registry/)) and Keycloak ([`../keycloak/`](../keycloak/)).

1. **Build and push the image.** The image is arm64 only. The script reads the registry login from its Secret and passes it over stdin, using a throwaway Docker config so your credential helper is not involved.

   ```
   ./build.sh                 # tag defaults to <date>-<git short sha>
   ./build.sh my-tag          # or choose one
   ```

2. **Apply the manifest and give the namespace its registry pull secret.**

   ```
   kubectl apply -f cluster-admin.yaml
   ../docker-registry/pull-secret.sh cluster-admin
   ```

   The Deployment's image line in `cluster-admin.yaml` names the tag to run.

3. **Create the Keycloak client** `cluster-admin` in realm `homelab`: confidential, standard flow only, PKCE `S256`, redirect URI
   `http://<console-ip>/oauth2/callback`. See [`../keycloak/README.md`](../keycloak/README.md).

4. **Create the proxy Secret** (never committed) and apply the sign-in manifest:

   ```
   kubectl -n cluster-admin create secret generic oauth2-proxy \
     --from-literal=client-secret=<keycloak client secret> \
     --from-literal=cookie-secret="$(openssl rand -hex 16)"
   kubectl apply -f sso.yaml
   ```

5. **Open** `http://<console-ip>` and sign in. Use a private window the first time if other apps' cookies cause a redirect loop.

Without sign-in (for example before step 4), reach the app directly. There is no authentication on this path, and the audit log
shows `anonymous`:

```
kubectl -n cluster-admin port-forward svc/cluster-admin 8080:80
```

## Update the app

Always use a **new image tag** when you change code. The Deployment uses `imagePullPolicy: IfNotPresent`, so re-pushing the same
tag leaves nodes running the cached image, and an unchanged tag in the manifest does not trigger a rollout.

```
./build.sh 20261224-fix1
sed -i 's#cluster-admin:[^ ]*#cluster-admin:20261224-fix1#' cluster-admin.yaml     # or edit the image line
kubectl apply -f cluster-admin.yaml
kubectl -n cluster-admin rollout status deploy/cluster-admin
```

Commit the new tag so the manifest matches what is running.

## Develop locally

```
kubectl proxy --port 8001 &

# API (serves ./public if present)
cd server && npm install
K8S_API=http://127.0.0.1:8001 PORT=8099 node server.js

# UI with live reload on :4200
cd frontend && npm install && npm start
```

To test the built UI against the local API, run `npm run build` in `frontend/` and copy `dist/frontend/browser` to `server/public`
(that folder is git-ignored).

The `kubectl` page needs a kubeconfig in local development (`KUBECONFIG_DEV=/path/to/config`). Only do that on a machine you trust,
because the page then runs with that identity, not the ServiceAccount's.

## Configuration

Set these as environment variables on the Deployment in `cluster-admin.yaml`.

| Variable | Default | Meaning |
|---|---|---|
| `ADMIN_MODE` | `readwrite` | `readonly` disables every action and all write commands |
| `KUBECTL_TIMEOUT_MS` | `60000` | Time limit for one kubectl command |
| `PORT` | `8080` | Port the API listens on |
| `K8S_API` | (unset) | Local development only: base URL of `kubectl proxy`. In the cluster the service account token and CA are used |
| `KUBECONFIG_DEV` | (unset) | Local development only: kubeconfig for the kubectl page |

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| Redirect loop or "too many redirects" at sign-in | Stale cookies from another app on the same host. Use a private window or clear cookies for the address |
| `403 Forbidden` after sign-in | The email is not in `oauth2-proxy-allowed-emails` (`sso.yaml`) |
| Pod stuck in `ImagePullBackOff` | The namespace lacks the registry pull secret (`../docker-registry/pull-secret.sh cluster-admin`), or the tag in the manifest was never pushed |
| Code change has no effect after a deploy | The image tag did not change. Build with a new tag (see [Update the app](#update-the-app)) |
| Buttons say "console is read-only" | `ADMIN_MODE=readonly` is set. Change it to `readwrite` and make sure the writer binding exists |
| An action fails with `Forbidden` | The ServiceAccount lacks that permission. This is RBAC working as designed; extend `cluster-admin-console-writer` only if you really want it |
| CPU and memory show dashes | metrics-server is not answering. Check `kubectl top nodes` |
| Logs panel shows an error for a container that has not started | Pods in `ContainerCreating` have no logs yet. Wait, or look at the Events section of the pod panel |
