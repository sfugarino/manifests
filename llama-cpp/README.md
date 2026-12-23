# llama.cpp (not deployed)

A `llama-server` ([llama.cpp](https://github.com/ggml-org/llama.cpp)) running Google's Gemma 3 27B (QAT, 4-bit) with
the 1B model as a speculative-decoding draft, on the Jetson `turing-six`. **Nothing is running**: there is no
`llama-cpp` namespace, pod, Service or volume. TensorFold and Ollama serve models on that GPU instead
(`../tensorfold/README.md`, `../ollama/README.md`).

## Files

| File | Purpose |
|---|---|
| `llama-cpp.yaml` | Deployment `llama-cpp-deploy` (pinned to `turing-six`, 1 GPU) and a LoadBalancer Service `llama-cpp-service` |
| `llama-cpp-pvc.yaml` | PVC `llama-cpp-pvc`, `local-path`, 100Gi, mounted at `/model` |

## What it runs

`llama-server` with the 27B model, the 1B draft model (`--draft-max 3 --draft-min 3`), all layers on the GPU,
a 16384-token context, 8-bit KV cache, flash attention, one parallel slot, Prometheus metrics, no web UI, on port 10000.
The models are read from `/model/google/gemma-3-27b-it-qat-q4_0-gguf/` and `/model/google/gemma-3-1b-it-qat-q4_0-gguf/`.

## Problems to fix first

- **The image can't be pulled as named.** `cu128:r36.4.3-cu128-24.04` has no registry or repository, so it must have
  been built or tagged locally on the node. Build it again, push it to the registry (`../docker-registry/README.md`)
  and use that name.
- **The models aren't included.** Download the two GGUF files onto the volume yourself (the Gemma models need a
  Hugging Face token and license acceptance).
- **Memory.** A 27B 4-bit model plus its cache takes roughly the size of its file plus several GiB, on a GPU whose
  61 GiB is shared with TensorFold, Ollama and ComfyUI (`../gpu/README.md`). Check free memory first.
- **Runtime class.** The Deployment requests a GPU but sets no `runtimeClassName`; on `turing-six` the plugin pods use
  `nvidia`, and so should GPU workloads (see `../ollama/ollama.yaml`).
- **The volume** is `local-path` on one node, and the Service is an open LoadBalancer with no authentication.

## Checked (2026-12-23)

- The `llama-cpp` namespace doesn't exist and no llama.cpp workload is in the cluster.
- Not checked: the image, or whether the model files exist anywhere.
