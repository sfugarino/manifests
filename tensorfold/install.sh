#!/usr/bin/env bash
# Installs (or updates) TensorFold + TensorFold Web on turing-six.
#
# Override any setting with an environment variable, e.g.:
#   TENSORFOLD_MODEL='mlx-community/Qwen3.5-2B-MLX-4bit@93760be4f1f69842a46bc13dbdc0f19e291392a3' TENSORFOLD_DRAFTER= ./install.sh
#   HF_TOKEN=hf_xxx ./install.sh          # only needed for gated Hugging Face models
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NS=tensorfold
NODE=turing-six

# 1.4.0+ needed: 1.3.x pull hangs when the HF CDN returns 16+ addresses (ashhart/TensorFold#6716)
VERSION="${TENSORFOLD_VERSION:-1.5.1}"
# Qwen3.6-35B-A3B (MoE, 3B active), MLX 4-bit with its MTP layer: ~21 GiB, 18.4 GiB download.
# The fastest checkpoint measured on this board (README: "Choosing a model").
DEFAULT_MODEL=TensorFold/Qwen3.6-35B-A3B-MLX-4bit-MTP@81169a9bc511a27c1b4eedb77a2cd98ced431847
MODEL="${TENSORFOLD_MODEL:-$DEFAULT_MODEL}"
# Speculative-decoding drafter, pulled and passed as --drafter. The default Qwen3.6 names itself: that turns on
# its MTP layer (without it the engine logs "drafts: copies only" and decodes at about half speed).
# Overriding only the model clears the default drafter. Other models, e.g.:
#   TENSORFOLD_MODEL=TensorFold/Qwen3.8-27B-MLX-4bit TENSORFOLD_DRAFTER=z-lab/Qwen3.8-27B-DFlash2 ./install.sh
#   TENSORFOLD_MODEL=TensorFold/Qwen4-35B-A3B-TFQ-4.05 ./install.sh   # built-in MTP, no --drafter
if [[ "$MODEL" == "$DEFAULT_MODEL" ]]; then DEFAULT_DRAFTER="$DEFAULT_MODEL"; else DEFAULT_DRAFTER=""; fi
DRAFTER="${TENSORFOLD_DRAFTER-$DEFAULT_DRAFTER}"
CONTEXT="${TENSORFOLD_CONTEXT:-131072}"
PARALLEL="${TENSORFOLD_PARALLEL:-2}"
# Default would claim half of the remaining unified memory; keep room for Ollama on the same board.
# 4 GiB filled up and evicted long prompts (each kept prompt state is ~200 MB for Qwen4).
PROMPT_CACHE_GIB="${TENSORFOLD_PROMPT_CACHE_GIB:-8}"
# Optional: a directory on the data volume (e.g. /data/prompt-cache) for prompt states evicted from memory.
# Off by default: in 1.4.5 it runs on --learn, and Qwen4 refuses to start with it
# ("Qwen4: --learn and --learn-conversations are unsupported").
PROMPT_CACHE_DISK="${TENSORFOLD_PROMPT_CACHE_DISK-}"
EXTRA_ARGS="${TENSORFOLD_EXTRA_ARGS:-}"
WAIT_TIMEOUT="${TENSORFOLD_WAIT_TIMEOUT:-60m}"

