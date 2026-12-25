#!/usr/bin/env bash
# The server's half of deploy.sh: dependencies, database, services. Runs as root.
set -euo pipefail
ROOT=/opt/redaktion
APP=$ROOT/app
cd $APP
export PATH=$ROOT/node/bin:/usr/sbin:/usr/bin:/sbin:/bin COREPACK_HOME=$ROOT/corepack COREPACK_ENABLE_DOWNLOAD_PROMPT=0

corepack pnpm install --prod --frozen-lockfile --filter "@islam-se/redaktion..." --filter "@islam-se/mcp-quotes..." \
	--store-dir $ROOT/tools/pnpm-store >/tmp/redaktion-install.log 2>&1 || { tail -30 /tmp/redaktion-install.log; exit 1; }

mkdir -p $APP/data
for db in books quotes quran; do ln -sfn $ROOT/library/$db.db $APP/data/$db.db; done
cat >$APP/.mcp.json <<JSON
{ "mcpServers": { "quotes": { "command": "$ROOT/node/bin/node", "args": ["$APP/apps/mcp-quotes/dist/index.js"] } } }
JSON

# The site as it is published: earlier essays, and pictures the covers are measured against.
if [ ! -d $ROOT/repo/.git ]; then
	runuser -u redaktion -- git clone --quiet --filter=blob:none --no-checkout https://github.com/YunusAndreasson/islam.se.git $ROOT/repo
	runuser -u redaktion -- git -C $ROOT/repo sparse-checkout set data scripts apps/web/src/assets/images
	runuser -u redaktion -- git -C $ROOT/repo checkout --quiet master
fi

# Two users write the database, so it must exist with the group's rights before either opens it.
[ -f $ROOT/data/redaktion.db ] || install -m 660 -o redaktion -g redaktion /dev/null $ROOT/data/redaktion.db
runuser -u redaktion -- env REDAKTION_DATA=$ROOT/data sh -c "umask 007; cd $APP/apps/redaktion && $ROOT/node/bin/node src/cli.ts migrate"

# `ssh hetzner desk rules` reads the lessons from a session on the laptop.
cat >/usr/local/bin/desk <<DESK
#!/bin/sh
cd $APP/apps/redaktion && exec runuser -u redaktion -- env REDAKTION_DATA=$ROOT/data $ROOT/node/bin/node src/cli.ts "\$@"
DESK
chmod 755 /usr/local/bin/desk

grep -q '^REDAKTION_SECRET=' /etc/redaktion/web.env ||
	echo "REDAKTION_SECRET=$(head -c 48 /dev/urandom | base64 -w0 | tr -d '/+=')" >>/etc/redaktion/web.env
[ -f /etc/redaktion/firewall.nft ] || { echo "Run scripts/redaktion/home-ip.sh first: there is no firewall rule yet." >&2; exit 1; }

install -m 644 $APP/scripts/redaktion/units/* /etc/systemd/system/
systemctl daemon-reload
[ -f /root/islam.se/.git/islam-se-last-deployed-sha ] && systemctl start redaktion-state.service
systemctl enable --now --quiet redaktion-firewall.service redaktion-state.path redaktion-publish.path redaktion-backup.timer
systemctl enable --quiet redaktion-web.service redaktion-worker.service
systemctl restart redaktion-web.service redaktion-worker.service
[ -s /etc/redaktion/tunnel-token ] && command -v cloudflared >/dev/null && systemctl start redaktion-tunnel.service
sleep 3
systemctl is-active redaktion-firewall redaktion-web redaktion-worker redaktion-publish.path | paste -sd' '
