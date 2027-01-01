#!/bin/sh
# Virtual screen + VNC + noVNC + ArduDeck. VNC listens on the pod's loopback only. noVNC (6080)
# listens on the pod network for the LoadBalancer Service; the NetworkPolicy limits who may connect.
set -eu
export DISPLAY=:99
rm -f /tmp/.X99-lock

Xvfb :99 -screen 0 "${SCREEN:-1600x900x24}" -nolisten tcp &
until xdpyinfo >/dev/null 2>&1; do sleep 0.2; done
openbox &
x11vnc -display :99 -localhost -rfbport 5900 -nopw -forever -shared -quiet -bg
websockify --web /usr/share/novnc 0.0.0.0:6080 127.0.0.1:5900 &

# The MCP bridge on the pod network, for the LoadBalancer Service
python3 /usr/local/bin/mcp_proxy.py &

# A killed Electron leaves a lock on the profile; with one replica it is always stale.
rm -f "$HOME"/.config/*/Singleton*

# --no-sandbox: Chromium's sandbox needs privileges this pod doesn't have.
exec dbus-run-session -- /opt/ArduDeck/ardudeck --no-sandbox --disable-gpu --start-maximized
