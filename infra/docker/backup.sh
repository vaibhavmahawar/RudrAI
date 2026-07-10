#!/bin/sh
# Postgres backup sidecar (Milestone 28). Loops pg_dump | gzip into /backups on an interval and
# prunes to the most recent $BACKUP_RETENTION dumps. Auth via PGPASSWORD (set in compose).
set -eu

: "${POSTGRES_USER:?POSTGRES_USER required}"
: "${POSTGRES_DB:?POSTGRES_DB required}"
INTERVAL="${BACKUP_INTERVAL_SECONDS:-86400}"
RETENTION="${BACKUP_RETENTION:-7}"
HOST="${POSTGRES_HOST:-postgres}"
DIR=/backups

mkdir -p "$DIR"
echo "[backup] host=$HOST db=$POSTGRES_DB every ${INTERVAL}s, keeping ${RETENTION} dumps"

while true; do
	ts="$(date +%Y%m%d-%H%M%S)"
	out="$DIR/${POSTGRES_DB}-${ts}.sql.gz"
	echo "[backup] $ts -> $out"
	if pg_dump -h "$HOST" -U "$POSTGRES_USER" "$POSTGRES_DB" | gzip >"$out.tmp"; then
		mv "$out.tmp" "$out"
		# Prune all but the newest $RETENTION dumps.
		ls -1t "$DIR"/*.sql.gz 2>/dev/null | tail -n +"$((RETENTION + 1))" | xargs -r rm -f
	else
		echo "[backup] FAILED at $ts" >&2
		rm -f "$out.tmp"
	fi
	sleep "$INTERVAL"
done
