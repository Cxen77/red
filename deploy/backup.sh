#!/bin/sh
# Dumps the Compose database to BACKUP_DIR and deletes dumps older than BACKUP_KEEP_DAYS.
# Set RCLONE_REMOTE (such as gdrive:hotfix-backups) to also copy each dump off the server.
# These three are read from the environment, not from .env. Run it daily from cron, for example:
#   15 3 * * * RCLONE_REMOTE=gdrive:hotfix-backups /home/ubuntu/hotfix/deploy/backup.sh >> /home/ubuntu/hotfix-backup.log 2>&1
# A dump is useless without the same ENCRYPTION_KEY, so keep a copy of .env somewhere safe too.
#
# To restore a dump:
#   docker compose stop api worker
#   docker compose exec -T postgres pg_restore -U hotfix -d hotfix --clean --if-exists < hotfix-<date>.dump
#   docker compose start api worker
set -eu
umask 077
PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin:$PATH"
cd "$(dirname "$0")/.."

dir="${BACKUP_DIR:-$HOME/hotfix-backups}"
keep="${BACKUP_KEEP_DAYS:-14}"
mkdir -p "$dir"
file="$dir/hotfix-$(date -u +%Y%m%d-%H%M%S).dump"
trap 'rm -f "$file.part"' EXIT INT TERM

docker compose exec -T postgres pg_dump -U hotfix --format=custom hotfix > "$file.part"
mv "$file.part" "$file"
find "$dir" -name 'hotfix-*.dump' -mtime +"$keep" -delete

if [ -n "${RCLONE_REMOTE:-}" ]; then
  rclone copy "$file" "$RCLONE_REMOTE"
fi
echo "backup: $file"
