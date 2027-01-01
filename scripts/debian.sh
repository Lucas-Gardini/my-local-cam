#!/bin/bash
# Instala o pacote do servidor em um Debian 13 com systemd, dentro do Docker, e grava uma câmera de teste.
# Com um pacote em dist/anterior, começa por ele e atualiza, como no servidor de quem já usa.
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
output=$(mktemp)
trap 'docker rm -f "$name" "$name-servico" >/dev/null 2>&1; rm -f "$output"' EXIT
# Ao mesmo tempo, o serviço inteiro com câmeras e DVR de teste, no Node.js que vai no pacote.
docker create --name "$name-servico" -w /teste mylocalcam-debian bash -c '
	chmod +x resources/go2rtc/linux-x64/go2rtc && dpkg-deb -x dist/*.deb /pacote && /pacote/usr/lib/mylocalcam-servidor/node scripts/servidor.cjs' >/dev/null
tar -c package.json scripts src/shared/pairingCode.ts node_modules/ws out-server resources/go2rtc/linux-x64 "$deb" | docker cp -q - "$name-servico:/teste"
docker start -a "$name-servico" >"$output" 2>&1 &
service=$!
docker run -d --name "$name" --privileged --cgroupns=private --tmpfs /run --tmpfs /tmp "mylocalcam-debian" >/dev/null
docker exec "$name" mkdir -p /teste/dist /teste/resources/go2rtc
docker cp -q scripts "$name:/teste/scripts"
docker cp -q resources/go2rtc/linux-x64 "$name:/teste/resources/go2rtc/linux-x64"
docker cp -q "$deb" "$name:/teste/dist/"
if [ -d dist/anterior ]; then docker cp -q dist/anterior "$name:/teste/anterior"; fi
docker exec "$name" bash /teste/scripts/debian-instalado.sh
# Como em uma queda de energia: a máquina para sem avisar e liga de novo.
docker kill "$name" >/dev/null
docker start "$name" >/dev/null
docker exec "$name" bash /teste/scripts/debian-instalado.sh religado
wait "$service" || { cat "$output"; exit 1; }
tail -1 "$output"
