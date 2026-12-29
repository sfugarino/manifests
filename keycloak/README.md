# Keycloak

Keycloak 26.5.1 with a PostgreSQL 17 database, namespace `keycloak`. Two Keycloak replicas run as a
StatefulSet and form an Infinispan cluster (JGroups discovery through the headless Service).

## Install

```bash
./create-credentials.sh        # once: creates the keycloak-credentials Secret with random passwords
kubectl apply -f pg-pvc-lh.yaml
kubectl apply -f keycloak.yaml
```

`create-credentials.sh` makes the namespace if needed and does nothing if the Secret already exists.
No password is stored in the repo.

## Files

| File | Purpose |
|---|---|
| `keycloak.yaml` | The Keycloak Services (`keycloak` LoadBalancer, `keycloak-discovery` headless), the 2-replica StatefulSet, a PodDisruptionBudget, and the Postgres Deployment and Service |
| `pg-pvc-lh.yaml` | Postgres data volume `pg-pvc-lh`: Longhorn, RWO, 30Gi |
| `db-backup.yaml` | Nightly `pg_dump` CronJob `keycloak-db-dump` and its 2Gi volume `keycloak-dumps` (see [Backups](#backups)) |
| `tls.yaml` | cert-manager Certificate `keycloak-tls` (from `homelab-ca`, valid for `10.0.0.236`) for the HTTPS port 8443 |
| `create-credentials.sh` | Creates the `keycloak-credentials` Secret (`admin-password`, `db-password`) |
| `keycloak-service.yaml` | **Older.** A plain LoadBalancer Service without the pinned address or the management port. `keycloak.yaml` defines the same Service, so don't apply this one. |
| `keycloak-values.yaml` | **Older.** Helm-chart style values (Longhorn volumes for a bundled Postgres). No Helm release exists and nothing uses it. |

## Access

| What | Address |
|---|---|
| Keycloak (HTTP) | `http://10.0.0.236:8080` |
| HTTPS (RabbitMQ only) | `https://10.0.0.236:8443`, certificate from `homelab-ca` (`tls.yaml`) |
| Health / management | `http://10.0.0.236:9000/health/ready` |
| In cluster | `keycloak.keycloak.svc:8080` |

The address is pinned with the `metallb.io/loadBalancerIPs` annotation (see `../metallb/README.md`).
TLS is off and the hostname is not strict (`KC_HOSTNAME_STRICT=false`), so this is for the LAN only.

Admin login: user `admin`, password from the Secret. It is only used when the admin is first created.

```bash
kubectl -n keycloak get secret keycloak-credentials -o jsonpath='{.data.admin-password}' | base64 -d; echo
```

## How it is deployed

- **Placement:** both Keycloak pods and Postgres run only on nodes labelled `homelab/stateful=true`. A required
  anti-affinity keeps the two Keycloak replicas on different nodes. Today they are on `radxa-dragon-q6a` and
  `turing-four`, and Postgres is on `turing-two`.
- **Availability:** the PodDisruptionBudget keeps at least one Keycloak pod up during a node drain.
  Postgres is a single replica with the `Recreate` strategy, so a move costs about a minute of downtime.
- **Database:** Postgres on the Longhorn volume `pg-pvc-lh`, which follows the pod between nodes. Keycloak
  reaches it at `postgres:5432`, database and user `keycloak`.
- **Resources:** each Keycloak pod requests 500m CPU and 1700Mi memory, and is limited to 2 CPUs and 2000Mi.

The `homelab/stateful` label is set on the nodes by hand and isn't in git: re-apply it with
`kubectl label node <name> homelab/stateful=true` if a node rejoins.

## Realms and clients

| Realm | Purpose |
|---|---|
| `master` | Keycloak's own admin (user `admin`). Don't use it for applications. |
| `homelab` | Applications and people (created 2026-12-23): brute-force protection on, self-registration off, SSL required for non-private addresses |

Clients in `homelab`:

| Client | Used by | Notes |
|---|---|---|
| `open-webui` | Open WebUI at `http://10.0.0.239` | Confidential, authorization-code flow with PKCE, redirect `http://10.0.0.239/oauth/oidc/callback`. The secret is in the Secret `open-webui-oidc`. |
| `tensorfold-switcher` | oauth2-proxy in front of the TensorFold switcher page, `http://10.0.0.254` | Confidential, PKCE, redirect `http://10.0.0.254/oauth2/callback`. Secret `oauth2-proxy-switcher` in the `tensorfold` namespace. |
| `tensorfold-web` | oauth2-proxy in front of TensorFold Web, `http://10.0.0.242:8090` | Confidential, PKCE, redirect `http://10.0.0.242:8090/oauth2/callback`. Secret `oauth2-proxy-web` in the `tensorfold` namespace. |
| `grafana` | Grafana at `http://10.0.0.244` | Confidential, PKCE, redirect `http://10.0.0.244/login/generic_oauth`. Secret `grafana-oidc` in `monitoring`. `sam` becomes Grafana admin; others are read-only. |
| `jupyterhub` | JupyterHub at `http://10.0.0.247` | Confidential, PKCE, redirect `http://10.0.0.247/hub/oauth_callback`. Secret `jupyterhub-oidc` in `jupyter`. `sam` is mapped to the Hub user `admin`. |
| `argocd` | Argo CD at `https://10.0.0.251` | Confidential, PKCE, redirect `https://10.0.0.251/auth/callback`. Secret in `argocd-secret` (`oidc.keycloak.clientSecret`). `sam` (by email) is admin. |
| `minio` | MinIO console at `http://10.0.0.249:9001` | Confidential, redirect `http://10.0.0.249:9001/oauth_callback`. Mapper `policy` = the user's group names; group `consoleAdmin` holds `sam`. Secret `minio-oidc` in `minio`. |
| `vault` | Vault UI at `http://10.0.0.241:8200` | Confidential, redirects `.../ui/vault/auth/oidc/oidc/callback` and `http://localhost:8250/oidc/callback`. Secret kept only inside Vault's `auth/oidc/config`. |

| `rabbitmq-management` | RabbitMQ management UI at `https://rabbitmq.home.arpa` | Public client, redirect `https://rabbitmq.home.arpa/js/oidc-oauth/login-callback.html`. Uses Keycloak's **HTTPS** address, because RabbitMQ's OAuth 2 plugin refuses a plain-HTTP issuer. Permissions come from the realm role `rabbitmq-admin` (held by `sam`) through four client scopes, `rabbitmq.tag:administrator` and `rabbitmq.read/write/configure:*/*`, which are only issued to users with that role. |
| `redis-portal` | oauth2-proxy in front of RedisInsight, `http://10.0.0.202` | Confidential, PKCE, redirect `http://10.0.0.202/oauth2/callback`. Secret `oauth2-proxy` in the `redis` namespace. |
| `openrag` | oauth2-proxy in front of the OpenRAG frontend, `http://10.0.0.203` | Confidential, PKCE, redirect `http://10.0.0.203/oauth2/callback`. Secret `oauth2-proxy` in the `openrag` namespace. |
| `opensearch-dashboards` | oauth2-proxy in front of OpenSearch Dashboards, `http://10.0.0.204` | Confidential, PKCE, redirect `http://10.0.0.204/oauth2/callback`. Secret `oauth2-proxy` in the `opensearch` namespace. Dashboards then asks for its own OpenSearch login. |
| `cluster-admin` | oauth2-proxy in front of the Cluster Admin console, `http://10.0.0.205` | Confidential, PKCE, redirect `http://10.0.0.205/oauth2/callback`. Secret `oauth2-proxy` in the `cluster-admin` namespace. Created 2026-12-24; included in the 17:25 backup. |
| `homepage` | oauth2-proxy in front of Homepage, `http://10.0.0.206` | Confidential, PKCE, redirect `http://10.0.0.206/oauth2/callback`. Secret `oauth2-proxy` in the `homepage` namespace. Created 2026-12-25; in the Keycloak backup taken 2026-12-27. |

Keycloak serves **both** `http://10.0.0.236:8080` and `https://10.0.0.236:8443`. Every client but RabbitMQ uses HTTP. The issuer in a token is the address it was requested on, so a client must use the same address for its whole login, and a token from one address isn't valid for a client configured for the other. The management port 9000 stays plain HTTP (`KC_HTTP_MANAGEMENT_SCHEME=http`); without that setting, adding a certificate moves it to HTTPS and the health probes fail.

Users: `sam`, with the email of Open WebUI's original admin so the accounts merge. It was created with a temporary password
that Keycloak makes you change at the first login.

OIDC settings for any new client: issuer `http://10.0.0.236:8080/realms/homelab`, discovery document at
`/.well-known/openid-configuration`. Use the same address for the browser and the pod, because the issuer in a token is whatever
address was used to ask for it (the hostname is not strict).

## Backups

Anything that signs in through Keycloak depends on it, so its database is dumped every night (set up 2026-12-28):

- **The dump:** CronJob `keycloak-db-dump` (`db-backup.yaml`) runs `pg_dump -Fc` at 06:30 cluster-local time (US Eastern), checks the file
  with `pg_restore --list`, and keeps the 7 newest in `/dumps/keycloak-<date>.dump` on the Longhorn volume `keycloak-dumps` (2Gi).
- **Off the cluster:** that volume is in the nightly Longhorn backup (07:00 local) to the NAS, so each dump is copied about
  30 minutes after it is taken. See [`longhorn/README.md`](../longhorn/README.md#backups).
- **Run one now:** `kubectl -n keycloak create job --from=cronjob/keycloak-db-dump keycloak-db-dump-now`, then delete the job.
- **Restore** into a scratch database first to look at it, or into `keycloak` after stopping Keycloak:
  `kubectl -n keycloak scale sts keycloak --replicas=0`, copy the dump into the `postgres` pod, then
  `pg_restore -U keycloak -d keycloak --clean --if-exists <file>`, and scale Keycloak back to 2. A restore wasn't tried.
- A dump is not a copy of the Postgres volume, and both live on the same cluster until the Longhorn backup has run.
  Also take a dump by hand before changing realms.

## Gotchas
- **A browser must trust `homelab-ca` for the RabbitMQ sign-in.** RabbitMQ's page fetches Keycloak's discovery document in the background from
  `https://10.0.0.236:8443`, and a browser that doesn't trust the CA refuses that silently ("OpenId Discovery endpoint ... not reachable"), even if you
  clicked through the warning on `rabbitmq.home.arpa`. Each browser has its own store: Firefox (per profile), Chromium (`~/.pki/nssdb`), and
  **snap Chromium has a separate one** (`~/snap/chromium/current/.pki/nssdb`; the new revision's folder changes after a snap update, so redo it).
  Add with `certutil -A -d sql:<store> -n homelab-ca -t "C,," -i ca.crt`, then restart the browser.

- **Rollouts can stall.** The StatefulSet rolls one pod at a time, and won't continue while a pod is unready.
  A pod whose Infinispan cluster health check stays DOWN after its peer restarted blocks it; deleting that pod fixes it.
- **Rotating passwords** isn't just editing the Secret. Postgres and Keycloak only read the passwords on first
  start, so also change the database role's password and the admin user's password (see the note in
  `create-credentials.sh`).
- **Backups are only as good as the last run.** The dump and the Longhorn backup to the NAS both run nightly (see
  [Backups](#backups)), but a restore of the dump has not been tried.

## Checked (2026-12-23)

- Both Keycloak pods and Postgres are running, and `StatefulSet` is 2/2.
- `http://10.0.0.236:9000/health/ready` reports `UP`, including the cluster health check.
- `http://10.0.0.236:8080/` answers with a redirect to the admin console.
- Not checked: logins, realm contents, or a node-drain test (the drain tests were run on 2026-12-18).
