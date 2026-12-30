# Longhorn

Longhorn 1.11.2 (Helm chart `longhorn-1.11.2`), namespace `longhorn-system`. It provides the default
`longhorn` StorageClass: replicated block volumes that can follow a pod between nodes.

## Install

```bash
helm repo add longhorn https://charts.longhorn.io
helm install longhorn longhorn/longhorn --version 1.11.2 -n longhorn-system --create-namespace -f values.yaml
```

Nodes need `open-iscsi`. The Jetson kernel on `turing-six` ships without the iSCSI modules, so they were built and
installed by hand on 2026-12-25 (see [`turing-six-iscsi/`](turing-six-iscsi/)); volumes now attach there. They must be
rebuilt after a kernel upgrade. Apps that were put on `local-path` because of this can use Longhorn now.

> **`values.yaml` matches the live cluster** (checked 2026-12-23 by rendering the chart with it and running
> `kubectl diff`). `helm get values longhorn` shows no user values, because the release was installed without
> them and has never been upgraded (revision 1). One hand-made change remains: the `longhorn-driver-deployer`
> pin to `turing-two`, which `values.yaml` now carries. Always upgrade with it:
> `helm upgrade longhorn longhorn/longhorn --version <ver> -n longhorn-system -f values.yaml`.
> The old `global.nodeSelector` (`differentpla.net/longhorn-storage-node`, 4 of 11 nodes) was removed from the
> file: the manager runs on all 11 nodes. The UI's LAN address is **not** in Helm (see `ui-lan.yaml`), so an
> upgrade leaves it alone. After any upgrade, check that `http://10.0.0.240` still answers.

## Files

