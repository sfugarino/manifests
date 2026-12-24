# ComfyUI on k3s (turing-six)

[ComfyUI](https://github.com/comfyanonymous/ComfyUI) generates images on turing-six's GPU (the Jetson AGX Orin),
next to TensorFold and Ollama. Open WebUI uses it as its image engine, and its workflows can call TensorFold and Ollama.

## Install

```bash
kubectl apply -f namespace.yaml -f pvc.yaml -f scripts-configmap.yaml -f deployment.yaml
```

The first start downloads SDXL (6.6 GiB, checked against Hugging Face's sha256), PyTorch and ComfyUI into the
volume: a few minutes. Later starts skip both and take about 20 seconds.

There's no container image to build: the pod runs `python:3.12-slim`, and its init containers install a pinned
ComfyUI and PyTorch into the volume, as the TensorFold setup does.

| Init container | What it does |
|---|---|
| `models` | Downloads the SDXL base 1.0 checkpoint once and verifies its sha256 |
| `install` | Builds a venv with PyTorch (cu130 wheels), ComfyUI and the Ollama nodes, once per version |

## Access

- **Web UI and API on the LAN:** `http://10.0.0.252:8188` (pinned with `metallb.io/loadBalancerIPs`).
  ComfyUI has no login, so the Service only accepts the workstation `10.0.0.226` (`loadBalancerSourceRanges`, enforced by
  kube-proxy; no NodePort; `externalTrafficPolicy: Local`). Add other LAN devices to that list. Open WebUI reaches it
  in-cluster. `networkpolicy.yaml` limits in-cluster access too, **but it isn't enforced while ComfyUI runs on
  `turing-six`**: that Jetson's kernel has no `xt_physdev` module, so k3s's network-policy rules aren't loaded there. Other
  pods can still reach ComfyUI directly (checked 2026-12-23).
- **In cluster:** `http://comfyui.comfyui.svc.cluster.local:8188`

## Versions

Set in `deployment.yaml`. Changing one and re-applying builds a new venv beside the old one.

| Setting | Value | Notes |
|---|---|---|
| `COMFYUI_VERSION` | `v0.49.0` | Release tag |
| `TORCH_VERSION` | `2.14.1` | From the cu130 index |
| `COMFYUI_OLLAMA_VERSION` | `6db7560…` | Commit of [stavsap/comfyui-ollama](https://github.com/stavsap/comfyui-ollama), which has no releases |

PyTorch warns that the Orin (compute capability 8.7) isn't in its published GPU list. It runs the sm_80 kernels
anyway: 12 FP16 TFLOPS in a test, and SDXL images come out correct.

## Open WebUI

Open WebUI's image engine is set to this ComfyUI (Admin > Settings > Images), with an SDXL workflow: 1024x1024,
25 steps, dpmpp_2m / karras, CFG 7. The prompt, negative prompt, size, steps and seed map onto the workflow's nodes.
A 1024x1024 image takes about 23 seconds. That setting lives in Open WebUI's database, not in this folder.

## Ollama nodes

The `comfyui-ollama` nodes let a workflow call an Ollama model, for example to expand a short prompt into a detailed
one before it goes to the sampler. The install step changes the nodes' default server from `http://127.0.0.1:11434`
(the pod itself) to `http://ollama.ollama.svc.cluster.local:11434`.

## TensorFold node

"TensorFold Chat" (category TensorFold) sends a prompt to the TensorFold engine and outputs the reply as text.
Its default system prompt makes it a prompt writer: connect its `text` output to a CLIP Text Encode node's `text`
input, type a short idea, and Qwen3.6 writes the detailed SDXL prompt. Add a Preview Any node on the same output to
see what it wrote. "a cozy cabin in the mountains" to a finished image took 32 seconds.

- It asks the engine which model it serves on every run, so it follows `tensorfold/switch-model.sh`.
- ComfyUI caches a node's output while its inputs stay the same: change `seed` for a new reply.
- `thinking` is off by default; with it on, reasoning counts against `max_tokens`.
- The node is one file, `tensorfold_node.py` in `scripts-configmap.yaml`, copied into `custom_nodes/tensorfold` on
  every start. Edit the ConfigMap, apply it, and restart the pod to change it.

### Example workflow

**TensorFold prompt to SDXL** is in the UI under Workflows. Type a short idea in TensorFold Chat's prompt box and
press Run: TensorFold writes the detailed prompt, a preview node shows it, and SDXL draws it. Both seeds are set
to randomize, so each run gives a new prompt and a new image; set TensorFold Chat's seed to fixed to keep one prompt.

It's `workflow-tensorfold-sdxl.json` in `scripts-configmap.yaml`, copied into ComfyUI's saved workflows only when
that file is missing, so changes you save under the same name are kept. Delete the saved copy to get the original
back on the next restart.

It needs the engine's API key in this namespace. The key isn't in git; copy it from the engine's secret once:

```bash
kubectl -n tensorfold get secret tensorfold-engine -o jsonpath='{.data.api-key}' | base64 -d \
  | kubectl -n comfyui create secret generic tensorfold-api --from-file=api-key=/dev/stdin
kubectl -n comfyui rollout restart deploy/comfyui
```

Without it, ComfyUI starts normally and the node reports the missing secret when it runs.

## Memory

turing-six's GPU shares its 61 GiB with everything else. SDXL takes about 7 GiB while loaded; with Qwen3.6 in
TensorFold that left 23 GiB free. Ollama's `qwen3.8` (about 17 GiB) still fits, with little to spare. ComfyUI
offloads models when memory runs short (its "DynamicVRAM" mode), but a larger image model such as Flux would need
TensorFold or Ollama to free memory first.

## Adding models

Put checkpoints in `/data/base/models/checkpoints` on the volume (or download them through ComfyUI). To offer
one in Open WebUI, add its file name to the ComfyUI connection's model IDs there.
