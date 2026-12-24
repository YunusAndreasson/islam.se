#!/usr/bin/env bash
# Everything that is left before the desk is in full use, in one go. Run it on the laptop:
#
#   bash scripts/redaktion/finish.sh
#
# What is already done is skipped, so it can be run again. It asks before each thing that
# opens, closes or adds something, and Enter means no.
set -uo pipefail
REPO=YunusAndreasson/islam.se
KEY=/etc/redaktion/publish-key
NAME=redaktion.islam.se
AS='sudo -u redaktion env HOME=/opt/redaktion/home PATH=/opt/redaktion/bin:/opt/redaktion/node/bin:/usr/bin:/bin'
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)

on() { ssh -n -o BatchMode=yes -o ConnectTimeout=15 hetzner "$@"; }
yes() { local answer=""; read -rp "$1 [y/N] " answer || true; [[ $answer == [yY]* ]]; }
say() { printf '\n%s\n' "$1"; }

on true || { echo "The server doesn't answer over ssh. Nothing was changed." >&2; exit 1; }

say "1. Password for the desk"
if on "grep -q '^REDAKTION_PASSWORD_HASH=.' /etc/redaktion/web.env"; then echo "Done already."
else ssh -t hetzner bash /opt/redaktion/app/scripts/redaktion/set-password.sh; fi

say "2. Claude"
if on "$AS claude auth status" 2>/dev/null | grep -q '"loggedIn": true'; then echo "Done already."
else ssh -t hetzner "$AS claude auth login"; fi

say "3. Codex"
if on "$AS codex login status 2>&1" | grep -q '^Logged in'; then echo "Done already."
else ssh -t hetzner "$AS codex login --device-auth"; fi

say "4. The Publish button"
# GitHub answers a write request with the list of branches, or refuses. Nothing is sent.
may_write() {
	on "ssh -i $KEY -o IdentitiesOnly=yes -o BatchMode=yes git@github.com \"git-receive-pack '$REPO.git'\" </dev/null 2>/dev/null" |
		tr -d '\0' | grep -q refs/heads/master
}
if on "test -s $KEY" && may_write; then echo "Done already."
elif yes "Make a key on hetzner and give it write access to $REPO on GitHub?"; then
	public=$(on "umask 077; test -s $KEY || ssh-keygen -q -t ed25519 -N '' -C redaktion-publish -f $KEY; cat $KEY.pub")
	if [[ $public == ssh-ed25519\ * ]] &&
		gh repo deploy-key add <(printf '%s\n' "$public") --allow-write --title "Redaktionen on hetzner" -R "$REPO" &&
		sleep 3 && may_write; then echo "The desk can publish."
	else echo "It didn't work. The lines above say why; run the script again when it is fixed." >&2; fi
else echo "Skipped. Until then the Publish button can't reach the site."; fi

say "5. Two forgotten web servers, open to the internet since July"
# Only these two programs, and only while they still are what they were in December 2026.
old() {
	on 'for want in "8899 http-server" "8099 python3 -m http.server 8099"; do
		port=${want%% *}; pid=$(ss -ltnpH "sport = :$port" | grep -oE "pid=[0-9]+" | head -1 | cut -d= -f2)
		[ -n "$pid" ] || continue
		line=$(tr "\0" " " </proc/$pid/cmdline | sed "s/ *$//")
		case "$(readlink /proc/$pid/cwd)" in /root/zuhd.news*) ;; *) continue ;; esac
		[ "$line" = "${want#* }" ] || continue
		'"$1"'
	done'
}
found=$(old 'echo "port $port: $line"')
if [ -z "$found" ]; then echo "Done already."
else
	echo "$found"
	if yes "Stop them?"; then
		old 'kill $pid'; sleep 2
		left=$(old 'echo "port $port"'); [ -z "$left" ] && echo "Stopped." || echo "Still running: $left" >&2
	else echo "Left running."; fi
fi

say "6. An address of its own, https://$NAME, open to your home only"
if on "test -f /etc/systemd/system/redaktion-web.service.d/address.conf"; then own=1; echo "Done already."
elif yes "Set it up? You need a Cloudflare token with the right »Edit zone DNS« for islam.se (dash.cloudflare.com/profile/api-tokens). Run this at home."; then
	bash "$here/home-ip.sh" && ssh -t hetzner bash /opt/redaktion/app/scripts/redaktion/address.sh && own=1
else echo "Skipped. The desk opens through ssh instead."; fi

say "7. Open the desk"
if [ -n "${own:-}" ]; then url=https://$NAME
else
	url=http://localhost:3200
	if ! curl -s -o /dev/null --max-time 5 "$url"; then
		ssh -fN -o ExitOnForwardFailure=yes -L 3200:127.0.0.1:3200 hetzner || exit 1
	fi
fi
echo "$url"
[ -n "${NO_BROWSER:-}" ] || xdg-open "$url" >/dev/null 2>&1 || true
