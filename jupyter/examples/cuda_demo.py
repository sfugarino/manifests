"""CUDA demo for the JupyterHub "GPU Server" profile (Jetson Orin, PyTorch 2.9.1, CUDA 12.6).

Open it in JupyterLab and run the cells one at a time (each "# %%" starts a cell), or run it whole:

    %run cuda_demo.py          # in a notebook
    python cuda_demo.py        # in a terminal

It needs only torch and numpy, which the image already has. On the CPU Server profile it still runs, and says so.
Sizes are small on purpose: the Orin Nano shares 8 GB of memory between the CPU and the GPU, and up to four
GPU Servers share that one GPU.
"""
# %% 1. Is the GPU visible?
import time

import numpy as np
import torch

print(f"PyTorch {torch.__version__}, CUDA runtime {torch.version.cuda}")
HAS_GPU = torch.cuda.is_available()
if not HAS_GPU:
    raise RuntimeError("No GPU here. Pick the 'GPU Server' profile: File > Hub Control Panel > Stop My Server, then Start.")

dev = torch.device("cuda")
p = torch.cuda.get_device_properties(0)
print(f"Device:        {p.name}  (compute capability {p.major}.{p.minor}, arch list {torch.cuda.get_arch_list()})")
print(f"Multiprocs:    {p.multi_processor_count} SMs")
print(f"Memory:        {p.total_memory / 2**30:.1f} GiB (shared with the CPU on a Jetson)")
print(f"cuDNN:         {torch.backends.cudnn.version()}")


# %% 2. A helper that times GPU work correctly
def gpu_time(fn, repeat=10, warmup=3):
    """Average milliseconds per call, measured with CUDA events.

    GPU calls return immediately and run in the background, so timing them with time.time() alone would measure
    only the launch. Events are recorded on the GPU itself, and we synchronise before reading them.
    """
    for _ in range(warmup):  # the first calls pay for kernel loading and library start-up
        fn()
    torch.cuda.synchronize()
    start, end = torch.cuda.Event(enable_timing=True), torch.cuda.Event(enable_timing=True)
    start.record()
    for _ in range(repeat):
        fn()
    end.record()
    torch.cuda.synchronize()
    return start.elapsed_time(end) / repeat


def cpu_time(fn, repeat=3):
    fn()
    t = time.perf_counter()
    for _ in range(repeat):
        fn()
    return (time.perf_counter() - t) / repeat * 1000


# %% 3. Matrix multiply: CPU against GPU, and fp32 against fp16 (Tensor Cores)
n = 2048
flops = 2 * n**3  # multiply-adds in an n x n matmul
rows = []
a_cpu, b_cpu = torch.randn(n, n), torch.randn(n, n)
rows.append(("CPU fp32", cpu_time(lambda: a_cpu @ b_cpu)))
for name, dtype in [("GPU fp32", torch.float32), ("GPU fp16", torch.float16)]:
    a, b = torch.randn(n, n, device=dev, dtype=dtype), torch.randn(n, n, device=dev, dtype=dtype)
    rows.append((name, gpu_time(lambda: a @ b)))
base = rows[0][1]
print(f"{n} x {n} matrix multiply")
for name, ms in rows:
    print(f"  {name:9s} {ms:8.2f} ms   {flops / ms / 1e6:8.1f} GFLOPS   {base / ms:6.1f}x the CPU")
del a, b, a_cpu, b_cpu


# %% 4. Same answer? Compare GPU results with the CPU
x = torch.randn(1024, 1024)
cpu_result = (x @ x).numpy()
gpu_result = (x.to(dev) @ x.to(dev)).cpu().numpy()
print("max difference CPU vs GPU fp32:", float(np.abs(cpu_result - gpu_result).max()))
print("(small differences are normal: the GPU adds the numbers in a different order)")


# %% 5. Memory: tensors live on the GPU until you free them
torch.cuda.empty_cache()
before = torch.cuda.memory_allocated()
big = torch.empty(64 * 2**20, dtype=torch.float32, device=dev)  # 256 MiB
print(f"allocated by this notebook: {(torch.cuda.memory_allocated() - before) / 2**20:.0f} MiB for a 256 MiB tensor")
free, total = torch.cuda.mem_get_info()
print(f"GPU memory free: {free / 2**30:.1f} of {total / 2**30:.1f} GiB")
del big
torch.cuda.empty_cache()
print(f"after del: {torch.cuda.memory_allocated() / 2**20:.0f} MiB still allocated")


# %% 6. Elementwise maths on 50 million numbers
m = 50_000_000
v_cpu = torch.rand(m)
v_gpu = v_cpu.to(dev)
f = lambda t: torch.sin(t) * torch.exp(-t) + t.sqrt()
t_cpu, t_gpu = cpu_time(lambda: f(v_cpu)), gpu_time(lambda: f(v_gpu))
print(f"sin * exp + sqrt over {m:,} values:  CPU {t_cpu:.0f} ms   GPU {t_gpu:.1f} ms   ({t_cpu / t_gpu:.0f}x faster)")
del v_cpu, v_gpu


# %% 7. Train a tiny neural network on the GPU
torch.manual_seed(0)
# Task: tell whether a point lies inside a circle of radius 1. The model has to learn a curved boundary.
X = torch.rand(100_000, 2, device=dev) * 4 - 2
y = ((X**2).sum(dim=1) < 1).float().unsqueeze(1)
model = torch.nn.Sequential(
    torch.nn.Linear(2, 64), torch.nn.ReLU(),
    torch.nn.Linear(64, 64), torch.nn.ReLU(),
    torch.nn.Linear(64, 1),
).to(dev)
opt = torch.optim.Adam(model.parameters(), lr=1e-2)
loss_fn = torch.nn.BCEWithLogitsLoss()
t0 = time.perf_counter()
for epoch in range(1, 301):
    opt.zero_grad()
    loss = loss_fn(model(X), y)
    loss.backward()  # autograd computes the gradients on the GPU too
    opt.step()
    if epoch % 100 == 0:
        acc = ((model(X) > 0).float() == y).float().mean().item()
        print(f"epoch {epoch:3d}   loss {loss.item():.4f}   accuracy {acc:.1%}")
torch.cuda.synchronize()
print(f"300 epochs over 100,000 points took {time.perf_counter() - t0:.1f} s")


# %% 8. Mixed precision: the same layer in fp16 with autocast
layer = torch.nn.Linear(4096, 4096).to(dev)
inp = torch.randn(256, 4096, device=dev)


def fp32():
    with torch.no_grad():
        layer(inp)


def fp16():
    with torch.no_grad(), torch.autocast("cuda", dtype=torch.float16):
        layer(inp)


t32, t16 = gpu_time(fp32), gpu_time(fp16)
print(f"4096 x 4096 linear layer, batch 256:  fp32 {t32:.2f} ms   fp16 autocast {t16:.2f} ms   ({t32 / t16:.1f}x)")


# %% 9. Watch it from outside
print("""Done. While a cell runs, you can watch the GPU from a terminal (File > New > Terminal):
    tegrastats                 # on the node; not available inside the container
    nvidia-smi                 # inside the container, if the image has it
Free GPU memory held by this notebook with: del <tensor>; torch.cuda.empty_cache()""")
