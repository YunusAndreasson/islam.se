#!/usr/bin/env bash
# Gives the desk its own address, https://redaktion.islam.se. Run once, from the laptop:
#   ssh -t hetzner bash /opt/redaktion/app/scripts/redaktion/address.sh
#
# It asks for a Cloudflare token with one right, »Edit zone DNS« for islam.se. The token
# stays in a file only root can read; certbot uses it to renew the certificate, so port 80
# never has to be opened.
set -euo pipefail
NAME=redaktion.islam.se
ZONE=islam.se
INI=/etc/redaktion/cloudflare.ini
umask 077

if [ ! -s $INI ]; then
	read -rsp "Cloudflare token (Edit zone DNS, islam.se only): " token; echo
	[[ $token =~ ^[A-Za-z0-9_-]{30,}$ ]] || { echo "That doesn't look like a token. Nothing was changed." >&2; exit 1; }
	echo "dns_cloudflare_api_token = $token" >$INI
fi

# The token goes in through a file, so it never shows in the process list.
api() {
	local method=$1 path=$2 body=${3:-}
	curl -sS --config <(sed 's/^dns_cloudflare_api_token = \(.*\)$/header = "Authorization: Bearer \1"/' $INI) \
		-X "$method" -H 'Content-Type: application/json' ${body:+--data "$body"} "https://api.cloudflare.com/client/v4$path"
}
field() { python3 -Ic "import json,sys; d=json.load(sys.stdin); r=d.get('result') or []; r=r[0] if isinstance(r,list) and r else r; print(r.get('$1','') if isinstance(r,dict) else '')"; }

zone=$(api GET "/zones?name=$ZONE" | field id)
[ -n "$zone" ] || { rm -f $INI; echo "The token can't see $ZONE. Nothing was changed." >&2; exit 1; }
ip=$(ip -4 route get 1.1.1.1 | sed -n 's/.* src \([0-9.]*\).*/\1/p')
if [ -z "$(api GET "/zones/$zone/dns_records?name=$NAME" | field id)" ]; then
	# Not proxied: through Cloudflare every visitor would come from Cloudflare's addresses,
	# and the rule that lets only the home address in would have nothing to go on.
	id=$(api POST "/zones/$zone/dns_records" "{\"type\":\"A\",\"name\":\"$NAME\",\"content\":\"$ip\",\"proxied\":false,\"ttl\":300}" | field id)
	[ -n "$id" ] || { echo "Cloudflare refused to add the address." >&2; exit 1; }
	echo "$NAME now points here."
fi

certbot certonly --non-interactive --agree-tos --register-unsafely-without-email \
	--dns-cloudflare --dns-cloudflare-credentials $INI --dns-cloudflare-propagation-seconds 30 \
	--deploy-hook "systemctl try-restart redaktion-web.service" -d $NAME

install -d -m 755 /etc/systemd/system/redaktion-web.service.d
(umask 022; cat >/etc/systemd/system/redaktion-web.service.d/address.conf <<CONF
[Service]
# IPv4 only, like the address and the firewall rule. systemd hands over the key, so the
# service's user never gets to read /etc/letsencrypt.
Environment=HOST=0.0.0.0
Environment=PORT=443
LoadCredential=cert:/etc/letsencrypt/live/$NAME/fullchain.pem
LoadCredential=key:/etc/letsencrypt/live/$NAME/privkey.pem
Environment=TLS_CERT=%d/cert
Environment=TLS_KEY=%d/key
CONF
)
systemctl is-active --quiet redaktion-firewall.service || { echo "The firewall rule isn't loaded, so I leave the port closed." >&2; exit 1; }
systemctl daemon-reload
systemctl restart redaktion-web.service
sleep 2
curl -sS -o /dev/null -w "https://$NAME answers %{http_code} here on the server\n" --resolve $NAME:443:127.0.0.1 https://$NAME/healthz
