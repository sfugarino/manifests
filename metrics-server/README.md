# metrics-server

The Kubernetes Metrics Server, `rancher/mirrored-metrics-server:v0.9.0`, in `kube-system`. It gives
`kubectl top`, the HorizontalPodAutoscaler and tools such as the Homepage dashboard CPU and memory usage for
nodes and pods through the `metrics.k8s.io` API. **This directory holds no manifests.** k3s installs and manages
metrics-server itself, so nothing here (and no Helm release) deploys it. This README records what is running.

## How it is installed

k3s packages it as a built-in add-on. The server node applies the manifests in
`/var/lib/rancher/k3s/server/manifests/metrics-server/` at start-up, and the cluster tracks them as `Addon`
objects in `kube-system`:

| Addon | What it creates |
|---|---|
| `metrics-server-deployment` | The Deployment |
| `metrics-server-service` | Service `metrics-server` (port 443) |
| `metrics-apiservice` | The `v1beta1.metrics.k8s.io` APIService |
| `aggregated-metrics-reader`, `auth-delegator`, `auth-reader`, `resource-reader` | RBAC |

**Don't edit these objects by hand.** k3s re-applies its manifests and overwrites changes (the objects carry an
`objectset.rio.cattle.io` hash label). The version follows the k3s release, so upgrading k3s upgrades metrics-server
(see `../system-upgrade/README.md`). To change its settings you'd disable the built-in with `--disable metrics-server`
in the k3s server configuration and deploy your own copy. I haven't done that and don't know of a reason to.

## What is running

| | |
|---|---|
| Image | `rancher/mirrored-metrics-server:v0.9.0` |
| Replicas | 1, on `turing-six`, with priority class `system-node-critical` |
| Scrape interval | `--metric-resolution=15s` |
| Kubelet address | `InternalIP, ExternalIP, Hostname`, using the node status port |
| APIService | `v1beta1.metrics.k8s.io`, available, served by `kube-system/metrics-server:443` |

With one replica, metrics are unavailable while the pod moves after a node loss: `kubectl top` fails and an HPA
can't read utilisation until it comes back.

## Using it

```bash
kubectl top nodes
kubectl top pods -A --sort-by=memory
kubectl get --raw /apis/metrics.k8s.io/v1beta1/nodes
```

The numbers are an instantaneous reading, not history. For history and graphs use Prometheus and Grafana
(`../prometheus/README.md`).

Who reads it here:

- **Homepage** (`../homepage/homepage-cr.yaml`) has RBAC for `metrics.k8s.io`, for its Kubernetes widgets.
- **The Kubernetes MCP server** has read access to the metrics API (`../mcp/README.md`).
- **KEDA** doesn't use it. KEDA serves its own external metrics (`../keda/README.md`).
- No `HorizontalPodAutoscaler` exists in the cluster, so nothing scales on it today.

## Checked (2026-12-23)

- The pod is running and the APIService is available.
- `kubectl top nodes` returns CPU and memory for all 11 nodes, and `kubectl top pods -A` returns 153 pods.
- Not checked: what happens if `turing-six` goes down.
