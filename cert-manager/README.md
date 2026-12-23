# cert-manager

cert-manager v1.20.2 (Helm chart `cert-manager-v1.20.2`), namespace `cert-manager`. **This directory holds no
manifests.** cert-manager is already running, but nothing in this repo installs it, so this README records
what is deployed. The related example files are in `../cert-issuer/`.

## What is deployed

| Item | Value |
|---|---|
| Components | `cert-manager` (controller), `cert-manager-cainjector`, `cert-manager-webhook`, one replica each |
| Images | `quay.io/jetstack/cert-manager-*:v1.20.2` |
| Helm release | `cert-manager`, revision 2 (first installed 2026-05-08, upgraded 2026-05-14) |
| Gateway API | Enabled, so `Gateway` resources can request certificates |
| CRDs | Installed by the chart (`crds.enabled: true`) |

The values it runs with (`helm get values cert-manager -n cert-manager`):

```yaml
config:
  apiVersion: controller.config.cert-manager.io/v1alpha1
  kind: ControllerConfiguration
  enableGatewayAPI: true
crds:
  enabled: true
```

## Install

```bash
helm repo add jetstack https://charts.jetstack.io
helm upgrade --install cert-manager jetstack/cert-manager --version v1.20.2 \
  -n cert-manager --create-namespace \
  --set crds.enabled=true --set config.enableGatewayAPI=true \
  --set config.apiVersion=controller.config.cert-manager.io/v1alpha1 --set config.kind=ControllerConfiguration
```

Saving those values as a `values.yaml` here would make this repeatable. I haven't done that.

## Private CA for LAN services (`homelab-ca.yaml`)

`homelab-ca.yaml` creates the only `ClusterIssuer` in the cluster that other services are meant to use:

1. `homelab-selfsigned` (a self-signed `ClusterIssuer`) signs the CA certificate `homelab-ca` (10 years, in the
   `cert-manager` namespace, Secret `homelab-ca`).
2. `homelab-ca` (a CA `ClusterIssuer`) signs service certificates.

To get a certificate for a Gateway, add the annotation `cert-manager.io/cluster-issuer: homelab-ca` and an HTTPS
listener with a `hostname` and `tls.certificateRefs` (see `../rabbitmq/ingress.yaml`). Certificates last 90
days and renew themselves. For anything else, create a `Certificate` with `issuerRef: {name: homelab-ca, kind: ClusterIssuer}`.

**Clients must trust the CA once**, or browsers and `curl` will report an untrusted certificate. Export it:

```bash
kubectl -n cert-manager get secret homelab-ca -o jsonpath='{.data.ca\.crt}' | base64 -d > homelab-ca.crt
```

On Ubuntu:
`sudo cp homelab-ca.crt /usr/local/share/ca-certificates/homelab-ca.crt && sudo update-ca-certificates`.
Firefox keeps its own store (Settings, Certificates, Authorities, Import). Phones and other machines each need the
file too. The CA's private key stays in the cluster Secret; don't copy it out.

## Issuers and certificates in the cluster

The other issuers are namespaced and self-signed or backed by a private CA, so no certificate is publicly
trusted. The two `ClusterIssuer`s above are the shared ones.

| Namespace | Issuer | Type | Certificates |
|---|---|---|---|
| `azurite` | `cert-issuer` | self-signed | `azurite-certificate` |
| `nginx-gateway` | `selfsigned-issuer` | self-signed | `nginx-gateway-ca` (the CA) |
| `nginx-gateway` | `nginx-gateway-issuer` | CA, from `nginx-gateway-ca` | `nginx`, `nginx-gateway` |
| `rabbitmq-system` | `selfsigned-issuer` | self-signed | `cluster-operator-serving-cert`, `metrics-certs` (created by the RabbitMQ operator's install manifest) |
| `rabbitmq-system` | `homelab-ca` (cluster-wide) | CA | `rabbitmq-gateway-tls`, the HTTPS certificate for `rabbitmq.home.arpa` |

All seven certificates are `Ready` and renew automatically. The soonest expiry is `azurite-certificate` on
2027-02-01 (renews from 2027-01-17).

```bash
kubectl get issuer,clusterissuer,certificate -A
kubectl get certificaterequest,order,challenge -A      # troubleshooting a certificate that isn't Ready
```

## `../cert-issuer/` (not applied)

An attempt at a Let's Encrypt `ClusterIssuer` and a `Certificate` for a `dashboard.local` Kubernetes dashboard.
Neither is in the cluster, and as written they can't work:

- The ACME `server` is `https://dashboard.local`, which isn't an ACME directory. Let's Encrypt's is
  `https://acme-v02.api.letsencrypt.org/directory`.
- Let's Encrypt can't issue for a `.local` name; it only signs publicly resolvable domains.
- The contact email in the issuer ends in `.co`, which looks like a typo, and the DNS-01 solver points at a Cloudflare token
  Secret that doesn't exist.

For a LAN-only name, use a CA issuer like the `nginx-gateway` one instead.

## Notes

- The three pods run on different nodes (`turing-five`, `turing-eight`, `dragon-two`), so losing one node
  doesn't take all of cert-manager down. There is only one replica of each, though, and while the webhook is
  down, creating or changing any cert-manager resource fails.

## Checked (2026-12-23)

- All 3 pods are running and all 7 certificates are Ready.
- Issuing a new certificate works: `rabbitmq-gateway-tls` was issued by `homelab-ca` within seconds, and the served certificate verifies against the CA.
- Not checked: a renewal.
