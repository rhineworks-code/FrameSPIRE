#!/bin/sh
set -e

# Optional: eigene Benutzer-/Gruppen-ID (z. B. passend zur Synology-/NAS-Freigabe)
PUID="${PUID:-1000}"
PGID="${PGID:-1000}"

if [ "$(id -u)" = "0" ]; then
  if [ "$(id -u node)" != "$PUID" ] || [ "$(id -g node)" != "$PGID" ]; then
    deluser node 2>/dev/null || true
    addgroup -g "$PGID" -S nodegrp 2>/dev/null || true
    GROUP_NAME="$(getent group "$PGID" | cut -d: -f1)"
    adduser -u "$PUID" -G "$GROUP_NAME" -S -D -H node
  fi
  mkdir -p "$DATA_DIR/media"
  chown -R node "$DATA_DIR" 2>/dev/null || echo "Hinweis: Rechte für $DATA_DIR konnten nicht gesetzt werden."
  exec su-exec node "$@"
fi

exec "$@"
