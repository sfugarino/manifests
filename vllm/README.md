# vLLM (not deployed)

Two ways to run the [vLLM](https://github.com/vllm-project/vllm) inference server on the cluster. **Neither is
running.** As of 2026-12-23 the `vllm` namespace holds no pods, Services, PVCs or Helm release, only one leftover
Secret (below). LLM serving here is done by TensorFold and Ollama instead (`../tensorfold/README.md`,
`../ollama/README.md`).

> **A leftover Secret.** `hf-token-secret` (a Hugging Face token) is still in the `vllm` namespace, 219 days old.
> The token in it was committed to this repo's history, which was later cleaned, but treat it as exposed:
> revoke it at huggingface.co and delete or replace the Secret.

## Option 1: plain Deployment (`deployment.yaml`, `service.yaml`)

Runs `mistralai/Mistral-7B-Instruct-v0.3` with `vllm serve` from the NVIDIA image `nvcr.io/nvidia/vllm:25.09-py3`,
exposed as a LoadBalancer on port 8000. Models are cached on the PVC `vllm-models`.

Problems with it as written:

- **No GPU is requested.** The container has no `nvidia.com/gpu` limit and the pod has no `runtimeClassName`, so it
  would not get a GPU. The cluster's GPUs are on the Jetson boards `turing-five` and `turing-six` (see `../gpu/`).
- **No node selector**, so it could land on a node with no GPU.
- **The image is untested here.** An NGC vLLM image built for another platform may not run on a Jetson Orin; check
  it supports `arm64` with the Jetson driver stack first.
- **It reads the Secret `hf-token-secret`**, which must exist. `hf-token-secret.example.yaml` shows how to create it
  without committing the token.
- **`vllm-pvc.yaml` is backed by NFS** (`vllm-nfs-client`, 50Gi ReadWriteMany). That StorageClass doesn't exist and
  NFS isn't used here. Use `longhorn` or `local-path` (see the notes in `../longhorn/README.md`).
- The LoadBalancer would take an address from the MetalLB pool, with no authentication on the API.

## Option 2: the vLLM production-stack Helm chart (`values.yaml`, `install-vllm.sh`)

```bash
helm repo add vllm https://vllm-project.github.io/production-stack
./install-vllm.sh      # helm upgrade --install vllm vllm/vllm-stack -f values.yaml -n vllm --create-namespace
```

`values.yaml` serves `meta-llama/Llama-3.2-1B-Instruct` with the Jetson image `dustynv/vllm:r36.4-cu129-24.04`
(JetPack 6, CUDA 12.9), 4096-token context, `bfloat16`, and half of the GPU memory. It leaves `runtimeClassName`
empty, so on a Jetson set it to `nvidia`. The Llama model is gated, so it needs a Hugging Face token with access.
The chart's own defaults are in `default-values.yaml`. Neither the chart version nor the image is pinned to
anything that has been tried on this cluster.

## Files

| File | State |
|---|---|
| `deployment.yaml`, `service.yaml` | Option 1. Not deployed, and incomplete (see above). |
| `vllm-pvc.yaml` | The Option 1 model cache. NFS-backed; the StorageClass doesn't exist. |
| `hf-token-secret.example.yaml` | Template for the Hugging Face token Secret |
| `values.yaml`, `install-vllm.sh`, `default-values.yaml` | Option 2: the Helm chart's values, install script and defaults |
| `nfs-provisioner.sh`, `nfs-values.yaml` | An NFS provisioner for `192.168.1.83`. NFS isn't used in this cluster, and that address isn't on the current network. |
| `router/Dockerfile.save` | Empty |

## Before you deploy it

Pick the Jetson (`turing-five` or `turing-six`), request the GPU, switch the storage to Longhorn or `local-path`,
and check the memory: `turing-six`'s unified memory is shared with TensorFold, and Ollama on the same board unloads
idle models for that reason. Compare with TensorFold, which already serves large models on that GPU.

## Checked (2026-12-23)

- The `vllm` namespace has no workloads, volumes or Helm release, and has one Secret, `hf-token-secret`.
- No StorageClass `vllm-nfs-client` exists.
- Not checked: whether either image runs on the Jetson.
