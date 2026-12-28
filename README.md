# PflegERP

ERP-System für ambulante Pflegedienste. Desktop-Anwendung mit lokalem
Backend und PostgreSQL-Datenbank.

## Überblick

PflegERP ist ein ERP für ambulante Pflegedienste mit Patientenakte, Personal und
Dienstplanung, Dokumentation, Abrechnung, Qualitätsmanagement, Berichten,
Backup und Desktop-Anwendung für Windows, Mac und Linux.

## Downloads (fertige Versionen)

Fertige Versionen stehen auf der [Release-Seite](https://github.com/diePrinznrolle/PflegERP/releases)
zum Einzel-Download bereit – pro Version **eine komplette ZIP und drei Installer**:

- **PflegERP-Komplett-2.3.2.zip** – Komplettpaket: entpacken und `start-windows.bat` (Windows) bzw.
  `start-mac-linux.sh` (macOS/Linux) ausführen. Server und App starten automatisch im Hintergrund,
  kein Installer und keine Setup.exe nötig.
- **PflegERP-Windows-Installer-2.3.2.zip** – Windows-Installer (Version steht im Dateinamen): entpacken,
  dann `PflegERP Setup 2.3.2.exe` ausführen. Der Server startet und stoppt automatisch mit der App;
  Updates lädt die App im Hintergrund herunter.
- **PflegERP-Mac-Installer-2.3.2.zip** – Mac-Installer (Apple Silicon M1 und neuer): entpacken, DMG öffnen und
  PflegERP in den Programme-Ordner ziehen. Beim ersten Start Rechtsklick → „Öffnen" (App ist nicht zertifiziert).
- **PflegERP-Linux-Installer-2.3.2.zip** – Linux-Installer (64-Bit): entpacken, dann die AppImage-Datei direkt ausführen.

Der automatische Hintergrund-Update-Download ist derzeit für die Windows-Installation aktiv;
auf Mac und Linux erscheint stattdessen der Hinweis mit Download-Link.

PDF-Dokumente lassen sich in der Desktop-Anwendung zuerst als Vorschau öffnen und anschließend
als PDF speichern. Beim Update auf 2.3.2 werden bestehende Verknüpfungen automatisch auf
`patient_id` umgestellt.

## Module

- **Dashboard** – Kennzahlen, Ampel und Geburtstage auf einen Blick
- **Patientenakte** – Stammdaten, Notfalldaten, Vitalwerte, Historie und Checklisten
- **Besucherprotokoll & Aktivitäten** – Besuche und Beschäftigungsangebote
- **Personal & Dienstplanung** – Mitarbeiterstammdaten, Urlaubssaldo und Schichtplanung
- **Pflegedokumentation** – Pflegeverläufe, Medikation, Hygiene, Beobachtungen
- **Nachrichten & Notizblock** – interne Nachrichten und persönliche Notizen
- **Abrechnung & Finanzen** – Rechnungen, Rechnungs- und Mahnungs-PDF mit Vorschau, zentrale Unternehmensdaten, Buchhaltungs-Export
- **Schlüssel & Zubehör** – Verwaltung von Schlüsseln und Geräten
- **Qualitätsmanagement** – Qualitätsziele & Maßnahmen, Checklisten & Audits, Berichte
- **Benutzer & Rechte** – Benutzer, Rollen und einstellbare Berechtigungen

## Architektur

- **Backend:** Node.js, Express, TypeScript, PostgreSQL (REST-API, Token-Sessions)
- **Desktop:** Electron (Windows, macOS, Linux), Vanilla-JS-Oberfläche

## Projektstruktur

- `backend/` – REST-API, Datenbankschema, Seed
- `desktop/` – Desktop-Anwendung
- `docs/` – Dokumentation und Installationsanleitung

## Schnellstart (Entwicklung)

### Lokal mit einem Kommando (ohne PostgreSQL-Installation)

`start-windows.bat` (Windows) bzw. `start-mac-linux.sh` (macOS/Linux) startet mit einem
Doppelklick **Server inklusive Datenbank und Desktop-Anwendung** automatisch – Details in
[docs/INSTALLATION.md](docs/INSTALLATION.md).

### Manuell

```bash
# Backend
cd backend
npm install
npm run build
npm run seed   # legt den ersten Admin-Benutzer an
npm start      # Port 3100 (PFLEGERP_PORT), Datenbank via DATABASE_URL

# Desktop (zweites Terminal)
cd desktop
npm install
npm start
```

## Dokumentation

Die vollständige Installationsanleitung für Server und Desktop-Anwendung befindet sich in
[docs/INSTALLATION.md](docs/INSTALLATION.md).
