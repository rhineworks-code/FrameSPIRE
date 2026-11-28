#!/bin/sh
# FrameSPIRE aktualisieren: Einstellungen sichern, neuen Code + neues Image holen, Container neu starten.
# Aufruf im Projektordner:  ./update.sh
set -e
cd "$(dirname "$0")"

# Eigene Einstellungen liegen in .env (wird von Git und Updates nie angefasst)
[ -f .env ] || { cp .env.example .env; echo "Hinweis: .env angelegt – Einstellungen dort anpassen (z. B. HOST_PORT)."; }

# Token für den Updater (Update aus der App) einmalig erzeugen
if ! grep -q '^UPDATE_TOKEN=..' .env; then
  TOKEN=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
  if grep -q '^UPDATE_TOKEN=' .env; then sed -i "s/^UPDATE_TOKEN=.*/UPDATE_TOKEN=$TOKEN/" .env; else printf '\n# Geheimes Token für den Updater\nUPDATE_TOKEN=%s\n' "$TOKEN" >> .env; fi
  echo "Updater-Token erzeugt."
fi

# Sicherung der Einstellungen (Konfiguration, Anmeldung, Bildausschnitte) – ohne Bilder und Caches
mkdir -p backups
if [ -d data ]; then
  tar czf "backups/settings-$(date +%Y%m%d-%H%M%S).tar.gz" \
      --exclude='./media' --exclude='./cache' --exclude='./backups' -C data . 2>/dev/null \
    && echo "Einstellungen gesichert (backups/)"
  ls -1t backups/settings-*.tar.gz 2>/dev/null | tail -n +6 | xargs -r rm -f   # nur die letzten 5 behalten
fi

if [ -d .git ]; then
  echo "Hole neuen Stand von GitHub …"
  git fetch -q origin
  if ! git merge --ff-only -q origin/main 2>/dev/null; then
    # Verlauf auf GitHub wurde neu geschrieben: auf den GitHub-Stand setzen (.env und data/ sind nicht im Repo)
    if git diff --quiet && git diff --cached --quiet; then
      git reset -q --hard origin/main && echo "Auf den aktuellen GitHub-Stand gesetzt."
    else
      echo "Warnung: lokale Änderungen an Repo-Dateien – bitte prüfen (git status)."
    fi
  fi
fi

docker compose pull
docker compose up -d
docker image prune -f >/dev/null
echo "Fertig. Version: $(git rev-parse --short HEAD 2>/dev/null || echo unbekannt)"
docker compose logs --tail 3 framespire 2>/dev/null | tail -3
