#!/bin/sh
# Portable pre-remove script for deb/rpm/apk.
set -e

# An upgrade must leave the service alone: the new package's postinstall restarts it, and rpm runs
# that BEFORE this script of the old package, so stopping here would leave it stopped and disabled.
# $1 is 1 on an rpm upgrade (0 on a removal) and "upgrade" on a dpkg one ("remove" on a removal);
# apk runs this script only on a removal, with the package version.
case "${1:-}" in
    1 | upgrade) exit 0 ;;
esac

systemctl_available() {
    [ -d /run/systemd/system ] && command -v systemctl >/dev/null 2>&1
}

if systemctl_available; then
    systemctl stop tedge-dot.service >/dev/null 2>&1 || true
    systemctl disable tedge-dot.service >/dev/null 2>&1 || true
fi
