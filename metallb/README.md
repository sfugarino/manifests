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

**The router's DHCP range must not include either range.** The first range assumes DHCP stops at `.235`.
Confirm on the router that `.200-221` is excluded too. If it isn't, a device could be given an address MetalLB
is also announcing.

`10.0.0.237` is in the first range but is never used: the router answers ARP for it, so a Service given that
address would be unreachable. Pin Services away from it. `10.0.0.255` is the broadcast address.

## Assigned addresses (2026-12-23)

| IP | Service |
|---|---|
| `10.0.0.200` | `rabbitmq-system/rabbitmq-gateway-nginx` |
| `10.0.0.201` | `ntfy/ntfy` |
| `10.0.0.236` | `keycloak/keycloak` |
| `10.0.0.238` | `tensorfold/tensorfold-engine` |
| `10.0.0.239` | `open-webui/open-webui-tcp` |
| `10.0.0.240` | `longhorn-system/longhorn-frontend` |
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
