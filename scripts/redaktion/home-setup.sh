#!/usr/bin/env bash
# Once per laptop: fetch the desk's backups every night the laptop is on.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
units=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user
bin=${XDG_DATA_HOME:-$HOME/.local/share}/islam-redaktion
mkdir -p "$units" "$bin"
# A copy, so the timer doesn't depend on which branch is checked out.
install -m 700 "$here/fetch-backup.sh" "$bin/fetch-backup.sh"
cat >"$units/redaktion-backup.service" <<UNIT
[Unit]
Description=Fetch the essay desk's backups from the server
[Service]
Type=oneshot
ExecStart=$bin/fetch-backup.sh
UNIT
cat >"$units/redaktion-backup.timer" <<UNIT
[Unit]
Description=Fetch the essay desk's backups from the server
[Timer]
OnCalendar=*-*-* 09:30:00
Persistent=true
[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now redaktion-backup.timer
