# KEDA

KEDA 2.19.0 (Helm chart `keda-2.19.0`, release `keda`), namespace `keda`. It scales workloads on events and
metrics (Prometheus queries, queue lengths, cron and many more) by creating and driving a Horizontal Pod
Autoscaler, and it can scale a workload to zero. **This directory holds no manifests.** KEDA is already running,
but nothing in this repo installs it, so this README records what is deployed.

**Nothing uses it yet.** The cluster has no `ScaledObject`, `ScaledJob` or `TriggerAuthentication`, and no
`HorizontalPodAutoscaler` at all.

## What is deployed

| Component | Notes |
|---|---|
| `keda-operator` | The controller; runs on `latte-panda` |
| `keda-operator-metrics-apiserver` | Serves `external.metrics.k8s.io` to the HPA; on `turing-eight` |
| `keda-admission-webhooks` | Validates KEDA objects when you create them; on `turing-two` |
| Helm release | `keda`, revision 1, installed 2026-05-31, **no user values** (chart defaults) |
| API services | `v1alpha1.keda.sh`, `v1alpha1.eventing.keda.sh` and `v1beta1.external.metrics.k8s.io`, all available |
| CRDs | `ScaledObject`, `ScaledJob`, `TriggerAuthentication`, `ClusterTriggerAuthentication`, `CloudEventSource`, `ClusterCloudEventSource` |

Each component has one replica. The webhook must be up to create or change any KEDA object, and the metrics
server must be up for scaling decisions, so a node outage on either pauses scaling until the pod moves.

## Install

```bash
helm repo add kedacore https://kedacore.github.io/charts
helm repo update
helm install keda kedacore/keda --version 2.19.0 -n keda --create-namespace
```

I haven't confirmed these are the commands that were used originally, but the release has no user values, so
the chart defaults are what's running.

## Using it

A `ScaledObject` points at a Deployment (or StatefulSet) in its own namespace and lists triggers. Prometheus is
in the cluster, so a Prometheus trigger is the likely first use. This example is **untested**; the replica
bounds, query and threshold are placeholders:

```yaml
apiVersion: keda.sh/v1alpha1
kind: ScaledObject
metadata:
  name: example
  namespace: <namespace>
spec:
  scaleTargetRef:
    name: <deployment>
  minReplicaCount: 1          # 0 scales to zero when the trigger is idle
  maxReplicaCount: 3
  triggers:
  - type: prometheus
    metadata:
      serverAddress: http://prometeus-stack-kube-prome-prometheus.monitoring:9090
      query: sum(rate(http_requests_total{namespace="<namespace>"}[2m]))
      threshold: "10"
```

Things to know before using it here:

- **Stateful and GPU apps.** Don't scale a workload that owns a ReadWriteOnce volume above one replica (MinIO,
  Postgres, Vault, the registry and similar), and be careful with the GPU apps on `turing-six` and
  `turing-five`, whose GPUs are time-sliced. KEDA only changes the replica count; it doesn't check any of that.
- **Scaling to zero.** A workload at zero has no pod to answer requests, so a LoadBalancer Service in front of it
  fails until KEDA scales it back up. KEDA's HTTP add-on handles that case; this install doesn't include it.
- **Prometheus data isn't persistent** (see `../prometheus/README.md`), so a Prometheus restart empties the
  history a trigger's query sees.
- The Kubernetes MCP server has read access to `keda.sh` resources (`../mcp/README.md`).

```bash
kubectl get scaledobject,scaledjob,triggerauthentication -A
kubectl get hpa -A                                    # KEDA creates one HPA per ScaledObject
kubectl -n keda logs deploy/keda-operator
```

## Checked (2026-12-23)

- The three Deployments are running and the three API services are available.
- Not checked: creating a `ScaledObject`, or whether Prometheus scrapes KEDA's own metrics.
