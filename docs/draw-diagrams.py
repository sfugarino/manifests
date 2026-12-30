#!/usr/bin/env python3
"""Redraw docs/architecture.png, docs/network.png and longhorn/volumes-and-replicas.png.

The Longhorn picture is drawn from the live cluster (kubectl). The architecture and network pictures are
hand-written below (the network one reads the service count and proxy placement live), so edit them when
apps, nodes or NetworkPolicies change. Needs kubectl and chromium. The snap build of chromium can't
read /tmp or hidden folders, so the work folder is created in the home directory and removed afterwards.

    python3 docs/draw-diagrams.py
"""
import collections
import datetime
import html
import json
import pathlib
import shutil
import subprocess
import tempfile

REPO = pathlib.Path(__file__).resolve().parent.parent
W = 1800
MUTED, DIM, TEXT, LINE = "#94a3b8", "#64748b", "#cbd5e1", "#2b3f66"
BLUE, PURPLE, PINK, GREEN, AMBER, CYAN = "#38bdf8", "#a78bfa", "#f472b6", "#34d399", "#fbbf24", "#22d3ee"


def rect(x, y, w, h, fill="#16213c", stroke=LINE, r=12, extra=""):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}" stroke="{stroke}" stroke-width="1.5" {extra}/>'


def text(x, y, s, size=13, fill=MUTED, bold=False, anchor="start"):
    weight = ' font-weight="bold"' if bold else ""
    return f'<text x="{x}" y="{y}" font-size="{size}" fill="{fill}" text-anchor="{anchor}"{weight}>{html.escape(s)}</text>'


def arrow(x1, y1, x2, y2):
    head = (f"{x2},{y2} {x2 - 10},{y2 - 20} {x2 + 10},{y2 - 20}" if x1 == x2
            else f"{x2},{y2} {x2 - 18},{y2 - 9} {x2 - 18},{y2 + 9}")
    return f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{MUTED}" stroke-width="2"/><polygon points="{head}" fill="{MUTED}"/>'


def card(x, y, w, h, title, lines):
    out = rect(x, y, w, h) + text(x + 16, y + 24, title, 16, "#f1f5f9", True)
    return out + "".join(text(x + 16, y + 48 + 17 * i, s, 12) for i, s in enumerate(lines))


def render(path, height, body, work):
    page = work / "page.html"
    page.write_text(
        '<!doctype html><meta charset="utf-8"><body style="margin:0">'
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{height}" font-family="Liberation Sans, Arial, sans-serif" style="display:block">'
        '<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0b1222"/>'
        '<stop offset="1" stop-color="#111b34"/></linearGradient></defs>'
        f'<rect width="{W}" height="{height}" fill="url(#bg)"/>{body}</svg>')
    shot = work / "shot.png"
    shot.unlink(missing_ok=True)
    subprocess.run(["chromium", "--headless", "--hide-scrollbars", "--force-device-scale-factor=1",
                    f"--window-size={W},{height}", f"--screenshot={shot}", page.as_uri()],
                   check=True, capture_output=True, timeout=120)
    shutil.copyfile(shot, path)
    print("wrote", path.relative_to(REPO))


