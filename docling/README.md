# Docling Serve

[Docling Serve](https://github.com/docling-project/docling-serve) (v1.9.0), an API that turns documents (PDF, Office files,
images) into structured text. It is the document parser OpenRAG uses (`../openrag/README.md`). Deployed 2026-12-24 in
namespace `docling`, reachable only inside the cluster at `docling-serve.docling.svc:5001`.

## Files

| File | Purpose |
|---|---|
| `values.yaml` | Helm values: the CPU image (`ghcr.io/docling-project/docling-serve-cpu`, arm64 and amd64), a 500m/2Gi request and 4 CPU / 6Gi limit, a 10Gi Longhorn scratch volume, pinned to `dragon-two`, web UI on, ClusterIP |
| `install-server.sh` | `helm upgrade --install docling-serve extreme-structure/docling-serve --version 0.1.2 ...` |
| `uninstall-server.sh` | `helm delete docling-serve -n docling` |
| `gateway.yaml`, `route.yaml` | **Not applied.** A Gateway and HTTPRoute for `docling.example.com` (plain HTTP) |
| `nfs-provisioner.sh`, `nfs-values.yaml` | **Not used.** An NFS provisioner for `192.168.1.75`, which isn't on this network |
| `default-values.yaml` | The chart's defaults |

## Deploy

```bash
helm repo add extreme-structure https://x-tructure.github.io/helm-charts
./install-server.sh
```

## Notes

- **CPU, not GPU.** The two Jetsons are busy with TensorFold, Ollama and ComfyUI, and the CPU image runs anywhere.
  Document conversion is slow, especially with OCR; a large PDF can take minutes. The memory limit is 6Gi.
- **Placement:** `dragon-two`, which has room. The first start pulls a large image and downloads models.
- **No authentication**, and the `enableUI` interface is on, but the Service is ClusterIP so only pods in the cluster
  reach it.
- The chart is `extreme-structure/docling-serve` 0.1.2 (the cluster already had this Helm repo); 0.2.0 exists, untested.

## Known gaps

- The scratch volume is disposable, so nothing here needs a backup.
- No NetworkPolicy: any pod in the cluster can use it.

## Checked (2026-12-24)

- The pod is Running and `/health` returns `{"status":"ok"}` from the OpenRAG backend pod.
- Not checked: converting a real document, or how long it takes.
