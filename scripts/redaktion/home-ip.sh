#!/usr/bin/env bash
# Opens the desk to the address this laptop has right now, and closes it to the one before.
#
#   scripts/redaktion/home-ip.sh
#
# Run it at home, after the internet provider has changed the address. It goes over ssh,
# which is open from anywhere, so a changed address can never lock you out.
set -euo pipefail
ssh -4 -o ConnectTimeout=15 hetzner 'bash -s' <<'REMOTE'
set -euo pipefail
home=${SSH_CLIENT%% *}
[[ $home =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || { echo "ssh didn't come over IPv4." >&2; exit 1; }
new=$(mktemp /etc/redaktion/.firewall.XXXXXX)
# The address in DNS is IPv4 only, so IPv6 is closed for everyone.
cat >"$new" <<NFT
table inet redaktion {}
delete table inet redaktion
table inet redaktion {
	chain input {
		type filter hook input priority filter - 10; policy accept;
		iifname "lo" accept
		ip saddr $home tcp dport 443 accept
		meta l4proto { tcp, udp } th dport 443 drop
	}
}
NFT
nft -c -f "$new"
chmod 600 "$new"
mv "$new" /etc/redaktion/firewall.nft
systemctl list-unit-files redaktion-firewall.service --no-legend | grep -q . &&
	systemctl reload-or-restart redaktion-firewall.service
echo "Port 443 is open to your present address and to no other."
REMOTE
