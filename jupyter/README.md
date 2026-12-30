# JupyterHub on k3s

JupyterHub (Helm chart `jupyterhub/jupyterhub` 4.3.2) in the `jupyter` namespace, with a CPU profile and a GPU profile.
Everything runs on `turing-five`, a Jetson Orin Nano, which is the only node with a GPU these notebooks can use.

## Files

| File | Purpose |
|---|---|
| `install-jupyter.sh` | `helm upgrade --install` of the chart with `values.yaml` + `secrets.yaml` (chart version via `CHART_VERSION`) |
| `uninstall-jupyter.sh` | Removes the release |
| `values.yaml` | Our settings (below) |
| `default-values.yaml` | The chart's defaults, for reference only |
| `secrets.yaml` | **Git-ignored**, and now just `{}`: sign-in is through Keycloak, so nothing secret is left. `install-jupyter.sh` still passes it. |
| `secrets.example.yaml` | A note about the above |
| `jetson-notebook/Dockerfile` | The GPU notebook image (below) |

## Install

```
echo '{}' > secrets.yaml                 # nothing secret is needed; the script still passes the file
kubectl -n jupyter create secret generic jupyterhub-oidc --from-literal=client-secret=<the jupyterhub client's secret from Keycloak>
./install-jupyter.sh
```

The hub is at `http://10.0.0.247`. Sign-in is through Keycloak (realm `homelab`, client `jupyterhub`, since 2026-12-23; it replaced
a shared password). The Keycloak user `sam` is mapped to the Hub user `admin` (`Authenticator.username_map`), which keeps its home
volume and admin rights. Only the names in `allowed_users` get in, so another person needs a Keycloak user, a `username_map` entry
if their Keycloak name differs, and an `allowed_users` entry in `values.yaml`. If Keycloak is down nobody can log in; to go back,
set `authenticator_class: dummy` and a `DummyAuthenticator.password` in `secrets.yaml`. The first install also needs the GPU plugin and the notebook image described below.

`kubectl port-forward` doesn't work against the hub because the nodes have no `socat`; use the LoadBalancer IP.

## What `values.yaml` sets

- **Placement:** hub, user scheduler, pre-puller and single-user pods are all pinned to `turing-five`.
- **Hub database:** a 10 Gi `longhorn` PVC (moved from `local-path` on 2026-12-30).
- **User storage:** 2 Gi per user, dynamic, `longhorn`.
- **Profiles:** `CPU Server` (default, `quay.io/jupyter/base-notebook`) and `GPU Server` (the Jetson image from the
  registry, `nvidia.com/gpu: 1`).
- **Service IP:** `proxy-public` is pinned to `10.0.0.247` with `metallb.universe.tf/loadBalancerIPs`. MetalLB's first
  free address, `10.0.0.237`, is answered by the router (MAC `c8:6c:3d:ad:ed:20`), so traffic never reached the hub.
- **Pre-puller:** `pullProfileListImages: false`, because the registry image needs a pull secret the pre-puller doesn't
  have; the GPU image is pulled when the first GPU server starts.
- **Auth:** `GenericOAuthenticator` against Keycloak, with PKCE; the client secret comes from the Secret `jupyterhub-oidc`.

## GPU: how it works on the Jetson

The stock GPU images fail on this node (`no kernel image is available`) because they carry no `sm_87` kernels, so the
GPU profile uses an image built for the Orin. Three pieces make it work:

1. **Device plugin, release `nvdp-five`** (namespace `nvdp`, chart `nvdp/nvidia-device-plugin` 0.20.1, values in
   `../gpu/values-turing-five.yaml`). `turing-five` is different from `turing-six`, which runs the plain `nvdp` release:
   - k3s runs with `--docker`, and Docker's default runtime is already `nvidia`. The docker-based kubelet rejects
     `runtimeClassName` ("RuntimeHandler not supported"), so this release sets `runtimeClassName: null`.
   - NVML doesn't work on Tegra, so it needs `deviceDiscoveryStrategy: tegra`.
   - NFD and GFD are off here.
   - `config.name: time-slicing-config` gives 4 replicas, so the node advertises `nvidia.com/gpu: 4`, like `turing-six`.

   ```
   helm upgrade --install nvdp-five nvdp/nvidia-device-plugin --version 0.20.1 -n nvdp \
     -f ../gpu/values-turing-five.yaml
   ```

   The `nvdp` release is pinned to `turing-six` (`nodeSelector` in `../gpu/values.yaml`) so the two don't overlap.

