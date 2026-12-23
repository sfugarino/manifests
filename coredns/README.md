# CoreDNS (high availability)

CoreDNS is the cluster's DNS: every pod resolves service names and the internet through it. k3s installs and manages it as a
built-in add-on (like `../metrics-server/README.md`), with one replica. Until 2026-12-23 that single replica ran on
`turing-six`, the Jetson that carries the GPU workloads, so a reboot or an out-of-memory event there would have stopped name
resolution for the whole cluster. This directory holds the changes that fix that.

## What was changed

| | |
|---|---|
| Replicas | 2 (was 1) |
| Placement | A topology spread rule that k3s already sets (`maxSkew: 1` on the hostname, `DoNotSchedule`) puts the replicas on different nodes. They run on `turing-four` and `radxa-dragon-q6a` today |
| Node affinity | Required: not `latte-panda`, which can't pull images from external registries. Preferred: nodes labelled `homelab/stateful=true`, which keeps DNS off the GPU boards |
| PodDisruptionBudget | `coredns`, `minAvailable: 1`, so a node drain can't take down both replicas |

## Files

| File | Purpose |
|---|---|
| `coredns-patch.yaml` | The change to the Deployment: 2 replicas and the node affinity |
| `coredns-ha.yaml` | The PodDisruptionBudget |

```bash
kubectl -n kube-system patch deploy coredns --patch-file coredns-patch.yaml
kubectl apply -f coredns-ha.yaml
```

## Will k3s undo it?

It shouldn't. k3s applies its CoreDNS manifest with a record of the fields it owns (the `objectset.rio.cattle.io/applied`
annotation on the Deployment), and that record contains neither `replicas` nor `affinity`, so k3s leaves both alone when it
restarts. A k3s upgrade ships a new manifest, so after one, check that CoreDNS still has 2 replicas:

```bash
kubectl -n kube-system get deploy coredns
kubectl -n kube-system get pods -l k8s-app=kube-dns -o wide
```

The PodDisruptionBudget is a separate object that k3s doesn't touch.

## Tested (2026-12-23)

- **Rollout:** a probe pod looked up a cluster name every half second during the change: 240 lookups, 0 failures.
- **Pod loss:** I deleted one CoreDNS pod, as if its node had died, while a probe resolved an internal and an external name
  100 times: 0 failures.
- Not tested: a whole node going down, or a k3s restart.

## Still on `turing-six`

`metrics-server` and `local-path-provisioner` are also single replicas on `turing-six`. They matter much less: metrics-server
only feeds `kubectl top` and autoscalers (nothing here uses an HPA), and local-path-provisioner is needed only to create *new*
local-path volumes; existing volumes keep working without it.
