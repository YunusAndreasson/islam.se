#!/usr/bin/env bash
# Prepares the box for redaktionen, the essay desk. Runs as root over ssh, from deploy.sh.
# Re-runnable. It has its own two users and its own folder, and touches nothing else.
#
#   redaktion       runs the worker, and Claude and Codex under it. It reads web pages,
#                   so it holds no key that can publish, push or change DNS.
#   redaktion-web   serves the pages. Only this user can write a publish request, so a
#                   page that talks Claude into something cannot put a text on the site.
set -euo pipefail

NODE_VERSION=24.13.1
NODE_SOURCE=/root/.local/share/mise/installs/node/$NODE_VERSION
CLAUDE_VERSION=2.1.358
CODEX_VERSION=0.180.0
ROOT=/opt/redaktion

id redaktion >/dev/null 2>&1 ||
	useradd --system --user-group --home-dir $ROOT/home --shell /bin/bash redaktion
id redaktion-web >/dev/null 2>&1 ||
	useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin redaktion-web
usermod -aG redaktion redaktion-web

install -d -m 755 -o root -g root $ROOT $ROOT/app $ROOT/bin $ROOT/corepack
install -d -m 700 -o redaktion -g redaktion $ROOT/home
install -d -m 750 -o redaktion -g redaktion $ROOT/library $ROOT/runs $ROOT/repo
# The database is written by both users, so the folder keeps the group on new files.
install -d -m 2770 -o redaktion -g redaktion $ROOT/data
install -d -m 700 -o root -g root $ROOT/backups
install -d -m 700 -o redaktion-web -g redaktion-web $ROOT/publish

install -d -m 755 -o root -g root /etc/redaktion
[ -f /etc/redaktion/web.env ] || install -m 640 -o root -g redaktion-web /dev/null /etc/redaktion/web.env
[ -f /etc/redaktion/worker.env ] || install -m 600 -o root -g root /dev/null /etc/redaktion/worker.env

# /root is closed to both users, so they get their own copy of Node and npm.
if [ "$($ROOT/node/bin/node -v 2>/dev/null || true)" != "v$NODE_VERSION" ]; then
	[ -x "$NODE_SOURCE/bin/node" ] || { echo "Node $NODE_VERSION isn't installed by mise." >&2; exit 1; }
	install -d -m 755 $ROOT/node/bin $ROOT/node/lib/node_modules
	cp -a "$NODE_SOURCE/bin/node" $ROOT/node/bin/node
	cp -a "$NODE_SOURCE/lib/node_modules/corepack" $ROOT/node/lib/node_modules/
	ln -sfn ../lib/node_modules/corepack/dist/corepack.js $ROOT/node/bin/corepack
	chown -R root:root $ROOT/node
fi

# Both CLIs are pinned: a changed flag would break a run nobody is watching.
if [ "$($ROOT/bin/claude --version 2>/dev/null | cut -d' ' -f1)" != "$CLAUDE_VERSION" ]; then
	install -m 755 -o root -g root "/root/.local/share/claude/versions/$CLAUDE_VERSION" $ROOT/bin/claude
fi
if [ ! -x $ROOT/tools/node_modules/.bin/codex ] ||
	! PATH=$ROOT/node/bin:$PATH $ROOT/tools/node_modules/.bin/codex --version | grep -qF "$CODEX_VERSION"; then
	install -d -m 755 $ROOT/tools
	PATH=$NODE_SOURCE/bin:$PATH npm install --prefix $ROOT/tools --no-audit --no-fund --loglevel=error "@openai/codex@$CODEX_VERSION"
fi
ln -sfn ../tools/node_modules/.bin/codex $ROOT/bin/codex

missing=()
for pair in hunspell:hunspell cwebp:webp sqlite3:sqlite3 convert:imagemagick bwrap:bubblewrap certbot:certbot nft:nftables rsync:rsync; do
	command -v "${pair%%:*}" >/dev/null || missing+=("${pair#*:}")
done
dpkg -s python3-certbot-dns-cloudflare >/dev/null 2>&1 || missing+=(python3-certbot-dns-cloudflare)
if [ ${#missing[@]} -gt 0 ]; then
	DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends "${missing[@]}" >/tmp/redaktion-apt.log 2>&1 ||
		{ tail -20 /tmp/redaktion-apt.log; exit 1; }
fi

# Codex runs its commands in a bubblewrap sandbox, and Ubuntu lets no ordinary program make
# one. The desk gets its own copy of bubblewrap, for its own user only, and AppArmor lets
# that one file do it. /usr/bin/bwrap keeps Ubuntu's rule.
if ! cmp -s /usr/bin/bwrap $ROOT/bin/bwrap; then
	install -m 750 -o root -g redaktion /usr/bin/bwrap $ROOT/bin/bwrap
fi
profile=$(mktemp)
cat >"$profile" <<'PROFILE'
abi <abi/4.0>,
include <tunables/global>

profile redaktion-bwrap /opt/redaktion/bin/bwrap flags=(unconfined) {
	userns,
}
PROFILE
if ! cmp -s "$profile" /etc/apparmor.d/redaktion-bwrap; then
	install -m 644 "$profile" /etc/apparmor.d/redaktion-bwrap
	apparmor_parser -r /etc/apparmor.d/redaktion-bwrap
fi
rm -f "$profile"

echo "node $($ROOT/node/bin/node -v), claude $($ROOT/bin/claude --version), $(PATH=$ROOT/node/bin:$PATH $ROOT/bin/codex --version)"
