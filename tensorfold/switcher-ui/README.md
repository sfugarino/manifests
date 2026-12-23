# TensorFold switcher UI (Angular)

Front end for the model switcher in `../switcher.yaml`: login, current model, presets, any Hugging Face repo,
downloaded models with Delete buttons, and switch progress / failure reasons.

- `src/app/api.ts` talks to the backend through `./api/` (nginx forwards it, see `../switcher-ui.yaml`).
- `./deploy.sh` builds the app, puts the built files in the ConfigMap `tensorfold-switcher-ui-dist` and restarts nginx.
  No image or registry is involved. Re-run it after every change.
- Local development: `npm ci && npm start` serves on :4200, but `api/` has no backend there; proxy it to
  `http://10.0.0.253:8091` with `ng serve --proxy-config` if you want live data.
