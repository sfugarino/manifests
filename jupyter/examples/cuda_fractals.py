"""Fractals drawn on the GPU, for the JupyterHub "GPU Server" profile (Jetson Orin, PyTorch 2.9.1, CUDA 12.6).

Every pixel is an independent calculation, which is exactly what a GPU is good at. The script draws a Mandelbrot
set, flies a camera into it, and morphs a Julia set, showing the pictures inline in the notebook.

Open it in JupyterLab and run the cells one at a time (each "# %%" starts a cell), or run it whole:

    %run cuda_fractals.py       # in a notebook: pictures appear under the cell
    python cuda_fractals.py     # in a terminal: pictures are saved to ~/cuda_fractals/

Only torch, numpy and Pillow are needed (all in the image). It also runs on the CPU Server profile, just slowly.
Pictures and animations are always saved to ~/cuda_fractals/. Sizes are modest: up to four GPU Servers share the
Orin Nano's one small GPU, and float32 maths limits how deep the zoom can go before the picture turns blocky.
"""
# %% 1. Setup
import math
import time
from pathlib import Path

import numpy as np
import torch
from PIL import Image

dev = torch.device("cuda" if torch.cuda.is_available() else "cpu")
print(f"PyTorch {torch.__version__}, drawing on: {torch.cuda.get_device_name(0) if dev.type == 'cuda' else 'CPU (pick the GPU Server profile for speed)'}")
OUT = Path.home() / "cuda_fractals"
OUT.mkdir(exist_ok=True)

try:  # inside a notebook, show pictures under the cell
    from IPython.display import Image as GifImage, display
    IN_NOTEBOOK = get_ipython() is not None  # noqa: F821
except Exception:
    IN_NOTEBOOK = False


def show(img, name):
    """Save a picture or animation to ~/cuda_fractals/ and, in a notebook, display it."""
    path = OUT / name
    if isinstance(img, list):  # a list of frames becomes an animated GIF
        img[0].save(path, save_all=True, append_images=img[1:], duration=60, loop=0, optimize=True)
        if IN_NOTEBOOK:
            display(GifImage(filename=str(path)))
    else:
        img.save(path)
        if IN_NOTEBOOK:
            display(img)
    print(f"saved {path}  ({path.stat().st_size / 1024:.0f} KiB)")


# %% 2. The escape-time calculation, written with ordinary PyTorch operations
def escape_time(z, c, max_iter):
    """For each point, repeat z = z*z + c and count how long it takes z to run away (|z| > 16).

    Returns a smooth iteration count, or 0 for points that never escape (those are inside the set).
    All the maths runs on whatever device z and c are on, one thread per pixel.
    """
    alive = torch.ones(z.shape, dtype=torch.bool, device=z.device)
    smooth = torch.zeros(z.shape, dtype=torch.float32, device=z.device)
    for i in range(max_iter):
        z = torch.where(alive, z * z + c, z)  # points that have escaped are frozen
        r2 = z.real**2 + z.imag**2
        out = alive & (r2 > 256.0)
        # fractional part: blends the bands so the colours flow instead of stepping
        smooth = torch.where(out, i + 2 - torch.log2(torch.log(r2) / 2), smooth)
        alive = alive & ~out
        if i % 32 == 31 and not alive.any():  # stop early when every pixel is done
            break
    return smooth


def grid(center, width, w, h, device):
    """Complex numbers covering a window of the plane, one per pixel."""
    height = width * h / w
    xs = torch.linspace(center[0] - width / 2, center[0] + width / 2, w, device=device)
    ys = torch.linspace(center[1] - height / 2, center[1] + height / 2, h, device=device)
    return torch.complex(xs[None, :].expand(h, w), ys[:, None].expand(h, w)).contiguous()


