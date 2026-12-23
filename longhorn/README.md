# Longhorn

Longhorn 1.11.2 (Helm chart `longhorn-1.11.2`), namespace `longhorn-system`. It provides the default
`longhorn` StorageClass: replicated block volumes that can follow a pod between nodes.

## Install

```bash
helm repo add longhorn https://charts.longhorn.io
helm install longhorn longhorn/longhorn --version 1.11.2 -n longhorn-system --create-namespace -f values.yaml
```

Nodes need `open-iscsi`. `turing-six` (Jetson) has no iSCSI modules, so volumes can't attach there; apps on that
node use `local-path` instead.

> **The repo's `values.yaml` is not what is installed.** `helm get values longhorn -n longhorn-system` shows
> no user values at all (revision 1, installed 2026-05-06). The delete-pod policy below and the UI address were
> changed on the live objects, not through Helm. Running `helm upgrade` with `values.yaml` would also apply its
> `global.nodeSelector` (`differentpla.net/longhorn-storage-node=true`). Only 4 of the 11 nodes have that label,
> so Longhorn's components would be limited to those 4 nodes. Check before upgrading.

## Files

| File | Purpose |
|---|---|
| `values.yaml` | Intended Helm values: UI LoadBalancer pinned to `10.0.0.240`, and `nodeDownPodDeletionPolicy` |
| `default-values.yaml` | The chart's default values, for reference |
| `longhorn-values.yaml` | An older full copy of the chart values, with mixed image tags (`v1.4.0`, `v1.11.0`). Not what is installed. |
| `restricted_sc.yaml` | A `restricted-sc` StorageClass (3 replicas, node selector `storage`). **Not applied**; it doesn't exist in the cluster. |
| `longhorn-pvc.yaml` | A ReadWriteMany PVC bound to a PV `longhorn-pv`, which doesn't exist. Not used. |
| `lh-test.yaml` | A test pod in the `keycloak` namespace that mounts Keycloak's Postgres volume `pg-pvc-lh`. **Don't apply it**: the volume is RWO and Postgres is using it. |

## What is deployed

| Item | Value |
|---|---|
| UI | `http://10.0.0.240` (Service `longhorn-frontend`, pinned by annotation). There is no login, so anyone on the LAN can use it. |
| Nodes | 11, all ready and schedulable |
| StorageClasses | `longhorn` (default), `longhorn-static`; `local-path` is the other class in the cluster |
| Replicas | The `longhorn` StorageClass asks for **3 replicas**. The global `default-replica-count` setting is 2, but the class overrides it. |
| Data path | `/var/lib/longhorn/` on each node |
| Node-down policy | `delete-both-statefulset-and-deployment-pod`: when a node dies, its pods are force-deleted so they restart elsewhere and reattach their volumes (the default leaves them stuck until the node returns) |
| Node drain policy | `block-if-contains-last-replica` |
| Replica auto-balance | Disabled |

```bash
kubectl -n longhorn-system get volumes.longhorn.io        # volumes, attach state and health
kubectl -n longhorn-system get nodes.longhorn.io          # per-node disk status
kubectl get pvc -A | grep longhorn
```

Apps with stateful pods use the node label `homelab/stateful=true` to choose nodes where Longhorn volumes can
follow them. That label is set by hand and isn't in git.

## Backups

**None.** The `default` backup target has no URL and is not available, and there are no recurring jobs. Losing
volumes, or enough nodes at once, loses the data of everything on Longhorn (Keycloak's database, RabbitMQ,
Vault, the Docker registry, Open WebUI). Replicas protect against a node failure, not against deleting a PVC.
To get backups, point a backup target at S3 or NFS (MinIO is in this cluster) and add recurring jobs.

## Checked (2026-12-23)

- The release is `deployed`, all 11 Longhorn nodes are ready, and all 10 volumes are attached and healthy.
- Not checked: restoring a volume, a replica rebuild after a node loss, or upgrading the chart.
