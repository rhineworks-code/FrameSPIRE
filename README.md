# FrameSPIRE

Selbst gehosteter digitaler Bilderrahmen für die Wand – läuft als Docker-Container, wird über eine Weboberfläche verwaltet und auf jedem Gerät mit Browser angezeigt (Tablet, Raspberry Pi im Kiosk-Modus, alter Laptop, Smart-TV).

## Funktionen

- **Ordner als Diashows**: beliebig viele Ordner mit Bildern (JPG, PNG, WebP, GIF, AVIF) und Videos (MP4, WebM).
- **Speicherort wählbar**: lokal im Container, direkt von einer **SMB-/Samba-Freigabe** (Synology, QNAP, TrueNAS, Windows, Fritz!Box) oder aus einem beliebigen eingebundenen Pfad – umschaltbar in der Verwaltung.
- **Ordner manuell festlegen**: ein Klick auf „Jetzt anzeigen“ – oder automatisch per Zeitplan.
- **Wochenplan**: Regeln nach Wochentag, Uhrzeit (auch über Mitternacht) und optional jährlichem Zeitraum (z. B. 01.12.–26.12. → „Weihnachten“). Die erste passende Regel gewinnt; sonst läuft der Standardordner. Eine Wochenvorschau zeigt, wann was läuft.
- **Widgets**, frei auf einem 3×3-Raster platzierbar, in vier Größen:
  - 🕒 Uhr (optional mit Sekunden, Datum, Begrüßung)
  - ⛅ Wetter mit Vorhersage (Open-Meteo, kein API-Key) inkl. Ortssuche
  - 📅 Kalender: Monatsübersicht + anstehende Termine aus beliebig vielen iCal/ICS-Abos (Google, Nextcloud, iCloud, Outlook) sowie eigene Termine und Geburtstage (mit Altersanzeige)
    - Jeder Termin zeigt einen farbigen Kreis mit dem Anfangsbuchstaben der Person (Name und Farbe des Kalender-Abos, optional eigenes Kürzel wie „An“). Eigene Termine lassen sich einer Person zuordnen; die Punkte in der Monatsübersicht zeigen, wer an welchem Tag Termine hat.
    - Abos werden im einstellbaren Takt (Standard: alle 2 Minuten) geprüft; Änderungen werden sofort an alle Anzeigen geschickt. „Jetzt synchronisieren“ holt sie auf Knopfdruck.
    - Hinweis Google Kalender: Google aktualisiert die geheime iCal-Adresse selbst nur verzögert (oft 15 Min. bis mehrere Stunden). Schneller geht es nur über andere Quellen (z. B. Nextcloud/CalDAV-Export).
  - ⏳ Countdown (z. B. „36 Tage bis Weihnachten“)
  - 📻 Internetradio (siehe unten)
  - 📝 Notiz / Text
- **Diashow**: Überblenden, Zoom, Schieben; Ken-Burns-Effekt; Zufallsreihenfolge.
- **Hochkant-Bilder bildschirmfüllend mit Gesichtserkennung**: Der Server erkennt Gesichter (einmalig im Hintergrund) und wählt den Bildausschnitt so, dass sie im Bild bleiben; der Ken-Burns-Zoom zoomt auf sie. Ohne Gesichter entscheidet der Bildinhalt. Würden mehrere Personen abgeschnitten, wird das Bild ganz gezeigt. Pro Bild lässt sich im Fokus-Editor (Ordner öffnen → Bild anklicken) der Mittelpunkt per Klick setzen und die Darstellung wählen: *Automatisch*, *Füllen* oder *Ganzes Bild* (komplett mit unscharfem Rand, z. B. für Bilder mit vielen Details) – das hat Vorrang vor der allgemeinen Einstellung.
- **Nachtmodus**: dunkelt den Bildschirm zeitgesteuert ab.
- **Live**: Änderungen erscheinen sofort auf allen Anzeigen (Server-Sent Events). Fernbedienung aus der Verwaltung: weiter / zurück / neu laden.
- **Anmeldung** mit eigener Login-Seite – geeignet für den Zugriff über HTTPS aus dem Internet (siehe unten).

## Installation

```bash
git clone https://github.com/rhineworks-code/FrameSPIRE.git ~/framespire
cd ~/framespire
./update.sh
```

`update.sh` legt beim ersten Mal `.env` aus `.env.example` an (eigene Einstellungen wie `HOST_PORT`, Passwort, Zeitzone – wird von Updates nie überschrieben), erzeugt das Token für den Updater, zieht das fertige Image von `ghcr.io/rhineworks-code/framespire` und startet FrameSPIRE.

- Anzeige: `http://<server>:8060/`
- Verwaltung: `http://<server>:8060/admin/`

