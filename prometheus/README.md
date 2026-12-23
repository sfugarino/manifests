# Prometheus, Alertmanager and Grafana

`kube-prometheus-stack` 84.5.0 (Prometheus Operator v0.90.1), Helm release **`prometeus-stack`** (sic: that is the
release name, and every object is named after it), namespace `monitoring`.

> **Nothing here is persistent.** Prometheus, Alertmanager and Grafana all store their data in `emptyDir`
> volumes: there are no PVCs in `monitoring`. When a pod restarts or moves, its metrics history (Prometheus),
> silences (Alertmanager) and any dashboards, users or settings made in the Grafana UI (Grafana) are lost.
> Prometheus is on `turing-one` and has restarted 14 times.

## Files

| File | Purpose |
|---|---|
| `values.yaml` | A full copy of the chart's values with a few edits (below). **It is not what is installed.** |
| `clusterRole.yaml` | A `prometheus` ClusterRole and binding for the `default` ServiceAccount in `monitoring`. It looks like an older, hand-written setup. **Not applied**; the role doesn't exist in the cluster. |

`helm get values prometeus-stack -n monitoring` shows no user values (revision 2, 2026-05-09), so the release runs
on chart defaults plus anything changed on live objects. Edits in `values.yaml` compared with the 84.5.0 defaults:
`kubeControllerManager`, `kubeProxy`, `kubeSchedulerAlerting` and `kubeSchedulerRecording` set to `false` (k3s doesn't
expose those metrics), three component `enabled` flags set to `false`, and older image tags. Check a diff against
`helm show values prometheus-community/kube-prometheus-stack --version 84.5.0` before using this file for an upgrade.

## What is deployed

| Component | Notes |
|---|---|
| Prometheus | `prometheus-prometeus-stack-kube-prome-prometheus-0`, v3.9.1, 1 replica, retention 10d, on `turing-one` |
| Alertmanager | 1 replica |
| Grafana | LoadBalancer `10.0.0.244`, pinned by annotation; runs on `turing-two` |
| Operator, kube-state-metrics | 1 replica each |
| node-exporter | a DaemonSet, one pod per node (11) |

## Access

| What | Address |
|---|---|
| Grafana | `http://10.0.0.244` |
| Prometheus | `prometeus-stack-kube-prome-prometheus.monitoring:9090`, in the cluster only |
| Alertmanager | `prometeus-stack-kube-prome-alertmanager.monitoring:9093`, in the cluster only |

```bash
kubectl -n monitoring port-forward svc/prometeus-stack-kube-prome-prometheus 9090      # Prometheus UI on localhost:9090
kubectl -n monitoring get secret prometeus-stack-grafana -o jsonpath='{.data.admin-password}' | base64 -d; echo
```

The Grafana admin password is in the `prometeus-stack-grafana` Secret (user `admin`). Don't paste it into chat or git.

## What Prometheus scrapes

The Prometheus object only selects monitors labelled **`release: prometeus-stack`**, in any namespace. A
`ServiceMonitor` or `PodMonitor` without that label is silently ignored (I hit this with RabbitMQ). Currently
scraped, besides the stack's own components:

| Namespace | Monitor |
|---|---|
| `minio` | `ServiceMonitor/minio` |
| `ollama` | `ollama-exporter`, `ollama-proxy` |
| `rabbitmq-system` | `ServiceMonitor/rabbitmq`, `PodMonitor/rabbitmq-cluster-operator` |
| `tensorfold` | `tensorfold-proxy` |

Prometheus reloads its config a few minutes after a monitor is added or removed.

Grafana has Prometheus and Alertmanager datasources only; there is no Loki datasource (see `../loki/README.md`).

## Alerting

