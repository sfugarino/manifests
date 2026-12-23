# pytorch (a GPU test pod)

One file, `pt.yaml`: a pod `py-torch` that runs NVIDIA's `nvcr.io/nvidia/pytorch:24.09-py3` image and asks for one GPU.
It is a throwaway check, and nothing from it is running.

**Use the Jetson image instead.** NGC's `pytorch:24.09-py3` is built for server platforms, not for JetPack on the Orin
boards; I haven't run it here, so I don't know how far it gets. For PyTorch with CUDA on `turing-five`, use the image built
for it, `localhost:30500/jetson-notebook:torch2.9.1` (`../jupyter/README.md` and `../docker-registry/README.md`). To
test a node's GPU, use `../gpu/test.yaml` (see `../gpu/README.md`). The pod also sets no `runtimeClassName` and no node
selector. This directory can be deleted.
