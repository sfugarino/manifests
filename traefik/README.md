# Traefik (not deployed)

Helm values for running [Traefik](https://traefik.io/) as a Gateway API controller with HTTP-to-HTTPS redirect
and a dashboard behind basic auth. **Nothing is running.** As of 2026-12-23 there is no `traefik` namespace, pod or
Service, no Traefik `HelmChart` in `kube-system`, and no secret `local-selfsigned-tls`. k3s normally ships Traefik, but
it isn't installed on this cluster. HTTP and HTTPS ingress is done by **NGINX Gateway Fabric** instead
(`../nginx-gateway/README.md`), with certificates from cert-manager (`../cert-manager/README.md`). This directory is
an earlier experiment (March 2026), and I'd treat it as reference only.

> **Passwords and keys.** `values.yaml` had a basic-auth password for the dashboard, and `tls.key` (a private key)
> was committed in a public repo. Both were removed from git and the history was cleaned, but treat them as exposed.
> `tls.key` still exists on disk, is git-ignored (`*.key`), and the certificate is a throwaway. `values.yaml` now has a
> `CHANGE-ME` placeholder for the password.

## Files

| File | Purpose |
|---|---|
| `values.yaml` | Values for the `traefik/traefik` chart (see below) |
| `tls.crt` | A self-signed certificate for `*.docker.localhost`, valid until 2027-03-20. No subject alternative names. |
| `tls.key` | Its private key. Git-ignored and **not in the repo**; on this machine only. |
| `default-values.yaml` | The chart's default values, for reference |

## What `values.yaml` sets

- **Entry points:** `web` on 80 (NodePort 30000) redirects permanently to `websecure` on 443 (NodePort 30001).
- **Dashboard:** enabled in secure mode (`api.insecure: false`), at `Host(dashboard.localhost)` on `websecure`, behind
  a `Middleware` that uses a basic-auth Secret created in `extraObjects` (user `admin`, password placeholder).
- **Providers:** the Kubernetes Ingress provider and IngressClass are off; the **Gateway API** provider is on, with
  HTTP and HTTPS listeners that accept routes from all namespaces. The HTTPS listener terminates TLS with a Secret
  named `local-selfsigned-tls` that you must create first, from `tls.crt` and `tls.key`:
  ```bash
  kubectl -n traefik create secret tls local-selfsigned-tls --cert=tls.crt --key=tls.key
  ```
- **Observability:** general logs at INFO, access logs on, and Prometheus metrics on.

## If you ever install it

```bash
helm repo add traefik https://traefik.github.io/charts
kubectl create namespace traefik
kubectl -n traefik create secret tls local-selfsigned-tls --cert=tls.crt --key=tls.key
read -rs DASH_PW      # the dashboard password, not saved to any file
helm upgrade --install traefik traefik/traefik -n traefik -f values.yaml \
  --set "extraObjects[0].stringData.password=$DASH_PW"
```

Things to settle first:

- **It competes with NGF.** Both implement Gateway API. Two controllers in one cluster is possible (each owns its
  own `GatewayClass`), but both want ports 80 and 443 on a LoadBalancer address, so give each its own address (see
  `../metallb/README.md`).
- **Use cert-manager instead of this certificate.** `*.docker.localhost` has no use on this network. Issue one from
  the `homelab-ca` issuer for a real name.
- **Don't commit the dashboard password**: pass it with `--set` or from a Secret you create by hand.
- **Pin the chart version.** Neither the chart nor Traefik's version is pinned or tested here.
- The dashboard rule `Host(dashboard.localhost)` only works with a hosts entry on the client.

## Checked (2026-12-23)

- No Traefik workload, namespace or `HelmChart` exists in the cluster.
- The certificate is `CN=*.docker.localhost`, expires 2027-03-20, and `tls.key` is present locally and git-ignored.
- Not checked: whether the chart still accepts these values.
