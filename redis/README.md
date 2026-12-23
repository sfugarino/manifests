# Redis (not deployed)

A single Redis server on a Longhorn volume, exposed with a LoadBalancer. **Nothing is running.** As of
2026-12-23 there is no `redis` namespace, no Redis pod, Service or PVC, and no node carries the label the pod needs.
Nothing else in this repo refers to this Redis (`argocd` has its own internal `argocd-redis`).

## Files

| File | Purpose |
|---|---|
| `redis-pvc.yaml` | PVC `redis-longhorn-pvc` in namespace `redis`: Longhorn, ReadWriteOnce, 40Gi |
| `redis.yaml` | Service `redis-server` (LoadBalancer, port 6379) and a one-replica StatefulSet running image `redis` |

## Deploy

```bash
kubectl create namespace redis
kubectl label node <node> redis=true           # the pod only schedules on a node with this label
kubectl apply -f redis-pvc.yaml -f redis.yaml
```

The files don't create the namespace. `redis=true` is a hand-set label, and no node has it now.

## Problems to fix first

- **No password.** The server runs with no config, so it has no authentication. Behind a LoadBalancer that is
  reachable by anything on the LAN, and the image's default protected mode would refuse remote clients anyway.
  Don't "fix" that by turning protected mode off without also setting a password
  (`--requirepass` from a Secret, as in `../keycloak/create-credentials.sh`), and prefer a ClusterIP Service if
  only in-cluster apps connect.
- **Unpinned image.** `image: redis` is `latest`; pin a version (and use a registry that works from every node,
  such as `mirror.gcr.io/redis:<version>` as the Postgres manifest does).
- **No resource limits.** Redis can grow until the node's memory is exhausted. Set `maxmemory` and a memory limit.
- **Persistence is the image's default snapshotting only.** There is no `--appendonly yes`, so a crash can lose
  recent writes.
- **`serviceName: "redis"`** names a headless Service that doesn't exist. It's harmless for one replica; either
  create it or point it at an existing Service.
- **A LoadBalancer takes an address from the MetalLB pool** (see `../metallb/README.md`). The pool has room now,
  but pin an address if you want a stable one.
- **Placement.** It uses a `redis=true` label instead of the `homelab/stateful=true` group the other stateful apps
  use. With a Longhorn volume it could use that group and move with the volume if a node fails.
- **Backups.** Longhorn has no backup target (see `../longhorn/README.md`).

## Checked (2026-12-23)

- The `redis` namespace doesn't exist, and no Redis workload or volume is in the cluster.
- No node has `redis=true`.
- Not checked: these manifests against the current cluster. They date from April 2026 and haven't been applied recently.
