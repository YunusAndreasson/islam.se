#!/usr/bin/env bash
# Puts this checkout's desk on the server. Run from a clean, tested tree.
#
#   scripts/redaktion/deploy.sh            refuses while the desk is working on something
#   scripts/redaktion/deploy.sh --now      deploy anyway; the running job starts over from
#                                          its last checkpoint
#
# It never touches the site: publishing essays goes through publish.py on the server.
set -euo pipefail
cd "$(dirname "$0")/../.."
APP=/opt/redaktion/app

if [ "${1:-}" != --now ]; then
	busy=$(ssh hetzner "[ -f /opt/redaktion/data/redaktion.db ] && runuser -u redaktion -- sqlite3 /opt/redaktion/data/redaktion.db \"select count(*) from jobs where status = 'running'\" || echo 0")
	[ "$busy" = 0 ] || { echo "The desk is working on $busy job(s). A run reads its prompts as it goes, so wait, or use --now." >&2; exit 1; }
fi

pnpm --filter "@islam-se/redaktion..." --filter "@islam-se/mcp-quotes..." build

# Tracked files and new ones, without the site and the apps, plus what was just built.
{
	git ls-files -co --exclude-standard -- package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json \
		packages apps/redaktion apps/mcp-quotes scripts data/hunspell
	find packages/*/dist apps/redaktion/dist apps/mcp-quotes/dist -type f
} | while read -r f; do [ -f "$f" ] && echo "$f"; done | sort -u >"${TMPDIR:-/tmp}/redaktion-files"
ssh hetzner "bash -s" <scripts/redaktion/install-hetzner.sh
rsync -a --chown=root:root --chmod=D755,F644 --files-from="${TMPDIR:-/tmp}/redaktion-files" ./ hetzner:$APP/
git rev-parse HEAD | ssh hetzner "cat >$APP/REVISION"
ssh hetzner "bash $APP/scripts/redaktion/activate.sh"