Alerts go to your phone through [ntfy](https://ntfy.sh) (set up 2026-12-23). Before this, Alertmanager's only receiver was
`"null"`, so nothing was ever delivered.

| | |
|---|---|
| Receiver | `ntfy`: a webhook to `https://ntfy.sh/<topic>?template=alertmanager`, which ntfy formats into a readable push |
| Topic | A long random name that acts as the password for the topic. It lives only in the cluster Secret `alertmanager-ntfy-config` (key `alertmanager.yaml`), **not in git** |
| Routing | Grouped by alert name and namespace; repeats every 12 hours; resolved alerts are sent too. `Watchdog`, `InfoInhibitor` and `severity=info` go to `null` on purpose. A `critical` alert suppresses the `warning` of the same name |
| Config | `values-alerting.yaml` (in git) points the Alertmanager at that Secret; `alertmanager-config.example.yaml` is the Secret's content with the topic replaced by a placeholder |

**Subscribe:** install the ntfy app on your phone, add the topic and (if it's not `ntfy.sh`) the server. Read the topic with
`kubectl -n monitoring get secret alertmanager-ntfy-config -o jsonpath='{.data.alertmanager\.yaml}' | base64 -d | grep ntfy.sh`.
Anyone who knows the topic can read and publish to it, so keep it private. ntfy.sh keeps messages for 12 hours.

**Privacy:** alerts name nodes, namespaces and pods, and they pass through the public ntfy.sh server. Self-host ntfy if that
matters.

**Rebuild the Secret** (for example on a new cluster):

```bash
TOPIC="homelab-alerts-$(openssl rand -hex 16)"; echo "$TOPIC"        # note it and subscribe
sed "s#<YOUR-SECRET-TOPIC>#$TOPIC#" alertmanager-config.example.yaml > /tmp/alertmanager.yaml
kubectl -n monitoring create secret generic alertmanager-ntfy-config --from-file=alertmanager.yaml=/tmp/alertmanager.yaml
rm /tmp/alertmanager.yaml
```

**Test:** post a fake alert (it arrives about 30 seconds later, because of the group wait):

```bash
kubectl -n monitoring run amq --rm -it --restart=Never --image=curlimages/curl -- sh -c 'curl -s -X POST -H "Content-Type: application/json" \
  http://prometeus-stack-kube-prome-alertmanager:9093/api/v2/alerts \
  -d "[{\"labels\":{\"alertname\":\"NotificationTest\",\"severity\":\"warning\"},\"annotations\":{\"summary\":\"test\"}}]"'
```

**Rules removed for k3s.** `values-alerting.yaml` turns off the kube-proxy, controller-manager, scheduler and etcd monitors and
rules. k3s doesn't expose those components and uses SQLite instead of etcd, so `KubeProxyDown`, `KubeControllerManagerDown` and
`KubeSchedulerDown` fired all the time. The change removed 17 objects (ServiceMonitors, rules, Services, ConfigMaps) and touched
nothing else.

**Phone calls (not set up).** ntfy can ring a phone for urgent alerts, but only on ntfy.sh with a **paid plan**, an account whose
number you have **verified** in the ntfy web app, and an access token. Then add a second webhook receiver for
`severity = "critical"` alerts with `?template=alertmanager&call=<your number>` on its URL and an `authorization` block with the
token (`http_config.authorization.credentials`), and keep the push receiver as well. SMS is not supported. This isn't configured:
an unauthenticated `call` request would be refused.

## Upgrading

```bash
helm repo add prometheus-community https://prometheus-community.github.io/helm-charts
helm upgrade prometeus-stack prometheus-community/kube-prometheus-stack --version 84.5.0 -n monitoring
```

The CRDs are not upgraded by Helm; apply them separately when the chart notes say so. Keep the release name
`prometeus-stack`, since the monitor label and every object name depend on it.

## Making it persistent

Add storage for Prometheus (and Grafana, if dashboards are edited in the UI), for example:

```yaml
prometheus:
  prometheusSpec:
    storageSpec:
      volumeClaimTemplate:
        spec:
          storageClassName: longhorn
          resources: {requests: {storage: 30Gi}}
grafana:
  persistence: {enabled: true, storageClassName: longhorn, size: 2Gi}
```

Longhorn volumes can follow the pod, but they have no backups yet (see `../longhorn/README.md`), and changing
the storage restarts Prometheus and drops its current history. Not applied.

## Checked (2026-12-23)

- Prometheus, Alertmanager, Grafana, the operator and kube-state-metrics are running, and Grafana returns 200.
- The Prometheus targets for RabbitMQ were up. Alertmanager delivers a test alert to ntfy.
- Not checked: dashboards, or whether all 11 node-exporters are being scraped. Alert delivery to ntfy was tested with a fake alert.
