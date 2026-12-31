#!/bin/bash
# Instala o pacote do servidor em um Debian 13 com systemd, dentro do Docker, e grava uma câmera de teste.
set -euo pipefail
cd "$(dirname "$0")/.."
deb=$(ls dist/MyLocalCam-Servidor-*-amd64.deb | tail -1)
name=mylocalcam-debian-$$
# Em uma máquina de verdade o systemd compartilha as montagens com os serviços; em um contêiner, não.
docker build -q -t mylocalcam-debian - <<'IMAGE' >/dev/null
FROM debian:13
RUN apt-get update && apt-get install -y --no-install-recommends systemd systemd-sysv dbus iproute2 procps e2fsprogs ffmpeg && apt-get clean
CMD ["/bin/sh", "-c", "mount --make-rshared / && exec /sbin/init"]
IMAGE
trap 'docker rm -f "$name" >/dev/null' EXIT
docker run -d --name "$name" --privileged --cgroupns=private --tmpfs /run --tmpfs /tmp "mylocalcam-debian" >/dev/null
docker exec "$name" mkdir -p /teste/dist /teste/resources/go2rtc
docker cp -q scripts "$name:/teste/scripts"
docker cp -q resources/go2rtc/linux-x64 "$name:/teste/resources/go2rtc/linux-x64"
docker cp -q "$deb" "$name:/teste/dist/"
docker exec "$name" bash /teste/scripts/debian-instalado.sh
# Como em uma queda de energia: a máquina para sem avisar e liga de novo.
docker kill "$name" >/dev/null
docker start "$name" >/dev/null
docker exec "$name" bash /teste/scripts/debian-instalado.sh religado
