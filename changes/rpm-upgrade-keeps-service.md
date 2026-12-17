### An rpm upgrade no longer stops tedge-dot

On RPM distros, upgrading the package left `tedge-dot.service` stopped and disabled. It now stays
enabled and is restarted with the new version, as on Debian.

**The upgrade to this release still stops the service**, because rpm runs the removal script of
the version you are upgrading from. Start and enable it once after that upgrade:

```sh
sudo systemctl enable --now tedge-dot
```

Upgrades with `apt` are not affected.