Beim ersten Start steht im Log ein **Einrichtungscode** (`docker logs framespire`). Damit legst du unter `/login` Benutzername und Passwort an.

## Update

**Auf dem Server** im Projektordner:

```bash
./update.sh
```

Das Skript sichert die Einstellungen nach `backups/` (Konfiguration, Anmeldung, Bildausschnitte – ohne Bilder, die letzten 5 bleiben), holt den neuen Stand von GitHub, zieht das neue Image und startet neu.

**Aus der Verwaltung** (System & Update): FrameSPIRE prüft alle 6 Stunden, ob auf GitHub ein neues Image gebaut wurde, zeigt die Änderungen und markiert den Menüpunkt mit einem Punkt. „Jetzt aktualisieren“ sichert die Einstellungen und stößt den Updater-Container an (Watchtower, nur intern erreichbar, nur für FrameSPIRE zuständig). Verwaltung und Bilderrahmen laden sich nach dem Neustart von selbst neu. Voraussetzung: `./update.sh` wurde einmal ausgeführt (legt `UPDATE_TOKEN` an).

Neue Versionen entstehen automatisch: Jeder Push auf `main` baut über GitHub Actions ein Image für amd64 und arm64.

**Selbst bauen** statt Image: in `docker-compose.yml` `image:` durch `build: .` ersetzen und `docker compose up -d --build`.

## Speicherort der Bilder

In der Verwaltung unter **Speicherort** wählbar. Jeder Unterordner wird in FrameSPIRE zu einem eigenen Ordner (Diashow).

| Modus | Wo liegen die Bilder? | Voraussetzung |
|---|---|---|
| **Lokal** | `data/media/<Ordner>/` im Docker-Volume | – |
| **Netzwerk (SMB)** | Samba-/Windows-Freigabe, z. B. `//192.168.1.10/photo/FrameSPIRE` | `cap_add: SYS_ADMIN, DAC_READ_SEARCH` (in `docker-compose.yml` bereits gesetzt) |
| **Eigener Pfad** | Beliebiger Pfad im Container, z. B. `/mnt/network` | Volume in `docker-compose.yml` einbinden |

**Netzwerk (SMB)**: Server, Freigabe, optional Unterordner, Benutzer und Passwort eintragen → „Verbindung testen“ → „Übernehmen“. Der Container bindet die Freigabe selbst ein und verbindet sich automatisch neu, wenn der NAS neu startet. Fehler werden verständlich angezeigt (falsches Passwort, Freigabe nicht gefunden, Server nicht erreichbar, falsche SMB-Version).

**Optionen** (für Netzwerk und eigenen Pfad):
- *Nur lesen*: FrameSPIRE lädt nichts hoch und löscht nichts – die Bilder werden direkt am NAS gepflegt. Empfehlung: einen eigenen NAS-Benutzer nur mit Leserechten anlegen.
- *Unterordner einbeziehen*: Ordner „Urlaub“ zeigt auch alle Bilder aus „Urlaub/2024“, „Urlaub/2025“ … (praktisch für bestehende Foto-Archive).

Systemordner wie `@eaDir` (Synology-Vorschaubilder), `#recycle` oder `$RECYCLE.BIN` werden automatisch ignoriert.

**Ohne erweiterte Rechte** (z. B. wenn `cap_add` nicht erlaubt ist): Freigabe über Docker einbinden und „Eigener Pfad“ wählen – Beispiel als Kommentar in `docker-compose.yml` (CIFS-Volume oder bereits auf dem Host gemounteter Ordner). Dann können `cap_add` und `security_opt` entfernt werden.

## Daten

```
data/
├── config.json          # Einstellungen (Zeitplan, Widgets, Diashow, Speicherort; Rechte 600)
└── media/               # Bilder im Modus „Lokal“
    ├── Allgemein/
    └── Wochenende/
```

Das SMB-Passwort liegt nur in `config.json` und wird nie an Browser ausgeliefert. **Backup:** einfach den Ordner `data/` sichern.

## Anmeldung & Zugriff aus dem Internet

- **Verwaltung**: Anmeldung mit Benutzername und Passwort (mind. 10 Zeichen, gespeichert als scrypt-Hash in `data/auth.json`). „Angemeldet bleiben“ = 30 Tage, sonst 12 Stunden.
- **Anzeige**: standardmäßig ebenfalls geschützt. Bilderrahmen-Geräte werden einmalig über den **Geräte-Link** (Verwaltung → Zugang & Sicherheit) freigeschaltet und dürfen dann ein Jahr lang nur die Anzeige sehen – nicht die Verwaltung. Ein neuer Link sperrt alle bisherigen Geräte. Optional lässt sich die Anzeige im reinen Heimnetz auf „offen“ stellen.
- **Schutz**: Sperre nach 5 Fehlversuchen (1, 2, 4 … bis 60 Minuten), signierte HttpOnly-Cookies (über HTTPS automatisch `Secure`), Schutz gegen Anfragen von fremden Seiten (CSRF), Sicherheits-Header. Passwort ändern und „alle anderen Sitzungen abmelden“ in der Verwaltung.
- **Passwort vergessen?** `data/auth.json` öffnen, die Zeile `passHash` löschen, Container neu starten – dann erscheint ein neuer Einrichtungscode im Log.

