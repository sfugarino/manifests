# Homepage

[Homepage](https://gethomepage.dev/) as the lab's start page: links to every portal with a green or red dot for each,
plus cluster and node CPU and memory widgets. It lives at **`http://10.0.0.206`** behind Keycloak sign-in.

Deployed 2026-12-25 from the files here, replacing the January 2026 sample install that used to be in this directory.

## Contents

| File | Purpose |
|---|---|
| `homepage.yaml` | Namespace `homepage`, ServiceAccount, a read-only ClusterRole, the ConfigMap with all the page content, the Deployment, a ClusterIP Service and a NetworkPolicy |
| `sso.yaml` | The sign-in: an allowed-emails ConfigMap, an oauth2-proxy Deployment and the LoadBalancer Service `homepage-portal` on `10.0.0.206` |

## How it works

```
browser -> 10.0.0.206 (oauth2-proxy) -> Keycloak sign-in -> homepage Service -> Homepage pod (port 3000)
```

- **Sign-in.** Homepage has no login of its own, and its node widgets show cluster details, so it only has a ClusterIP
  Service. The oauth2-proxy takes the LAN address, sends you to the `homelab` realm in Keycloak (client `homepage`,
  PKCE) and lets in only the emails in the ConfigMap `oauth2-proxy-allowed-emails` (`admin@localhost`). A
  NetworkPolicy lets only oauth2-proxy pods reach Homepage's port.
- **Allowed host.** Homepage refuses requests whose `Host` header isn't in `HOMEPAGE_ALLOWED_HOSTS`, which is
  `10.0.0.206`. If you change the address, change it there too. Any other host gets a 400.
- **Image.** `ghcr.io/gethomepage/homepage:v2.11.0`, pinned (it supports arm64 and amd64). The pod avoids `turing-six`,
  which is kept for the GPU workloads.
- **Permissions.** The ClusterRole can only `get` and `list` namespaces, pods and nodes, and read `metrics.k8s.io`.
  It can't read Secrets or change anything.
- **Content.** Everything on the page is in the ConfigMap `homepage` inside `homepage.yaml`: `services.yaml` (the three
  groups: Platform, AI and models, Data and messaging), `widgets.yaml`, `bookmarks.yaml` and `settings.yaml`.

## Status dots

`siteMonitor` makes Homepage fetch each address from inside the cluster. A portal behind oauth2-proxy answers with a
redirect to Keycloak, which counts as up. Some tiles have no dot on purpose:

| Tile | Why |
|---|---|
| Ollama | Its NetworkPolicy only admits specific clients (Open WebUI and a few others); Homepage isn't one of them |
| Longhorn | The UI's NetworkPolicy only admits specific clients |
| Argo CD | It serves HTTPS with its own certificate |
| RabbitMQ | It's reached by a hostname over HTTPS |

Cluster Admin and ComfyUI are checked by their in-cluster addresses. Both Services use `externalTrafficPolicy: Local`,
and a pod on another node can't reach a Local Service through its LAN address (the connection times out), so a check
against `10.0.0.205` or `10.0.0.252` would show red whenever Homepage's pod is on a different node from the target.
Use the in-cluster name for any new tile whose Service uses the Local policy.

## Deploy

```bash
kubectl create namespace homepage

# The sign-in client and secret (not in git). Create the Keycloak client "homepage" in realm homelab:
#   confidential, PKCE S256, redirect http://10.0.0.206/oauth2/callback
# then store its secret and a random cookie secret:
kubectl -n homepage create secret generic oauth2-proxy \
  --from-literal=client-secret='<the client secret>' \
  --from-literal=cookie-secret="$(python3 -c 'import secrets,base64;print(base64.urlsafe_b64encode(secrets.token_bytes(24)).decode())')"

kubectl apply -f homepage.yaml -f sso.yaml
```

The client's secret is shown on the Credentials tab of the client in the Keycloak admin console. See
[`../keycloak/README.md`](../keycloak/README.md) for the other clients.

## Changing the page

Edit the ConfigMap in `homepage.yaml`, apply it, then restart the pod. Files mounted with `subPath` don't update in
place, so a restart is needed:

```bash
kubectl apply -f homepage.yaml
kubectl -n homepage rollout restart deploy/homepage
```

To add a tile, add an entry under a group in `services.yaml`:

```yaml
- Platform:
    - My App:
        icon: mdi-application
        href: http://10.0.0.2xx
        description: What it is
        siteMonitor: http://my-app.my-ns.svc   # use the in-cluster name if the Service is Local or locked down
```

Icons come from [Dashboard Icons](https://github.com/homarr-labs/dashboard-icons) (`name.svg`) and
[Material Design Icons](https://pictogrammers.com/library/mdi/) (`mdi-name`).

## Troubleshooting

- **A 400 page.** The `Host` header isn't `10.0.0.206`. Browse to that address, not to a hostname.
- **A red dot for a service that works.** The pod can't reach that address. Check whether the Service has
  `externalTrafficPolicy: Local` or a NetworkPolicy, as above.
- **Sign-in loops or fails.** Check that the Keycloak client's redirect URI is exactly
  `http://10.0.0.206/oauth2/callback` and that your email is in the allowed list.
- **No CPU or memory on the node widgets.** They come from metrics-server (`kubectl top nodes` shows the same data).

## Not in git

The Keycloak client `homepage` and the Secret `oauth2-proxy` in the `homepage` namespace. Both are covered by the
Keycloak backup procedure, but the backup of 2026-12-24 predates this client, so take a new one.
