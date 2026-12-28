#!/usr/bin/env bash
# A consistent copy of the desk's database, kept for thirty nights. Runs as root from
# redaktion-backup.timer. fetch-backup.sh brings the copies to the laptop.
set -euo pipefail
ROOT=/opt/redaktion
umask 077
[ -f $ROOT/data/redaktion.db ] || exit 0
out=$ROOT/backups/redaktion-$(date -u +%F).db
# As the database's own user: root would leave files behind that the desk can't open.
runuser -u redaktion -- sqlite3 $ROOT/data/redaktion.db ".backup '$ROOT/data/.backup.db'"
[ "$(sqlite3 $ROOT/data/.backup.db 'pragma integrity_check')" = ok ]
mv $ROOT/data/.backup.db "$out"
chown root:root "$out"
gzip -f "$out"
find $ROOT/backups -name 'redaktion-*.db.gz' -mtime +30 -delete
