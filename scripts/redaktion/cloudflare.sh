#!/usr/bin/env bash
# Gives the desk its own address, https://redaktion.islam.se, behind Cloudflare Access.
# Run on the laptop; it can be run again and skips what is already there:
#
#   bash scripts/redaktion/cloudflare.sh
#
# The server opens no port. A small program there (cloudflared) keeps a line out to
# Cloudflare, and Cloudflare lets a visitor through only after a code sent to one e-mail
# address. cloudflared checks the same thing once more, so the desk stays closed even if the
# rule at Cloudflare is taken away. The desk's own password comes after that.
#
# To close the address: ssh hetzner systemctl disable --now redaktion-tunnel
set -euo pipefail
NAME=redaktion.islam.se
ZONE=islam.se
TUNNEL=redaktionen
KEYS='[{"key":"argotunnel","type":"edit"},{"key":"access","type":"edit"},{"key":"access_acct","type":"edit"},{"key":"dns","type":"edit"}]'
umask 077

die() { printf '\n%s\n' "$1" >&2; exit 1; }
on() { ssh -n -o BatchMode=yes -o ConnectTimeout=15 hetzner "$@"; }
py() { python3 -Ic "import json,sys,urllib.parse
$1" "${@:2}"; }
# One value out of an answer: get '["result"]["id"]' <<<"$answer". Nothing when it isn't there.
get() { py 'try: v=eval("d"+sys.argv[1],{"d":json.load(sys.stdin)})
except (KeyError,IndexError,TypeError): v=None
print("" if v is None else v)' "$1"; }

# The token goes in through a file, so it never shows in the process list.
ask() {
	curl -sS --max-time 40 --config <(printf 'header = "Authorization: Bearer %s"\n' "$token") \
		-X "$1" -H 'Content-Type: application/json' ${3:+--data "$3"} "https://api.cloudflare.com/client/v4$2"
}
# The same, but stops with Cloudflare's own words when the answer is no.
api() {
	local answer; answer=$(ask "$@") || die "Cloudflare didn't answer. Run the script again."
	py 'd=json.load(sys.stdin)
if not d.get("success"): sys.exit("Cloudflare said no: "+("; ".join(e.get("message","") for e in d.get("errors") or []) or "no reason given"))' <<<"$answer" ||
		die "It stopped at: $1 ${2%%\?*}. If it is about rights, check the token's four lines."
	printf '%s' "$answer"
}

on "systemctl is-active --quiet redaktion-web && test -f /etc/systemd/system/redaktion-tunnel.service" ||
	die "The desk isn't running on the server, or is an older version. Run scripts/redaktion/deploy.sh first."

cat <<TEXT
This puts the desk at https://$NAME, open to one e-mail address.

1. Open this page, check that it lists the four rights below, and create the token:

   https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=$(py 'print(urllib.parse.quote(sys.argv[1]))' "$KEYS")&accountId=%2A&zoneId=all&name=Redaktionen%20setup

   Account  Cloudflare Tunnel                                     Edit
   Account  Access: Apps and Policies                             Edit
   Account  Access: Organizations, Identity Providers, and Groups Edit
   Zone     DNS                                                   Edit

2. Paste it here. It is used now and not saved, so you can delete it afterwards.

TEXT
read -rsp "Token: " token; echo
[[ $token =~ ^[A-Za-z0-9_-]{30,}$ ]] || die "That doesn't look like a token. Nothing was changed."
read -rp "The e-mail address that may open the desk: " email
[[ $email =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]] || die "That doesn't look like an e-mail address. Nothing was changed."

zones=$(api GET "/zones?name=$ZONE")
zone=$(get '["result"][0]["id"]' <<<"$zones")
account=$(get '["result"][0]["account"]["id"]' <<<"$zones")
[ -n "$zone" ] && [ -n "$account" ] || die "The token can't see $ZONE. Nothing was changed."

# Somebody else's record under this name is not ours to change.
records=$(api GET "/zones/$zone/dns_records?name=$NAME")
record=$(get '["result"][0]["content"]' <<<"$records")
[ -z "$record" ] || [[ $record == *.cfargotunnel.com ]] ||
	die "$NAME already points at $record. Remove that record at Cloudflare first. Nothing was changed."

team=$(ask GET "/accounts/$account/access/organizations" | get '["result"]["auth_domain"]')
[[ $team == *.cloudflareaccess.com ]] || die "Cloudflare's Zero Trust isn't set up for this account, or the token lacks the right to see it.
Open https://one.dash.cloudflare.com, choose a team name and the Free plan, and run this again. Nothing was changed."
echo "Login page: https://$team"

# The lock comes first, the address last, so the desk is never open in between.
logins=$(api GET "/accounts/$account/access/identity_providers")
code=$(py 'print(next((p["id"] for p in json.load(sys.stdin)["result"] if p["type"]=="onetimepin"),""))' <<<"$logins")
if [ -z "$code" ]; then
	made=$(api POST "/accounts/$account/access/identity_providers" '{"name":"One-time PIN login","type":"onetimepin","config":{}}')
	code=$(get '["result"]["id"]' <<<"$made")
fi
[ -n "$code" ] || die "Cloudflare gave no login by e-mail code."

apps=$(api GET "/accounts/$account/access/apps?per_page=100")
app=$(py 'print(json.dumps(next((a for a in json.load(sys.stdin)["result"] if a.get("domain")==sys.argv[1]),None)))' "$NAME" <<<"$apps")
if [ "$app" = null ]; then
	made=$(api POST "/accounts/$account/access/apps" "$(py 'print(json.dumps({
  "name":"Redaktionen","type":"self_hosted","domain":sys.argv[1],"session_duration":"720h",
  "allowed_idps":[sys.argv[2]],"app_launcher_visible":False,
  "policies":[{"name":"The owner","decision":"allow","precedence":1,"include":[{"email":{"email":sys.argv[3]}}]}]}))' \
		"$NAME" "$code" "$email")")
	app=$(py 'print(json.dumps(json.load(sys.stdin)["result"]))' <<<"$made")