### HTTPS über einen Reverse-Proxy

FrameSPIRE selbst spricht nur HTTP. Für den Zugriff von außen einen Reverse-Proxy mit Zertifikat davorsetzen, z. B. **Nginx Proxy Manager**, **Traefik**, **Caddy** oder den Reverse-Proxy der Synology:

- Ziel: `http://<docker-host>:8060`
- **WebSockets/Streaming**: Die Anzeige nutzt WebSockets (`/api/ws`, Rückfall: Server-Sent Events `/api/events`). Beim Nginx Proxy Manager „Websockets Support“ einschalten; bei eigener Nginx-Konfiguration `proxy_buffering off;` und die üblichen `Upgrade`-Header setzen.
- Upload-Größe: ggf. `client_max_body_size 200M;` (Nginx).
- Der Proxy muss `X-Forwarded-Proto` und `X-Forwarded-For` mitschicken (machen alle genannten automatisch). FrameSPIRE vertraut diesen Angaben standardmäßig nur von Proxys aus dem lokalen/Docker-Netz (`TRUST_PROXY`). Unter „Zugang & Sicherheit“ siehst du, ob HTTPS erkannt wird.
- Port 8060 am Router **nicht** direkt freigeben – nur den Proxy (443).

Beispiel Caddy:

```
fotos.example.de {
  reverse_proxy 192.168.1.20:8060
}
```

## Internetradio

- **Sender**: hessische Sender (hr1, hr2-kultur, hr3, hr4, hr-iNFO, YOU FM, HIT RADIO FFH, planet radio, 80er-Radio harmony, RADIO BOB!, Antenne Frankfurt), bundesweite (1LIVE, SWR3, BAYERN 3, N-JOY, ANTENNE BAYERN, ROCK ANTENNE, Deutschlandfunk/Kultur/Nova, bigFM, ENERGY, Klassik Radio) und moderne Webradios (egoFM, FluxFM, radioeins, sunshine live, Radio Paradise, SomaFM …). Weitere über die **Sendersuche** (radio-browser.info, z. B. „Alle aus Hessen“) oder als **eigener Stream** (MP3/AAC, auch .m3u/.pls).
- **Bedienung**: am Widget per Touch (⏮ ⏯ ⏭, Lautstärke) oder in der Verwaltung unter **Radio** – das gilt für alle Bilderrahmen gleichzeitig. Mit ★ legst du fest, welche Sender das Widget durchschaltet.
- **Songtitel**: wird live aus dem Stream gelesen (ICY-Metadaten), sofern der Sender ihn mitschickt.
- **Robust**: Die Streams laufen über den FrameSPIRE-Server (funktioniert dadurch auch unter HTTPS). Ist die hinterlegte Adresse eines Senders veraltet, holt FrameSPIRE automatisch die aktuelle aus dem Senderverzeichnis; „Sender prüfen“ zeigt den Stand. Bricht der Stream ab, verbindet sich die Anzeige von selbst neu.
- **Nachtmodus**: Radio wird während der Nachtruhe stumm geschaltet (abschaltbar).
- **Autoplay**: Browser starten Ton erst nach einer Berührung. Auf reinen Bilderrahmen deshalb freigeben – Chromium: `--autoplay-policy=no-user-gesture-required`; Fully Kiosk: *Web Content Settings → Autoplay Audio*. Sonst zeigt das Widget „Zum Abspielen tippen“.
- Die Vorschau in der Verwaltung bleibt stumm. HLS-Streams (.m3u8) werden nicht unterstützt.
- **Stabilität**: Pro Sender gibt es nur eine Verbindung vom Server, egal wie viele Bilderrahmen zuhören. Hängt ein Stream, baut FrameSPIRE ihn nach 15 s neu auf; die Anzeige startet selbst neu, wenn die Wiedergabe stockt. Unter **Radio → Verbindungen** steht, was gerade verbunden ist und welche Fehler zuletzt auftraten (auch im Log: `docker logs framespire | grep radio`).
- **Live-Verbindung per WebSocket**: Damit bleibt im Browser Platz für den Radiostream (Browser erlauben über HTTP nur 6 gleichzeitige Verbindungen pro Server). Hinter **Nginx Proxy Manager** beim Proxy-Host **„Websockets Support“** einschalten (am besten auch HTTP/2); sonst fällt FrameSPIRE automatisch auf das ältere Verfahren zurück.

