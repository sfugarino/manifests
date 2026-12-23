# nfs (an NFS StorageClass; not used)

One file, `nfs-sc.yaml`: a StorageClass `nfs-postgres` that uses the NFS CSI driver (`nfs.csi.k8s.io`) against
`192.168.1.67:/mnt/postgres`. **It isn't in the cluster and can't work**: the NFS CSI driver isn't installed (only
`driver.longhorn.io` is), and `192.168.1.67` isn't on the current network (`10.0.0.0/24`).

The cluster's storage classes are `longhorn` (the default), `longhorn-static` and `local-path`
(`../longhorn/README.md`). NFS isn't used for anything here; the old NFS provisioner scripts in other directories
(`../docling/`, `../openrag/`, `../vllm/`, `../postgres/` and others) are leftovers too. This directory can be deleted.
