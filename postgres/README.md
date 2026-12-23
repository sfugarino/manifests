# postgres (old files for Keycloak's database; superseded)

**Don't apply anything in this directory.** These are earlier attempts at the PostgreSQL that backs Keycloak.
The Postgres that is actually running is defined in `../keycloak/keycloak.yaml` and uses `../keycloak/pg-pvc-lh.yaml`
(see `../keycloak/README.md`). There is no other PostgreSQL in the cluster.

## Why applying these would hurt

`postgres.yaml` has the same name and namespace as the live Deployment (`postgres` in `keycloak`), so
`kubectl apply -f postgres.yaml` would overwrite it with an older definition:

- **A different volume:** it mounts the claim `pg-pvc-lp`, which doesn't exist in the cluster. The pod would stay
  Pending, and Keycloak would lose its database. (The live data is on `pg-pvc-lh` and would be untouched, but not
  in use.)
- **A hard-coded password:** it sets `POSTGRES_PASSWORD` to a literal instead of reading the
  `keycloak-credentials` Secret. It would also not match the password stored in the live database.
- **A node selector `keycloak: "true"`** instead of the `homelab/stateful` group; no node has that label.
- **`POSTGRES_LOG_STATEMENT=all`**, which logs every query.

`postgres-service.yaml` has no namespace and type `LoadBalancer`; applied from the wrong context it would create a
database Service in `default` with a LAN address from the MetalLB pool.

## Files

| File | State |
|---|---|
| `postgres.yaml` | Old Deployment with a literal password and the `pg-pvc-lp` claim. **Superseded.** |
| `postgres-service.yaml` | Old LoadBalancer Service, with no namespace. **Superseded**; the live Service is ClusterIP. |
| `pg-pvc-lh.yaml` | Longhorn PVC `pg-pvc-lh`, 30Gi. **Identical to `../keycloak/pg-pvc-lh.yaml`**, and it is the volume in use. |
| `pg-pvc-lp.yaml`, `pg-pvc.yaml` | `local-path` PVCs (20Gi) in `keycloak`. Neither exists in the cluster. |
| `pg-nfs-pvc.yaml`, `nfs-values.yaml`, `nfs-provisioner.sh` | An NFS-backed variant: an NFS provisioner for `/mnt/ssd/postgres` on `192.168.1.83`, and a 40Gi ReadWriteMany PVC. That address isn't on the current `10.0.0.0/24` network, there is no `nfs-system` namespace and no `postgres-nfs-client` StorageClass, and NFS isn't used in this cluster. Unused. |

## What is actually running

| | |
|---|---|
| Deployment | `postgres` in `keycloak`, image `mirror.gcr.io/postgres:17`, 1 replica, strategy `Recreate` |
| Data | PVC `pg-pvc-lh` (Longhorn, 30Gi), on any `homelab/stateful=true` node |
| Password | From the Secret `keycloak-credentials` (created by `../keycloak/create-credentials.sh`) |
| Service | `postgres:5432`, ClusterIP, in-cluster only |
| Backups | None (Longhorn has no backup target; see `../longhorn/README.md`) |

## Suggestion

The directory has no use left and the same names as live objects, which makes it a trap. I'd delete it (git keeps
the history), or move the NFS files to a `postgres-old/` directory. I haven't done either.

## Checked (2026-12-23)

- The live `postgres` Deployment uses `pg-pvc-lh`, the `homelab/stateful` node group and the Secret, not the
  files here, and no PVC named `pg-pvc-lp` or `pg-pvc` exists.
- Not checked: whether any data is left on NFS at the old address.
