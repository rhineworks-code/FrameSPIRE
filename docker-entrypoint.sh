#!/bin/sh
set -e

# Der Prozess läuft als root im Container, damit er SMB-Freigaben selbst einbinden kann
# (mount.cifs). Neu angelegte lokale Dateien bekommen trotzdem PUID:PGID als Besitzer.
mkdir -p "${DATA_DIR:-/data}/media"

exec "$@"
