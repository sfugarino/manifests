# TensorFold on k3s (turing-six)

[TensorFold](https://github.com/ashhart/TensorFold) is an OpenAI-compatible LLM inference server.
This deploys the engine plus **TensorFold Web** (browser UI) on turing-six, the Jetson AGX Orin.

## Install

```bash
./install.sh            # installs or updates; safe to re-run
./test.sh               # health + one chat completion through a port-forward
./uninstall.sh          # remove workloads, keep downloaded models
./uninstall.sh --purge  # remove everything, including the volumes
```

`install.sh` prints the web UI address (MetalLB IP, port 8090) and its token.
Get the token again with:

```bash
kubectl -n tensorfold get secret tensorfold-web -o jsonpath='{.data.token}' | base64 -d; echo
```

## Settings

Set as environment variables when running `install.sh`. Re-running it applies them and restarts the pods.

| Variable | Default | Notes |
|---|---|---|
| `TENSORFOLD_VERSION` | `1.4.5` | Release tag (without the `v`). Use 1.4.0 or later: 1.3.x `pull` hangs on Hugging Face's CDN ([#6716](https://github.com/ashhart/TensorFold/issues/6716)). |
| `TENSORFOLD_MODEL` | `TensorFold/Qwen3.8-27B-MLX-4bit` | Repo id, optionally `@revision`, as listed in TensorFold's `docs/supported-models.md`. "MLX 4-bit" is the weight format; TensorFold serves it natively on CUDA. |
| `TENSORFOLD_DRAFTER` | `z-lab/Qwen3.8-27B-DFlash2` | DFlash2 drafter for faster generation (speculative decoding). Pulled alongside the model and passed as `--drafter`. Set it empty (`TENSORFOLD_DRAFTER=`) for models without one. |
| `TENSORFOLD_CONTEXT` | `32768` | Prompt + reply tokens |
| `TENSORFOLD_PARALLEL` | `2` | Concurrent requests |
| `TENSORFOLD_PROMPT_CACHE_GIB` | `4` | TensorFold's default takes half the free unified memory, which would crowd out Ollama |
| `TENSORFOLD_EXTRA_ARGS` | *(empty)* | Extra `serve` flags |
| `HF_TOKEN` | *(unset)* | Only for gated Hugging Face models |

For a small, quick first test, use the 2B model. It's the closest checked configuration to this GPU: an sm_86 card with the same MLX 4-bit format.

```bash
TENSORFOLD_MODEL='mlx-community/Qwen3.5-2B-MLX-4bit@93760be4f1f69842a46bc13dbdc0f19e291392a3' TENSORFOLD_DRAFTER= ./install.sh
```

Why MLX 4-bit and not NVIDIA NVFP4/FP8: the Orin is Ampere (sm_87), which has no FP4/FP8 hardware.
TensorFold has only fallback code for those formats on sm_80–89, and no recorded run. MLX affine 4-bit has a recorded run on an sm_86 card.

## Layout

| File | What |
|---|---|
| `namespace.yaml` | `tensorfold` namespace |
| `pvc.yaml` | `tensorfold-data` (200 Gi: binaries + model cache), `tensorfold-web-data` (5 Gi: UI venv + history), both local-path on turing-six |
| `scripts-configmap.yaml` | Scripts: fetch + verify release, pull model, serve, install/run web UI |
| `engine.yaml` | Engine Deployment (GPU, `runtimeClassName: nvidia`) + LoadBalancer Service on 8080 (pinned to 10.0.0.238) |
| `web.yaml` | Web UI Deployment + LoadBalancer Service on 8090 (pinned to 10.0.0.242) |

How the engine starts:

1. **fetch-tensorfold** (`ubuntu:24.04`) downloads the release archive and verifies it as TensorFold's Dockerfile does: sha256, ed25519 signature, then `SHA256SUMS`. It runs once per version.
2. **pull-model** (`nvidia/cuda:13.0.2-runtime`) runs `tensorfold device`, then `tensorfold pull` for the model and the drafter into the HF cache on the volume.
3. **engine** runs `tensorfold-native serve MODEL --drafter DRAFTER` on `0.0.0.0:8080`.

There's no official TensorFold container image, so nothing needs building or pushing to a registry.

## Access

- **Web UI:** `http://10.0.0.242:8090`, with controls behind the token.
- **API on the LAN:** `http://10.0.0.238:8080/v1`, with the engine's API key.
- **API, in cluster:** `http://tensorfold-engine.tensorfold.svc.cluster.local:8080/v1`. For example, add it in Open WebUI as an OpenAI connection with the engine's API key.

The engine requires an API key (TensorFold 1.4+ won't listen on `0.0.0.0` without one). `install.sh` generates it once into the `tensorfold-engine` secret; the web UI and `test.sh` read it from there. `/health` stays open.

```bash
kubectl -n tensorfold get secret tensorfold-engine -o jsonpath='{.data.api-key}' | base64 -d; echo
```

Both LoadBalancer IPs are pinned with `metallb.io/loadBalancerIPs`. The router's DHCP range still overlaps the MetalLB pool (`10.0.0.236-254`), and the router once claimed an auto-assigned address (10.0.0.237), which made the web UI unreachable. Ending router DHCP at .235 or lower avoids this.

## Caveats

- **Jetson/Orin is not an officially supported target.** Release binaries contain sm_80/86/120/121 GPU code. The Orin is sm_87, and CUDA's binary compatibility should run sm_86 code on it, but TensorFold hasn't tested it.
  If the engine fails to start, check `kubectl -n tensorfold logs deploy/tensorfold-engine -c pull-model` (the `tensorfold device` output) and `-c engine`.
- **Memory is shared with Ollama.** turing-six's GPU uses the same 64 GB as everything else. Ollama keeps its own copy of `qwen3.8` (~17 GB) loaded for 24 h.
  TensorFold's Qwen3.8-27B needs about 15 GiB of weights plus the drafter, context and the 4 GiB prompt cache. If you settle on one engine, stop the other's model to free the memory.
- **The 27B has been checked on CUDA on a GB10 (sm_121), not on Ampere.** The DFlash2 drafter is passed explicitly, so if it won't load on the Orin, the engine fails at startup rather than silently running without it.
  To serve without the drafter, set `TENSORFOLD_EXTRA_ARGS=--no-drafts` with `TENSORFOLD_DRAFTER=`.
- **The web UI is a third-party-style frontend in TensorFold's repo** (working name, tested on Mac and DGX Spark). Here it watches the remote engine. Starting or switching engines from the UI only affects the UI pod, so change models with `TENSORFOLD_MODEL=… ./install.sh`.
