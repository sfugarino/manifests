# cert-issuer (not applied)

An attempt at a Let's Encrypt `ClusterIssuer` and a `Certificate` for a `dashboard.local` Kubernetes dashboard.
**Neither is in the cluster, and as written they can't work.** For the issuers that are in use, read
`../cert-manager/README.md`.

| File | What it is |
|---|---|
| `cert-issuer.yaml` | A `ClusterIssuer` named `letsencrypt`, with a DNS-01 solver for Cloudflare |
| `cert.yaml` | A `Certificate` for `dashboard.local` in the namespace `kubernetes-dashboard` |

## Why they can't work

- The ACME `server` is `https://dashboard.local`. It has to be an ACME directory such as
  `https://acme-v02.api.letsencrypt.org/directory`.
- Let's Encrypt only signs publicly resolvable domains, never `.local` names.
- The contact email ends in `.co`, which looks like a typo, and the Cloudflare token Secret `dashboard-api-token`
  doesn't exist.
- The namespace `kubernetes-dashboard` doesn't exist on this cluster.

## Instead

For LAN names use the private CA issuer `homelab-ca` (`../cert-manager/homelab-ca.yaml`) and a Gateway listener
(`../rabbitmq/ingress.yaml` is the working example). These two files can be deleted.
