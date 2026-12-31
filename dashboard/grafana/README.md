# grafana

Grafana dashboards for Ollama and Tensorfold, and the exporter and metrics proxies that feed them.

## Grafana itself

Grafana 13.0.1 is not installed from this directory. It comes with the `kube-prometheus-stack` release in the
`monitoring` namespace (see `../../prometheus/README.md`), so its Deployment, Service and datasources are managed there.

| | |
|---|---|
| Address | `http://10.0.0.244` (LoadBalancer, pinned by annotation) |
| Login | user `admin`; the password is in the Secret `prometeus-stack-grafana` (key `admin-password`) |
| Datasources | Prometheus and Alertmanager, provisioned from a ConfigMap. There is no Loki datasource. |
| Dashboards | 30 ConfigMaps with the label `grafana_dashboard=1`, loaded by the sidecar: 28 from the stack and the Ollama and Tensorfold dashboards from this directory |
| Storage | A 2Gi Longhorn volume (since 2026-12-27) holds Grafana's database, so users and UI settings survive a restart. Keep dashboards as ConfigMaps (as here) anyway, so they can be rebuilt from git. |

```bash
kubectl -n monitoring get secret prometeus-stack-grafana -o jsonpath='{.data.admin-password}' | base64 -d; echo
kubectl get cm -A -l grafana_dashboard=1                 # dashboards the sidecar loads
```

A `grafana-mcp` Deployment also runs in the `mcp-tools` namespace. Its manifest isn't in this repo.

## Dashboards and the metrics behind them

| File | What it is |
|---|---|
| `ollama-dashboard.json`, `ollama-dashboard-configmap.yaml` | "Ollama (k3s)" dashboard |
| `tensorfold-dashboard.json`, `tensorfold-dashboard-configmap.yaml` | "Tensorfold (k3s)" dashboard |
| `ollama-exporter.yaml` | Ollama API stats and Jetson GPU load, clock, thermals and power (runs on turing-six) |
| `ollama-proxy.yaml` | Metrics proxy for Ollama (tokens/sec, latency, request counts) |
| `tensorfold-proxy.yaml` | Metrics proxy for the Tensorfold engine |

The ConfigMaps go in the `monitoring` namespace with the `grafana_dashboard=1` label, so the Grafana sidecar loads them. The `*.json` files are the same dashboards without the ConfigMap wrapper. Prometheus can take several minutes to start scraping a new ServiceMonitor.

```bash
kubectl apply -f ollama-exporter.yaml -f ollama-proxy.yaml -f tensorfold-proxy.yaml
kubectl apply -f ollama-dashboard-configmap.yaml -f tensorfold-dashboard-configmap.yaml
```

## Routing traffic through the proxies (not in the manifests)

The proxies only measure traffic that goes through them. Applying the files above does not send any traffic to them. The original `ollama` and `tensorfold-engine` Services are defined in `ollama/ollama.yaml` and `tensorfold/engine.yaml` (paths from the repo root). `ollama.yaml` still selects the real pod, so to measure existing clients without changing them, that Service was repointed at its proxy with `kubectl patch`. `engine.yaml` selects the Tensorfold proxy itself (since 2026-12-30), and `tensorfold/install.sh` applies it. The proxies reach the real pods through the `ollama-backend` and `tensorfold-engine-backend` Services, which the proxy manifests create.

Send traffic through the proxies:

```bash
kubectl patch svc ollama -n ollama --type merge \
  -p '{"spec":{"selector":{"app":"ollama-proxy","name":null}}}'
kubectl patch svc tensorfold-engine -n tensorfold --type merge \
  -p '{"spec":{"selector":{"app":"tensorfold-proxy"}}}'
```

Send traffic straight to the pods again (undo):

```bash
kubectl patch svc ollama -n ollama --type merge \
  -p '{"spec":{"selector":{"app":null,"name":"ollama"}}}'
kubectl patch svc tensorfold-engine -n tensorfold --type merge \
  -p '{"spec":{"selector":{"app":"tensorfold-engine"}}}'
```

Current state (checked 2026-12-23): both Services select the proxies (`app: ollama-proxy` and
`app: tensorfold-proxy`), so traffic is being measured. The proxies run on `latte-panda` (Ollama) and `turing-two`
(Tensorfold); the exporter and Ollama itself are on `turing-six`. Prometheus has a ServiceMonitor for each of the
three (`ollama-exporter`, `ollama-proxy`, `tensorfold-proxy`).

Things to know:

- Re-applying `ollama/ollama.yaml` resets the Service selector and silently bypasses the proxy. Re-run the patch afterwards.
  Re-applying `tensorfold/engine.yaml` keeps the proxy.
- Each proxy is a single replica. While routed through it, a proxy outage makes Ollama or Tensorfold unreachable at its usual address; the undo patch restores direct access.
- Proxy counters and averages reset when a proxy pod restarts.
- A request is recorded only when it finishes, so a long generation shows up after it completes.
- The Tensorfold web UI polls the engine every few seconds (`/v1/load`, `/v1/models/<model>`). Those polls count as requests and keep the "Last request" panels near zero.
