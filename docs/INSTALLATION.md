# Installationsanleitung PflegERP

Fertige Versionen gibt es als **Komplett-ZIP oder Installer für Windows, Mac und Linux** auf der
[Release-Seite](https://github.com/diePrinznrolle/PflegERP/releases) zum Einzel-Download
(`PflegERP-Windows-Installer-2.3.zip`, `PflegERP-Mac-Installer-2.3.zip`, `PflegERP-Linux-Installer-2.3.zip` –
die Version steht jeweils im Dateinamen).
Die Mac-Version ist für Apple Silicon (M1 und neuer) gebaut.

## Schnellstart ohne PostgreSQL-Installation (lokale Nutzung auf deinem PC)

Wenn du PflegERP lokal auf deinem PC nutzen möchtest und nur **Node.js 22+** installiert hast,
brauchst du **kein Terminal** – ein Doppelklick genügt:

1. Lade das Komplett-Paket von der [Release-Seite](https://github.com/diePrinznrolle/PflegERP/releases) herunter und entpacke es **einmal**.
2. **Windows:** Doppelklick auf `start-windows.bat`.
   **macOS/Linux:** `./start-mac-linux.sh` im Terminal.
3. Das Skript installiert beim ersten Start nötige Abhängigkeiten und kompiliert die App
   (Internetverbindung nötig). Danach startet es die Desktop-Anwendung. Der Server inklusive Datenbank
   läuft **unsichtbar im Hintergrund** und wird automatisch beendet, wenn du die App schließt –
   es bleibt nur das Programmfenster (unter Windows ohne zusätzliches Terminalfenster).
4. Beim Anmelden als Server-Adresse `http://localhost:3100` eintragen und mit dem bei der
   Ersteinrichtung gewählten Admin-Zugang anmelden (Passwort später über *Benutzer & Rechte* ändern).
5. Zum Beenden einfach die Desktop-App schließen.

Die Datenbankdaten liegen im Ordner `backend/data/` und bleiben bei jedem Start erhalten.

### Programm mit Installer auf deinem Gerät installieren

Die fertigen Installer für dein Betriebssystem stehen auf der
[Release-Seite](https://github.com/diePrinznrolle/PflegERP/releases) bereit. So installierst du PflegERP
auf deinem eigenen Gerät:

**Windows**
1. `PflegERP-Windows-Installer-2.3.zip` herunterladen und entpacken.
2. `PflegERP Setup 2.3.0.exe` ausführen und den Installationsassistenten durchlaufen lassen.
3. Die App startet den Server automatisch im Hintergrund; beim Schließen wird er beendet.

**Mac (Apple Silicon M1 und neuer)**
1. `PflegERP-Mac-Installer-2.3.zip` herunterladen und entpacken.
2. Die DMG-Datei öffnen und PflegERP in den Programme-Ordner ziehen.
3. Beim ersten Start Rechtsklick → „Öffnen" (die App ist nicht zertifiziert).

**Linux (64-Bit)**
1. `PflegERP-Linux-Installer-2.3.zip` herunterladen und entpacken.
2. Die AppImage-Datei direkt ausführen.

**Anmeldung nach der Installation**
- Server-Adresse: `http://localhost:3100`
- Admin-Zugang: mit dem bei der Ersteinrichtung gewählten Zugangkonto anmelden

**Updates:** Bei einer installierten Windows-Version prüft PflegERP täglich auf neue Releases.
Wenn ein Update verfügbar ist, erscheint ein Hinweis unten links. Dort kannst du das Update
downloaden und installieren. Alternativ lädst du den Installer manuell von der Release-Seite.

**Neu in Version 2.3:** Rechnungen mit vollständigen Pflichtangaben nach § 14 Abs. 4 UStG,
Rechnungs-PDF mit Absender, Empfänger, Leistungsdatum und separat ausgewiesenem Steuerbetrag,
zentral einstellbare Absenderdaten sowie automatische Übernahme der Bewohnerdaten. Außerdem:
Aufgaben sortieren und Priorität direkt ändern, Anhänge umbenennen und Vorschau korrigieren,
Schichten mit Von-/Bis-Datum, bessere Berichte, sichtbare Kalender-Symbole und korrigiertes
Dialog-Overlay.

Die Absenderdaten für Rechnungen pflegst du unter *Einstellungen → Rechnungsdaten*. Bei einer neuen
Rechnung werden Name, Anschrift und Steuernummer oder USt-IdNr. automatisch übernommen.

**Beenden:** Einfach die Desktop-App schließen – Server und Datenbank werden automatisch beendet.

**Alternative ohne Installer:** Das Komplett-Paket (`PflegERP-Komplett-2.3.zip`) wird im Abschnitt
„Schnellstart" oben beschrieben.

## Vollinstallation (Server im Netzwerk / Cloud)

### Zentraler Server mit Startskripten (empfohlen)

So betreibst du PflegERP mit **mehreren Mitarbeitern auf einem gemeinsamen Server**:

1. Installiere auf dem Server **PostgreSQL** und lege eine Datenbank an (Befehle unten).
2. Kopiere im entpackten Ordner `backend/.env.example` nach `backend/.env` und trage in
   `DATABASE_URL` die Verbindung zu deinem PostgreSQL-Server ein.
3. Starte den Server:
   - **Windows:** `server-windows.bat` (Doppelklick)
   - **macOS/Linux:** `./server-mac-linux.sh`
4. Auf den Client-PCs trägst du in der Desktop-App als **Server-Adresse** die Adresse des
   Servers ein, z. B. `http://SERVER-IP:3100` oder `https://pflegerp.firma.de`.
   Alle Mitarbeiter greifen dann gleichzeitig auf denselben Server und dieselben Daten zu.

Für den produktiven Betrieb: HTTPS verwenden und den PostgreSQL-Port nicht öffentlich
ins Internet freigeben.

### Manuelle Installation im Detail

PflegERP besteht aus zwei Teilen:

1. **Backend-Server** – REST-API mit PostgreSQL-Datenbank. Dieser Teil läuft zentral (Cloud-Server oder/Server im Netzwerk).
2. **Desktop-Anwendung** – Electron-App für Windows, macOS und Linux. Sie verbindet sich mit dem Backend-Server.

## 1. Backend-Server einrichten

### Voraussetzungen

- Ein Server (Cloud-Server oder eigener Rechner) mit **Node.js 22+** und **PostgreSQL 14+**
- Root-/Administrator-Zugriff zur Installation

### PostgreSQL vorbereiten

```bash
# Beispiel unter Debian/Ubuntu
sudo apt-get install postgresql
sudo -u postgres psql -c "CREATE USER pflegerp WITH PASSWORD 'ein-sicheres-passwort';"
sudo -u postgres psql -c "CREATE DATABASE pflegerp OWNER pflegerp;"
```

### Backend installieren

```bash
# Repository herunterladen (ZIP von GitHub oder per git clone)
cd backend
npm install
npm run build
```

### Konfiguration

Eine Datei `.env` im Ordner `backend/` anlegen (oder die Variablen als Systemumgebungsvariablen setzen):

```bash
DATABASE_URL=postgresql://pflegerp:ein-sicheres-passwort@localhost:5432/pflegerp
PFLEGERP_PORT=3100
# Optional: eigene Admin-Zugangsdaten für die Ersteinrichtung
SEED_ADMIN_EMAIL=admin@ihre-einrichtung.de
SEED_ADMIN_PASSWORD=Ein-starkes-Passwort!
SEED_ADMIN_NAME=Geschäftsführung
```

> Die Variablen werden von Node.js **nicht automatisch** aus `.env` gelesen. Entweder als
> Systemumgebungsvariablen setzen oder beim Start vorangeben, z. B.:
> `DATABASE_URL=... PFLEGERP_PORT=3100 npm start`

### Erste Einrichtung (Admin-Benutzer anlegen)

```bash
npm run seed
```

Das Datenbankschema wird automatisch angelegt. Der Admin-Benutzer wird nur erzeugt, wenn noch
kein Benutzer mit einer Mitarbeiterrolle existiert. Ohne `SEED_ADMIN_*`-Variablen wird ein
Standardzugang angelegt; bitte das Passwort nach der ersten Anmeldung über *Benutzer & Rechte* ändern.

### Server starten

```bash
npm start
```

Zur Kontrolle: `http://localhost:3100/health` muss `{"status":"ok",...}` liefern.

Für den Dauerbetrieb empfiehlt sich ein systemd-Dienst oder ein Prozessmanager (z. B. PM2).
Der Server sollte nur über eine Firewall bzw. einen Reverse-Proxy (HTTPS) erreichbar sein.

## 2. Desktop-Anwendung installieren

### Variante A: Selbst bauen

```bash
cd desktop
npm install
npm run build
npm start
```

### Variante B: Installationspaket erstellen

```bash
cd desktop
npm run pack
```

Das fertige Installationspaket wird im Ordner `desktop/dist/` abgelegt:

- **Linux:** AppImage
- **Windows:** NSIS-Installer (zum Bauen wird ein Windows-Rechner benötigt)
- **macOS:** DMG (zum Bauen wird ein Mac benötigt)

### Erste Verwendung

1. Anwendung starten.
2. **Server-Adresse** eintragen, z. B. `http://localhost:3100` (lokaler Test) oder die
   Adresse des zentralen Servers, z. B. `https://pflegerp.ihre-einrichtung.de`.
3. Mit dem Admin-Zugang anmelden.
4. Unter *Benutzer & Rechte* weitere Benutzer anlegen (Rollen: Geschäftsführung, Verwaltung,
   Pflegekraft) und das initiale Passwort ändern.

Die Server-Adresse wird beim Anmelden in der Desktop-Anwendung eingetragen.

## 3. Modulübersicht

| Modul | Inhalt |
|---|---|
| Dashboard | Kennzahlen: Patienten, Personal, Schichten heute, QM-Ziele; Finanzwerte nur für Geschäftsführung |
| Patientenakte | Stammdaten, Diagnosen, Notfallkontakte |
| Personal | Mitarbeiterstammdaten |
| Dienstplan | Schichten mit Von-/Bis-Datum, Zeiten und Schichtart |
| Dokumentation | Pflegeverläufe, Medikation, Hygiene, Beobachtungen – mit Vorlagen (Pflegeanamnese, Pflegebericht, Medikamentengabe, Hygienescheck, Wunddokumentation) |
| Abrechnung | Rechnungen mit Positionen, Steuersatz, Status und Pflichtangaben nach § 14 Abs. 4 UStG; Rechnungs- und Mahnungs-PDF |
| Qualitätsmanagement | Qualitätsziele & Maßnahmen, Checklisten & Audits, Berichte |
| Benutzer & Rechte | Benutzerverwaltung und einstellbare Rollenberechtigungen |

## 4. Datenschutz & Betrieb

- **DSGVO:** Zugriff über Rollen und individuelle Benutzerkonten steuern; inaktive Benutzer
  sofort sperren (Haken „Aktiv“ entfernen).
- **Aufbewahrung:** Dokumentation und Rechnungen bleiben in der PostgreSQL-Datenbank;
  regelmäßige Backups der Datenbank einrichten (`pg_dump`).
- **Netzwerk:** Für den produktiven Betrieb HTTPS verwenden und den Datenbankport nicht
  öffentlich ins Internet freizugeben.