def architecture():
    b = text(60, 70, "Homelab k3s cluster: architecture", 42, "#f8fafc", True)
    b += text(60, 103, "11 nodes on a Turing Pi board and extra boards · k3s · app web UIs sign in through Keycloak (the Longhorn UI has no login)", 19)

    b += rect(60, 140, 1680, 86, "#0f1a31", "#22335a", 16) + text(84, 170, "CLIENTS (home LAN)", 14, DIM, True)
    for x, s in [(84, "Browser on the home LAN"), (632, "Phone: ntfy app"), (1180, "Router: DHCP reservations for every node")]:
        b += rect(x, 182, 530, 30, "#1b2849", r=8) + text(x + 265, 202, s, 14, TEXT, anchor="middle")
    b += arrow(900, 226, 900, 272) + text(912, 250, "HTTP / HTTPS")

    def layer(y, h, colour, title, sub):
        return (rect(60, y, 1680, h, "#0f1a31", colour, 18, 'stroke-dasharray="8 6"')
                + text(84, y + 34, title, 20, colour, True) + text(84, y + 58, sub, 14))

    def row(y, cards):
        return "".join(card(84 + 326 * i, y, 306, 80, t, lines) for i, (t, lines) in enumerate(cards))

    b += layer(270, 160, BLUE, "ENTRY AND SIGN-IN", "One LoadBalancer address per app; MetalLB announces them on the LAN")
    b += row(340, [("MetalLB", ["Layer 2 address pool;", "a LAN address for each app"]),
                   ("oauth2-proxy", ["One per app; checks the", "Keycloak session, then forwards"]),
                   ("NGINX Gateway Fabric", ["HTTPS for RabbitMQ and ntfy", "(Gateway API)"]),
                   ("cert-manager + private CA", ["Issues the HTTPS", "certificates"]),
                   ("Keycloak (2 pods) + Postgres", ["Single sign-on for the apps;", "email allow-list"])])
    b += arrow(900, 430, 900, 482) + text(912, 452, "signed-in requests")

    b += layer(480, 370, PURPLE, "APPLICATIONS", "Pods the scheduler places across the nodes; most run as a single replica")
    groups = [
        (84, "Platform and operations", BLUE, ["Cluster Admin console", "Homepage (start page)", "Argo CD", "Prometheus + Grafana",
                                              "KEDA + Alertmanager", "Docker registry", "MCP servers (k8s, Grafana, MinIO)", "Vault (secrets)"]),
        (620, "AI and models", AMBER, ["Ollama (LLMs, GPU)", "Open WebUI", "OpenRAG + Docling", "ComfyUI (GPU)",
                                       "TensorFold", "JupyterHub (CPU, GPU)"]),
        (1156, "Data and messaging", GREEN, ["OpenSearch + Dashboards", "Redis + RedisInsight", "RabbitMQ", "MinIO (S3)",
                                             "MSSQL", "Azurite", "ntfy (phone alerts)", "my-func2-app (function)"]),
    ]
    for x, title, colour, apps in groups:
        b += rect(x, 556, 520, 270, stroke=colour, r=14) + text(x + 20, 586, title, 18, colour, True)
        for i, app in enumerate(apps):
            ax, ay = x + 16 + 252 * (i % 2), 604 + 52 * (i // 2)
            b += rect(ax, ay, 236, 38, "#1b2849", r=8) + text(ax + 118, ay + 24, app, 13, TEXT, anchor="middle")
    b += arrow(900, 850, 900, 912) + text(912, 876, "scheduling")

    b += layer(910, 310, PINK, "KUBERNETES NODES (k3s v1.37, 11 nodes)", "The scheduler picks a node from CPU, memory, labels and GPU needs")
    nodes = [("turing-one", "8 cores · 15 GiB", "control plane"), ("turing-two", "8 cores · 7.5 GiB", ""),
             ("turing-three", "8 cores · 15 GiB", ""), ("turing-four", "8 cores · 15 GiB", ""),
             ("turing-five", "6 cores · 7.4 GiB", "GPU: Jetson Orin Nano"), ("turing-six", "12 cores · 61 GiB", "GPU: Jetson AGX Orin"),
             ("turing-eight", "4 cores · 7.6 GiB", ""), ("dragon-two", "8 cores · 11 GiB", ""),
             ("radxa-dragon-q6a", "8 cores · 11 GiB", ""), ("rock-pi-4b", "6 cores · 3.7 GiB", ""),
             ("latte-panda", "4 cores · 15 GiB · amd64", "x86 node")]
    for i, (name, spec, tag) in enumerate(nodes):
        x, y = 84 + 274 * (i % 6), 986 + 100 * (i // 6)
        gpu = tag.startswith("GPU")
        b += rect(x, y, 260, 86, "#2a2313" if gpu else "#16213c", AMBER if gpu else BLUE if i == 0 else LINE)
        b += text(x + 14, y + 28, name, 16, "#f1f5f9", True) + text(x + 14, y + 52, spec, 12)
        if tag:
            tw = 180 if gpu else 109 if i == 0 else 74
            b += rect(x + 14, y + 60, tw, 20, "#3b2a0a", "#8a6415", 8) + text(x + 14 + tw / 2, y + 74, tag, 11, AMBER, anchor="middle")
    b += text(1454, 1136, "All nodes arm64 except latte-panda", 13, DIM)
    b += arrow(900, 1220, 900, 1262) + text(912, 1242, "volumes and DNS")

    b += layer(1260, 170, GREEN, "CLUSTER SERVICES AND STORAGE", "Run across the nodes")
    b += row(1334, [("Longhorn", ["Replicated volumes on each node's", "disk, 7.7 TiB in total"]),
                    ("CoreDNS (HA)", ["In-cluster DNS,", "two replicas"]),
                    ("metrics-server", ["CPU and memory numbers", "for kubectl top and the console"]),
                    ("NetworkPolicies", ["Default-deny rules", "in many namespaces"]),
                    ("System upgrade controller", ["Rolling k3s upgrades"])])
    b += arrow(237, 1414, 237, 1482) + text(249, 1452, "nightly backup")
    b += rect(84, 1484, 1632, 62, "#16213c", GREEN) + text(100, 1510, "NAS on the LAN (not off-site)", 16, "#f1f5f9", True)
    b += text(100, 1532, "Longhorn volumes are backed up every night over SMB (Prometheus excluded). local-path volumes (Ollama, ComfyUI, TensorFold) are not.", 12)
    return 1580, b


def items(kind):
    out = subprocess.run(["kubectl", "get", f"{kind}.longhorn.io", "-n", "longhorn-system", "-o", "json"],
                         check=True, capture_output=True, text=True).stdout
    return json.loads(out)["items"]


def size(gib):
    return f"{gib / 1024:.2f} TiB" if gib >= 1024 else f"{gib:.0f} GiB"


def longhorn():
    volumes, replicas, nodes = items("volumes"), items("replicas"), {n["metadata"]["name"]: n for n in items("nodes")}
    order = ["turing-one", "turing-two", "turing-three", "turing-four", "turing-five", "turing-six", "turing-eight",
             "dragon-two", "radxa-dragon-q6a", "rock-pi-4b", "latte-panda"]
    order += sorted(set(nodes) - set(order))
    on = collections.defaultdict(set)
    for r in replicas:
        on[r["spec"]["volumeName"]].add(r["spec"]["nodeID"])
    count = collections.Counter(n for s in on.values() for n in s)
    attached = [v for v in volumes if v["status"]["state"] == "attached"]
    local = sum(v["status"]["currentNodeID"] in on[v["metadata"]["name"]] for v in attached)
    total = sum(int(v["spec"]["size"]) for v in volumes) / 2**30

    def claim(v):
        k = v["status"]["kubernetesStatus"]
        name = k["pvcName"]
        for part, short in [("alertmanager", "alertmanager-db"), ("prometheus-db", "prometheus-db"),
                            ("opensearch-cluster-master", "opensearch-master-0"), ("persistence-rabbitmq", "rabbitmq-server-0")]:
            if part in name:
                name = short
        return k["namespace"], name

    b = text(60, 70, "Longhorn storage: volumes, replicas and nodes", 42, "#f8fafc", True)
    b += text(60, 103, f"Longhorn v1.11.2 · {len(volumes)} volumes · {sum(map(len, on.values()))} replicas (3 per volume) · "
              f"{total:.0f} GiB provisioned · StorageClass longhorn is the default", 19)
    steps = [("Pod + PVC", ["Asks for a volume from StorageClass", "longhorn (3 replicas, ext4)"]),
             ("CSI driver", ["Creates the Longhorn volume and attaches", "it to the pod's node"]),
             ("Engine", ["One per attached volume, on the node", "where the pod runs; sends every write to", "all replicas"]),
             ("3 replicas", ["Each on a different node (soft", "anti-affinity is off); one is kept on", "the engine node when possible"]),
             ("Node disk", ["Replica data sits on that node's", "Longhorn disk (default disk path)"])]
    for i, (title, lines) in enumerate(steps):
        x = 60 + 344 * i
        b += rect(x, 140, 304, 112) + text(x + 18, 172, title, 19, "#f1f5f9", True)
        b += "".join(text(x + 18, 196 + 18 * j, s, 13) for j, s in enumerate(lines))
        if i < 4:
            b += arrow(x + 308, 196, x + 342, 196)

    b += rect(60, 280, 1680, 120, "#0f1a31", "#22335a", 14) + text(84, 310, "What to notice", 15, DIM, True)
    for i, s in enumerate([
            f"Data locality is best-effort: {local} of {len(attached)} attached volumes have a replica on the node where their engine runs.",
            "Replica auto-balance is disabled, so replicas only move when locality asks for one. Red tag: scheduling is off, so no new replicas.",
            "Every volume except Prometheus's is backed up to the NAS nightly (07:00, seven kept). Replicas alone don't protect against deleting or corrupting a volume."]):
        b += text(84, 336 + 22 * i, s, 14, TEXT)

    b += text(60, 470, "Volume (namespace / claim)", 14, MUTED, True) + text(516, 470, "Size", 14, MUTED, True, "end")
    xs = [580 + 100 * i for i in range(len(order))]
    for x, n in zip(xs, order):
        disks = nodes[n]["status"]["diskStatus"].values()
        cap = sum(d["storageMaximum"] for d in disks) / 2**30
        used = cap - sum(d["storageAvailable"] for d in disks) / 2**30
        colour = BLUE if n == "turing-one" else AMBER if n in ("turing-five", "turing-six") else LINE
        if not nodes[n]["spec"]["allowScheduling"]:
            b += rect(x - 46, 404, 92, 18, "#7f1d1d", "#f87171", 9) + text(x, 417, "no new replicas", 11, "#fee2e2", True, "middle")
        b += rect(x - 46, 426, 92, 92, stroke=colour)
        b += text(x, 448, n, 11 if len(n) > 12 else 12, "#f1f5f9", True, "middle") + text(x, 466, size(cap), 12, anchor="middle")
        b += rect(x - 36, 476, 72, 7, "#0b1222", "none", 3) + rect(x - 36, 476, max(4, 72 * used / cap), 7, GREEN, "none", 3)
        b += text(x, 498, f"{used:.0f} GiB used", 11, DIM, anchor="middle")
        b += text(x, 513, f"{count[n]} replica{'' if count[n] == 1 else 's'}", 12, AMBER, True, "middle")

    y = 526
    for i, v in enumerate(sorted(volumes, key=claim)):
        ns, name = claim(v)
        live, mid = v["status"]["state"] == "attached", y + 17
        if i % 2 == 0 or not live:
            b += rect(52, y, 1696, 34, "#161f36" if live else "#293248", "none", 6)
        b += text(60, mid + 5, ns, 13, "#7dd3fc", True) + text(210, mid + 5, name, 13, TEXT)
        b += text(516, mid + 5, size(int(v["spec"]["size"]) / 2**30), 13, TEXT, anchor="end")
        for x, n in zip(xs, order):
            if n in on[v["metadata"]["name"]]:
                style = f'fill="{CYAN}"' if live else f'fill="none" stroke="{MUTED}" stroke-width="2" stroke-dasharray="3 3"'
                b += f'<circle cx="{x}" cy="{mid}" r="6.5" {style}/>'
            if live and v["status"]["currentNodeID"] == n:
                b += f'<circle cx="{x}" cy="{mid}" r="11.5" fill="none" stroke="{AMBER}" stroke-width="2.5"/>'
        y += 34

    y += 26
    b += rect(60, y, 1680, 110, "#0f1a31", "#22335a", 14)
    b += f'<circle cx="92" cy="{y + 34}" r="6.5" fill="{CYAN}"/><circle cx="92" cy="{y + 64}" r="11.5" fill="none" stroke="{AMBER}" stroke-width="2.5"/>'
    b += f'<circle cx="92" cy="{y + 92}" r="6.5" fill="none" stroke="{MUTED}" stroke-width="2" stroke-dasharray="3 3"/>'
    for dy, s in [(39, "Replica (running): a full copy of the volume on that node's disk"),
                  (69, "Engine: the node where the volume is attached (where the pod runs). A ring without a dot means the engine runs on a node that holds no replica, so I/O crosses the network"),
                  (97, "Replica of a detached volume (stopped, not in use). Grey rows are not mounted by any pod")]:
        b += text(110, y + dy, s, 14, TEXT)
    b += text(1740, y + 134, f"Captured {datetime.date.today()} from the Longhorn custom resources", 12, DIM, anchor="end")
    return y + 150, b


def kubectl_items(*args):
    out = subprocess.run(["kubectl", "get", *args, "-o", "json"], check=True, capture_output=True, text=True).stdout
    return json.loads(out)["items"]


def network():
    services = sum(s["spec"]["type"] == "LoadBalancer" for s in kubectl_items("svc", "-A"))
    pods = kubectl_items("pods", "-A")

    def node_of(namespace, app):
        return next((p["spec"].get("nodeName") for p in pods if p["metadata"]["namespace"] == namespace
                     and p["metadata"].get("labels", {}).get("app") == app), None)

    proxies = [(node_of("ollama", "ollama-proxy"), "Ollama proxy"), (node_of("tensorfold", "tensorfold-proxy"), "TensorFold proxy")]

    def section(y, h, title, sub):
        return rect(60, y, 1680, h, "#0f1a31", "#22335a", 16) + text(84, y + 32, title, 19, "#f1f5f9", True) + text(84, y + 55, sub, 13.5)

    def chip(x, y, w, h, s, size=13):
        return rect(x, y, w, h, "#1b2849", r=8) + text(x + w / 2, y + h / 2 + 5, s, size, TEXT, anchor="middle")

    def box(x, y, w, h, title, lines, colour, title_colour="#f1f5f9"):
        out = rect(x, y, w, h, stroke=colour) + text(x + 14, y + 26, title, 15, title_colour, True)
        return out + "".join(text(x + 14, y + 51 + 19 * i, s, 12.5, TEXT) for i, s in enumerate(lines))

    b = text(60, 70, "Cluster network", 42, "#f8fafc", True)
    b += text(60, 103, "k3s v1.37 · 11 nodes on one flat LAN · MetalLB layer 2 · Flannel VXLAN overlay · no IP addresses shown", 19)

    b += section(135, 150, "1 Home LAN", "Everything below shares one subnet. The router hands out addresses and answers DNS for the names it knows.")
    for i, label in enumerate(["Laptop (Ubuntu)", "Phone (ntfy app)", "Browsers"]):
        b += chip(100 + 190 * i, 210, 170, 44, label)
    b += arrow(660, 233, 724, 233)
    b += rect(730, 203, 320, 60, stroke=AMBER) + text(890, 228, "Xfinity router", 17, "#f1f5f9", True, "middle")
    b += text(890, 249, "DHCP (all nodes reserved) · DNS · gateway", 12.5, anchor="middle") + arrow(1056, 233, 1094, 233)
    for x, w, title, sub in [(1100, 320, "Network switch", "node traffic and the Turing Pi BMC"), (1440, 280, "NAS", "nightly Longhorn backups (SMB)")]:
        b += rect(x, 203, w, 60, stroke=GREEN if title == "NAS" else LINE) + text(x + w / 2, 228, title, 17, "#f1f5f9", True, "middle")
        b += text(x + w / 2, 249, sub, 12.5, anchor="middle")
    b += arrow(900, 285, 900, 310)

    b += section(310, 300, "2 MetalLB layer 2: one LAN address per service",
                 f"{services} LoadBalancer Services. One node answers ARP for each address and kube-proxy sends the traffic on to a pod. "
                 "Two address ranges; the router's DHCP pool still overlaps them (shrinking it is pending).")
    groups = [(84, 526, "Sign-in portals (oauth2-proxy then Keycloak)", GREEN,
               ["cluster-admin", "homepage", "redis", "opensearch-dashboards", "openrag", "tensorfold web", "tensorfold switcher"]),
              (628, 526, "Web UIs and apps", BLUE,
               ["argocd", "grafana", "jupyterhub", "keycloak", "longhorn-ui", "minio console", "open-webui", "vault", "comfyui", "my-func2-app"]),
              (1172, 526, "APIs and data", AMBER,
               ["ollama (proxy)", "tensorfold engine", "tensorfold switcher API", "mssql", "azurite", "kubernetes-mcp-server",
                "rabbitmq (nginx, TLS)", "ntfy", "ntfy (nginx, TLS)"])]
    for x, w, title, colour, names in groups:
        b += rect(x, 382, w, 212, stroke=colour) + text(x + 14, 406, title, 13.5, colour, True)
        for i, name in enumerate(names):
            b += chip(x + 14 + 259 * (i % 2), 420 + 34 * (i // 2), 245, 28, name, 12.5)
    b += arrow(900, 610, 900, 635)

    b += section(635, 235, "3 Inside the cluster", "Pods get addresses from one cluster range, one slice per node. A pod reaches other pods directly, on any node, unless a NetworkPolicy blocks it.")
    for i, (title, colour, lines) in enumerate([
            ("Flannel VXLAN", BLUE, ["Overlay between all 11 nodes. Each node owns a", "/24 slice of the pod range; pod traffic is", "wrapped in UDP between node addresses."]),
            ("kube-proxy and Services", GREEN, ["ClusterIP Services give pods stable names and", "addresses; LoadBalancer traffic from MetalLB", "lands on the same rules."]),
            ("CoreDNS x2", AMBER, ["Two replicas, kept off the GPU boards. Pods", "find each other and every Service by name."]),
            ("k3s API server", "#f87171", ["Runs on turing-one, the only control-plane", "node. The other 10 are agents. A single", "control plane is a known single point of", "failure."])]):
        b += box(84 + 413 * i, 707, 393, 140, title, lines, colour)

    b += section(895, 330, "4 The 11 nodes", "Each node has one LAN address and one pod slice. Colour shows the board type; proxy placement is as captured and can change.")
    families = [(84, "Turing Pi ARM", BLUE, ["turing-one", "turing-two", "turing-three", "turing-four"]),
                (675, "NVIDIA Jetson (GPU)", AMBER, ["turing-five", "turing-six"]),
                (983, "Radxa", PURPLE, ["dragon-two", "radxa-dragon-q6a", "rock-pi-4b"]),
                (1432, "Other", GREEN, ["turing-eight", "latte-panda"])]
    roles = {"turing-one": ["control plane + API"], "turing-five": ["Orin Nano", "GPU x4"],
             "turing-six": ["AGX Orin", "Ollama, TensorFold"], "latte-panda": ["x86"]}
    for x, title, colour, names in families:
        b += rect(x, 965, 142 * len(names), 236, stroke=colour) + text(x + 12, 989, title, 13.5, colour, True)
        for i, name in enumerate(names):
            nx = x + 8 + 141 * i
            lines = roles.get(name, []) + [label for node, label in proxies if node == name]
            b += rect(nx, 1003, 130, 150, "#0f1a31") + text(nx + 65, 1029, name, 11.5 if len(name) > 12 else 13, "#f1f5f9", True, "middle")
            b += "".join(text(nx + 65, 1053 + 17 * j, s, 11.5, anchor="middle") for j, s in enumerate(lines or ["worker"]))
            b += rect(nx + 12, 1111, 106, 22, "#1b2849", "none", 6) + text(nx + 65, 1126, "1 LAN IP · 1 pod /24", 10.5, TEXT, anchor="middle")
    b += text(84, 1217, "turing-six does not enforce NetworkPolicies (so ComfyUI's policy has no effect while it runs there).", 12.5, "#f87171")

    b += section(1250, 230, "Who may talk to what", "NetworkPolicies restrict parts of Argo CD, Cluster Admin, ComfyUI, Homepage, JupyterHub, Longhorn's UI, the MCP servers and the Ollama proxy.")
    for i, (title, lines) in enumerate([
            ("Laptop to Ollama", ["The proxy admits the laptop, Open WebUI,", "ComfyUI and OpenRAG (plus Prometheus for", "its metrics), then forwards to Ollama."]),
            ("Sign-in", ["Browser to a portal's oauth2-proxy, which", "redirects to Keycloak. Cluster Admin and", "Homepage only admit their own oauth2-proxy."]),
            ("Laptop only", ["The Longhorn UI, which has no login, admits", "only the laptop. The Kubernetes MCP server", "admits the laptop and Open WebUI."]),
            ("Storage and backup", ["Longhorn replicas sync node to node over the", "overlay. Backups leave the cluster for the", "NAS over SMB each night."])]):
        b += box(84 + 413 * i, 1322, 393, 130, title, lines, LINE, "#7dd3fc")
    b += text(1740, 1508, f"Captured {datetime.date.today()} from the cluster · addresses left out on purpose", 12, DIM, anchor="end")
    return 1530, b


if __name__ == "__main__":
    work = pathlib.Path(tempfile.mkdtemp(prefix="diagram-build-", dir=pathlib.Path.home()))
    try:
        render(REPO / "longhorn" / "volumes-and-replicas.png", *longhorn(), work)
        render(REPO / "docs" / "architecture.png", *architecture(), work)
        render(REPO / "docs" / "network.png", *network(), work)
    finally:
        shutil.rmtree(work)
