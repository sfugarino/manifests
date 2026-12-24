# OpenSearch Dashboards

The web UI for OpenSearch (`../opensearch/`): index management, Discover, and the security plugin's users and roles.
Deployed 2026-12-24 in namespace `opensearch` as Helm release `opensearch-dashboards`, with Keycloak sign-in in front at
`http://10.0.0.204`. This directory holds a **vendored copy of the Dashboards Helm chart** (3.5.0, `chart/`, with its own
`chart/README.md`), but the image is `3.10.0`, the closest published tag to OpenSearch 3.10.1. `../openrag/` also has a
Dashboards component, left off (`dashboards.enabled: false`); run only one.

## Files

| File | Purpose |
|---|---|
| `chart/` | The Helm chart (`Chart.yaml`, `values.yaml`, `templates/`, a packaged `opensearch-dashboards-3.5.0.tgz`). `values.yaml` here sets the image tag, a ClusterIP Service, a 768Mi request / 1536Mi limit, and the `homelab/stateful` node group |
| `secret.example.yaml` | Template for the Secret `opensearch-dashboard-secret` (`username`, `password`, `cookie`) in namespace `opensearch` |
| `sso.yaml` | oauth2-proxy and the `opensearch-dashboards-portal` LoadBalancer at `10.0.0.204`: Keycloak sign-in in front of Dashboards. Not part of the chart |
| `.helmignore` | Files Helm skips when packaging |

The real `secret.yaml` is git-ignored: an earlier version with the admin password and cookie key was committed to this public
repo and removed. Treat those values as exposed; the live Secret has the current OpenSearch admin password and a new cookie key.

## Deploy

```bash
# The Secret uses OpenSearch's admin password (Secret opensearch-admin in the same namespace) and a random cookie key
PW=$(kubectl -n opensearch get secret opensearch-admin -o jsonpath='{.data.password}' | base64 -d)
kubectl -n opensearch create secret generic opensearch-dashboard-secret \
  --from-literal=username=admin --from-literal=password="$PW" --from-literal=cookie="$(openssl rand -hex 24)"
helm upgrade --install opensearch-dashboards ./chart -n opensearch -f chart/values.yaml
kubectl apply -f sso.yaml
```

`sso.yaml` also needs the Keycloak client `opensearch-dashboards` (redirect `http://10.0.0.204/oauth2/callback`, PKCE S256) and a
Secret `oauth2-proxy` (`client-secret`, `cookie-secret`) in namespace `opensearch`, both made by hand. See `../keycloak/README.md`
and `../redis/portal.yaml`, the same pattern.

## How it works

- **Two logins.** `http://10.0.0.204` goes to Keycloak first (only the emails in ConfigMap `oauth2-proxy-allowed-emails` get in),
  then shows Dashboards' own login form: user `admin` and the OpenSearch admin password. Dashboards itself talks to OpenSearch as
  `admin` using the Secret. A single sign-on would mean configuring OpenSearch's security plugin for OIDC with Keycloak; that
  isn't done.
- The chart's Service (`opensearch-dashboards`) is ClusterIP; the proxy has its own Service, `opensearch-dashboards-portal`.
  (A Service with the same name as the chart's was tried first and rejected; keep them apart.)
- The image's default config already accepts OpenSearch's self-signed certificate (`verificationMode: none`).

## Gotchas

- **No 3.10.1 image** exists on Docker Hub; 3.10.0 against OpenSearch 3.10.1 works. A later chart upgrade should move both together.
- **A startup log line** `Authorization Exception ... /_plugins/_security/tenantinfo` is harmless: that call needs a client
  certificate, and the login and tenants work without it.
- **Cookies:** if sign-in loops (`ERR_TOO_MANY_REDIRECTS`), clear cookies for `10.0.0.236` and `10.0.0.204`, or use a private window.
- **Demo users:** OpenSearch still has its demo accounts with their default passwords (for example `anomalyadmin`, `readall`,
  `kibanaserver`); see `../opensearch/README.md`.

## Known gaps

- Dashboards keeps no data of its own: saved objects (dashboards, index patterns) live in OpenSearch's `.kibana` index, which has
  no backup (`../longhorn/README.md`).
- HTTP only on the LAN, and no fallback login if Keycloak is down.

## Checked (2026-12-24)

- The pod is Running; from inside it, the Dashboards login API accepts `admin` with the OpenSearch password.
- `http://10.0.0.204` redirects to the Keycloak form for client `opensearch-dashboards`.
- Not checked: signing in through a browser, or creating an index pattern.
