# SQL Server (Azure SQL Edge)

A single Microsoft **Azure SQL Edge** (SQL Server 2019 engine, version 15.0.2000.1574, ARM64, Developer edition) in
namespace `mssql`, with a Longhorn volume and a LoadBalancer. It runs on ARM, which regular SQL Server images don't, so
Azure SQL Edge is the image used here. Nothing else in this repo connects to it.

## What is deployed

| | |
|---|---|
| Deployment | `mssql-deployment`, 1 replica, strategy `Recreate`, image `mcr.microsoft.com/azure-sql-edge` (**no tag**, so it follows `latest`), 2 CPUs and 2G of memory (requests equal limits) |
| Node | Any `homelab/stateful=true` node, with a soft preference away from other stateful apps. It is on `turing-three` today. |
| Address | `10.0.0.243:1433` (LoadBalancer, pinned by annotation; see `../metallb/README.md`) |
| Storage | PVC `mssql-pvc`, Longhorn, 100Gi, mounted at `/var/opt/mssql/data` |
| Login | `sa`, with the password in the Secret `mssql-secret` (key `MSSQL_SA_PASSWORD`) |

Edition `Developer` and `ACCEPT_EULA=Y` are set in the Deployment: Developer is for development and testing only, not
production use.

## Install

```bash
./create-credentials.sh                 # random sa password into the Secret mssql-secret (does nothing if it exists)
kubectl apply -f pvc.yaml -f deployment.yaml
```

Read the password back without printing it into a log:

```bash
kubectl -n mssql get secret mssql-secret -o jsonpath='{.data.MSSQL_SA_PASSWORD}' | base64 -d; echo
```

SQL Server uses `MSSQL_SA_PASSWORD` only when it first creates the `master` database. To change the password on a
running server, run `ALTER LOGIN sa WITH PASSWORD = '...'` as well as updating the Secret.

## Connect

```
Server=10.0.0.243,1433;User Id=sa;Password=<from the Secret>;TrustServerCertificate=True
```

The server uses a self-signed certificate (TLS 1.0 to 1.2 are allowed), so clients need `TrustServerCertificate=True`
or the cert has to be trusted. In the cluster use `mssql.mssql.svc.cluster.local`. The port is open to the whole LAN and
`sa` is the only login worth using, so prefer a per-app login and a ClusterIP Service if only in-cluster apps connect.

## Things to know

- **Azure SQL Edge is a retired product.** Microsoft announced its retirement for 30 September 2025, so it gets no
  more updates or security fixes, and the untagged image may stop being published. For a supported ARM database, look
  at PostgreSQL or run SQL Server on an x86 node. I haven't checked the current status of the image.
- **The image isn't pinned.** The pod runs digest `sha256:9026…` today, but a rebuild or a pull on a new node
  could get a different image. Pin the tag or digest you have tested.
- **The data was restored in December and it is thin.** The volume was deleted on 2026-11-29 and restored on
  2026-12-18 from an orphaned Longhorn replica last written on 2026-09-24. It holds only the system databases
  (`master`, `model`, `msdb`, `tempdb`) and 4 logins, with no user databases, credentials, linked servers or agent
  jobs. Copies are kept on `turing-four` under `/root` (`mssql-replica-20260924`, `mssql-merged-20260924.img`, and
  the `lhmerge.py` tool). Don't delete them, or the orphan replica in `/var/lib/longhorn/replicas`, without checking.
- **A known log error after the restore.** SQL Server reports a Service Master Key error (33095), because the machine
  key in `/var/opt/mssql/secrets` lived in the container and not on the volume. Only the data directory is
  mounted. If you create encrypted objects, mount `/var/opt/mssql/secrets` on a volume too.
- **No backups.** Longhorn has no backup target (see `../longhorn/README.md`), and there are no SQL backups. This
  is how the volume was lost in the first place. Use `BACKUP DATABASE ... TO URL` or `sqlcmd` dumps to somewhere
  off the cluster, or enable Longhorn backups.
- **One replica.** A node outage means a gap while the pod moves to another node and the volume reattaches.

## Files

| File | Purpose |
|---|---|
| `create-credentials.sh` | Creates the `mssql-secret` Secret with a random `sa` password |
| `deployment.yaml` | The Deployment and the LoadBalancer Service |
| `pvc.yaml` | The 100Gi Longhorn volume |

## Checked (2026-12-23)

- The pod is running on `turing-three`, and `10.0.0.243:1433` accepts connections.
- The logs show Microsoft Azure SQL Edge Developer, 15.0.2000.1574, ARM64.
- Not checked: a login, the contents of the databases, or the image's current availability.