2. **Notebook image `localhost:30500/jetson-notebook:torch2.9.1`**, built from `jetson-notebook/Dockerfile`:
   - Ubuntu 22.04 with Python 3.10, which is all the Jetson wheels support.
   - PyTorch 2.9.1 (plus torchvision and torchaudio) from the Jetson AI Lab index
     `https://pypi.jetson-ai-lab.io/jp6/cu126`: CUDA 12.6, `sm_87`, aarch64.
   - The NVIDIA runtime injects only the driver files, so the CUDA 12.6 and cuDNN 9 user-space libraries come from
     NVIDIA's Jetson apt repo (`r36.4`). `libcudss.so.0` and cuSPARSELt come from PyPI (`nvidia-cudss-cu12<1`, because
     the 1.x wheel provides `.so.1`).
   - `NVIDIA_VISIBLE_DEVICES=all` and `NVIDIA_DRIVER_CAPABILITIES=all`, otherwise PyTorch reports "found no NVIDIA
     driver".
   - JupyterHub 5.4.2, JupyterLab and the classic notebook; user `jovyan` (uid 1000); `jupyterhub-singleuser`.

   The image is built **on `turing-five`** (it is arm64 and needs that node's Docker) and stored in the cluster registry
   (`../docker-registry/`, about 9.6 GB). The GPU profile pulls it as `localhost:30500/jetson-notebook:torch2.9.1`
   with the `docker-registry-pull` secret, which `values.yaml` lists under `singleuser.image.pullSecrets`.

   To rebuild and publish it, on `turing-five` with the `jetson-notebook/` directory copied there:

   ```
   docker build -t localhost:30500/jetson-notebook:torch2.9.1 jetson-notebook/
   docker login localhost:30500 -u admin     # password: see ../docker-registry/README.md
   docker push localhost:30500/jetson-notebook:torch2.9.1
   ```

   The pull secret has to exist in the `jupyter` namespace: `../docker-registry/pull-secret.sh jupyter`. If you change
   the image, bump the tag in `values.yaml` and run `./install-jupyter.sh`, so nodes don't keep serving a cached tag.

3. **Check it** from a GPU Server notebook:

   ```python
   import torch
   torch.cuda.is_available(), torch.cuda.get_device_name(0), torch.cuda.get_arch_list()
   # (True, 'Orin', ['sm_87'])
   ```

4. **Try the CUDA demo**, [`examples/cuda_demo.py`](examples/cuda_demo.py). It compares CPU and GPU matrix multiplies and
   elementwise maths, shows memory use, trains a small network on the GPU and compares fp32 with fp16. In a GPU Server
   notebook, fetch it and run it (each `# %%` in the file is a cell):

   ```python
   !curl -fsSLO https://raw.githubusercontent.com/sfugarino/manifests/master/jupyter/examples/cuda_demo.py
   %run cuda_demo.py
   ```

   Tested on the Orin Nano on 2026-12-25: a 2048 x 2048 matrix multiply ran about 13 times faster on the GPU in fp32 and
   about 50 times faster in fp16 than on the CPU. It needs only `torch` and `numpy`, and on the CPU profile it stops with a
   message saying so. The sizes are small because the four GPU Servers share the Orin Nano's one 8 GB GPU.

5. **Draw fractals on the GPU**, [`examples/cuda_fractals.py`](examples/cuda_fractals.py): a Mandelbrot set, an animated zoom
   into it and a morphing Julia set, shown inline. Every pixel is an independent calculation, so the GPU's many cores
   suit it. Run it the same way:

   ```python
   !curl -fsSLO https://raw.githubusercontent.com/sfugarino/manifests/master/jupyter/examples/cuda_fractals.py
   %run cuda_fractals.py
   ```

   The pictures are also saved in `~/cuda_fractals/`. Tested on the Orin Nano on 2026-12-25: a 1600 x 1000 picture with up
   to 500 iterations took about 1.6 seconds including start-up, and the same work ran 6 to 8 times faster than on the CPU.
   It needs only `torch`, `numpy` and Pillow. float32 maths limits how deep the zoom can go, which the script explains.
   The animations are 3 to 6 MB each.

6. **Run something long**, [`examples/long_running_demo.py`](examples/long_running_demo.py): about 3 minutes 10 seconds of work
   that prints progress as it goes, uses up to four CPU cores, and can be stopped with *Kernel > Interrupt*. It estimates pi with
   random points, counts primes with a segmented sieve and finds the longest Collatz chain, and checks the last two against
   published values. Each stage has a fixed time budget, so it takes the same time on any hardware. It uses only the Python
   standard library, so it runs on both profiles (the CPU image has no numpy):

   ```python
   !curl -fsSLO https://raw.githubusercontent.com/sfugarino/manifests/master/jupyter/examples/long_running_demo.py
   %run long_running_demo.py
   ```

   It tests what the short examples don't: a cell that stays busy for minutes, several cores at once, streaming output, the
   Interrupt button, and whether the kernel survives (the idle culler should leave a busy kernel alone). Results are saved to
   `~/long_running_demo/results.json`. Tested on 2026-12-29 with `%run` under IPython in a pod running the CPU Server image on
   `turing-five` (Python 3.14, 6 CPUs visible, 4 workers): 191 seconds, 1.5 billion random points (pi to 4.4e-06), primes
   counted up to 11.6 billion (four known counts matched) and a Collatz winner of 11,200,681 with 688 steps (both known checks
   matched). Not yet tried from a real JupyterLab session or with Interrupt. `LONG_DEMO_SCALE=0.1` gives a 10x shorter run.

## Other things to know

- A running server keeps its old image. After changing the image or the profile, stop the server from
  *File > Hub Control Panel* and start a new one.
- Four GPU Servers can run at once because of time-slicing, but they share the Orin Nano's one small GPU.
- `turing-one` (control plane) has no GPU. Free-to-run-anywhere pods were moved off it, and it carries a soft
  `node-role.kubernetes.io/control-plane=true:PreferNoSchedule` taint.
