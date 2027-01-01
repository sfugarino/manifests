# ArduDeck desktop app, viewed in a browser through noVNC. x86-64 only: there is no arm64 Linux build.
FROM ubuntu:24.04

ARG VERSION=0.1.3-rc9
ARG SHA256=63ad3ec710d4662303203a6b972d917cdd6ae85c801e83048a99f04c786bc920

RUN apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates curl xvfb x11vnc x11-utils novnc websockify openbox dbus-x11 \
        libgl1-mesa-dri libasound2t64 fonts-dejavu-core fonts-noto-color-emoji \
 && curl -fsSL -o /tmp/ardudeck.deb \
        "https://github.com/rubenCodeforges/ardudeck/releases/download/v${VERSION}/ArduDeck-${VERSION}-linux-amd64.deb" \
 && echo "${SHA256}  /tmp/ardudeck.deb" | sha256sum -c - \
 && apt-get install -y --no-install-recommends /tmp/ardudeck.deb \
 && rm -rf /tmp/ardudeck.deb /var/lib/apt/lists/* \
 && useradd -m -u 10001 ardudeck

COPY start.sh mcp_proxy.py /usr/local/bin/
RUN chmod 755 /usr/local/bin/start.sh
USER 10001
ENV HOME=/home/ardudeck
CMD ["/usr/local/bin/start.sh"]
