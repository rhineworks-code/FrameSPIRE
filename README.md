# WallFrame

Selbst gehosteter digitaler Bilderrahmen für die Wand – läuft als Docker-Container, wird über eine Weboberfläche verwaltet und auf jedem Gerät mit Browser angezeigt (Tablet, Raspberry Pi im Kiosk-Modus, alter Laptop, Smart-TV).

## Funktionen

- **Ordner als Diashows**: beliebig viele Ordner mit Bildern (JPG, PNG, WebP, GIF, AVIF) und Videos (MP4, WebM).
- **Ordner manuell festlegen**: ein Klick auf „Jetzt anzeigen“ – oder automatisch per Zeitplan.
- **Wochenplan**: Regeln nach Wochentag, Uhrzeit (auch über Mitternacht) und optional jährlichem Zeitraum (z. B. 01.12.–26.12. → „Weihnachten“). Die erste passende Regel gewinnt; sonst läuft der Standardordner. Eine Wochenvorschau zeigt, wann was läuft.
- **Widgets**, frei auf einem 3×3-Raster platzierbar, in vier Größen:
  - 🕒 Uhr (optional mit Sekunden, Datum, Begrüßung)
  - ⛅ Wetter mit Vorhersage (Open-Meteo, kein API-Key) inkl. Ortssuche
  - 📅 Kalender: Monatsübersicht + anstehende Termine aus beliebig vielen iCal/ICS-Abos (Google, Nextcloud, iCloud, Outlook) sowie eigene Termine und Geburtstage (mit Altersanzeige)
  - ⏳ Countdown (z. B. „36 Tage bis Weihnachten“)
  - 📝 Notiz / Text
- **Diashow**: Überblenden, Zoom, Schieben; Ken-Burns-Effekt; Zufallsreihenfolge; „automatische“ Bildanpassung (Hochkant-Bilder werden nicht beschnitten, sondern mit unscharfem Hintergrund gezeigt).
- **Nachtmodus**: dunkelt den Bildschirm zeitgesteuert ab.
- **Live**: Änderungen erscheinen sofort auf allen Anzeigen (Server-Sent Events). Fernbedienung aus der Verwaltung: weiter / zurück / neu laden.
- **Optionaler Passwortschutz** für die Verwaltung.

## Schnellstart

```bash
git clone <dein-repo> wallframe && cd wallframe
cp .env.example .env          # optional: ADMIN_PASSWORD setzen
docker compose up -d --build
```

- Anzeige: `http://<server>:8080/`
- Verwaltung: `http://<server>:8080/admin/`

## Daten

Alles liegt im Volume `./data`:

```
data/
├── config.json          # Einstellungen (Zeitplan, Widgets, Diashow)
└── media/
    ├── Allgemein/       # jeder Unterordner = ein Ordner in der Verwaltung
    ├── Wochenende/
    └── Weihnachten/
```

Bilder können auch direkt dort hineinkopiert werden (z. B. über eine Synology- oder SMB-Freigabe) – sie erscheinen innerhalb einer Minute auf dem Rahmen. Für passende Dateirechte `PUID`/`PGID` auf den Besitzer der Freigabe setzen.

**Backup:** einfach den Ordner `data/` sichern.

## Umgebungsvariablen

| Variable | Standard | Beschreibung |
|---|---|---|
| `TZ` | `Europe/Berlin` | Zeitzone (wichtig für Zeitplan und Uhr) |
| `ADMIN_PASSWORD` | leer | Passwort für `/admin` (leer = kein Schutz) |
| `ADMIN_USER` | `admin` | Benutzername für `/admin` |
| `MAX_UPLOAD_MB` | `200` | Maximale Größe pro hochgeladener Datei |
| `PUID` / `PGID` | `1000` | Benutzer-/Gruppen-ID für Dateien in `data/` |
| `PORT` | `8080` | Port im Container |

Die Anzeige (`/`) ist absichtlich ohne Passwort erreichbar, damit Kiosk-Geräte ohne Login starten können. Die iCal-Adressen bleiben serverseitig und werden nicht an die Anzeige ausgeliefert. WallFrame ist für das Heimnetz gedacht – von außen nur über VPN oder einen Reverse-Proxy mit Anmeldung freigeben.

## Anzeige-Geräte

- **Raspberry Pi / Linux (Kiosk):**
  ```bash
  chromium-browser --kiosk --noerrdialogs --disable-infobars --autoplay-policy=no-user-gesture-required http://<server>:8080/
  ```
- **Android-Tablet:** z. B. „Fully Kiosk Browser“ mit der Anzeige-URL als Startseite.
- **iPad:** Seite in Safari öffnen → „Zum Home-Bildschirm“ → von dort starten; „Geführter Zugriff“ verhindert das Verlassen.

Bedienung an der Anzeige: Doppelklick = Vollbild, Pfeiltasten = vor/zurück.

## Entwicklung

```bash
npm install
npm run dev     # startet mit ./data und Auto-Reload auf http://localhost:8080
```

Aufbau:

```
server.js              # Express-Server, REST-API, Live-Updates
src/
  store.js             # Konfiguration (data/config.json)
  media.js             # Ordner & Dateien
  schedule.js          # Zeitplan-Logik
  weather.js           # Open-Meteo
  calendar.js          # iCal-Abos + eigene Termine
  auth.js              # optionaler Passwortschutz
public/
  display/             # Vollbild-Anzeige (Diashow + Widgets)
  admin/               # Verwaltungsoberfläche
```

Kein Build-Schritt, keine Datenbank – reines Node.js + Vanilla-JS.

### Docker-Image über GitHub

`.github/workflows/docker.yml` baut bei jedem Push auf `main` ein Multi-Arch-Image (amd64, arm64, armv7) und legt es in der GitHub Container Registry ab: `ghcr.io/<benutzer>/<repo>:latest`. In `docker-compose.yml` kann dann `build: .` durch `image: …` ersetzt werden.

## Ideen für die nächsten Schritte

- Vorschaubilder (Thumbnails) serverseitig erzeugen, damit die Verwaltung bei großen Ordnern schneller lädt
- EXIF-Drehung und Aufnahmedatum als Bildunterschrift
- Mehrere Anzeigen mit unterschiedlichen Profilen (z. B. Küche ≠ Flur)
- Home-Assistant-Widget (Sensoren, Müllabfuhr) und Anwesenheits-Steuerung
- Immich-/Synology-Photos-Alben als Quelle
