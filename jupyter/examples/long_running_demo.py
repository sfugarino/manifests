"""A long-running job for testing JupyterHub: about 3 minutes 10 seconds of real work, standard library only.

It tests what short examples can't: a cell that runs for minutes while printing progress, several CPU cores working at
once, the Interrupt button, and a kernel that stays alive (and isn't culled as idle) while it works. It runs on both the
CPU Server and the GPU Server profiles and needs no extra packages (the CPU image has no numpy).

Three stages each get a fixed time budget, so the run takes the same time on any hardware; faster machines just get further:

    1. Monte Carlo estimate of pi   (80 s)  random points in a square; the estimate improves as 1/sqrt(samples)
    2. Prime numbers                (55 s)  a segmented sieve counts primes as far as it can get
    3. Collatz chains               (55 s)  which start below N takes the most steps to reach 1

The prime count and the Collatz winner are checked against published values whenever they pass a known milestone, so the
numbers show the work is real, not just a delay.

Open it in JupyterLab and run the cells one at a time (each "# %%" starts a cell), or run it whole:

    %run long_running_demo.py       # in a notebook: progress prints under the cell
    python long_running_demo.py     # in a terminal

Use Kernel > Interrupt (or Ctrl+C) to stop it early; the workers are shut down cleanly. Results are saved to
~/long_running_demo/results.json. Set LONG_DEMO_SCALE=0.1 in the environment for a 10x shorter run to check it starts.
"""
# %% 1. Setup
import itertools
import json
import math
import multiprocessing as mp
import os
import platform
import random
import sys
import time
from collections import deque
from pathlib import Path

SCALE = float(os.environ.get("LONG_DEMO_SCALE", "1"))  # 1 = full length
BUDGET = {"pi": 80 * SCALE, "primes": 55 * SCALE, "collatz": 55 * SCALE}  # seconds per stage
WORKERS = max(1, min(4, os.cpu_count() or 1))  # up to four, so shared nodes aren't swamped
REPORT_EVERY = 8 * SCALE if SCALE < 1 else 8  # seconds between progress lines
OUT = Path.home() / "long_running_demo"
OUT.mkdir(exist_ok=True)

PI_CHUNK = 300_000  # random points per task
SEGMENT = 1_000_000  # numbers per prime-sieve task
COLLATZ_CHUNK = 10_000  # start values per Collatz task
KNOWN_PRIMES = {10**7: 664_579, 10**8: 5_761_455, 10**9: 50_847_534, 10**10: 455_052_511}  # pi(x)
KNOWN_COLLATZ = {10**6: (524, 837_799), 10**7: (685, 8_400_511)}  # longest chain for starts below x: (steps, start)


def small_primes(limit):
    sieve = bytearray([1]) * (limit + 1)
    sieve[0:2] = b"\x00\x00"
    for i in range(2, int(limit**0.5) + 1):
        if sieve[i]:
            sieve[i * i :: i] = bytes(len(range(i * i, limit + 1, i)))
    return [i for i, v in enumerate(sieve) if v]


BASE_PRIMES = small_primes(1_000_000)  # enough to sieve up to 10^12


# The workers run in separate processes. They must be reachable by name from "__main__", which inside a notebook
# (and with %run) is IPython's namespace, so register them there. Harmless when run as a plain script.
def pi_chunk(seed):
    rnd = random.Random(seed)
    rand = rnd.random
    hits = 0
    for _ in range(PI_CHUNK):
        x = rand()
        y = rand()
        if x * x + y * y <= 1.0:
            hits += 1
    return hits


