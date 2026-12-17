#!/bin/sh
# Post-transaction script, rpm only: runs last, after the scripts of the package being replaced.
set -e

systemctl_available() {
    [ -d /run/systemd/system ] && command -v systemctl >/dev/null 2>&1
}

# The replaced package's preremove runs after our postinstall and can have stopped and disabled the
# service: on an upgrade from 0.1.0 or older, and when tedge-dot-c and tedge-dot-rs are swapped in
# one transaction. `start` does nothing when the service is already running.
if systemctl_available; then
    systemctl enable tedge-dot.service >/dev/null 2>&1 || true
    systemctl start tedge-dot.service >/dev/null 2>&1 || true
fi
