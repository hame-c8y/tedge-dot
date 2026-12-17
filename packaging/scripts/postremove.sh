#!/bin/sh
# Portable post-remove script for deb/rpm/apk.
set -e

systemctl_available() {
    [ -d /run/systemd/system ] && command -v systemctl >/dev/null 2>&1
}

if systemctl_available; then
    systemctl daemon-reload >/dev/null 2>&1 || true
fi

# No `tedge refresh-bridges` and no `tedge config` here: the package sets up no bridge and no SmartREST
# template, so there is nothing to undo. dpkg and rpm also run this script on an upgrade, where the
# mosquitto restart can hit tedge-mapper-c8y while it loads the new flows, as in postinstall.sh (#181).

# Purging (deb only; rpm and apk have no purge) also deletes the OPC UA PKI directory: the
# application certificate's private key and the trust lists. A plain removal keeps them, so a
# reinstall talks to the same servers with the same certificate.
if [ "${1:-}" = "purge" ]; then
    rm -rf /var/lib/tedge-dot/opcua
    rmdir /var/lib/tedge-dot 2>/dev/null || true
fi
