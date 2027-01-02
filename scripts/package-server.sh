#!/bin/bash
# Build the server package for Debian 13 on Linux after npm run build:server.
set -euo pipefail
# Package directories must be traversable by the service even under a private build umask.
umask 022
cd "$(dirname "$0")/.."

# Debian 13 ships Node.js 20; the service uses Node.js 24. Use the official checksum.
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

root=$work/package
lib=$root/usr/lib/mylocalcam-server
doc=$root/usr/share/doc/mylocalcam-server
install -D -m 755 "$work/node-$NODE-linux-x64/bin/node" "$lib/node"
install -D -m 644 out-server/server.mjs "$lib/server.mjs"
install -m 644 out-server/upgrade.mjs "$lib/upgrade.mjs"
install -D -m 755 resources/go2rtc/linux-x64/go2rtc "$lib/resources/go2rtc/linux-x64/go2rtc"
install -D -m 755 resources/server/mylocalcam-server "$root/usr/bin/mylocalcam-server"
install -D -m 644 resources/server/mylocalcam-server.service "$root/usr/lib/systemd/system/mylocalcam-server.service"
install -m 644 resources/server/mylocalcam-server-upgrade.socket resources/server/mylocalcam-server-upgrade@.service \
	resources/server/mylocalcam-server-upgrade-recover.service "$root/usr/lib/systemd/system/"
install -D -m 644 LICENSE "$doc/copyright"
install -m 644 "$work/node-$NODE-linux-x64/LICENSE" "$doc/node-LICENSE"
install -m 644 resources/go2rtc/LICENSE "$doc/go2rtc-LICENSE"
install -m 644 resources/go2rtc/NOTICE.md "$doc/go2rtc-NOTICE.md"
mkdir "$root/DEBIAN"
for script in postinst prerm postrm; do install -m 755 "resources/server/$script" "$root/DEBIAN/$script"; done
cat > "$root/DEBIAN/control" <<CONTROL
Package: mylocalcam-server
Version: $version
Architecture: amd64
Maintainer: Lucas-Gardini <contato@lucasgardini.com>
Homepage: https://github.com/Lucas-Gardini/my-local-cam
Installed-Size: $(du -sk "$root/usr" | cut -f1)
Depends: libc6 (>= 2.28), libstdc++6, openssh-client, passwd
Conflicts: mylocalcam-servidor
Section: video
Priority: optional
Description: MyLocalCam recording server
 Records local network cameras continuously without a display and removes
 the oldest recordings to make room for new ones.
CONTROL
dpkg-deb --root-owner-group -Zxz --build "$root" "dist/MyLocalCam-Server-$version-amd64.deb"
