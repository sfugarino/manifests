# Docling Serve (not deployed)

[Docling Serve](https://github.com/docling-project/docling-serve), an API that turns documents (PDF, Office files,
images) into structured text. It is the document parser OpenRAG expects at
`docling-serve.docling.svc.cluster.local:5001` (`../openrag/README.md`). **Nothing is running**: there is no `docling`
namespace, pod, Service or Helm release.

## Files

| File | Purpose |
|---|---|
| `values.yaml` | Helm values: 1 replica, LoadBalancer Service, a Longhorn volume for scratch space, device `cuda`, web UI enabled, pinned to the node `turing-seven` |
| `install-server.sh` | `helm upgrade --install docling-serve extreme-structure/docling-serve --version 0.1.1 -f values.yaml -n docling --create-namespace` |
| `uninstall-server.sh` | `helm delete docling-serve -n docling` |
| `gateway.yaml`, `route.yaml` | A Gateway (port 5001) and an HTTPRoute for `docling.example.com` to the service `docling-serve` |
| `../ingress/docling.yaml` | An older `Ingress` for `samland.example.com/docling` (no Ingress controller exists) |
| `nfs-provisioner.sh`, `nfs-values.yaml` | An NFS provisioner for `192.168.1.75`. NFS isn't used in this cluster, and that address isn't on the current network. |
| `default-values.yaml` | The chart's defaults |

## Problems to fix before deploying

- **The node doesn't exist.** The pod is pinned to `turing-seven`; the cluster has no such node. The GPU Jetsons are
  `turing-five` and `turing-six` (see `../gpu/README.md`), and `device: "cuda"` needs one of them plus a GPU request
  and the `nvidia` runtime. Check the chart's GPU example values; I haven't.
- **The chart repo isn't recorded.** `install-server.sh` uses `extreme-structure/docling-serve`, but nothing says
  which `helm repo add` URL provides it. Find it before running the script.
- **Memory.** `turing-six`'s GPU memory is shared with TensorFold, Ollama and ComfyUI.
- **The Gateway files use `example.com` and plain HTTP** on a new data plane with its own LoadBalancer address (see
  `../nginx-gateway/README.md`). The Service is also a LoadBalancer, so choose one way in.
- **No authentication**, and an `enableUI` web interface.
- **Backups.** Longhorn has none; the scratch volume is disposable.

## Checked (2026-12-23)

- The `docling` namespace and Helm release don't exist, and no node named `turing-seven` exists.
- Not checked: the chart or image.
