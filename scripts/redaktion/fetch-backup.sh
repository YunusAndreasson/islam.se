#!/usr/bin/env bash
# Brings the desk's backups, covers and own sources to the laptop. Private: they stay
# outside the repository. Runs nightly from a user timer (see home-setup.sh).
set -euo pipefail
to=${XDG_DATA_HOME:-$HOME/.local/share}/islam-redaktion/server
mkdir -p "$to"
chmod 700 "$to"
rsync -a hetzner:/opt/redaktion/backups/ "$to/backups/"
rsync -a --exclude='redaktion.db*' --exclude='.*' hetzner:/opt/redaktion/data/ "$to/data/"
