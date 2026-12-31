# k3s control-plane backup

`turing-one` is the only control-plane node, and k3s keeps the cluster's state (every object, including Secrets) in SQLite
on its disk. Longhorn backups don't include it. This CronJob copies it to the NAS every night.

| Item | Value |
|---|---|
| Schedule | 06:45 cluster-local time (US Eastern) |
| Destination | `//10.0.0.3/longhorn`, folder `k3s-control-plane/` |
| File | `k3s-cp-<UTC time>.tar.gz` holding `state.db` and `token`, about 20 MB; the newest 7 are kept |
| Checks | `integrity_check` on the copy, then the upload is read back and compared |
| On failure | The Job fails, which the `KubeJobFailed` alert sends to ntfy |

**The file is not encrypted** and gives full control of the cluster to anyone who can read it. It is only as private as
the NAS share. Like the Longhorn backups, it is on the same LAN, not off-site.

## Install

```bash
kubectl apply -f backup.yaml
# NAS login: a copy of the one Longhorn uses
kubectl get secret -n longhorn-system nas-smb-longhorn -o json \
  | jq '{apiVersion:"v1",kind:"Secret",metadata:{name:"nas-smb",namespace:"k3s-backup"},data:.data}' | kubectl create -f -
```

Run it now:

```bash
kubectl create job -n k3s-backup --from=cronjob/k3s-backup k3s-backup-manual
kubectl logs -n k3s-backup job/k3s-backup-manual -c upload -f
```

## Restore

**Not yet tested.** Use the same k3s version as before (v1.37.2+k3s1 on 2026-12-30), on a node with the same name and
address as `turing-one`.

1. Fetch the newest file from the NAS (`smbclient //10.0.0.3/longhorn -U longhorn`, then `cd k3s-control-plane`) and
   unpack it somewhere private: `tar -xzf k3s-cp-….tar.gz`.
2. Install k3s on the node with the same server flags (`--disable servicelb --disable traefik`), then stop it:
   `systemctl stop k3s`.
3. In `/var/lib/rancher/k3s/server/`: delete `db/state.db-wal` and `db/state.db-shm`, copy `state.db` to `db/state.db`,
   and copy `token` to `token` (both owned by root, mode 600).
4. `systemctl start k3s`, then check `kubectl get nodes`. The agents rejoin with the restored token.
5. Delete the unpacked files.

Longhorn volume data is restored separately (see [`../longhorn/README.md`](../longhorn/README.md)).