def prime_segment(lo):
    hi = lo + SEGMENT
    seg = bytearray([1]) * SEGMENT
    if lo == 0:
        seg[0] = seg[1] = 0
    for p in BASE_PRIMES:
        pp = p * p
        if pp >= hi:
            break
        start = max(pp, ((lo + p - 1) // p) * p)
        seg[start - lo :: p] = bytes(len(range(start - lo, SEGMENT, p)))
    return seg.count(1), lo + seg.rindex(1)


def collatz_chunk(lo):
    best_steps, best_start = 0, lo
    for start in range(lo, lo + COLLATZ_CHUNK):
        n, steps = start, 0
        while n != 1:
            n = n >> 1 if n % 2 == 0 else 3 * n + 1
            steps += 1
        if steps > best_steps:
            best_steps, best_start = steps, start
    return best_steps, best_start


import __main__  # noqa: E402

for _fn in (pi_chunk, prime_segment, collatz_chunk):
    setattr(__main__, _fn.__name__, _fn)

_pool = None
results = {}
T0 = time.monotonic()


def pool():
    """One pool of worker processes, created on first use ("fork" so the workers share the setup above)."""
    global _pool
    if _pool is None:
        _pool = mp.get_context("fork").Pool(WORKERS)
    return _pool


def stop_pool():
    global _pool
    if _pool is not None:
        _pool.terminate()
        _pool.join()
        _pool = None


def run_stage(name, tasks, func, handle, status):
    """Feed tasks to the workers until the stage's time budget is spent, handling results in order."""
    start = time.monotonic()
    deadline = start + BUDGET[name]
    next_report = start + REPORT_EVERY
    pending, tasks = deque(), iter(tasks)
    p = pool()
    try:
        while True:
            while len(pending) < WORKERS * 2 and time.monotonic() < deadline:
                pending.append(p.apply_async(func, (next(tasks),)))
            if not pending:
                break
            handle(pending.popleft().get())
            now = time.monotonic()
            if now >= next_report:
                print(f"  [{now - start:5.1f}s] {status()}", flush=True)
                next_report = now + REPORT_EVERY
    except KeyboardInterrupt:
        stop_pool()
        print(f"\nInterrupted during the {name} stage; workers stopped. Partial results are kept.", flush=True)
        raise
    elapsed = time.monotonic() - start
    print(f"  [{elapsed:5.1f}s] done: {status()}", flush=True)
    return elapsed


print(f"Python {sys.version.split()[0]} on {platform.node()} ({platform.machine()}), {os.cpu_count()} CPUs visible, "
      f"{WORKERS} workers")
total = sum(BUDGET.values())
print(f"Planned run time: about {total / 60:.1f} minutes" + (" (shortened for a quick check)" if SCALE < 1 else ""))

# %% 2. Estimate pi with random points (80 s)
print("\n1/3  Estimating pi: throw random points at a square, count those inside the quarter circle")
pi = {"samples": 0, "hits": 0, "history": []}


def pi_handle(hits):
    pi["samples"] += PI_CHUNK
    pi["hits"] += hits


def pi_status():
    est = 4 * pi["hits"] / pi["samples"]
    if not pi["history"] or pi["history"][-1][1] != pi["samples"]:  # the closing line repeats the last report
        pi["history"].append((time.monotonic() - T0, pi["samples"], est))
    return f"{pi['samples']:>14,} points   pi ~ {est:.6f}   error {abs(est - math.pi):.2e}"


pi["seconds"] = run_stage("pi", itertools.count(1), pi_chunk, pi_handle, pi_status)
pi["estimate"] = 4 * pi["hits"] / pi["samples"]
results["pi"] = {k: pi[k] for k in ("samples", "estimate", "seconds")}
results["pi"]["error"] = abs(pi["estimate"] - math.pi)

# %% 3. Count primes with a segmented sieve (55 s)
print("\n2/3  Counting primes with a segmented sieve (checked against known counts)")
pr = {"count": 0, "covered": 0, "last": 2, "checks": []}


def prime_handle(res):
    count, last = res
    pr["count"] += count
    pr["covered"] += SEGMENT
    pr["last"] = last
    want = KNOWN_PRIMES.get(pr["covered"])
    if want is not None:
        ok = pr["count"] == want
        pr["checks"].append((pr["covered"], pr["count"], ok))
        print(f"        check: {pr['count']:,} primes below {pr['covered']:,} -> {'matches the known value' if ok else 'WRONG, expected ' + format(want, ',')}",
              flush=True)


def prime_status():
    return f"{pr['count']:>14,} primes below {pr['covered']:,}   largest so far {pr['last']:,}"


pr["seconds"] = run_stage("primes", range(0, 10**12, SEGMENT), prime_segment, prime_handle, prime_status)
results["primes"] = {k: pr[k] for k in ("count", "covered", "last", "seconds")}
results["primes"]["checks_passed"] = all(c[2] for c in pr["checks"])

# %% 4. Find the longest Collatz chain (55 s)
print("\n3/3  Collatz: from n, halve if even else 3n+1; which start takes the most steps to reach 1?")
co = {"steps": 0, "start": 1, "covered": 0, "checks": []}


def collatz_handle(res):
    steps, start = res
    if steps > co["steps"]:
        co["steps"], co["start"] = steps, start
    co["covered"] += COLLATZ_CHUNK
    want = KNOWN_COLLATZ.get(co["covered"])
    if want is not None:
        ok = (co["steps"], co["start"]) == want
        co["checks"].append((co["covered"], ok))
        print(f"        check: below {co['covered']:,} the longest chain starts at {co['start']:,} ({co['steps']} steps) -> "
              f"{'matches the known value' if ok else 'WRONG, expected ' + str(want)}", flush=True)


def collatz_status():
    return f"checked starts up to {co['covered']:,}   longest chain: {co['start']:,} takes {co['steps']} steps"


co["seconds"] = run_stage("collatz", range(1, 10**12, COLLATZ_CHUNK), collatz_chunk, collatz_handle, collatz_status)
results["collatz"] = {k: co[k] for k in ("steps", "start", "covered", "seconds")}
results["collatz"]["checks_passed"] = all(c[1] for c in co["checks"])
stop_pool()

# %% 5. Summary
total_s = time.monotonic() - T0
results["total_seconds"] = round(total_s, 1)
results["workers"] = WORKERS
results["scale"] = SCALE
(OUT / "results.json").write_text(json.dumps(results, indent=2))

print("\nHow the pi estimate closed in (each bar grows with every extra digit of accuracy):")
for t, n, est in pi["history"]:
    err = max(abs(est - math.pi), 1e-9)
    print(f"  {t:6.0f}s {n:>14,} points  {est:.6f}  {'#' * int(max(0, -math.log10(err)) * 8)}")

print(f"\nResults\n  pi        ~ {results['pi']['estimate']:.6f} from {results['pi']['samples']:,} points "
      f"(error {results['pi']['error']:.1e})")
print(f"  primes    {results['primes']['count']:,} below {results['primes']['covered']:,}; "
      f"known-value checks {'passed' if results['primes']['checks_passed'] else 'FAILED'} ({len(pr['checks'])} reached)")
print(f"  collatz   start {results['collatz']['start']:,} needs {results['collatz']['steps']} steps; "
      f"known-value checks {'passed' if results['collatz']['checks_passed'] else 'FAILED'} ({len(co['checks'])} reached)")
print(f"\nTotal run time {total_s:.0f} s ({total_s / 60:.1f} min). Saved to {OUT / 'results.json'}")