def colorize(t, speed=0.045, shift=0.0):
    """Turn iteration counts into colours with a cosine palette; points inside the set are black."""
    phase = torch.tensor([0.00, 0.12, 0.30], device=t.device)  # offsets for red, green, blue
    rgb = 0.5 + 0.5 * torch.cos(2 * math.pi * (t[..., None] * speed + phase + shift))
    rgb = rgb * (t[..., None] > 0)
    return Image.fromarray((rgb * 255).byte().cpu().numpy())


def mandelbrot(center, width, w, h, max_iter, shift=0.0):
    c = grid(center, width, w, h, dev)
    return colorize(escape_time(torch.zeros_like(c), c, max_iter), shift=shift)


def julia(c_const, width, w, h, max_iter, shift=0.0):
    z = grid((0.0, 0.0), width, w, h, dev)
    return colorize(escape_time(z, torch.full_like(z, c_const), max_iter), shift=shift)


def sync():
    if dev.type == "cuda":
        torch.cuda.synchronize()


# %% 3. The Mandelbrot set: 1600 x 1000 pixels
mandelbrot((-0.6, 0.0), 3.4, 320, 200, 100)  # warm-up: the first call loads the CUDA kernels
sync()
t0 = time.perf_counter()
img = mandelbrot((-0.6, 0.0), 3.4, 1600, 1000, 500)
sync()
print(f"1,600,000 pixels x up to 500 iterations in {time.perf_counter() - t0:.2f} s on {dev.type.upper()}")
show(img, "mandelbrot.png")


# %% 4. GPU against CPU on the same picture (smaller, so the CPU finishes)
def time_render(device, w=640, h=400, iters=300):
    global dev
    dev, saved = torch.device(device), dev
    try:
        mandelbrot((-0.6, 0.0), 3.4, 64, 40, 20)
        sync()
        t = time.perf_counter()
        mandelbrot((-0.75, 0.1), 0.5, w, h, iters)
        sync()
        return time.perf_counter() - t
    finally:
        dev = saved


t_cpu = time_render("cpu")
print(f"CPU: {t_cpu:.2f} s")
if torch.cuda.is_available():
    t_gpu = time_render("cuda")
    print(f"GPU: {t_gpu:.2f} s   ({t_cpu / t_gpu:.0f}x faster)")


# %% 5. Fly into the set: an animated zoom
# Seahorse Valley. float32 has about 7 digits, so we stop at a width of 6e-4 where the picture is still sharp.
target, w0, w1, frames = (-0.743643887037151, 0.131825904205330), 3.0, 6e-4, 40
imgs = []
t0 = time.perf_counter()
for k in range(frames):
    width = w0 * (w1 / w0) ** (k / (frames - 1))  # constant zoom speed
    iters = int(150 + 45 * math.log2(w0 / width))  # deeper views need more iterations to show detail
    imgs.append(mandelbrot(target, width, 480, 300, iters))  # a fixed palette keeps the GIF small
sync()
print(f"{frames} frames in {time.perf_counter() - t0:.1f} s ({frames / (time.perf_counter() - t0):.1f} frames per second)")
show(imgs + imgs[-2:0:-1], "mandelbrot_zoom.gif")  # in, then back out


# %% 6. A Julia set that morphs: the constant c travels around a circle
frames = 48
imgs = []
t0 = time.perf_counter()
for k in range(frames):
    a = 2 * math.pi * k / frames
    imgs.append(julia(0.7885 * complex(math.cos(a), math.sin(a)), 3.2, 400, 250, 160))
sync()
print(f"{frames} frames in {time.perf_counter() - t0:.1f} s")
show(imgs, "julia_morph.gif")


# %% 7. Make your own
print("""Try changing:
  target / w1       where the zoom goes (try (-1.7497, 0.0) or (-0.1011, 0.9563))
  speed in colorize()   how fast the colours cycle
  julia(c_const, ...)   try complex(-0.8, 0.156) or complex(-0.4, 0.6) for still pictures
Pictures are in ~/cuda_fractals/ (the file browser on the left).""")
