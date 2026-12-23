#!/usr/bin/env bash
# Choose the desk's password. Run it from the laptop:
#   ssh -t hetzner bash /opt/redaktion/app/scripts/redaktion/set-password.sh
# Only its hash is kept, in a file the user that runs the models can't read.
set -euo pipefail
read -rsp "New password, at least 12 characters: " first; echo
read -rsp "Once more: " second; echo
[ "$first" = "$second" ] || { echo "They differ. Nothing was changed." >&2; exit 1; }
cd /opt/redaktion/app/apps/redaktion
hash=$(printf '%s\n' "$first" | /opt/redaktion/node/bin/node src/cli.ts password)
new=$(mktemp /etc/redaktion/.web.XXXXXX)
grep -v '^REDAKTION_PASSWORD_HASH=' /etc/redaktion/web.env >"$new" || true
echo "REDAKTION_PASSWORD_HASH=$hash" >>"$new"
chown root:redaktion-web "$new"
chmod 640 "$new"
mv "$new" /etc/redaktion/web.env
systemctl restart redaktion-web.service
echo "Saved. Everyone who was logged in still is, until their cookie runs out."
