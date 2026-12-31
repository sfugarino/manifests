# Prometheus, Alertmanager and Grafana

`kube-prometheus-stack` 84.5.0 (Prometheus Operator v0.90.1), Helm release **`prometeus-stack`** (sic: that is the
release name, and every object is named after it), namespace `monitoring`.

> **Prometheus, Alertmanager and Grafana all keep their data on Longhorn volumes** (Prometheus since 2026-12-23,
> Alertmanager and Grafana since 2026-12-27, all set in `values-alerting.yaml`): 30Gi for Prometheus (retention 20d,
> capped at 24GB), 1Gi for Alertmanager (silences and the notification log) and 2Gi for Grafana (its database: users and
> anything made in the UI; dashboards come from ConfigMaps). Grafana's volume is ReadWriteOnce, so its Deployment uses the
> `Recreate` strategy. When the volume was added Grafana started with an empty database, so the Keycloak user signed in
> again. None of the volumes has a backup yet (see `../longhorn/README.md`).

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
| Prometheus | `prometheus-prometeus-stack-kube-prome-prometheus-0`, v3.9.1, 1 replica, retention 20d, on `turing-one` |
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

Grafana signs in through Keycloak (realm `homelab`, client `grafana`, since 2026-12-23): the login page has a "Sign in with Keycloak" button, and
the Keycloak user `sam` (email `admin@localhost`) takes over the existing `admin` account as Grafana admin; any other Keycloak user gets
read-only access. The settings are in `values-alerting.yaml` and the client secret is in the Secret `grafana-oidc` (not in git). The local
login still works as a way back in: the admin password is in the `prometeus-stack-grafana` Secret (user `admin`). Don't paste it into chat or git.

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

Alerts go to your phone through the self-hosted ntfy server (`../ntfy/README.md`; set up 2026-12-23). Before that, Alertmanager's
only receiver was `"null"`, so nothing was ever delivered.

| | |
|---|---|
| Receiver | `ntfy`: a webhook to `http://ntfy.ntfy.svc.cluster.local/alerts?template=alertmanager`, which ntfy formats into a readable push. Alertmanager authenticates with a bearer token |
| Routing | Grouped by alert name and namespace; repeats every 12 hours; resolved alerts are sent too. `Watchdog`, `InfoInhibitor` and `severity=info` go to `null` on purpose. A `critical` alert suppresses the `warning` of the same name |
| Config | Lives in the cluster Secret `alertmanager-ntfy-config` (key `alertmanager.yaml`), **not in git**, because it holds the token. `values-alerting.yaml` points Alertmanager at it, and `alertmanager-config.example.yaml` is its content with the token replaced by a placeholder |

**Homelab rules** ([`homelab-alerts.yaml`](homelab-alerts.yaml), added 2026-12-30, `kubectl apply -f homelab-alerts.yaml`):
scrapes Longhorn and cert-manager, and alerts on faulted or degraded volumes, a Longhorn node not ready, failed, stale
(36 h) or missing backups, certificates near expiry or not ready, and Vault sealed or down (from its pod's readiness, so
Vault needs no metrics setting). Prometheus's own volume is left out of the backup alerts. **Not covered:** if the whole
cluster is down, nothing alerts, because Alertmanager and ntfy run in it and `Watchdog` is not sent anywhere.

**Subscribe** on your phone: see `../ntfy/README.md`. The alerts never leave the LAN.

**Rebuild the Secret** (for example on a new cluster), after the ntfy user and token exist:

```bash
TOKEN=$(kubectl -n ntfy get secret ntfy-credentials -o jsonpath='{.data.alertmanager-token}' | base64 -d)
sed "s#<TOKEN>#$TOKEN#" alertmanager-config.example.yaml > /tmp/alertmanager.yaml
kubectl -n monitoring create secret generic alertmanager-ntfy-config --from-file=alertmanager.yaml=/tmp/alertmanager.yaml
rm /tmp/alertmanager.yaml
```

**Test:** post a fake alert (it arrives about 30 seconds later, because of the group wait); the command is in `../ntfy/README.md`.

**Rules removed for k3s.** `values-alerting.yaml` turns off the kube-proxy, controller-manager, scheduler and etcd monitors and
rules. k3s doesn't expose those components and uses SQLite instead of etcd, so `KubeProxyDown`, `KubeControllerManagerDown` and
`KubeSchedulerDown` fired all the time. The change removed 17 objects (ServiceMonitors, rules, Services, ConfigMaps).

**Anything changed by hand on a Helm-managed object gets reverted by `helm upgrade`.** Grafana's Service had been made a
LoadBalancer by hand, and the 2026-12-23 upgrade silently turned it back into a ClusterIP, so Grafana was unreachable at
`10.0.0.244` until it was restored. The LoadBalancer type and the pinned address are now in `values-alerting.yaml`. After any
upgrade, check `http://10.0.0.244`, and put any other hand-made change into a values file first.

## Upgrading

```bash
helm repo add prometheus-community https://prometheus-community.github.io/helm-charts
helm upgrade prometeus-stack prometheus-community/kube-prometheus-stack --version 84.5.0 -n monitoring
```

The CRDs are not upgraded by Helm; apply them separately when the chart notes say so. Keep the release name
`prometeus-stack`, since the monitor label and every object name depend on it.

## Persistence

Prometheus's storage is applied (`values-alerting.yaml`). Changing it restarts Prometheus, and moving from
`emptyDir` drops the history unless you copy the TSDB blocks (`/prometheus/01*`) into the new volume first
(done on 2026-12-23 with `kubectl exec ... tar`, one block at a time into `/prometheus/.stage`, then `mv`).
Grafana is not persistent. To add that, if dashboards are edited in the UI:

```yaml
grafana:
  persistence: {enabled: true, storageClassName: longhorn, size: 2Gi}
```

## Checked (2026-12-23)

- Prometheus, Alertmanager, Grafana, the operator and kube-state-metrics are running, and Grafana returns 200.
- The Prometheus targets for RabbitMQ were up. Alertmanager delivers a test alert to ntfy.
- Not checked: dashboards, or whether all 11 node-exporters are being scraped. Alert delivery to the self-hosted ntfy was tested with a fake alert.
