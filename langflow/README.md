# Langflow (not deployed)

[Langflow](https://github.com/langflow-ai/langflow) (a visual builder for LLM flows) from its Helm chart, with an
external PostgreSQL database and Longhorn volumes. **Nothing is running.** As of 2026-12-23 the `langflow` namespace
holds no pods, Services, PVCs or Helm release, only the Secret `postgres-secret` (created 228 days ago, password replaced 2026-12-24). The OpenRAG chart
in `../openrag/` also bundles its own Langflow; this directory is the standalone attempt.

> **The old password was exposed and has been replaced.** It used to be committed in `postgres-secret.yaml` in a public
> repo, and was reused elsewhere. On 2026-12-24 the live Secret `postgres-secret` got a new random password (48 hex
> characters), so the exposed value no longer matches anything here. Nothing uses the Secret yet, because there is no
> database. The file is git-ignored, and `postgres-secret.example.yaml` is the template. The old value is still in
> GitHub's cached history; see the root `README.md`'s Secrets section.

## Files

| File | Purpose |
|---|---|
| `values.yaml` | Helm values for the Langflow chart: a backend (`langflowai/langflow`, port 7860) and a frontend (`langflowai/langflow-frontend`, LoadBalancer on port 8080), an external PostgreSQL, hardened security contexts, Prometheus scrape annotations |
| `pvc.yaml` | Three Longhorn PVCs: `flows-pvc` (50Gi), `data-pvc` (10Gi) and `db-pvc` (1Gi) |
| `postgres-secret.example.yaml` | Template for the database login Secret `postgres-secret` (copy to the git-ignored `postgres-secret.yaml`) |
| `gateway.yaml`, `route-frontend.yaml` | A Gateway (`langflow`, port 8080) and an HTTPRoute for `langflow.example.com`, backed by `langflow-service` |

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
kubectl apply -f postgres-secret.yaml            # your local copy (git-ignored); the live Secret already has a new password
helm repo add langflow https://langflow-ai.github.io/langflow-helm-charts
helm upgrade --install langflow langflow/langflow-ide -n langflow -f values.yaml
```

The chart name and repo are from Langflow's published charts and weren't confirmed here; check
`helm search repo langflow` first. This has not been run against the current cluster.

## Checked (2026-12-23, password 2026-12-24)

- The `langflow` namespace has one Secret and no workloads, volumes or Helm release.
- The Secret's password is new (random, 48 characters) and no longer contains the old exposed value. The local
  `postgres-secret.yaml` holds the new one. Read it with
  `kubectl -n langflow get secret postgres-secret -o jsonpath='{.data.password}' | base64 -d`. If you create the
  database, give the `langflow` role this password.
- The node `turing-seven` doesn't exist, and Keycloak's Postgres has no `langflow-db` database.
- Not checked: the Helm chart name or version.
