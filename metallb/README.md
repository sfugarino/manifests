# MetalLB

Gives `LoadBalancer` Services a LAN address. MetalLB runs in `metallb-system` (controller `v0.15.3` plus one
speaker per node) in layer 2 mode: a speaker answers ARP for each assigned IP.

## Files

| File | Purpose |
|---|---|
| `address-pool.yaml` | The `IPAddressPool` `default-pool` and the `L2Advertisement` that announces it |
| `alloy-values.yaml` | Alloy Helm values (unrelated to MetalLB; only points Alloy at an existing `alloy-config` ConfigMap) |

MetalLB itself is not installed by anything in this directory, and `helm list` shows no release for it.

## Address pool

```bash
kubectl apply -f address-pool.yaml
```

| Range | Addresses | Notes |
|---|---|---|
| `10.0.0.236-254` | 19 | The original range |
| `10.0.0.200-221` | 22 | Added 2026-12-23 because the first range was full |

**The router's DHCP pool must not include either range.** Fixed on 2026-12-23 on the router (an Xfinity gateway at `10.0.0.1`).
It used to cover the whole subnet, `10.0.0.2` to `10.0.0.253`, so a new device could be handed a MetalLB address (a Wi-Fi device,
MAC `C8:6C:3D:AD:ED:20`, already held `10.0.0.237`). The steps:

1. DHCP reservations were added for all 11 nodes, the Turing Pi board (`10.0.0.198`), the switch (`10.0.0.79`) and the admin
   workstation (`10.0.0.226`), each at the address it already had.
2. The pool's end was then lowered to **`10.0.0.199`**, so **`10.0.0.200`-`.254` are free** for MetalLB, and nothing else gets them
   by DHCP. The pool is now `10.0.0.2`-`10.0.0.199`; the lease time is 2 days.

`turing-one` (`.222`), `turing-five` (`.235`) and the workstation (`.226`) now sit outside the pool and rely on their reservations.
The router's web form checks that a *new* reservation is inside the pool, but existing ones are kept: after the change, the
workstation reconnected and received `10.0.0.226` again from the router. The nodes' own leases renew within a day or two and
are expected to behave the same way; if a node ever changes address, raise the pool's end back to `10.0.0.253` on the router
(Gateway, Connection, Local IP Network) and look at the reservation. A new device that needs a fixed address outside the pool
has to be reserved while the pool still includes it, or set statically on the device.

`10.0.0.237` is in the first range but is never used: the router answers ARP for it, so a Service given that
address would be unreachable. Pin Services away from it. `10.0.0.255` is the broadcast address.

## Assigned addresses (2026-12-23)

| IP | Service |
|---|---|
| `10.0.0.200` | `rabbitmq-system/rabbitmq-gateway-nginx` |
| `10.0.0.201` | `ntfy/ntfy` |
| `10.0.0.202` | `redis/redis-portal` |
| `10.0.0.203` | `openrag/openrag` |
| `10.0.0.204` | `opensearch/opensearch-dashboards-portal` |
| `10.0.0.205` | `cluster-admin/cluster-admin-portal` |
| `10.0.0.206` | `homepage/homepage-portal` |
| `10.0.0.207` | `ntfy/ntfy-gateway-nginx` (HTTPS for the ntfy web app, `ntfy.home.arpa`) |
| `10.0.0.208` | `mcp-tools/ardudeck` |
| `10.0.0.236` | `keycloak/keycloak` |
| `10.0.0.238` | `tensorfold/tensorfold-engine` |
| `10.0.0.239` | `open-webui/open-webui-tcp` |
| `10.0.0.240` | `longhorn-system/longhorn-ui-lan` |
| `10.0.0.241` | `vault/vault-ui` |
| `10.0.0.242` | `tensorfold/tensorfold-web` |
| `10.0.0.243` | `mssql/mssql` |
| `10.0.0.244` | `monitoring/prometeus-stack-grafana` |
| `10.0.0.245` | `default/my-func2-app-http` |
| `10.0.0.246` | `ollama/ollama` |
| `10.0.0.247` | `jupyter/proxy-public` |
| `10.0.0.248` | `mcp-tools/kubernetes-mcp-server` |
| `10.0.0.249` | `minio/minio-console` |
| `10.0.0.250` | `azurite/storage-azurite-service` |
| `10.0.0.251` | `argocd/argocd-server` |
| `10.0.0.252` | `comfyui/comfyui` |
| `10.0.0.253` | `tensorfold/tensorfold-switcher` |
| `10.0.0.254` | `tensorfold/tensorfold-switcher-ui` |

Current state, and how many addresses are left:

```bash
kubectl get svc -A | grep LoadBalancer
kubectl -n metallb-system get ipaddresspool default-pool -o jsonpath='{.status}{"\n"}'
```

## Pinning an address

The pool has `autoAssign: true`, so a Service gets the next free address unless you pin one. Pin the ones
people bookmark:

```yaml
spec:
  type: LoadBalancer
  loadBalancerIP: 10.0.0.200
```

For a Service you don't control (such as an NGINX Gateway Fabric data plane), set it where that component
allows it. The RabbitMQ gateway does it with `NginxProxy.spec.kubernetes.service.loadBalancerIP`.

## Checking that an address is free

Before pinning, make sure nothing on the LAN already answers for it:

```bash
ping -c1 -W1 10.0.0.200 >/dev/null; ip neigh show 10.0.0.200   # INCOMPLETE = nobody answered
```

This only proves nothing answered right now; it doesn't show the router's DHCP range.
