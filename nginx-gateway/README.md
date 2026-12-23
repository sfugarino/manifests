# NGINX Gateway Fabric

NGINX Gateway Fabric 2.6.0 (Helm chart `nginx-gateway-fabric-2.6.0`, release `ngf`), namespace `nginx-gateway`.
It implements the Kubernetes **Gateway API**; the cluster has no classic Ingress controller. **This directory
holds no manifests.** NGF is already running, but nothing in this repo installs it, so this README records what
is deployed and how the one Gateway in use is built.

## What is deployed

| Item | Value |
|---|---|
| Control plane | Deployment `ngf-nginx-gateway-fabric`, 1 replica (on `dragon-two`) |
| Helm release | `ngf`, revision 1, installed 2026-05-14, **no user values** (chart defaults) |
| GatewayClass | `nginx`, controller `gateway.nginx.org/nginx-gateway-controller`, accepted |
| Gateway API CRDs | `v1.6.3`, **standard** channel (`HTTPRoute`, `GRPCRoute`, `TLSRoute`, `Gateway`, ...). **Supplied by k3s**, not by this install (see below). |
| NGF config | `NginxGateway/ngf-config`: log level `info` |
| Class defaults | `NginxProxy/ngf-proxy-config`: dual-stack, data plane image `nginx-gateway-fabric/nginx:2.6.0`, 1 replica, Service type `LoadBalancer` with `externalTrafficPolicy: Local` |
| TLS between control and data plane | Certificates `nginx`, `nginx-gateway` and `nginx-gateway-ca`, issued by cert-manager (see `../cert-manager/README.md`) |

NGF creates a data-plane Deployment and Service **for each Gateway**, in the Gateway's own namespace.

## Gateways in use

| Gateway | Namespace | Address | Routes |
|---|---|---|---|
| `rabbitmq-gateway` | `rabbitmq-system` | `10.0.0.200` | `rabbitmq-management` for `rabbitmq.home.arpa` on HTTPS, and `rabbitmq-http-redirect` (HTTP to HTTPS) |

Its manifests are in `../rabbitmq/ingress.yaml`. It's the pattern to copy:

- An **`NginxProxy`** in the Gateway's namespace sets the Service to `LoadBalancer` with a fixed
  `loadBalancerIP` from the MetalLB pool (see `../metallb/README.md`).
- The **`Gateway`** points at it with `spec.infrastructure.parametersRef`. It has an `http` listener and an `https`
  listener (`tls.mode: Terminate`, `certificateRefs` naming a Secret), both with a `hostname`. The annotation
  `cert-manager.io/cluster-issuer: homelab-ca` makes cert-manager create that Secret's certificate.
- An **`HTTPRoute`** in the same namespace attaches to the `https` listener (`parentRefs` with `sectionName`) and
  sends the hostname to a Service. A second `HTTPRoute` on the `http` listener uses a `RequestRedirect` filter
  to send plain HTTP to HTTPS (301).

```bash
kubectl get gatewayclass,gateway,httproute -A
kubectl -n nginx-gateway logs deploy/ngf-nginx-gateway-fabric
kubectl -n <namespace> get pods -l gateway.networking.k8s.io/gateway-name=<gateway>   # its data plane
```

A request whose `Host` header matches no route gets a 404 from the data plane.

## Install

```bash
helm install ngf oci://ghcr.io/nginx/charts/nginx-gateway-fabric --version 2.6.0 -n nginx-gateway --create-namespace
```

I haven't confirmed this is the command that was used originally.

**The Gateway API CRDs come from k3s.** k3s ships them as a built-in add-on (`gateway-api-crd`, applied from
`/var/lib/rancher/k3s/server/manifests/gateway-api-crd.yaml`), and they are the standard channel at v1.6.3. Don't
apply a separate set on this cluster: k3s would overwrite it, and the version follows the k3s release (see
`../system-upgrade/README.md`). On a cluster without k3s's copy you would need to install them first, from the
Gateway API release that matches the NGF version.

## Adding another Gateway

The MetalLB pool has addresses free again (`10.0.0.200-221`), so a Gateway can take a LoadBalancer IP. Copy
`../rabbitmq/ingress.yaml`, change the names, namespace, address, hostname and backend, and add the hostname to
your DNS or hosts file.

## TLS

HTTPS listeners get their certificate from cert-manager through the `homelab-ca` ClusterIssuer, a private CA
(`../cert-manager/README.md`), so clients must trust that CA. A request for a hostname that no listener has fails
the TLS handshake ("unrecognized name") instead of returning 404. Certificates last 90 days and renew automatically.

## Not in use

- **Classic `Ingress` objects.** The cluster has no IngressClass and no Ingress controller, so an `Ingress` with
  `ingressClassName: nginx` does nothing. Old experiments of that kind were removed from the repo; use Gateway API routes.

## Checked (2026-12-23)

- The control plane and the `rabbitmq-gateway` data plane are running; the GatewayClass is accepted and the
  Gateway is programmed.
- `https://rabbitmq.home.arpa/` returns 200 with a certificate that verifies against the CA, `http://` returns a 301 to it, and the management API answers over HTTPS.
- Not checked: an NGF upgrade, or a data plane with more than one replica.
