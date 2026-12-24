# Cluster Admin

A web console for the cluster: health at a glance, pod and node status, log viewing, common actions, and a `kubectl` prompt.
Angular front end, a small Node API behind it, deployed as one pod. Sign-in goes through Keycloak (same oauth2-proxy pattern as the
other apps), and every change is written to an audit log.

## Pages

| Page | What it shows | Actions |
|---|---|---|
| **Overview** | Health banner (healthy / degraded / critical), open issues, nodes ready, pods by status, warnings in the last hour, CPU and memory gauges, a card per node, pods with the most restarts | Links into the other pages |
| **Nodes** | Status, pressure conditions, role, arch, GPU, CPU and memory use against allocatable, pod count, kubelet version, taints | Cordon / uncordon |
| **Pods** | Filter by name, node, owner or namespace; "problems only"; sortable columns; per-pod CPU and memory. Click a pod for containers, last termination reason, resources and events | Log viewer (container, tail, previous, live follow, copy), delete pod |
| **Workloads** | Deployments, StatefulSets, DaemonSets and CronJobs with ready/desired counts and images | Rolling restart, scale up/down, run a CronJob now, suspend/resume |
| **Events** | Warnings or all events, searchable | |
| **Network** | LoadBalancer and NodePort services sorted by external address (a quick MetalLB map) | |
| **Storage** | PVCs with status, size and class, volume phases, storage classes | |
| **kubectl** | A prompt that runs kubectl in the cluster. History (↑/↓), Tab completion, quick buttons, stdin box for `apply -f -`, copy / save the session | |
| **Audit log** | Who ran what and whether it worked | |

The page header has an auto-refresh selector (off, 5, 10, 30 or 60 s). The first line of the health banner is computed from node
readiness, node pressure, pods that are not running (with a grace period for new pods), workloads below their desired replicas,
unbound PVCs and the API server's `/readyz`.

## The kubectl prompt

- It runs the real `kubectl` binary with the pod's ServiceAccount, so **RBAC is the limit**, not the app. See *Permissions*.
- There is no shell. The line is split into arguments in the server, so `;`, `&&`, `$(...)` and redirects do nothing.
  After a pipe, only `grep` (`-i`, `-v`), `head`, `tail`, `sort` and `wc -l` are understood, and they run inside the server.
- Blocked: `--as`, `--token`, `--kubeconfig`, `--server` and other flags that change identity or target, plus `edit`, `attach`,
  `port-forward`, `proxy`, `cp`, `debug`, `config`, `-w/--watch`, `logs -f` and interactive `exec -it`.
- 60 s time limit, 1 MiB of output.
- With `ADMIN_MODE=readonly` only `get`, `describe`, `logs`, `top`, `events`, `explain`, `api-resources`, `version`, `cluster-info`,
  `diff` and `auth can-i` run.

## Permissions

| Binding | Grants |
|---|---|
| `view` (built-in) | Read most namespaced resources. **Secrets are not included.** |
| `cluster-admin-console-reader` | Read nodes, PVs, storage classes, CRDs and `metrics.k8s.io` |
| `cluster-admin-console-writer` | Delete pods, create evictions and `pods/exec`, patch nodes, patch/update Deployments, StatefulSets and DaemonSets and their scale, create/delete Jobs, patch CronJobs |

No Secrets, no RBAC objects, no namespaces, and no creating new kinds of resource, so `kubectl apply` works only for patching the
objects above. To make the console view-only, set `ADMIN_MODE=readonly` and delete the writer binding.

The browser can only send `application/json` POSTs (anything else gets 415), which blocks cross-site form posts.

## Layout

| Path | Purpose |
|---|---|
| `frontend/` | Angular app (standalone components, signals, lazy routes). `npm start` runs it on :4200 |
| `server/` | Express API: `k8s.js` (API client), `kubectl.js` (command runner and guards), `server.js` (routes, audit log, serves the built UI) |
| `Dockerfile`, `build.sh` | Multi-stage build; `build.sh` builds for arm64 and pushes to the in-cluster registry |
| `cluster-admin.yaml` | Namespace, ServiceAccount, RBAC, Deployment, Service, NetworkPolicy |
| `sso.yaml` | Keycloak oauth2-proxy and the LoadBalancer at `10.0.0.205` |

## Deploy

1. **Build and push the image** (from the workstation; needs Docker with buildx and the registry login in its Secret):

   ```
   ./build.sh            # prints the tag it pushed, e.g. 20261224-abc1234
   ```

2. **Apply the manifests**, then give the namespace its registry pull secret:

   ```
   kubectl apply -f cluster-admin.yaml
   ../docker-registry/pull-secret.sh cluster-admin
   kubectl -n cluster-admin set image deploy/cluster-admin cluster-admin=localhost:30500/cluster-admin:<tag>
   ```

3. **Sign-in.** Create a confidential Keycloak client `cluster-admin` in realm `homelab` with redirect URI
   `http://10.0.0.205/oauth2/callback` (see [`../keycloak/README.md`](../keycloak/README.md)), then create the proxy Secret
   (never in git) and apply:

   ```
   kubectl -n cluster-admin create secret generic oauth2-proxy \
     --from-literal=client-secret=<keycloak client secret> --from-literal=cookie-secret="$(openssl rand -hex 16)"
   kubectl apply -f sso.yaml
   ```

   Open `http://10.0.0.205`. Until sso.yaml is applied, reach the app with
   `kubectl -n cluster-admin port-forward svc/cluster-admin 8080:80` (no sign-in on that path, and the audit log shows `anonymous`).

## Develop locally

```
kubectl proxy --port 8001 &
cd server && npm install && K8S_API=http://127.0.0.1:8001 PORT=8099 node server.js     # API
cd frontend && npm install && npm start                                              # UI on :4200 (set a proxy for /api, or build and copy to server/public)
```

The `kubectl` page needs a kubeconfig in local development (`KUBECONFIG_DEV=/path/to/config`). Do that only on a machine you trust,
because the page then runs with that identity.

## Notes

- The audit log is in memory (last 300 entries) and in the pod log as JSON lines (`kubectl -n cluster-admin logs deploy/cluster-admin | grep audit`).
- The image is arm64 only; the Deployment keeps it off `latte-panda` (amd64, unreliable pulls) and `turing-six` (busy GPU node).
- Pod CPU and memory come from metrics-server; if it is down the gauges show a note and the tables show dashes.
