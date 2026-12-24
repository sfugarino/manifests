# Langflow (not deployed)

[Langflow](https://github.com/langflow-ai/langflow) (a visual builder for LLM flows) from its Helm chart, with its own
PostgreSQL and Longhorn volumes, and Keycloak sign-in through an oauth2-proxy.

> **Not deployed.** It ran from 2026-12-24 and was removed the same day (Helm release uninstalled, the `langflow`
> namespace deleted with its volumes; nothing of value was in them) in favour of OpenRAG (`../openrag/`, deployed the same day), which
> bundles its own Langflow. The files here are tested and ready to redeploy. The Keycloak client `langflow` was deleted
> (recreate it before redeploying, see below), and `10.0.0.203` now belongs to OpenRAG.

## Files

| File | Purpose |
|---|---|
| `values.yaml` | Helm values: backend (`langflowai/langflow:1.14.1`, port 7860, a StatefulSet) and frontend (`langflowai/langflow-frontend:1.14.1`, ClusterIP on 8080), external PostgreSQL, hardened security contexts, memory limits, Prometheus scrape annotations |
| `pvc.yaml` | Three Longhorn PVCs: `flows-pvc` (5Gi), `data-pvc` (5Gi) and `db-pvc` (1Gi) |
| `postgres.yaml` | Langflow's own Postgres 17 (`mirror.gcr.io/postgres:17`): a 5Gi volume, a Deployment, and the `postgres` Service |
| `postgres-secret.example.yaml` | Template for the database login Secret `postgres-secret` (copy to the git-ignored `postgres-secret.yaml`) |
| `sso.yaml` | oauth2-proxy and the `langflow` LoadBalancer at `10.0.0.203`: Keycloak sign-in in front of the frontend |
| `gateway.yaml`, `route-frontend.yaml` | **Not applied.** A Gateway and HTTPRoute for `langflow.example.com` (no TLS), superseded by `sso.yaml` |

## How it works

- **Sign-in:** `http://10.0.0.203` redirects to Keycloak (realm `homelab`, client `langflow`); only the emails in
  ConfigMap `oauth2-proxy-allowed-emails` get in. Langflow has no OIDC of its own, so it runs with
  `LANGFLOW_AUTO_LOGIN=true` behind that gate and shows no second login. The frontend Service is ClusterIP, so the
  proxy is the only way in from the LAN. The backend API (`langflow-service-backend:7860`) is reachable inside the
  cluster without a login, like the other in-cluster services.
- **Database:** a separate Postgres in this namespace (host `postgres.langflow.svc`, database `langflow`, login from
  `postgres-secret`), not Keycloak's, so an outage or restore of one doesn't touch the other.
- **Placement:** the backend, frontend and Postgres use the `homelab/stateful=true` nodes, so Longhorn volumes can
  follow them.
- **Telemetry** is off (`LANGFLOW_DO_NOT_TRACK`).

## Deploy

The namespace was deleted, so also re-create the Secret `postgres-secret` and the Keycloak-side Secret below.

```bash
kubectl create namespace langflow
kubectl apply -f postgres-secret.yaml            # your copy of the example, with a real password
kubectl apply -f pvc.yaml -f postgres.yaml
helm repo add langflow https://langflow-ai.github.io/langflow-helm-charts
helm upgrade --install langflow langflow/langflow-ide -n langflow -f values.yaml
kubectl apply -f sso.yaml
```

`sso.yaml` also needs the Keycloak client `langflow` (redirect `http://10.0.0.203/oauth2/callback`, PKCE S256) and a
Secret `oauth2-proxy` (`client-secret`, `cookie-secret`) in this namespace, both made by hand. See
`../keycloak/README.md` and `../redis/portal.yaml`, the same pattern.

## Gotchas

- **Startup takes about a minute** on these boards, and the chart has no `startupProbe`. With its default 5-second
  liveness delay Kubernetes killed the pod mid-start and it looped in `CrashLoopBackOff`; `values.yaml` now waits
  120 seconds. Don't lower it.
- **1.14 refuses to start with no admin account** unless `LANGFLOW_AUTO_LOGIN=true` is set (or a superuser
  name and password are given). The `ValueError` mentions `LANGFLOW_SUPERUSER_PASSWORD`.
- **The root filesystem is read-only**, so settings live on the data volume (`LANGFLOW_CONFIG_DIR=/app/data`) and
  `/tmp` is an `emptyDir`.
- **The image is about 800 MB**: the first pull on a node takes minutes. Pods are pinned to the stateful group, so
  after a failover the new node pulls it again.
- **Cookies:** if sign-in loops (`ERR_TOO_MANY_REDIRECTS`), clear cookies for `10.0.0.236` and `10.0.0.203`, or try a
  private window (see `../redis/README.md`).

## Known gaps

- No backups: Longhorn has no backup target (see `../longhorn/README.md`). The flows live in the Postgres database and
  on `flows-pvc`; Keycloak holds the sign-in.
- HTTP only on the LAN, and no fallback login if Keycloak is down.
- Requests but no CPU limit; the backend has a 3Gi memory limit and the frontend 512Mi.
- The chart name and version are `langflow/langflow-ide` 0.1.2 from `https://langflow-ai.github.io/langflow-helm-charts`.

## Checked (2026-12-24, while it was deployed)

- Pods Running: backend, frontend, Postgres and the proxy. Postgres has Langflow's 75 tables.
- `http://10.0.0.203` redirects to the Keycloak form; behind the proxy the frontend serves, `/health` is `ok` and
  `/api/v1/auto_login` returns 200.
- Not checked: a sign-in through a browser, and building a flow.
