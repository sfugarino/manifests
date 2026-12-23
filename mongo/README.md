# mongo (a stray PVC)

One file: `pvc.yaml`, a 15Gi `local-path` PersistentVolumeClaim named `mongodb-pvc` for the namespace `asp-net`,
copied from a Stack Overflow answer. **It isn't used**: the namespace doesn't exist, and nothing mounts the claim. The
MongoDB setup that is written up is in `../mongodb/README.md` (also not deployed), and the app side is in
`../aspnet/README.md`. This directory can be deleted.
