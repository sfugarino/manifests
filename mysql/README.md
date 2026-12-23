# MySQL (not deployed)

A single MySQL 8.0 server on a Longhorn volume, exposed with a LoadBalancer. **Nothing is running.** As of
2026-12-23 there is no `mysql` namespace, and no MySQL pod, Service or PVC. Nothing else in this repo refers to it,
and no pod in the cluster has a `mysql://` URL.

> **The root password is committed.** `secret.yaml` holds the MySQL root password (base64 is not encryption; it
> is 10 characters). The repository is public and the file is in git history, so treat that password as exposed
> and don't reuse it. Replace it with a random one before deploying, the way `../keycloak/create-credentials.sh`
> and `../minio/create-credentials.sh` do, and take `secret.yaml` out of the repo.

## Files

| File | Purpose |
|---|---|
| `mysql-pvc.yaml` | PVC `mysql-pvc` in namespace `mysql`: Longhorn, **ReadWriteMany**, 30Gi |
| `secret.yaml` | Secret `mysql-pass` with the root password (see the warning above) |
| `mysql.yaml` | Deployment `mysql`: `mysql:8.0`, 1 replica, `Recreate` strategy, pinned to `turing-three`, data in `/var/lib/mysql` |
| `service.yaml` | Service `mysql` (LoadBalancer, port 3306) |

## Deploy

```bash
kubectl create namespace mysql
kubectl apply -f mysql-pvc.yaml -f secret.yaml -f mysql.yaml -f service.yaml
```

The files don't create the namespace. Use a Secret with a new password rather than the committed one.

## Problems to fix first

- **The committed password** (above).
- **The database is exposed.** The Service is a LoadBalancer, so anything on the LAN can try the root login on
  port 3306. Use a ClusterIP Service if only in-cluster apps connect, and create a separate user per app instead of
  sharing root.
- **ReadWriteMany is not needed.** A single MySQL pod only needs ReadWriteOnce. On Longhorn, ReadWriteMany makes
  an NFS share on top of the volume, which is slower and a poor fit for a database's files; use ReadWriteOnce.
- **Hostname pin.** `kubernetes.io/hostname: turing-three` means MySQL can't restart elsewhere if that node is down.
  The other stateful apps use the `homelab/stateful=true` node group, and a Longhorn volume can follow the pod
  (`turing-three` is in that group today).
- **Image version.** `mysql:8.0` is an older line: check its support status and consider a current release
  before relying on it. Pin the exact version, and use a registry that every node can pull from.
- **No resource limits or probes**, so a stuck MySQL isn't restarted and nothing bounds its memory.
- **A LoadBalancer takes an address from the MetalLB pool** (see `../metallb/README.md`).
- **Backups.** Longhorn has no backup target (see `../longhorn/README.md`), so nothing protects the data; plan
  `mysqldump` to somewhere off the cluster.

## Checked (2026-12-23)

- The `mysql` namespace doesn't exist and no MySQL workload or volume is in the cluster.
- Not checked: these manifests against the current cluster. They date from January and April 2026.
