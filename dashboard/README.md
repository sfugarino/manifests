# dashboard

Cluster dashboards and the observability pieces behind them.

| Directory | What it holds |
|---|---|
| [`kubernetes/`](kubernetes/) | Admin user for the Kubernetes Dashboard |
| [`grafana/`](grafana/) | Grafana dashboards for Ollama and Tensorfold, plus the exporter and metrics proxies that feed them |

The Grafana setup includes `kubectl patch` steps that are not in any manifest (routing the `ollama` and `tensorfold-engine` Services through the proxies). Read [`grafana/README.md`](grafana/README.md) before re-applying `ollama/ollama.yaml` or `tensorfold/engine.yaml`.
