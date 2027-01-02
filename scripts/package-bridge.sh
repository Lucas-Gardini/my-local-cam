#!/bin/bash
# Build the package for the server in the cloud. It has only scripts, so one file serves every architecture.
set -euo pipefail
umask 022
cd "$(dirname "$0")/.."
version=$(sed -n 's/^\t"version": "\(.*\)",$/\1/p' package.json)
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
chmod 755 "$root"
mkdir -p dist
install -D -m 755 resources/bridge/mylocalcam-bridge "$root/usr/bin/mylocalcam-bridge"
install -D -m 755 resources/bridge/enroll "$root/usr/lib/mylocalcam-bridge/enroll"
install -D -m 644 LICENSE "$root/usr/share/doc/mylocalcam-bridge/copyright"
install -D -m 755 resources/bridge/prerm "$root/DEBIAN/prerm"
install -D -m 755 resources/bridge/postinst "$root/DEBIAN/postinst"
cat > "$root/DEBIAN/control" <<CONTROL
Package: mylocalcam-bridge
Version: $version
Architecture: all
Maintainer: Lucas-Gardini <contato@lucasgardini.com>
Homepage: https://github.com/Lucas-Gardini/my-local-cam
Depends: nginx, openssh-server (>= 1:8.9), certbot, curl, iproute2, procps, passwd
Section: video
Priority: optional
Description: MyLocalCam bridge
 Lets a MyLocalCam server at home be reached at an address on the internet,
 through nginx and SSH on this machine. The home server starts the connection.
CONTROL
dpkg-deb --root-owner-group -Zxz --build "$root" "dist/MyLocalCam-Bridge-$version-all.deb"
