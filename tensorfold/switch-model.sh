#!/usr/bin/env bash
# Switches the model the TensorFold engine serves, keeping every other setting.
#
#   ./switch-model.sh              # show the current model and the choices
#   ./switch-model.sh qwen3.6      # Qwen3.6-35B-A3B MLX 4-bit, MTP drafts (install.sh's default)
#   ./switch-model.sh 27b          # Qwen3.8-27B MLX 4-bit with the DFlash2 drafter
#   ./switch-model.sh qwen4        # Qwen4-35B-A3B TFQ 4.05, built-in MTP (slow on the Orin)
#
# It changes TENSORFOLD_MODEL and TENSORFOLD_DRAFTER in the tensorfold-config ConfigMap, restarts only the engine and
# waits for it. If the new model doesn't come up, it puts the previous model back.
# A model not yet on the volume is downloaded first (the engine's pull-model step), which can take a while.
# Re-running install.sh without TENSORFOLD_MODEL goes back to its default, Qwen3.6.
# The served name changes with the model: pick it again in Open WebUI. See README "Choosing a model".
set -euo pipefail

NS=tensorfold
DEPLOY=tensorfold-engine
WAIT_SECONDS="${TENSORFOLD_SWITCH_WAIT:-1800}"

# name -> "model|drafter" (empty drafter: none)
declare -A PRESETS=(
  [qwen3.6]="TensorFold/Qwen3.6-35B-A3B-MLX-4bit-MTP@81169a9bc511a27c1b4eedb77a2cd98ced431847|TensorFold/Qwen3.6-35B-A3B-MLX-4bit-MTP@81169a9bc511a27c1b4eedb77a2cd98ced431847"
  [27b]="TensorFold/Qwen3.8-27B-MLX-4bit|z-lab/Qwen3.8-27B-DFlash2"
  [qwen4]="TensorFold/Qwen4-35B-A3B-TFQ-4.05|"
)
ORDER=(qwen3.6 27b qwen4)

die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }
cm() { kubectl -n "$NS" get configmap tensorfold-config -o jsonpath="{.data.$1}"; }
served() { kubectl -n "$NS" logs "deploy/$DEPLOY" -c engine 2>/dev/null | grep -m1 -o 'serving [^ ]*' | cut -d' ' -f2 || true; }

show() {
  echo "engine serves:  $(served || echo '?')"
  echo "configured:     model=$(cm TENSORFOLD_MODEL) drafter=$(cm TENSORFOLD_DRAFTER)"
  echo
  echo "choices:"
  for n in "${ORDER[@]}"; do
    IFS='|' read -r m d <<<"${PRESETS[$n]}"
    printf '  %-8s %s%s\n' "$n" "${m%@*}" "${d:+  (drafter ${d%@*})}"
  done
}

# Sets model and drafter, restarts the engine and waits. Returns non-zero if it didn't become ready.
apply() {
  local model="$1" drafter="$2" before deadline pod phase
  before="$(kubectl -n "$NS" get pods -l app=tensorfold-engine -o jsonpath='{.items[*].metadata.name}')"
  kubectl -n "$NS" patch configmap tensorfold-config --type=merge \
    -p "{\"data\":{\"TENSORFOLD_MODEL\":\"$model\",\"TENSORFOLD_DRAFTER\":\"$drafter\"}}" >/dev/null
  kubectl -n "$NS" rollout restart "deploy/$DEPLOY" >/dev/null
  echo "restarting the engine with ${model%@*}${drafter:+ + ${drafter%@*}}"
  deadline=$((SECONDS + WAIT_SECONDS))
  while ((SECONDS < deadline)); do
    sleep 10
    # the new pod: any engine pod that wasn't there before the restart
    pod="$(kubectl -n "$NS" get pods -l app=tensorfold-engine -o jsonpath='{range .items[*]}{.metadata.name}{"\n"}{end}' \
      | grep -vxF -f <(tr ' ' '\n' <<<"$before") | head -1 || true)"
    [[ -z "$pod" ]] && continue
    phase="$(kubectl -n "$NS" get pod "$pod" -o jsonpath='{.status.containerStatuses[?(@.name=="engine")].ready} {.status.containerStatuses[?(@.name=="engine")].restartCount} {.status.initContainerStatuses[?(@.name=="pull-model")].state.terminated.exitCode}')"
    read -r ready restarts pull_exit <<<"$phase"
    if [[ "${pull_exit:-0}" != "0" ]]; then
      kubectl -n "$NS" logs "$pod" -c pull-model --tail=15 >&2 || true
      return 1
    fi
    if [[ "${restarts:-0}" -gt 0 ]]; then
      echo "the engine exited on startup:" >&2
      kubectl -n "$NS" logs "$pod" -c engine --previous --tail=15 >&2 || true
      return 1
    fi
    if [[ "$ready" == "true" ]]; then
      kubectl -n "$NS" logs "$pod" -c engine | grep -m1 'serving ' || true
      return 0
    fi
  done
  echo "the engine wasn't ready within ${WAIT_SECONDS}s" >&2
  return 1
}

[[ $# -le 1 ]] || die "usage: $0 [${ORDER[*]}]"
if [[ $# -eq 0 ]]; then show; exit 0; fi
[[ -n "${PRESETS[$1]+x}" ]] || die "unknown model '$1'; choose one of: ${ORDER[*]}"
IFS='|' read -r MODEL DRAFTER <<<"${PRESETS[$1]}"

OLD_MODEL="$(cm TENSORFOLD_MODEL)"
OLD_DRAFTER="$(cm TENSORFOLD_DRAFTER)"
if [[ "$MODEL" == "$OLD_MODEL" && "$DRAFTER" == "$OLD_DRAFTER" ]]; then
  echo "already configured for $1"; show; exit 0
fi

# A switch cuts off any reply in progress
KEY="$(kubectl -n "$NS" get secret tensorfold-engine -o jsonpath='{.data.api-key}' | base64 -d)"
IP="$(kubectl -n "$NS" get svc "$DEPLOY" -o jsonpath='{.status.loadBalancer.ingress[0].ip}')"
running="$(curl -s --max-time 5 -H "Authorization: Bearer $KEY" "http://$IP:8080/metrics" \
  | awk '/^tensorfold:requests_running/ {print $2}')" || true
if [[ "${running:-0}" != "0" && -z "${FORCE:-}" ]]; then
  die "the engine is answering $running request(s) now; wait, or run with FORCE=1"
fi

if apply "$MODEL" "$DRAFTER"; then
  name="${MODEL%@*}"
  echo "switched to $1. In Open WebUI, pick ${name##*/} in the model menu."
else
  echo >&2
  echo "switch to $1 failed; going back to ${OLD_MODEL%@*}" >&2
  apply "$OLD_MODEL" "$OLD_DRAFTER" || die "the previous model didn't come back either; check: kubectl -n $NS logs deploy/$DEPLOY -c engine"
  exit 1
fi