| File | Purpose |
|---|---|
| `values.yaml` | Helm values matching the live cluster: driver-deployer pin, `nodeDownPodDeletionPolicy`, data locality `best-effort` |
| `ui-lan.yaml` | LAN access to the UI: a LoadBalancer Service `longhorn-ui-lan` at `10.0.0.240` (`externalTrafficPolicy: Local`) and a NetworkPolicy that allows only the workstation `10.0.0.226`. Applied with `kubectl`, not Helm. |
| `recurring-backup.yaml` | The nightly backup job (`RecurringJob nightly-backup`, 07:00 local, keeps 7), applied with `kubectl` |
| `default-values.yaml` | The chart's default values, for reference |
| `longhorn-values.yaml` | An older full copy of the chart values, with mixed image tags (`v1.4.0`, `v1.11.0`). Not what is installed. |
| `restricted_sc.yaml` | A `restricted-sc` StorageClass (3 replicas, node selector `storage`). **Not applied**; it doesn't exist in the cluster. |
| `longhorn-pvc.yaml` | A ReadWriteMany PVC bound to a PV `longhorn-pv`, which doesn't exist. Not used. |
| `turing-six-iscsi/` | Build script and notes for the iSCSI kernel modules on `turing-six` (the Jetson kernel doesn't include them) |
| `lh-test.yaml` | A test pod in the `keycloak` namespace that mounts Keycloak's Postgres volume `pg-pvc-lh`. **Don't apply it**: the volume is RWO and Postgres is using it. |

## What is deployed

| Item | Value |
|---|---|
| UI | `http://10.0.0.240` (Service `longhorn-ui-lan`). There is no login, so a NetworkPolicy lets only the workstation `10.0.0.226` in (2026-12-23). To allow another device, add its address to `ui-lan.yaml` and apply it. The chart's own `longhorn-frontend` Service is a ClusterIP. |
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

## Volumes, replicas and nodes

![Longhorn: 25 volumes with 3 replicas each, shown against the 11 nodes](volumes-and-replicas.png)

Captured 2026-12-30: 25 volumes, 75 replicas, 517 GiB provisioned. Each dot is a replica; a gold ring is the node where
the volume is attached (where the engine runs). Things the picture shows:

- **Almost every attached volume has a replica on its engine node.** Data locality is `best-effort` (set 2026-12-26 in
  `values.yaml`, the live setting, the `longhorn` StorageClass and each existing volume). Before that, 14 of 19 attached
  volumes ran their engine on a node with no copy, so their I/O crossed the network (now 1 of 24). Longhorn built the local copies
  and dropped a remote one each, so the layout shifted on its own: `turing-six` went from a copy of every volume to 18
  (20 on 2026-12-30).
  The exception is the Grafana volume: its pod runs on `latte-panda`, where scheduling is off, so it reads over the
  network. Its locality was set to `disabled` so Longhorn stops waiting for a replica it can never place there.
- **Every node holds at least one replica.** `dragon-two` holds 6, and `turing-eight`, `radxa-dragon-q6a`,
  `latte-panda` and `rock-pi-4b` one or two each, because a pod runs there. Replica auto-balance is still disabled, so
  replicas move only when locality asks for one.
- **Scheduling is off on `latte-panda`, `radxa-dragon-q6a` and `rock-pi-4b`** (set live 2026-12-27): they have little
  free space or slower disks, so they get no new replicas. The replicas they already hold were left in place. Scheduling
  was found switched back on for the last two later that day (cause unknown, so a new volume put a replica on
  `rock-pi-4b`) and was turned off again. It is a setting on the Longhorn node objects, not in `values.yaml`, so a
  reinstall turns it back on:
  `kubectl -n longhorn-system patch nodes.longhorn.io <node> --type merge -p '{"spec":{"allowScheduling":false}}'`.
- **The registry volume took longest.** Its fourth replica (50 GiB volume, large snapshot chain) sat at 51% for about
  half an hour before it finished and the extra copy was dropped.
- **Three volumes were added on 2026-12-27:** `cluster-admin-audit` (the Cluster Admin audit log), and Alertmanager's
  and Grafana's data (`monitoring`), which used to be `emptyDir`. They had no backup until 2026-12-28 (see [Backups](#backups)).
- **The JupyterHub database moved to Longhorn on 2026-12-30** (`jupyter/hub-db-dir`, from `local-path`).
- **24 of the 25 volumes were attached and healthy** on 2026-12-30. `keycloak/keycloak-dumps` was detached, as it is
  between its nightly dumps.

The image is drawn from the Longhorn resources (`volumes.longhorn.io`, `replicas.longhorn.io`, `nodes.longhorn.io`), so it
goes out of date as volumes are added. Redraw it with `python3 docs/draw-diagrams.py` from the repository root (needs
`kubectl` and `chromium`; it also rewrites the two pictures in `docs/`), then update the figures above.

## Backups

Backups go to a NAS on the LAN (`10.0.0.3`), set up on 2026-12-28.

| Item | Value |
|---|---|
| Backup target | `cifs://10.0.0.3/longhorn` (SMB share `longhorn`; the `BackupTarget` named `default`) |
| Credentials | Secret `nas-smb-longhorn` in `longhorn-system` (keys `CIFS_USERNAME`, `CIFS_PASSWORD`, user `longhorn`). Not in git. |
| Schedule | `RecurringJob nightly-backup`: every day at 07:00 cluster-local time (US Eastern; 12:00 UTC), keep the last 7 per volume, one volume at a time |
| Scope | Group `default`. Every volume carries the label `recurring-job-group.longhorn.io/default: enabled`, so new volumes are included. To skip one, replace it with an unused group label (see below). |
| Manifest | [`recurring-backup.yaml`](recurring-backup.yaml) |

Set the target and credentials (live settings, not in `values.yaml`, so a reinstall loses them):

```bash
kubectl -n longhorn-system create secret generic nas-smb-longhorn \
  --from-literal=CIFS_USERNAME=longhorn --from-literal=CIFS_PASSWORD='<password>'
kubectl -n longhorn-system patch backuptargets.longhorn.io default --type merge \
  -p '{"spec":{"backupTargetURL":"cifs://10.0.0.3/longhorn","credentialSecret":"nas-smb-longhorn"}}'
kubectl apply -f recurring-backup.yaml
```

Restore a backup into a new volume with a `Volume` whose `spec.fromBackup` is
`cifs://10.0.0.3/longhorn?backup=<backup-name>&volume=<volume-name>` (or use the UI's Backup page). It restores while
attached, then detaches when done; mount it with a PV and PVC.

Things to know:

- **Schedules use the cluster's local time, not UTC.** Longhorn creates a plain Kubernetes CronJob without a time zone, and
  the controller reads it in its own zone (US Eastern here). The first run on 2026-12-28 started at 07:00 Eastern (12:00 UTC),
  took about 9 minutes, and made 21 backups, all Completed. The dump CronJobs behave the same way.
- **Detached volumes are skipped unless allowed.** The first run skipped the two detached volumes (`keycloak-dumps` and
  `jupyter/claim-admin`). The setting `allow-recurring-job-while-volume-detached` was turned on (`true`) on 2026-12-29 so
  Longhorn attaches, backs up and detaches them. It is a live setting, not in `values.yaml`, so a reinstall resets it:
  `kubectl -n longhorn-system patch settings.longhorn.io allow-recurring-job-while-volume-detached --type merge -p '{"value":"true"}'`.
- **Retention cleanup warned on the first run** ("errored on cleanup ... backupList not available"). Nothing needed deleting yet;
  check that old backups are pruned after the 8th night.

- **NFS doesn't work with this NAS.** It serves NFSv3 only and Longhorn needs NFSv4 (every version failed with
  "Protocol not supported"), so the target uses SMB.
- **Tested (2026-12-28):** a manual backup of `ntfy/ntfy-data` completed and wrote `backupstore/` to the share; restoring it
  into a new volume gave the same files (`cache.db`, `user.db`) as the live volume. On 2026-12-30, after that
  morning's run, every volume except Prometheus's had a completed backup.
- **Not off-site.** The NAS is on the same LAN, so fire, theft or a power surge can take both the cluster and the backups.
- **Prometheus is not backed up.** Its volume (28 of the roughly 45 GB, only metrics history) was excluded on 2026-12-28:
  `kubectl -n longhorn-system label volumes.longhorn.io <volume> recurring-job-group.longhorn.io/default- recurring-job-group.longhorn.io/no-backup=enabled`.
  Removing the `default` label alone doesn't work, because Longhorn adds it back to any volume with no recurring-job
  label. This is a live label on the volume, so recreating the volume brings the backup back; repeat the command.
- **Databases:** Longhorn backups of a running database are crash-consistent, not application-consistent. Keycloak's
  Postgres also gets a nightly `pg_dump` onto its own small volume (`keycloak/db-backup.yaml`), which this job then copies
  to the NAS. Open WebUI and Langflow (SQLite) get a nightly online backup into a `db-backups/` folder on their own
  volumes (`open-webui/db-backup.yaml`, `openrag/db-backup.yaml`). Not dumped, on purpose (checked 2026-12-28): MSSQL
  (only system databases), Redis (no keys), RabbitMQ (no queues), OpenSearch (187 documents, rebuilt from the files).
  Vault has no dump either; it stores on a file volume, so only the Longhorn backup covers it.
- **The share's security:** guest access on the `longhorn` share was on when this was set up, so anyone on the LAN could
  read or delete the backups. Turn it off in the NAS admin page and use only the `longhorn` user.

## Checked (2026-12-23)

- The release is `deployed`, all 11 Longhorn nodes are ready, and all 10 volumes were attached and healthy (23 by 2026-12-27).
- Not checked: a replica rebuild after a node loss, or upgrading the chart.