fi
aud=$(get '["aud"]' <<<"$app")
py 'a=json.load(sys.stdin); p=a.get("policies") or []
sys.exit(0 if len(p)==1 and p[0].get("decision")=="allow" and [i.get("email",{}).get("email","").lower() for i in p[0].get("include",[])]==[sys.argv[1].lower()] else 1)' "$email" <<<"$app" && [ -n "$aud" ] ||
	die "The rule at Cloudflare lets in somebody other than $email. Look at the application »Redaktionen« under Access in https://one.dash.cloudflare.com, or delete it, and run this again. The address was not opened."
echo "Rule: only $email, asked again after 30 days."

tunnels=$(api GET "/accounts/$account/cfd_tunnel?name=$TUNNEL&is_deleted=false")
tunnel=$(get '["result"][0]["id"]' <<<"$tunnels")
if [ -z "$tunnel" ]; then
	made=$(api POST "/accounts/$account/cfd_tunnel" "{\"name\":\"$TUNNEL\",\"config_src\":\"cloudflare\"}")
	tunnel=$(get '["result"]["id"]' <<<"$made")
fi
[ -n "$tunnel" ] || die "Cloudflare gave no tunnel."
target=$tunnel.cfargotunnel.com
[ -z "$record" ] || [ "$record" = "$target" ] || die "$NAME belongs to another tunnel, ${record%%.*}. Remove that record at Cloudflare first. The address was not opened."
api PUT "/accounts/$account/cfd_tunnel/$tunnel/configurations" "$(py 'print(json.dumps({"config":{"ingress":[
  {"hostname":sys.argv[1],"service":"http://127.0.0.1:3200",
   "originRequest":{"access":{"required":True,"teamName":sys.argv[2],"audTag":[sys.argv[3]]}}},
  {"service":"http_status:404"}]}}))' "$NAME" "${team%.cloudflareaccess.com}" "$aud")" >/dev/null

echo "Installing cloudflared on the server …"
key=$(api GET "/accounts/$account/cfd_tunnel/$tunnel/token")
get '["result"]' <<<"$key" |
	ssh -o ConnectTimeout=15 hetzner 'umask 077; cat >/etc/redaktion/tunnel-token.new && test -s /etc/redaktion/tunnel-token.new && mv /etc/redaktion/tunnel-token.new /etc/redaktion/tunnel-token' ||
	die "The tunnel's key didn't reach the server."
on 'set -e; umask 022
if ! command -v cloudflared >/dev/null; then
	mkdir -p /usr/share/keyrings
	curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg -o /usr/share/keyrings/cloudflare-main.gpg
	echo "deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared $(. /etc/os-release; echo "$VERSION_CODENAME") main" >/etc/apt/sources.list.d/cloudflared.list
	apt-get update -qq -o Dir::Etc::sourcelist=sources.list.d/cloudflared.list -o Dir::Etc::sourceparts=- -o APT::Get::List-Cleanup=0
	DEBIAN_FRONTEND=noninteractive apt-get install -y -qq cloudflared >/dev/null
fi
cloudflared --version
systemctl enable --quiet redaktion-tunnel.service
systemctl restart redaktion-tunnel.service' ||
	die "cloudflared didn't start. Look at: ssh hetzner journalctl -u redaktion-tunnel -n 30"

[ -n "$record" ] || api POST "/zones/$zone/dns_records" \
	"{\"type\":\"CNAME\",\"name\":\"$NAME\",\"content\":\"$target\",\"proxied\":true}" >/dev/null

# Cloudflare is asked directly, because the network at home may remember for a while that
# the name didn't exist.
echo "Checking from outside …"
seen=
for _ in $(seq 20); do
	seen=$(curl -s -o /dev/null --max-time 10 --doh-url https://1.1.1.1/dns-query -w '%{http_code} %{redirect_url}' "https://$NAME/" || true)
	[[ $seen == 302\ https://"$team"/* ]] && break
	sleep 3
done
if [[ $seen == 302\ https://"$team"/* ]]; then
	resolvectl flush-caches 2>/dev/null || true
	echo
	echo "Done. Without a login nobody gets past Cloudflare. Open https://$NAME"
	echo "You can delete the token now: https://dash.cloudflare.com/profile/api-tokens"
elif [[ $seen == [234]* ]]; then
	on systemctl disable --now redaktion-tunnel || true
	die "The address answered without Cloudflare's login ($seen), so I closed the line again."
else
	die "The address doesn't answer yet ($seen). New addresses can take some minutes; run this again then."
fi
