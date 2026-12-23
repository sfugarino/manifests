# Onyx (not deployed)

[Onyx](https://github.com/onyx-dot-app/onyx) (formerly Danswer), an open-source enterprise search and chat platform.
This directory holds **only `default-values.yaml`**, a 1,304-line copy of its Helm chart's default values, with no
changes. **Nothing is running**: there is no Onyx namespace, pod or Helm release, and no values file of your own.

It looks like the start of an evaluation. Before installing it you'd need to:

- add the chart repository and pin a version (the defaults set `global.version: "latest"`);
- write a small `values.yaml` with only what you change (storage class `longhorn`, node placement on the
  `homelab/stateful=true` group, resource limits and an address), instead of editing the defaults;
- plan for its components: the stack bundles several services (a web server, an API server, a database, an index
  and a model server, among others), which is a lot for this cluster's small nodes. Check the memory first;
- set up authentication and a way in (see `../nginx-gateway/README.md`).

I haven't installed or tested it. The directory can be deleted if you don't plan to use it.
