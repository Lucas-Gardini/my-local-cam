#!/bin/bash
# Monta o pacote do servidor para o Debian 13. Roda em Linux, depois de `npm run build:server`.
set -euo pipefail
cd "$(dirname "$0")/.."

# O Debian 13 traz o Node.js 20, e o serviço usa o 24. A soma é a publicada pelo projeto Node.js.
NODE=v24.24.0
NODE_SUM=e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17

version=$(sed -n 's/^\t"version": "\(.*\)",$/\1/p' package.json)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir -p dist
archive=${NODE_ARCHIVE:-$work/node.tar.xz}
[ -f "$archive" ] || curl -fsSL --retry 3 -o "$archive" "https://nodejs.org/dist/$NODE/node-$NODE-linux-x64.tar.xz"
echo "$NODE_SUM  $archive" | sha256sum -c -
tar -xJf "$archive" -C "$work" "node-$NODE-linux-x64/bin/node" "node-$NODE-linux-x64/LICENSE"

root=$work/pacote
lib=$root/usr/lib/mylocalcam-servidor
doc=$root/usr/share/doc/mylocalcam-servidor
install -D -m 755 "$work/node-$NODE-linux-x64/bin/node" "$lib/node"
install -D -m 644 out-server/servidor.mjs "$lib/servidor.mjs"
install -D -m 755 resources/go2rtc/linux-x64/go2rtc "$lib/recursos/go2rtc/linux-x64/go2rtc"
install -D -m 755 resources/servidor/mylocalcam-servidor "$root/usr/bin/mylocalcam-servidor"
install -D -m 644 resources/servidor/mylocalcam-servidor.service "$root/usr/lib/systemd/system/mylocalcam-servidor.service"
install -D -m 644 LICENSE "$doc/copyright"
install -m 644 "$work/node-$NODE-linux-x64/LICENSE" "$doc/node-LICENSE"
install -m 644 resources/go2rtc/LICENSE "$doc/go2rtc-LICENSE"
install -m 644 resources/go2rtc/NOTICE.md "$doc/go2rtc-NOTICE.md"
mkdir "$root/DEBIAN"
for script in postinst prerm postrm; do install -m 755 "resources/servidor/$script" "$root/DEBIAN/$script"; done
cat > "$root/DEBIAN/control" <<CONTROL
Package: mylocalcam-servidor
Version: $version
Architecture: amd64
Maintainer: Lucas-Gardini <contato@lucasgardini.com>
Homepage: https://github.com/Lucas-Gardini/my-local-cam
Installed-Size: $(du -sk "$root/usr" | cut -f1)
Depends: libc6 (>= 2.28), libstdc++6, passwd
Section: video
Priority: optional
Description: Servidor de gravação do MyLocalCam
 Grava as câmeras da rede local 24 horas por dia, sem monitor, e apaga o
 vídeo mais antigo para gravar o novo.
CONTROL
dpkg-deb --root-owner-group -Zxz --build "$root" "dist/MyLocalCam-Servidor-$version-amd64.deb"
