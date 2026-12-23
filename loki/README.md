# Loki and Alloy (not deployed)

Values files for collecting pod logs with Grafana Alloy and storing them in Loki. **Nothing here is installed.**
As of 2026-12-23 there is no `loki` or `alloy` namespace, no Loki or Alloy pods, and no Helm release for either.
The files date from February 2026 and describe an experiment. Grafana in `monitoring` has only the Prometheus
and Alertmanager datasources, so it has no Loki datasource either.

> **Credentials.** `values.yaml` used to contain an S3 access key and secret key, and an `admin:password@` login
> in the endpoint. They were removed on 2026-12-23: the file now reads them from the environment
> (`${MINIO_ACCESS_KEY_ID}`, `${MINIO_SECRET_ACCESS_KEY}`, from the Secret `loki-minio-credentials`). The repository
> is public and **the old keys are still in git history**, so treat them as exposed: if they belong to a real MinIO
> user or service account, delete or rotate them. MinIO's root login is random and kept in the `minio` Secret
> (see `../minio/README.md`).

## Design the files describe

```
pods ──> Alloy (alloy-logs, via the Kubernetes API) ──> loki-gateway ──> Loki (single binary) ──> MinIO buckets
```

- **Loki:** the `grafana/loki` chart in `SingleBinary` mode with one replica, TSDB schema v13, structured
  metadata and the pattern ingester on, and a gateway. Chunks, ruler and admin data go to MinIO buckets
  `chunks`, `ruler` and `admin` at `minio.minio.svc:9000`.
- **Alloy:** the `grafana/k8s-monitoring` chart, collecting pod logs and cluster events through the Kubernetes
  API and pushing to `http://loki-gateway.loki.svc.cluster.local/loki/api/v1/push`. `alloy-values.yaml` limits
  collection to a list of namespaces.

## Files

| File | Purpose |
|---|---|
| `values.yaml` | Loki, single binary, S3 storage in MinIO; credentials come from the Secret `loki-minio-credentials` |
| `loki-monolith.yaml` | Loki, single binary, with the chart's bundled MinIO (`minio.enabled: true`) instead of the cluster's MinIO |
| `alloy-values.yaml` | Alloy / k8s-monitoring values, pod logs and events for a fixed list of namespaces, no node logs |
| `alloy-values2.yaml` | The same, collecting every namespace and node logs |
| `all-old-values.yaml` | An earlier Alloy values file |
| `default-values.yaml`, `default-alloy-values.yaml` | The charts' default values, for reference |
| `utils.yaml` | A throwaway `utils` Deployment (`sleep 3600`) for testing from inside the cluster. It uses the `default` namespace. |

## Known problems in the files

- The destination URL is `loki-gateway.loki.svc`, so Loki must be installed in the namespace `loki`.
- `alloy-values.yaml` lists namespaces that don't exist in the cluster now (`nfs-system`, `redis`,
  `node-feature-discovery`, `nvidia-device-plugin`) and leaves out ones that do (`tensorfold`, `vault`, `minio`,
  `longhorn-system`, `docker-registry`, `argocd`).
- `values.yaml` repeats the `pattern_ingester`, `limits_config` and `ruler` blocks, and sets `ruler.replicas: 0`
  while also configuring the ruler.
- `storage_config.aws.s3` in `values.yaml` still builds a URL with the login in it, from the same environment
  variables. The Loki chart also sets the S3 keys itself, so check whether that block is needed.
- The `${...}` references rely on `-config.expand-env=true` (already in `extraArgs`) and on the
  `singleBinary.extraEnvFrom` entry. Neither has been tried on this cluster.
- `alloy-values.yaml` sets a top-level `service.type: LoadBalancer`. Check that the chart reads that key; if it
  does, it would take an address from the MetalLB pool.

## If you want to install it

1. Create the buckets and a MinIO user with access to them, and store the keys in the Secret the values expect:
   ```bash
   kubectl create namespace loki
   kubectl -n loki create secret generic loki-minio-credentials \
     --from-literal=MINIO_ACCESS_KEY_ID=<key> --from-literal=MINIO_SECRET_ACCESS_KEY=<secret>
   ```
2. Install Loki, then Alloy (chart names and versions aren't pinned in these files; pin them when you do):
   ```bash
   helm repo add grafana https://grafana.github.io/helm-charts
   helm install loki grafana/loki -n loki --create-namespace -f values.yaml
   helm install alloy grafana/k8s-monitoring -n alloy --create-namespace -f alloy-values.yaml
   ```
3. Add a Loki datasource to Grafana (`http://loki-gateway.loki.svc`).

Mind the cluster: Loki's single binary requests 1 CPU and 1Gi and stores on MinIO's 100Gi volume, which has no
backups (see `../longhorn/README.md`).

This has not been tried with the current cluster, so expect to adjust the files.
