# OpenRAG (not deployed)

A Helm chart (version 0.1.0, app version 0.1.52) for [OpenRAG](https://github.com/langflow-ai/openrag), an open-source
agentic RAG platform that combines Langflow, OpenSearch and Docling. **Nothing is running**: there is no `openrag`
namespace, pod or release. This is a copy of the chart with this cluster's values, and its dependencies aren't
deployed either: `../opensearch/README.md`, `../docling/README.md` and `../langflow/README.md`.

> **Credentials.** `values.yaml` used to hold passwords and an API key in a public repo. They were removed (the
> fields are empty now) and the history was cleaned, but treat the old values as exposed. Pass new ones with `--set`
> or a values file you don't commit.

## What the chart deploys

Templates for the OpenRAG **backend**, **frontend** (with an autoscaler), **OpenSearch Dashboards** and **Langflow**
(`langflow.enabled` is `false`: a Langflow deployment is expected separately), plus Secrets, ConfigMaps, five PVCs
(config, data, documents, keys, Langflow) and an optional Ingress. OpenSearch is **not** installed by this chart:
`values.yaml` points it at `opensearch-cluster-master.opensearch.svc.cluster.local:9200` (user `admin`, index
`documents`), and Docling at `docling-serve.docling.svc.cluster.local:5001`. The pods are pinned to `turing-six`.

## Files

| File | Purpose |
|---|---|
| `Chart.yaml`, `templates/`, `values.yaml` | The chart and this cluster's values |
| `screen-shots/` | Two screenshots of setting up Langflow and an LLM provider in the app |
| `nfs-provisioner.sh`, `nfs-unprovision.sh`, `nfs-values.yaml` | An NFS provisioner for `192.168.1.83`. NFS isn't used in this cluster, and that address isn't on the current network. |

## Before deploying

- **Deploy the dependencies first**, in this order: OpenSearch, Docling, and (optionally) Langflow, each with its own
  problems listed in its README (missing nodes, passwords, storage).
- **Set the passwords**: the OpenSearch admin password, the Langflow superuser password and API key, and any LLM provider
  keys (`llmProviders`) are empty in `values.yaml`. Don't write them into the file.
- **Pods on `turing-six`** compete for its memory with TensorFold, Ollama and ComfyUI. The chart's OpenSearch Dashboards
  component duplicates `../opensearch-dashboards/`, so enable only one.
- **Images** are `latest` from `langflowai`; pin versions.
- **Ingress** is disabled and uses the `nginx` class, which doesn't exist here; use Gateway API
  (`../nginx-gateway/README.md`).
- **Storage** uses the cluster default (`longhorn`), with no backups (`../longhorn/README.md`).

## Install (untested)

```bash
helm upgrade --install openrag . -n openrag --create-namespace \
  --set global.opensearch.password='...' --set langflow.superuserPassword='...'
```

Check the exact value names in `values.yaml` first. I haven't run this.

## Checked (2026-12-23)

- The `openrag` namespace and release don't exist, and neither do OpenSearch or Docling.
- Not checked: that the chart renders (`helm template .`) or that its images still exist.
