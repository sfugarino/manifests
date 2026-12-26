#!/usr/bin/env bash
# Build and install the iSCSI initiator kernel modules on a Jetson whose kernel does not include them.
# Run ON the node (turing-six), as a user with sudo:   ./build.sh
# The Jetson kernel (6.8.x-tegra) is built with CONFIG_ISCSI_TCP and CONFIG_SCSI_ISCSI_ATTRS off, and Longhorn needs both.
# The four driver files are the upstream Linux sources for the same version as the running kernel; they are compiled against
# the installed kernel headers, so the module versions match. Needs: gcc, make, curl, open-iscsi and the headers package.
set -euo pipefail
cd "$(dirname "$0")"
K="$(uname -r)"                                   # for example 6.8.12-1029-tegra
UP="${K%%-*}"                                     # 6.8.12
BASE="https://git.kernel.org/pub/scm/linux/kernel/git/stable/linux.git/plain/drivers/scsi"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT
for f in scsi_transport_iscsi.c libiscsi.c libiscsi_tcp.c iscsi_tcp.c iscsi_tcp.h; do
  curl -fsSL "$BASE/$f?h=v$UP" -o "$WORK/$f"
done
cp Makefile "$WORK/"
nice -n 10 make -C "$WORK" -j2
sudo install -d "/lib/modules/$K/updates/iscsi"
sudo install -m 644 "$WORK"/*.ko "/lib/modules/$K/updates/iscsi/"
sudo depmod -a
echo iscsi_tcp | sudo tee /etc/modules-load.d/iscsi_tcp.conf >/dev/null
sudo modprobe iscsi_tcp
sudo systemctl enable --now iscsid.socket iscsid
echo "Loaded:"; lsmod | grep -E 'iscsi|scsi_transport'
