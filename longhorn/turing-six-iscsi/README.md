# iSCSI on turing-six

Longhorn attaches volumes over iSCSI, so every node that runs a pod with a Longhorn volume needs the iSCSI initiator
modules. The Jetson kernel on `turing-six` (`6.8.12-1029-tegra`) is built **without** them (`CONFIG_ISCSI_TCP` and
`CONFIG_SCSI_ISCSI_ATTRS` are off), so volumes could not attach there. On 2026-12-25 the four modules were built from the
matching upstream sources and installed.

## What was done on the node

| Item | Value |
|---|---|
| Modules | `scsi_transport_iscsi`, `libiscsi`, `libiscsi_tcp`, `iscsi_tcp`, built against the installed kernel headers |
| Installed to | `/lib/modules/6.8.12-1029-tegra/updates/iscsi/` (then `depmod -a`) |
| Loaded at boot | `/etc/modules-load.d/iscsi_tcp.conf` |
| Daemon | `open-iscsi` was already installed; `iscsid` and `iscsid.socket` are now enabled and running |
| Reboot | Not needed to load them. A reboot has not been tested yet |

The modules are unsigned, so loading them printed `module verification failed ... tainting kernel` in `dmesg`. The kernel
doesn't enforce signatures (`CONFIG_MODULE_SIG_FORCE` is off), so they load.

## Tested

A 1 GiB `longhorn` PVC and a pod pinned to `turing-six` (`nodeName`): the volume attached, mounted and the pod wrote and read
a file. The test namespace was deleted afterwards (its volume went with it).

## Rebuild after a kernel upgrade

The modules are tied to one kernel version. After a JetPack or kernel upgrade on `turing-six`, volumes stop attaching there
until they are rebuilt (existing pods with volumes on that node would fail to restart). On the node:

```bash
sudo apt install -y build-essential curl open-iscsi        # once
./build.sh
```

`build.sh` downloads the same upstream version as the running kernel, builds, installs, loads and enables `iscsid`. Use
`dkms` instead if upgrades become frequent.

## Files

| File | Purpose |
|---|---|
| `Makefile` | Out-of-tree build of the four modules against the running kernel's headers |
| `build.sh` | Downloads the sources, builds, installs and loads them. Run on the node |

The driver sources are Linux kernel files (GPL-2.0) and are downloaded by the script, not stored here.
