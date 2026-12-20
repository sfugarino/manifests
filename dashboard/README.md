# dashboard

Contents:

- `dashboard-user.yaml`: Kubernetes Dashboard admin user.
- Grafana dashboards and the metrics exporters/proxies behind them (below).

## Grafana dashboards and metrics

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

The proxies only measure traffic that goes through them. Applying the files above does not send any traffic to them. The original `ollama` and `tensorfold-engine` Services are defined in `ollama/ollama.yaml` and `tensorfold/engine.yaml` and still select the real pods. To measure existing clients without changing them, the Services were repointed at the proxies with `kubectl patch`. The proxies reach the real pods through the `ollama-backend` and `tensorfold-engine-backend` Services, which the proxy manifests create.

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

Things to know:

- Re-applying `ollama/ollama.yaml` or `tensorfold/engine.yaml` resets the Service selector and silently bypasses the proxy. Re-run the patch afterwards.
- Each proxy is a single replica. While routed through it, a proxy outage makes Ollama or Tensorfold unreachable at its usual address; the undo patch restores direct access.
- Proxy counters and averages reset when a proxy pod restarts.
- A request is recorded only when it finishes, so a long generation shows up after it completes.
- The Tensorfold web UI polls the engine every few seconds (`/v1/load`, `/v1/models/<model>`). Those polls count as requests and keep the "Last request" panels near zero.
- The Jetson's GPU memory is shared. Big Ollama models can leave too little for the Tensorfold engine to start, which shows up as engine restarts.
