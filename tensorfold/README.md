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

> **A plain re-run resets settings to the defaults below** (for example the context to 32768; the live value on
> 2026-12-30 was 131072). Pass the values you want to keep, from `kubectl -n tensorfold get cm tensorfold-config -o yaml`.

The LAN and in-cluster engine address goes through a metrics proxy (`../dashboard/grafana/tensorfold-proxy.yaml`),
which `install.sh` applies.

## Settings

Set as environment variables when running `install.sh`. Re-running it applies them and restarts the pods.

| Variable | Default | Notes |
|---|---|---|
| `TENSORFOLD_VERSION` | `1.5.1` | Release tag (without the `v`). Use 1.4.0 or later: 1.3.x `pull` hangs on Hugging Face's CDN ([#6716](https://github.com/ashhart/TensorFold/issues/6716)). |
| `TENSORFOLD_MODEL` | `TensorFold/Qwen3.6-35B-A3B-MLX-4bit-MTP@81169a9…` | Repo id, optionally `@revision`. The default is Qwen3.6-35B-A3B (MoE, 3B active) in MLX 4-bit with its MTP layer, pinned to the revision TensorFold tested. See [Choosing a model](#choosing-a-model). |
| `TENSORFOLD_DRAFTER` | the default model itself | Drafter for speculative decoding, pulled alongside the model and passed as `--drafter`. Qwen3.6 names itself to turn on its MTP layer. Setting only `TENSORFOLD_MODEL` clears it; set it for models that need a separate one, e.g. `z-lab/Qwen3.8-27B-DFlash2`. |
| `TENSORFOLD_CONTEXT` | `32768` | Prompt + reply tokens |
| `TENSORFOLD_PARALLEL` | `2` | Concurrent requests. 1 frees KV memory but queues a second client; it didn't change single-request speed (see [Tuning](#tuning)) |
| `TENSORFOLD_PROMPT_CACHE_GIB` | `8` | In-memory prompt cache. TensorFold's default takes half the free unified memory, which would crowd out Ollama. 4 filled up and evicted long prompts (a Qwen4 prompt state is ~200 MB) |
| `TENSORFOLD_PROMPT_CACHE_DISK` | *(empty)* | Directory (e.g. `/data/prompt-cache`) for prompt states evicted from memory, passed as `--prompt-cache-disk`. Leave it empty for Qwen4: in 1.4.5 the disk cache runs on `--learn`, and Qwen4 exits at startup with "--learn and --learn-conversations are unsupported" |
| `TENSORFOLD_EXTRA_ARGS` | *(empty)* | Extra `serve` flags |
| `HF_TOKEN` | *(unset)* | Only for gated Hugging Face models |

## Choosing a model

Benchmarked on turing-six on 2026-12-19 with TensorFold 1.4.5: default sampling, thinking off, 256-token replies, a cold
~3,100-token prompt, and one tool call (all correct). Decode in tokens/s; quality is TensorFold's 228-item suite.

| Model | Code | Prose | Prompt | Memory | Quality |
|---|---|---|---|---|---|
| **Qwen3.6-35B-A3B MLX 4-bit, MTP (default)** | **92** | **74** | **1,909** | 21.4 GiB | 89% |
| Qwen3.6-35B-A3B, without its drafter | 49 | 51 | 1,948 | 21.4 GiB | 89% |
| Qwen3.8-27B MLX 4-bit + DFlash2 | 52 | 27 | 373 | 20.5 GiB | 88% |
| Qwen4-35B-A3B TFQ 4.05 (previous default) | 10 | 8 | 28 | ~40 GB | not rated |

**Upgrade to 1.5.1 (2026-12-30).** Qwen3.6 MTP, the same script before and after, thinking off, 256-token replies, a
cold prompt of about 2,800 tokens, mean of three runs:

| Version | Code | Prose | Prompt |
|---|---|---|---|
| 1.4.5 | 89 | 69 | 1,770 |
| 1.5.1 | 87 | 68 | 1,800 |

No real difference. The tool call was correct on both. The other two models were not re-run on 1.5.1.

To change only the version without re-applying the manifests:

```bash
kubectl -n tensorfold patch cm tensorfold-config --type merge -p '{"data":{"TENSORFOLD_VERSION":"<version>"}}'
kubectl -n tensorfold rollout restart deploy/tensorfold-engine deploy/tensorfold-web
```

All three are on the data volume. Switch with `switch-model.sh`, which changes only the model and drafter,
restarts only the engine (about a minute), and puts the previous model back if the new one doesn't start:

```bash
./switch-model.sh            # current model and the choices
./switch-model.sh 27b        # or qwen3.6, qwen4
```

**Model switcher page.** `switcher.yaml` adds a small web page (`http://10.0.0.253:8091`) to load and change models from a
browser: preset buttons, or any Hugging Face repo id with an optional drafter. It does what `switch-model.sh` does (edits
`tensorfold-config`, restarts only the engine, puts the previous model back if the new one doesn't start) and shows progress.
It is behind a token: `kubectl -n tensorfold get secret tensorfold-switcher -o jsonpath='{.data.token}' | base64 -d`.
Unlike TensorFold Web's catalog it accepts models outside the catalog. A switch cuts off replies in progress, so it
refuses while requests are running unless you tick the box. `install.sh` installs it.
The page also lists the models downloaded on the data volume, each with a Delete button (hidden for the active model and
drafter, and refused while a switch is running). To see the volume, the switcher is pinned to turing-six and mounts
`tensorfold-data`; a deleted model downloads again the next time you switch to it.
The same page is also available as an Angular app (`switcher-ui/`, served by nginx from `switcher-ui.yaml` at
`http://10.0.0.254/`, which forwards `/api/` to the backend). Build and publish it with `switcher-ui/deploy.sh`.

TensorFold Web's own model switcher doesn't work here: 1.4.5 refuses to switch an engine it didn't start
("the engine is remote"), and it doesn't use the engine's `/v1/switch` API.
Re-running `install.sh` without `TENSORFOLD_MODEL` goes back to Qwen3.6.

The served model name changes with the model, so pick it again in Open WebUI. All three have Open WebUI model settings
with the Kubernetes tools and native function calling; another model needs them set once.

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
| `switcher.yaml` | Model switcher page (RBAC, code, Deployment, LoadBalancer 10.0.0.253:8091) |
| `switcher-ui.yaml`, `switcher-ui/` | Angular front end for the switcher (nginx, ClusterIP; the LAN address 10.0.0.254 is held by `oauth2-proxy-switcher`; `switcher-ui/deploy.sh` builds it) |
| `sso.yaml` | Keycloak sign-in for both browser pages: two oauth2-proxy Deployments on the pages' old LAN addresses, and the list of allowed emails |
| `switch-model.sh` | Switches the served model between the benchmarked choices; see [Choosing a model](#choosing-a-model) |
| `scripts-configmap.yaml` | Scripts: fetch + verify release, pull model, serve, install/run web UI |
| `engine.yaml` | Engine Deployment (GPU, `runtimeClassName: nvidia`) + LoadBalancer Service on 8080 (pinned to 10.0.0.238) |
| `web.yaml` | Web UI Deployment + ClusterIP Service on 8090 (the LAN address 10.0.0.242 is held by `oauth2-proxy-web`, see `sso.yaml`) |

How the engine starts:

1. **fetch-tensorfold** (`ubuntu:24.04`) downloads the release archive and verifies it as TensorFold's Dockerfile does: sha256, ed25519 signature, then `SHA256SUMS`. It runs once per version.
2. **pull-model** (`nvidia/cuda:13.0.2-runtime`) runs `tensorfold device`, then `tensorfold pull` for the model and the drafter into the HF cache on the volume.
3. **engine** runs `tensorfold-native serve MODEL --drafter DRAFTER` on `0.0.0.0:8080`.

There's no official TensorFold container image, so nothing needs building or pushing to a registry.

## Sign-in through Keycloak (2026-12-23)

The switcher page (`http://10.0.0.254`) and TensorFold Web (`http://10.0.0.242:8090`) redirect to Keycloak (realm `homelab`,
clients `tensorfold-switcher` and `tensorfold-web`) before showing anything. An oauth2-proxy per page does this (`sso.yaml`);
the pages themselves are now ClusterIP, so there is no other way in from the LAN, and their own token login still applies
behind it. Only the emails in the ConfigMap `oauth2-proxy-allowed-emails` get in (currently the `sam` account's), even if
Keycloak has other users: add an email there and `kubectl -n tensorfold rollout restart deploy/oauth2-proxy-switcher
deploy/oauth2-proxy-web`. The proxies' client and cookie secrets are in the Secrets `oauth2-proxy-switcher` and `oauth2-proxy-web`
(not in git). Sessions last 12 hours.

These stay as they were, with their own tokens: the switcher's API (`http://10.0.0.253:8091`) and the engine API
(`http://10.0.0.238:8080/v1`, API key). If Keycloak is down, the two pages can't be opened, but the engine and Open WebUI's
connection to it keep working. To go back to the old setup, delete the two `oauth2-proxy-*` Deployments and Services and make
`tensorfold-switcher-ui` and `tensorfold-web` LoadBalancers again with their old `metallb.io/loadBalancerIPs` annotations.

A backup of the TensorFold Web state (its settings and history, not the rebuildable Python environments) was taken before the
change, on the workstation (`~/tensorfold-web-backup-2026-12-23/`).

## Access

- **Web UI:** `http://10.0.0.242:8090`. Sign in through Keycloak first (see below), then the controls are behind the token.
- **API on the LAN:** `http://10.0.0.238:8080/v1`, with the engine's API key.
- **API, in cluster:** `http://tensorfold-engine.tensorfold.svc.cluster.local:8080/v1`. For example, add it in Open WebUI as an OpenAI connection with the engine's API key.

The engine requires an API key (TensorFold 1.4+ won't listen on `0.0.0.0` without one). `install.sh` generates it once into the `tensorfold-engine` secret; the web UI and `test.sh` read it from there. `/health` stays open.

```bash
kubectl -n tensorfold get secret tensorfold-engine -o jsonpath='{.data.api-key}' | base64 -d; echo
```

Both LoadBalancer IPs are pinned with `metallb.io/loadBalancerIPs`. The router's DHCP range still overlaps the MetalLB pool (`10.0.0.236-254`), and the router once claimed an auto-assigned address (10.0.0.237), which made the web UI unreachable. Ending router DHCP at .235 or lower avoids this.

## Tuning

Measured 2026-12-27 on Qwen3.6-35B-A3B MTP (200 tokens, temperature 0, thinking off): 76 to 78 tokens/s with
`TENSORFOLD_PARALLEL=2` and 75 to 78 with 1, so parallel only changes memory and queueing. Other `serve` flags in 1.4.5
that could matter, none of them tested here: `--keep-warm SECONDS` (no cold first request), `--idle-unload SECONDS`
(release memory when idle, useful next to Ollama), `--no-thinking` or `--reasoning-effort low` (fewer reasoning tokens),
`--thinking-budget N`, `--loop-guard`, `--max-tokens N` and `--auto-fit`. Pass them in `TENSORFOLD_EXTRA_ARGS`. Leave
`--prompt-cache-disk` off while Qwen4 is an option (see the table above).

## Caveats

- **Jetson/Orin is not an officially supported target.** Release binaries contain sm_80/86/120/121 GPU code. The Orin is sm_87, and CUDA's binary compatibility should run sm_86 code on it, but TensorFold hasn't tested it.
  If the engine fails to start, check `kubectl -n tensorfold logs deploy/tensorfold-engine -c pull-model` (the `tensorfold device` output) and `-c engine`.
- **Memory is shared with Ollama.** turing-six's GPU uses the same 64 GB as everything else. Ollama keeps its own copy of `qwen3.8` (~17 GB) loaded for 10 minutes after its last use (`OLLAMA_KEEP_ALIVE=10m`).
  The default Qwen3.6 takes about 21 GiB plus context and the 8 GiB prompt cache. Qwen4-35B-A3B TFQ 4.05 takes about 40 GB (19.5 GB of text weights plus the 20.5 GB FP8 PLE table, which on the Orin also lives in the shared memory), plus context and the 4 GiB prompt cache. Don't keep a large Ollama model loaded alongside it.
  The 27B needs about 15 GiB of weights plus its drafter. If you settle on one engine, stop the other's model to free the memory.
- **The Qwen4 TFQ checkpoints have been run on CUDA on Blackwell (RTX 5090, GB10), not on Ampere.** `tensorfold info` accepts the checkpoint here, but its TFQ v6 experts are untested on sm_87.
  It runs at about 8–10 tokens/s here, with `TF_QWEN4_FAST_PROJ=1` and `TF_QWEN4_FUSED_ARGMAX=1` set in `engine.yaml` (about 5 without them; same output tokens). Prompts are processed at about 28 tokens/s, so a 6,000-token prompt waits about 3.5 minutes before the first token. `TF_QWEN4_PROFILE=1` showed the time goes to the Gated DeltaNet, hyper-connection and output projections, not the TFQ experts; the release build has no faster CUDA path for those on Ampere.
  Re-measured 2026-12-26 (Ollama idle, `MAXN` power mode): code 9.4 and prose 8.1 tokens/s, a 2,124-token prompt in 74 s (about 29 tokens/s). The GPU load read 90 to 99% while generating and free memory stayed at about 21 GB, so the engine is compute-bound on the GPU and not starved of memory or sharing it with Ollama.
  The 27B with DFlash2 is checked on this board. If a drafter won't load, set `TENSORFOLD_EXTRA_ARGS=--no-drafts` with `TENSORFOLD_DRAFTER=`.
- **A DFlash2 drafter doesn't help Qwen4 here.** Benchmarked 2026-12-19 with `RadixArk/Qwen4-35B-A3B-Dflash2` (code / prose decode, prompt speed, in tok/s):

  | Setup | Code | Prose | Prompt |
  |---|---|---|---|
  | MTP (built in), `FAST_PROJ` | 9.0 | 7.5 | 28 |
  | **MTP, `FAST_PROJ` + `FUSED_ARGMAX` (current)** | **9.9** | **8.0** | **28** |
  | DFlash2, no fast flags | 4.3 | 3.1 | 11 |
  | DFlash2, `FAST_PROJ` + `FUSED_ARGMAX` | 10.3 | 6.1 | 28 |

  Re-checked 2026-12-26 with the same current flags: code 9.2, prose 6.8, prompt about 29 tokens/s (a 2,124-token prompt took 72 s), so still no gain, and prose may be slightly worse. A drafter only helps when the main model's own step is fast.

  All four made the same correct tool call. The drafter is still on the volume; `TENSORFOLD_DRAFTER=RadixArk/Qwen4-35B-A3B-Dflash2` turns it on.
- **TensorFold Web is patched locally to skip its "Graphics backend" check.** In 1.4.5 that setup check looks for a GPU in the web pod even when the engine is remote (every other check skips itself then), so it always failed here with "No Apple Silicon GPU, no NVIDIA GPU and no AMD GPU found". `web-install.sh` changes one line of `diagnostic.py` on every start; after a version bump its log says whether the patch still applies.
- **The web UI is a third-party-style frontend in TensorFold's repo** (working name, tested on Mac and DGX Spark). Here it watches the remote engine. Starting or switching engines from the UI only affects the UI pod, so change models with `TENSORFOLD_MODEL=… ./install.sh`.
