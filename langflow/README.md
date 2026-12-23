# Langflow (not deployed)

[Langflow](https://github.com/langflow-ai/langflow) (a visual builder for LLM flows) from its Helm chart, with an
external PostgreSQL database and Longhorn volumes. **Nothing is running.** As of 2026-12-23 the `langflow` namespace
holds no pods, Services, PVCs or Helm release, only the Secret `postgres-secret` (228 days old). The OpenRAG chart
in `../openrag/` also bundles its own Langflow; this directory is the standalone attempt.

> **The password was exposed.** The Secret's password used to be committed in `postgres-secret.yaml`, in a public
> repo, and is the same password that was reused elsewhere. The file is now git-ignored and replaced by
> `postgres-secret.example.yaml`, but the old value is still in the live Secret in the namespace. Set a new random
> one before using it.

## Files

| File | Purpose |
|---|---|
| `values.yaml` | Helm values for the Langflow chart: a backend (`langflowai/langflow`, port 7860) and a frontend (`langflowai/langflow-frontend`, LoadBalancer on port 8080), an external PostgreSQL, hardened security contexts, Prometheus scrape annotations |
| `pvc.yaml` | Three Longhorn PVCs: `flows-pvc` (50Gi), `data-pvc` (10Gi) and `db-pvc` (1Gi) |
| `postgres-secret.example.yaml` | Template for the database login Secret `postgres-secret` (copy to the git-ignored `postgres-secret.yaml`) |
| `gateway.yaml`, `route-frontend.yaml` | A Gateway (`langflow`, port 8080) and an HTTPRoute for `langflow.example.com`, backed by `langflow-service` |
| `../ingress/langflow.yaml` | An older `Ingress` for `samland.example.com`. There is no Ingress controller, and it names a Service `langflow` that the chart doesn't create |

## Problems to fix before deploying

- **The node doesn't exist.** Both the backend and the frontend are pinned to `kubernetes.io/hostname: turing-seven`.
  The cluster has no such node, so the pods would stay Pending. Use the `homelab/stateful=true` group (the volumes
  are Longhorn) or another node.
- **The database isn't ready.** `values.yaml` points at `postgres.keycloak.svc.cluster.local` and a database
  `langflow-db`, with the login from `postgres-secret` (user `langflow`). That is Keycloak's Postgres, and it has only
  the `postgres` and `keycloak` databases and one role, `keycloak`. You'd have to create the database and user, or
  run a separate Postgres. Sharing Keycloak's instance couples the two apps' outages and backups.
- **A broken volume.** The `tmp` volume under the backend has a `persistentVolumeClaim` with no `claimName`, which
  the API will reject. Make it an `emptyDir`.
- **Unpinned images.** Both images are `latest`. Pin versions.
- **The frontend is a LoadBalancer** with no authentication in front of it; it would take an address from the
  MetalLB pool (see `../metallb/README.md`). The Gateway files would add a second route to the same app, so choose one.
- **The Gateway files use `example.com`**, and the `langflow` Gateway would create a data plane with its own
  LoadBalancer address (see `../nginx-gateway/README.md`). They have no TLS.
- **No resource limits** are set, only requests.
- **Backups.** Longhorn has no backup target (see `../longhorn/README.md`).

## Deploy (once the above is fixed)

```bash
kubectl create namespace langflow
kubectl apply -f pvc.yaml
kubectl apply -f postgres-secret.yaml            # your copy of the example, with a real password
helm repo add langflow https://langflow-ai.github.io/langflow-helm-charts
helm upgrade --install langflow langflow/langflow-ide -n langflow -f values.yaml
```

The chart name and repo are from Langflow's published charts and weren't confirmed here; check
`helm search repo langflow` first. This has not been run against the current cluster.

## Checked (2026-12-23)

- The `langflow` namespace has one Secret and no workloads, volumes or Helm release.
- The node `turing-seven` doesn't exist, and Keycloak's Postgres has no `langflow-db` database.
- Not checked: the Helm chart name or version.