say()  { printf '\n==> %s\n' "$*"; }
die()  { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

# --- preflight -----------------------------------------------------------------
say "Preflight checks"
command -v kubectl >/dev/null || die "kubectl not found"
command -v openssl >/dev/null || die "openssl not found (used to generate the web UI token)"
kubectl get node "$NODE" >/dev/null 2>&1 || die "node $NODE not found"
[[ "$(kubectl get node "$NODE" -o jsonpath='{.status.conditions[?(@.type=="Ready")].status}')" == "True" ]] \
  || die "node $NODE is not Ready"
[[ "$(kubectl get node "$NODE" -o jsonpath='{.metadata.labels.kubernetes\.io/arch}')" == "arm64" ]] \
  || echo "note: $NODE is not arm64; the fetch script picks the matching release archive anyway"
kubectl get runtimeclass nvidia >/dev/null 2>&1 || die "RuntimeClass 'nvidia' not found"
GPUS="$(kubectl get node "$NODE" -o jsonpath='{.status.allocatable.nvidia\.com/gpu}')"
[[ -n "$GPUS" && "$GPUS" != "0" ]] || die "$NODE advertises no nvidia.com/gpu (is the device plugin running?)"
echo "node=$NODE gpus=$GPUS version=$VERSION"
echo "model=$MODEL"
echo "drafter=${DRAFTER:-<none>}"

# --- namespace, config, secrets ------------------------------------------------
say "Namespace and configuration"
kubectl apply -f "$DIR/namespace.yaml"

kubectl -n "$NS" create configmap tensorfold-config \
  --from-literal=TENSORFOLD_VERSION="$VERSION" \
  --from-literal=TENSORFOLD_MODEL="$MODEL" \
  --from-literal=TENSORFOLD_DRAFTER="$DRAFTER" \
  --from-literal=TENSORFOLD_CONTEXT="$CONTEXT" \
  --from-literal=TENSORFOLD_PARALLEL="$PARALLEL" \
  --from-literal=TENSORFOLD_PROMPT_CACHE_GIB="$PROMPT_CACHE_GIB" \
  --from-literal=TENSORFOLD_PROMPT_CACHE_DISK="$PROMPT_CACHE_DISK" \
  --from-literal=TENSORFOLD_EXTRA_ARGS="$EXTRA_ARGS" \
  --dry-run=client -o yaml | kubectl apply -f -

# Web UI token: generated once, then kept across re-installs
if ! kubectl -n "$NS" get secret tensorfold-web >/dev/null 2>&1; then
  kubectl -n "$NS" create secret generic tensorfold-web --from-literal=token="$(openssl rand -hex 24)"
  echo "generated web UI token"
fi

# Engine API key: TensorFold 1.4+ refuses to listen on 0.0.0.0 without one. Generated once, then kept.
if ! kubectl -n "$NS" get secret tensorfold-engine >/dev/null 2>&1; then
  kubectl -n "$NS" create secret generic tensorfold-engine --from-literal=api-key="tf-$(openssl rand -hex 24)"
  echo "generated engine API key"
fi

# Model switcher page token: generated once, then kept across re-installs
if ! kubectl -n "$NS" get secret tensorfold-switcher >/dev/null 2>&1; then
  kubectl -n "$NS" create secret generic tensorfold-switcher --from-literal=token="$(openssl rand -hex 24)"
  echo "generated model switcher token"
fi
# Optional Hugging Face token for gated models
if [[ -n "${HF_TOKEN:-}" ]]; then
  kubectl -n "$NS" create secret generic tensorfold-hf --from-literal=token="$HF_TOKEN" \
    --dry-run=client -o yaml | kubectl apply -f -
  echo "stored HF token"
fi

# --- workloads -----------------------------------------------------------------
say "Applying manifests"
EXISTED=0
kubectl -n "$NS" get deploy tensorfold-engine >/dev/null 2>&1 && EXISTED=1

kubectl apply -f "$DIR/pvc.yaml"
kubectl apply -f "$DIR/scripts-configmap.yaml"
kubectl apply -f "$DIR/engine.yaml"
# The tensorfold-engine Service selects this proxy, so it has to be there. It includes a ServiceMonitor (Prometheus CRDs).
kubectl apply -f "$DIR/../dashboard/grafana/tensorfold-proxy.yaml"
kubectl apply -f "$DIR/web.yaml"
kubectl apply -f "$DIR/switcher.yaml"

# ConfigMap changes don't roll pods by themselves
if [[ "$EXISTED" == 1 ]]; then
  say "Restarting to pick up configuration changes"
  kubectl -n "$NS" rollout restart deploy/tensorfold-engine deploy/tensorfold-web
fi

# --- wait ----------------------------------------------------------------------
kubectl -n "$NS" rollout status deploy/tensorfold-proxy --timeout=5m

say "Waiting for the web UI"
kubectl -n "$NS" rollout status deploy/tensorfold-web --timeout=15m

say "Waiting for the engine (first run downloads the release and the model; this can take a while)"
echo "    follow along in another terminal:"
echo "      kubectl -n $NS logs -f deploy/tensorfold-engine -c fetch-tensorfold"
echo "      kubectl -n $NS logs -f deploy/tensorfold-engine -c pull-model"
echo "      kubectl -n $NS logs -f deploy/tensorfold-engine -c engine"
if ! kubectl -n "$NS" rollout status deploy/tensorfold-engine --timeout="$WAIT_TIMEOUT"; then
  echo
  echo "Engine not ready within $WAIT_TIMEOUT. It may still be downloading; check the logs above."
  kubectl -n "$NS" get pods -o wide
  exit 1
fi

# --- summary -------------------------------------------------------------------
IP=""
for _ in $(seq 30); do
  IP="$(kubectl -n "$NS" get svc tensorfold-web -o jsonpath='{.status.loadBalancer.ingress[0].ip}')"
  [[ -n "$IP" ]] && break
  sleep 2
done
SW_IP="$(kubectl -n "$NS" get svc tensorfold-switcher -o jsonpath='{.status.loadBalancer.ingress[0].ip}')"
ENGINE_IP="$(kubectl -n "$NS" get svc tensorfold-engine -o jsonpath='{.status.loadBalancer.ingress[0].ip}')"
TOKEN="$(kubectl -n "$NS" get secret tensorfold-web -o jsonpath='{.data.token}' | base64 -d)"
API_KEY="$(kubectl -n "$NS" get secret tensorfold-engine -o jsonpath='{.data.api-key}' | base64 -d)"

say "TensorFold is running"
kubectl -n "$NS" get pods -o wide
cat <<EOF

  Web UI:      http://${IP:-<pending LoadBalancer IP>}:8090
  Model switcher: http://${SW_IP:-<pending LoadBalancer IP>}:8091   (token: kubectl -n $NS get secret tensorfold-switcher -o jsonpath='{.data.token}' | base64 -d)
  UI token:    $TOKEN
  Engine API:  http://${ENGINE_IP:-<pending LoadBalancer IP>}:8080/v1   (LAN)
               http://tensorfold-engine.tensorfold.svc.cluster.local:8080/v1   (in cluster)
  API key:     $API_KEY   (send as "Authorization: Bearer <key>")

  Smoke test:  $DIR/test.sh
EOF
