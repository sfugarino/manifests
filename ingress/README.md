# ingress (old Ingress objects; not applied)

Two Kubernetes `Ingress` objects, for Docling (`samland.example.com/docling`) and Langflow (`samland.example.com`),
both with `ingressClassName: nginx`. **They can't work on this cluster**: there is no Ingress controller and no
`IngressClass` (the cluster uses Gateway API through NGINX Gateway Fabric; see `../nginx-gateway/README.md`), and the
`samland.example.com` host is a placeholder. Neither target app is deployed (`../docling/README.md`,
`../langflow/README.md`).

| File | Target |
|---|---|
| `docling.yaml` | Service `docling-serve` port 5001 in `docling` |
| `langflow.yaml` | Service `langflow` port 8080 in `langflow`, a name the Langflow chart doesn't create |

For a working example of exposing an app, see `../rabbitmq/ingress.yaml` (a Gateway, an HTTPRoute and a certificate).
These two files can be deleted.
