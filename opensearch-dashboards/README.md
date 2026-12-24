# OpenSearch Dashboards (not deployed)

The web UI for OpenSearch. This directory holds a **vendored copy of the Dashboards Helm chart** (version 3.5.0,
`chart/`, with its own `chart/README.md`) and a template for its Secret. **Nothing is running**: no Dashboards pod or release exists. The OpenSearch server it would connect to is now deployed (one node, ClusterIP, see
`../opensearch/README.md`). `../openrag/` also contains a Dashboards component; run only one of them.

## Files

| File | Purpose |
|---|---|
| `chart/` | The Helm chart (`Chart.yaml`, `values.yaml`, `templates/`, a packaged `opensearch-dashboards-3.5.0.tgz`) |
| `secret.example.yaml` | Template for the Secret `opensearch-dashboard-secret` (`username`, `password`, `cookie`) in the namespace `opensearch` |
| `.helmignore` | Files Helm skips when packaging |

The real `secret.yaml` is git-ignored: an earlier version with the admin password and cookie key was committed to this
public repo and removed. Treat those values as exposed. `chart/values.yaml` now has a `CHANGE-ME` placeholder for the
admin password (line 78) where it used to hold one.

## Deploy (untested)

```bash
cp secret.example.yaml secret.yaml        # set a real password; the cookie must be 32 or more random characters
kubectl create namespace opensearch
kubectl apply -f secret.yaml
helm upgrade --install opensearch-dashboards ./chart -n opensearch -f chart/values.yaml
```

Point it at the OpenSearch Service and give it the same admin password, and use a hostname with HTTPS rather than the
chart's Ingress (the cluster has no Ingress controller; see `../nginx-gateway/README.md`). I haven't rendered or
installed this chart.

## Checked (2026-12-23)

- The `opensearch` namespace and release don't exist.
- Not checked: that the chart renders, or its image availability.