## Gesichtserkennung

- Läuft lokal im Container (TensorFlow.js/WASM, SSD-MobileNet-Modell) – es werden keine Bilder ins Internet geschickt.
- Analysiert werden die Bilder des gerade laufenden Ordners und von Ordnern, die du in der Verwaltung öffnest, sowie neu hochgeladene Bilder. Pro Bild ca. 0,3 s (x86) bzw. 1–2 s (Raspberry Pi). Ergebnisse liegen in `data/cache/focus.json`, manuell gesetzte Ausschnitte in `data/focus-manual.json`.
- Die Analyse läuft in einem eigenen Prozess, der sich nach einer Minute Leerlauf beendet – im Normalbetrieb belegt sie keinen Speicher (während der Analyse ca. 300–400 MB).
- Abschalten: in der Verwaltung (Diashow & Anzeige) oder komplett per `FACE_DETECTION=false`.

## Umgebungsvariablen

| Variable | Standard | Beschreibung |
|---|---|---|
| `TZ` | `Europe/Berlin` | Zeitzone (wichtig für Zeitplan und Uhr) |
| `ADMIN_PASSWORD` | leer | Passwort fest vorgeben (leer = Konto im Browser anlegen) |
| `ADMIN_USER` | leer | Benutzername fest vorgeben |
| `TRUST_PROXY` | `loopback, linklocal, uniquelocal` | Welchen Reverse-Proxys vertraut wird (`true`/`false`/IP-Liste) |
| `MAX_UPLOAD_MB` | `200` | Maximale Größe pro hochgeladener Datei |
| `PUID` / `PGID` | `1000` | Besitzer neu angelegter Dateien (lokal und auf SMB-Freigaben) |
| `HOST_PORT` | `8060` | Port auf dem Server |
| `UPDATE_REPO` | `rhineworks-code/FrameSPIRE` | GitHub-Repo für die Update-Prüfung |
| `UPDATE_TOKEN` | (automatisch) | Token für den Updater, legt `update.sh` an |
| `FACE_DETECTION` | `true` | `false` = Gesichtserkennung komplett aus (spart Speicher auf kleinen Geräten) |

Die iCal-Adressen und das SMB-Passwort bleiben serverseitig und werden nie an Browser ausgeliefert.

## Anzeige-Geräte

- **Raspberry Pi / Linux (Kiosk):** den Geräte-Link als Start-URL verwenden:
  ```bash
  chromium-browser --kiosk --noerrdialogs --disable-infobars --autoplay-policy=no-user-gesture-required "https://fotos.example.de/?key=…"
  ```
- **Android-Tablet:** z. B. „Fully Kiosk Browser“ mit dem Geräte-Link als Startseite.
- **iPad:** Seite in Safari öffnen → „Zum Home-Bildschirm“ → von dort starten; „Geführter Zugriff“ verhindert das Verlassen.

Bedienung an der Anzeige: Doppelklick = Vollbild, Pfeiltasten = vor/zurück.

## Entwicklung

```bash
npm install
npm run dev     # startet mit ./data und Auto-Reload auf http://localhost:8060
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
  faces.js             # Fokuspunkte: Warteschlange, Cache, manuelle Ausschnitte
  face-worker.js       # Gesichtserkennung im eigenen Prozess
  thumbs.js            # Vorschaubilder für die Verwaltung
  radio.js             # Radio: Stream-Durchleitung, Songtitel, Senderverzeichnis
  radio-stations.js    # vorkonfigurierte Sender
  updater.js           # Update-Prüfung (GitHub) und Update per Knopfdruck
  auth.js              # Anmeldung, Sitzungen, Geräte-Link, Sperre bei Fehlversuchen
public/
  display/             # Vollbild-Anzeige (Diashow + Widgets)
  admin/               # Verwaltungsoberfläche
  login/               # Anmeldeseite & Ersteinrichtung
```

Kein Build-Schritt, keine Datenbank – reines Node.js + Vanilla-JS.
Einstellungen stehen in `.env` (Vorlage `.env.example`), nicht in `docker-compose.yml`.

## Ideen für die nächsten Schritte

- Aufnahmedatum/Ort aus EXIF als Bildunterschrift
- Mehrere Anzeigen mit unterschiedlichen Profilen (z. B. Küche ≠ Flur)
- Home-Assistant-Widget (Sensoren, Müllabfuhr) und Anwesenheits-Steuerung
- Immich-/Synology-Photos-Alben als Quelle
