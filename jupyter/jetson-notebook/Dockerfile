# Single-user notebook image for Jetson Orin (JetPack 6 / L4T R36, CUDA 12.6, sm_87).
# Built on turing-five and used from its local Docker image store (no registry).
# The NVIDIA runtime only injects the driver files, so the CUDA 12.6 / cuDNN 9
# userspace libraries are installed here from NVIDIA's Jetson apt repo
# (versions match the host's cuda-toolkit-12-6 12.6.11). cuDSS and cuSPARSELt
# are not in the Jetson repo; they come from PyPI (aarch64 wheels).
FROM ubuntu:22.04

ARG TORCH_VERSION=2.9.1
ARG JUPYTERHUB_VERSION=5.4.2
ENV DEBIAN_FRONTEND=noninteractive \
    PIP_INDEX_URL=https://pypi.jetson-ai-lab.io/jp6/cu126 \
    PIP_EXTRA_INDEX_URL=https://pypi.org/simple \
    PIP_NO_CACHE_DIR=1 \
    LD_LIBRARY_PATH=/usr/local/cuda-12.6/targets/aarch64-linux/lib:/usr/local/cuda-12.6/extras/CUPTI/lib64:/usr/local/lib/python3.10/dist-packages/nvidia/cu12/lib:/usr/local/lib/python3.10/dist-packages/nvidia/cusparselt/lib \
    NB_USER=jovyan NB_UID=1000 NB_GID=100 \
    HOME=/home/jovyan SHELL=/bin/bash

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
 && echo "deb [trusted=yes arch=arm64] https://repo.download.nvidia.com/jetson/common r36.4 main" \
      > /etc/apt/sources.list.d/nvidia-jetson.list \
 && apt-get update && apt-get install -y --no-install-recommends \
      python3 python3-pip python3-dev build-essential git curl ca-certificates \
      tini nodejs npm libopenblas0 libjpeg-turbo8 libpng16-16 \
      cuda-libraries-12-6 cuda-cupti-12-6 libcudnn9-cuda-12 libnuma1 \
 && rm -rf /var/lib/apt/lists/* \
 && ln -sf /usr/bin/python3 /usr/local/bin/python \
 && useradd -m -s /bin/bash -N -u ${NB_UID} -g ${NB_GID} ${NB_USER}

RUN pip install --upgrade pip \
 && pip install "torch==${TORCH_VERSION}" torchvision torchaudio "numpy<2" \
 && pip install "nvidia-cudss-cu12<1" nvidia-cusparselt-cu12 \
 && pip install "jupyterhub==${JUPYTERHUB_VERSION}" jupyterlab notebook ipykernel

ENV NVIDIA_VISIBLE_DEVICES=all NVIDIA_DRIVER_CAPABILITIES=all

USER ${NB_UID}
WORKDIR ${HOME}
EXPOSE 8888
ENTRYPOINT ["tini", "--"]
CMD ["jupyterhub-singleuser"]
