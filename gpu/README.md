# GPU (NVIDIA device plugin for the Jetson boards)

How the cluster's two NVIDIA Jetson GPUs, `turing-six` and `turing-five`, become schedulable `nvidia.com/gpu`
resources, and how each GPU is **time-sliced** into 4 shares so several pods can use it at once. Both nodes are
Jetson Orin boards, arm64, and they need different setups because they run different container runtimes.

## What is deployed

Two Helm releases of the same chart (`nvdp/nvidia-device-plugin` 0.20.1) in the namespace `nvdp`:

| | `nvdp` (turing-six) | `nvdp-five` (turing-five) |
|---|---|---|
| Values file | `values.yaml` | `values-turing-five.yaml` |
| Container runtime | containerd, RuntimeClass `nvidia` | k3s with `--docker`; Docker's default runtime is already `nvidia` |
| `runtimeClassName` | `nvidia` | **none** (`null`): the Docker-based kubelet rejects RuntimeClass handlers |
| Device discovery | the chart's default | `deviceDiscoveryStrategy: tegra`: NVML fails on Tegra |
| Feature discovery (GFD) | on, so the node gets `nvidia.com/gpu.*` labels | off, so there are no GPU labels on this node |
| Pods | device plugin and `gpu-feature-discovery` | device plugin only |

Both use the ConfigMap `time-slicing-config` (`time-slicing-config.yaml`): `nvidia.com/gpu` with `replicas: 4`. Each
node therefore advertises **4** GPUs. NFD (Node Feature Discovery) from the `nvdp` release runs on every node.
The `nvidia` RuntimeClass is `runtime-class.yaml`.

Don't unpin `nvdp` from `turing-six` to cover `turing-five`: change the `nvdp-five` release instead.

### Who holds a GPU share today

| Pod | Node |
|---|---|
| `tensorfold-engine` | `turing-six` |
| `ollama` | `turing-six` |
| `comfyui` | `turing-six` |
| `jupyter-admin` (GPU profile) | `turing-five` |

Time-slicing shares **the GPU and its memory with no isolation**. Three pods on `turing-six` share one 61 GiB unified
memory, so a share is a scheduling slot, not a guarantee: check memory before adding another workload (see
`../comfyui/README.md` and `../ollama/README.md`). A pod asks for a share with `resources.limits.nvidia.com/gpu: 1`.

## Install

```bash
helm repo add nvdp https://nvidia.github.io/k8s-device-plugin
kubectl apply -f runtime-class.yaml
kubectl create namespace nvdp
kubectl apply -f time-slicing-config.yaml
./install-plugin.sh            # labels both nodes and installs the nvdp release for turing-six
helm upgrade -i nvdp-five nvdp/nvidia-device-plugin -n nvdp --version 0.20.1 -f values-turing-five.yaml
```

`install-plugin.sh` labels both nodes `feature.node.kubernetes.io/cpu-model.vendor_id=NVIDIA`: GPU discovery on
embedded devices doesn't report the right values, so the plugin finds the nodes by that label. **The script is behind
the cluster:** it pins chart `0.17.4` while `0.20.1` is running, and it does not install `nvdp-five`; the
`nvdp-five` command above is from the values file, not from a script. I haven't verified the exact commands that
were used.

## Files

| File | State |
|---|---|
| `values.yaml`, `values-turing-five.yaml` | **In use.** The two releases above. |
| `time-slicing-config.yaml` | **In use.** The ConfigMap in `nvdp`. |
| `runtime-class.yaml` | **In use.** RuntimeClass `nvidia`. |
| `install-plugin.sh` | Installs `nvdp`; out of date (see above) |
| `test.yaml`, `dq.yaml`, `nbody.yaml`, `job.yaml` | Test pods that request a GPU (vector-add, device query, n-body). Use `test.yaml` to check a node. |
| `gpu.yaml` | A device-query pod that selects `node-type: jetson`. No node has that label now. |
| `ndpd.yaml`, `nvidia-device-plugin.yml` | An older plain-DaemonSet device plugin (v0.17.1) pinned to a `node-type=jetson` label or to the hostnames, with a typo (`turiing-six`). Replaced by the Helm releases. **Don't apply with them running.** |
| `ts-config.yaml` | An older time-slicing ConfigMap for `kube-system`. Unused. |
| `install-operator.sh` | An attempt to use the NVIDIA GPU Operator. Broken (a missing backslash line break), and not used: there's no release, and the empty `gpu-operator` namespace was deleted on 2026-12-25. |
| `default-plugin-values.yaml`, `default.values` | Two identical copies of the chart's defaults |

## Checking it

```bash
kubectl get nodes -o custom-columns=N:.metadata.name,GPU:.status.allocatable.nvidia\\.com/gpu
kubectl -n nvdp get pods -o wide
kubectl apply -f test.yaml && kubectl logs gpu-pod         # add a nodeSelector for the node you want to test
```

PyTorch images need CUDA kernels for the Orin (`sm_87`); a generic image fails with "no kernel image is available". The
Jupyter GPU image in `../jupyter/README.md` is built for it.

## Checked (2026-12-23)

- Both releases are `deployed` at 0.20.1, and the plugin pods are running on `turing-six` and `turing-five`.
- Both nodes report 4 allocatable GPUs. The four GPU pods listed above are running.
- The empty `gpu-operator` namespace (60 days old) was deleted on 2026-12-25.
- Not checked: a new test pod, or the exact install commands.
