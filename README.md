# 📖 Zauberbuch – DnD 5e Spell Library

Eine selbst gehostete Bibliothek für D&D-5e-Zauber: durchsuchen, filtern, als Fantasy-Karten ansehen
und im eigenen **Zauberbuch** sammeln. Zauber (inkl. Homebrew) werden zweisprachig (DE/EN) über eine
Verwaltungsoberfläche gepflegt. Die App ist nur nach Anmeldung nutzbar; Benutzer legt der Admin an. Läuft als einzelner Docker-Container – optimiert für **Unraid**.

- 🔎 Live-Suche über Name und Beschreibung, **sprachübergreifend** („Feuerball“ findet auch „Fireball“) – per Häkchen
  „Nur im Namen suchen“ auch ausschließlich in den Zaubernamen (DE und EN)
- 🎚️ Filter: Grad (Mehrfachauswahl), Schule, Klasse, Schadensart, Konzentration, Ritual, Komponenten, Zauberzeit,
  Quelle/Homebrew, nur Mein Zauberbuch – Sortierung nach Name, Grad, Schule; Filter stehen in der URL
- 🃏 Responsives Karten-Grid im Pergament-Stil, Akzentfarbe je Schule, Schaden/Heilung direkt auf der Karte
  (z. B. „8W6 Feuer“), Detail als Modal **und** unter `/spells/:slug`
- 📕 „Mein Zauberbuch“: persönliche Sammlung pro Benutzer (Herz auf der Karte, serverseitig gespeichert,
  optimistisches UI-Update) mit denselben Such- und Filterfunktionen
- 📜 **Charakterbogen**: beliebig viele Charaktere pro Benutzer im Aufbau des D&D-5e-Bogens (Charakter,
  Merkmale & Inventar, Hintergrund, Zauber) mit automatischer Berechnung, Autospeichern, Porträt/Symbol
  und Verknüpfung der Zauber mit der Bibliothek
- 📅 **Terminabstimmung** je Geschichte mit Festlegen, Infotafel-Beitrag und Erinnerung
- 🗒️ **Infotafel** pro Geschichte: Mitspieler halten wichtige Infos fest – mit Kategorien, Suche, Kommentaren,
  angehefteten Beiträgen, Ungelesen-Zähler und Papierkorb (siehe [Infotafel](#infotafel))
- ⚔️ **Kampfhilfe**: Initiative-Reihenfolge mit Runden und aktivem Zug, Spielercharaktere live aus den
  Charakterbögen (RK, LP mit Lebensbalken), Monster mit verdeckbaren Werten, Zustände (siehe [Kampfhilfe](#kampfhilfe))
- 👥 Server-Rollen **Benutzer**, **Moderator** und **Admin**, dazu **Rollen pro Geschichte** (Spieler / Dungeon Master)
  für Infotafel und Kampf (siehe [Rollen & Benutzer](#rollen--benutzer))
- 🎲 **Würfel**: Würfel-Symbol in der Kopfzeile öffnet den Würfelbecher – W4, W6, W8, W10, W12, W20 und W100 in
  beliebiger Anzahl, Modifikator, Vorteil/Nachteil für den W20 (verworfener Wurf durchgestrichen), Einzelwerte und
  Summe, Hinweis bei natürlicher 20 bzw. 1 und ein Verlauf der letzten 20 Würfe (Klick würfelt erneut; nur in diesem
  Browser gespeichert). Gewürfelt wird mit kryptografisch sicherem Zufall. Ist eine **Geschichte ausgewählt**, bietet
  der Würfelbecher die eigenen Charaktere dieser Geschichte an: Attributswürfe, Rettungswürfe, Fertigkeiten,
  Initiative, Angriffe samt Schaden (aus „Waffen & Angriffszauber“, z. B. „1W6 + 3“) und Zauberangriff setzen Würfel
  und Modifikator direkt aus dem Charakterbogen; Ergebnis, Verlauf und „In den Chat“ (als dieser Charakter) tragen die
  Bezeichnung mit.
  Mit aktiver Geschichte wählt man **„Nur für mich“**, **„Für die Gruppe“** oder **„Verdeckt (DM)“**: Gruppen- und
  verdeckte Würfe würfelt der **Server** (nicht fälschbar) und zeigt sie live unter „Würfe der Gruppe“ – verdeckte nur
  den DMs der Geschichte und dem Würfelnden.
- ⚡ **Live-Aktualisierung**: Infotafel, Chat, Glocke und Kampf erscheinen bei allen sofort, ohne Neuladen
- 💬 **Chat** je Geschichte: private Zweiergespräche (Spieler ↔ DM, Spieler ↔ Spieler) und selbst erstellte Gruppen
  (nur für ihre Mitglieder sichtbar) über die Sprechblase in der Kopfzeile – als Charakter schreiben, Würfe teilen, Nachrichten bearbeiten/löschen, Zähler für Ungelesenes
- 👑 **DM-Bereich**: Kampf, Ablauf, Karten, NPCs, Quests, Läden und Vorbereitung an einem Ort (siehe
  [DM-Bereich](#dm-bereich))
- 🧭 **Geschichten-Ansicht**: per Umschalter in der Kopfzeile führen Charakterbogen, Infotafel und Kampf direkt
  zur gewählten Geschichte
- 🔒 Ohne Anmeldung keine Daten – die Startseite ist der Login, es gibt keine Selbstregistrierung
- 🌍 DE/EN-Umschalter für Oberfläche **und** Zaubertexte (pro Benutzer gespeichert, Gäste im localStorage);
  fehlende Übersetzungen fallen auf die andere Sprache zurück (mit Hinweis-Badge)
- 🇬🇧 **Zweisprachige Inhalte**: Wiki, Gegenstands-Datenbank, magische Gegenstände, Quellen und Lebensstile haben wie die
  Zauber einen DE/EN-Umschalter; die mitgelieferte Grundausstattung (SRD) ist bereits ins Englische übersetzt
- 🌙 Dark-/Light-Mode
- 💾 **Automatische Sicherungen** nach Zeitplan mit Aufbewahrung, Download und Wiederherstellen per Klick, ohne
  Größengrenze; schlägt eine fehl, warnt die Glocke die Admins
- 🛠️ Verwaltung: Zauber anlegen/bearbeiten/duplizieren/löschen, Markdown-Editor mit Vorschau, DE/EN-Tabs,
  Zauberbücher aller Benutzer ansehen, JSON-Import (Vorschau + Dublettenprüfung) und -Export, Benutzerverwaltung
- 🔐 bcrypt, JWT im httpOnly-Cookie (SameSite=Lax) + CSRF-Header, Rate-Limiting, helmet
- 🐳 Multi-Stage-Dockerfile, PUID/PGID/UMASK, automatische Migrationen mit DB-Sicherung, Healthcheck

---

## Inhalt

1. [Schnellstart (docker compose)](#schnellstart-docker-compose)
2. [Installation auf Unraid](#installation-auf-unraid)
3. [Rollen & Benutzer](#rollen--benutzer)
   - [Einrichtungs-Assistent](#einrichtungs-assistent)
   - [Infotafel](#infotafel)
   - [Kampfhilfe](#kampfhilfe)
   - [Papierkorb](#papierkorb)
   - [Schnellsuche](#schnellsuche)
4. [Umgebungsvariablen](#umgebungsvariablen)
5. [Daten, Backup & Wiederherstellung](#daten-backup--wiederherstellung)
   - [Zweisprachige Inhalte](#zweisprachige-inhalte-deen)
6. [Reverse Proxy](#reverse-proxy-nginx-proxy-manager--swag)
   - [Live-Aktualisierung](#live-aktualisierung)
7. [JSON-Importformat](#json-importformat)
8. [REST-API](#rest-api)
9. [Lokale Entwicklung ohne Docker](#lokale-entwicklung-ohne-docker)
10. [Tests](#tests)
11. [Image bauen & veröffentlichen](#image-bauen--veröffentlichen)
12. [Projektstruktur](#projektstruktur)

---

## Schnellstart (docker compose)

```bash
git clone https://github.com/JNDMNK/zauberbuch.git
cd zauberbuch
cp .env.example .env        # Admin-Passwort und DATA_PATH anpassen!
docker compose up -d
```

Danach ist die App unter **http://SERVER-IP:8080/** erreichbar – die Startseite ist der Login.
Mit `ADMIN_USERNAME` / `ADMIN_PASSWORD` anmelden; unter **Verwaltung → Benutzer** legst du weitere
Benutzer an.

Standardmäßig baut `docker compose` das Image lokal. Um das fertige Image aus der GitHub Container
Registry zu verwenden, in der `.env` `ZAUBERBUCH_IMAGE=ghcr.io/jndmnk/zauberbuch:latest` setzen und
`docker compose pull && docker compose up -d` ausführen.

> Außerhalb von Unraid in der `.env` z. B. `DATA_PATH=./data` setzen.

## Installation auf Unraid

### Variante A: Docker-Template (empfohlen)

1. Sicherstellen, dass das Image `ghcr.io/jndmnk/zauberbuch` veröffentlicht und öffentlich ist
   (siehe [Image bauen & veröffentlichen](#image-bauen--veröffentlichen)).
2. Template auf den Unraid-USB-Stick kopieren:
   ```bash
   cp zauberbuch.xml /boot/config/plugins/dockerMan/templates-user/my-zauberbuch.xml
   ```
3. In der Unraid-Oberfläche **Docker → Add Container → Template: Zauberbuch** wählen,
   **Admin-Passwort** setzen und **Apply** klicken.
4. Über das Container-Icon → **WebUI** öffnen.

Die Daten liegen unter `/mnt/user/appdata/zauberbuch`. Die App läuft als `nobody:users` (99:100).

### Variante B: Docker Compose Manager

Mit dem Plugin „Docker Compose Manager“ einen neuen Stack anlegen, den Inhalt von
`docker-compose.yml` einfügen und unter „Edit Stack → ENV File“ die Werte aus `.env.example`
setzen (mindestens `ZAUBERBUCH_IMAGE` und `ADMIN_PASSWORD`). Dann **Compose Up**.

**Icon in der Docker-Übersicht:** Das Template bringt das Zauberbuch-Icon mit. Zusätzlich trägt das Image die Labels
`net.unraid.docker.icon` und `net.unraid.docker.webui` (ebenso die `docker-compose.yml`) – so zeigt Unraid Icon und
WebUI-Link auch bei Containern, die ohne Template (Compose oder „Add Container“) angelegt wurden. Fehlt das Icon nach
dem Update noch, einmal **Check for Updates** bzw. den Container neu erstellen; Unraid speichert Icons zwischen.

## Rollen & Benutzer

Die **Verwaltung** erreichst du über das Benutzermenü oben rechts (auf dem Handy über das ☰-Menü). „Alle Zauber“
und „Mein Zauberbuch“ liegen im Aufklappmenü **Zauber** – für Moderator und Admin dort zusätzlich
**„Zauberbücher der Spieler“**. Die Charakterbögen der anderen Spieler sehen Moderator und Admin (sowie der
Dungeon Master einer Geschichte die Bögen seiner Geschichte) auf der Seite **Charakterbogen** unter
„Charakterbögen weiterer Spieler“ (nur lesend).

Es gibt zwei Ebenen von Rechten:

- **Server-Rolle** (Verwaltung → Benutzer): **Benutzer**, **Moderator** (früher „Dungeon Master“) und **Admin**.
  Sie regelt Zauber, Zauberbücher, alle Charakterbögen und die Verwaltung.
- **Rolle pro Geschichte** (Verwaltung → Geschichten): **Spieler** oder **Dungeon Master**. Sie allein regelt, was
  jemand auf **Infotafel und Kampf** sieht und darf – auch für Moderatoren. Ein normaler Benutzer kann also in einer
  Geschichte Dungeon Master und in einer anderen Spieler sein. Der **Admin** hat in allen Geschichten DM-Rechte,
  außer er ist dort als Spieler eingetragen.

Unter **Mein Konto** (Benutzermenü) stellt jeder seine Sprache ein, ändert sein Passwort und lädt ein **Profilbild**
hoch (wird quadratisch zugeschnitten und auf 256 px verkleinert; entfernbar). Es erscheint im Benutzermenü und im Chat.

Ohne Anmeldung sind keine Daten sichtbar – weder in der Oberfläche noch über die API. Eine
Selbstregistrierung gibt es nicht: Benutzer legt der Admin unter **Verwaltung → Benutzer → Neuer Benutzer**
an (Benutzername, optional E-Mail, Passwort, Rolle). Dort kann er auch Rollen ändern, das Zusatzrecht
„Zauber bearbeiten“ vergeben, Passwörter neu
setzen (der Benutzer wird dabei auf allen Geräten abgemeldet) und Benutzer löschen.

| Recht (Server-Rolle) | Benutzer | Moderator | Admin |
|---|:---:|:---:|:---:|
| Zauber suchen, filtern, ansehen | ✔ | ✔ | ✔ |
| Eigenes Zauberbuch („Mein Zauberbuch“) führen | ✔ | ✔ | ✔ |
| Zauber anlegen, bearbeiten, duplizieren | (✔)¹ | ✔ | ✔ |
| Zauber löschen | – | ✔ | ✔ |
| Zauberbücher aller Benutzer ansehen | – | ✔ | ✔ |
| Eigene Charakterbögen anlegen und bearbeiten (inkl. Einstellungen: Geschichte, Mitbearbeiter) | ✔ | ✔ | ✔ |
| Geteilte Charakterbögen bearbeiten (als Mitbearbeiter) | ✔ | ✔ | ✔ |
| Einstellungen fremder Bögen ändern (Geschichte, Mitbearbeiter) | (✔)² | ✔ | ✔ |
| Charakterbögen aller Benutzer ansehen (nur lesen) | (✔)² | ✔ | ✔ |
| Geschichten anlegen, bearbeiten, Rollen vergeben, archivieren (Verwaltung → Geschichten) | – | ✔ | ✔ |
| Geschichten löschen, Papierkorb der Infotafel (wiederherstellen) | – | – | ✔ |
| JSON-Import und -Export (Zauber, Benutzer, Charakterbögen, Infotafel) | – | – | ✔ |
| Benutzer anlegen, Rollen ändern, Passwörter setzen, löschen | – | – | ✔ |

² Als Dungeon Master einer Geschichte: für die Bögen, die dieser Geschichte zugeordnet sind.

| Recht (Rolle in der Geschichte) | Spieler | Dungeon Master |
|---|:---:|:---:|
| Infotafel lesen, Beiträge und Kommentare schreiben, eigene bearbeiten/löschen | ✔ | ✔ |
| Fremde Beiträge/Kommentare bearbeiten und löschen, anheften | – | ✔ |
| Kämpfe ansehen (verdeckte Monsterwerte nur als grober Zustand) | ✔ | ✔ |
| Kämpfe führen (anlegen, Teilnehmer, Initiative, Monster, Zustände, verdeckte Werte) | – | ✔ |
| Spieler-Monster-Datenbank der Geschichte bearbeiten | ✔ | nur lesen |
| DM-Monster-Datenbank nutzen | – | ✔ |
| Charakterbögen der Geschichte lesen und deren Einstellungen ändern | – | ✔ |

Ohne Eintrag ist eine Geschichte (mit Infotafel und Kämpfen) unsichtbar.

¹ Nur mit dem Zusatzrecht **„Zauber bearbeiten“**, das der Admin pro Benutzer unter **Verwaltung → Benutzer**
per Häkchen vergibt (auch direkt beim Anlegen). Der Benutzer behält ansonsten seine Rechte: In der Verwaltung
sieht er nur den Reiter **Zauber**, kann aber nicht löschen und keine fremden Zauberbücher oder Charakterbögen
ansehen. Das Recht wird beim Benutzer-Export/-Import mitgenommen.

Der erste Admin wird beim Start aus `ADMIN_USERNAME`/`ADMIN_PASSWORD` angelegt. Der letzte Admin
kann weder herabgestuft noch gelöscht werden.

## Charakterbogen

Unter **Charakterbogen** legt jeder Benutzer beliebig viele Charaktere an (bis zu 50). 
**Assistent für neue Charaktere** („Neuer Charakter (Assistent)“, daneben weiterhin „Leerer Bogen“): führt in
neun Schritten (zehn bei Klassen, die schon auf Stufe 1 zaubern) zu einem fertig ausgefüllten Bogen der Stufe 1 – **Geschichte** (eigene Geschichten oder „Ohne
Geschichte“; die aktive Geschichte ist vorausgewählt, der Charakter wird ihr direkt zugeordnet, und es gelten ihre
Quellen und Sprachen – Sprachen des Volks, die es in der Geschichte nicht gibt, werden mit Hinweis weggelassen) → Name → **Volk** (mit Unterart) → **Klasse** (mit
Unterklasse, wenn sie schon auf Stufe 1 gewählt wird, z. B. Klerikerdomäne) → **Hintergrund** (optional) →
**Attributswerte** (Standardreihe 15/14/13/12/10/8, Punktekauf mit 27 Punkten oder Würfeln 4W6/eigene Werte;
Erhöhung wahlweise nach Volk – Regeln 2014, inkl. „zwei weitere deiner Wahl“ – oder nach Hintergrund – Regeln
2024, +2/+1 oder +1/+1/+1) → **Fertigkeiten, Sprachen, Werkzeuge** (Klassenwahl „Zwei aus …“, feste Fertigkeiten des
Hintergrunds, Sprachen und Werkzeuge „deiner Wahl“ aus Wiki bzw. Gegenstands-Datenbank) → **Zauber** (siehe „Zauber wählen“) → **Ausrüstung** →
**Zusammenfassung**. Im Schritt **Ausrüstung** wird die Startausrüstung von Klasse und Hintergrund aus dem Wiki-Text
erkannt: Auswahlen erscheinen als Optionen – in einer Zeile („(a) … oder (b) …“, „a) … oder b) …“, „A: … B: …“,
„Rapier oder Kurzschwert“) oder untereinander („A) Rapier“ / „B) Kurzschwert“, auch als verschachtelte bzw.
nummerierte Liste; Einleitungen wie „Wähle eins:“ werden übersprungen), Platzhalter wie „eine einfache Waffe“, „zwei
Kriegswaffen“ oder „ein anderes Musikinstrument“ als Auswahlliste aus der Gegenstands-Datenbank. Gegenstände kommen mit
Anzahl ins **Inventar** – erkannte Einträge verknüpft mit Gewicht und Karte (auch Plurale und Munition, z. B. „zwei
Handäxte“ → 2× Beil, „20 Pfeile“ → Pfeile (20)), übrige als Text. Ausrüstungspakete (Entdecker-, Gewölbe-,
Einbrecher-, Priester-, Diplomaten-, Unterhaltungs-, Gelehrtenausrüstung) werden auf Wunsch nach SRD in ihre Teile
ausgepackt, Startgold („Ein Beutel mit 15 GM“) geht in die Münzen, und Werkzeuge mit Übung (z. B. Diebeswerkzeug) landen
zusätzlich als Gegenstand im Inventar. Alle
Angaben kommen aus dem Wiki; übernommen werden Volk/Klasse/Hintergrund, Größe, Attribute, Rettungswürfe,
Fertigkeiten, Rüstungs- und Waffenübung, TP-Maximum (Trefferwürfel + KON), Trefferwürfel, RK ohne Rüstung,
Bewegungsrate, Sprachen, Werkzeuge, Volks- und Klassenmerkmale der Stufe 1, Hintergrundmerkmal und -talent,
Startausrüstung (Inventar und Münzen, wahlweise nur als Text), Zauberattribut und Zauberplätze sowie auf Wunsch zufällige Persönlichkeitsmerkmale aus
den Tabellen des Hintergrunds.

**Stufenaufstieg** (ein Hinweis unter den Erfahrungspunkten, sobald sie für die nächste Stufe reichen: „Genug
Erfahrung für Stufe 2! – Stufenaufstieg auf Stufe 2“; reichen sie für mehrere Stufen, wird Stufe für Stufe
aufgestiegen und angezeigt, wie viele noch folgen). **EP oder Meilensteine**
stellt der Dungeon Master pro Geschichte ein (Verwaltung → Geschichten → „Stufenaufstieg“, Standard: EP); die Wahl gilt
für alle Charaktere der Geschichte. Bei **Meilensteinen** zeigt der Bogen keine EP, Kämpfe und Quests vergeben keine, und
der DM gibt mit „Stufe geben“ (DM-Bereich oder nach einem Kampf) allen Charakteren gemeinsam eine Stufe:
Bei den Spielern öffnet sich der Stufenaufstieg, dazu kommt eine Benachrichtigung. Noch nicht genutzte Freigaben bleiben
erhalten und lassen sich zurücknehmen. Für Nachzügler gibt es am einzelnen Bogen „Meilenstein-Aufstieg auf Stufe …
freigeben“. Bereits eingetragene EP bleiben beim Umstellen gespeichert. Der Dialog erkennt
Klasse und Unterklasse aus „Klasse & Stufe“ (Wiki) und zeigt Schritt für Schritt, was sich ändert –
**Trefferpunkte** (Durchschnitt, Würfeln oder eigener Wert, jeweils + KON), Trefferwürfel, die **neuen Klassen- und
Unterklassenmerkmale** der Stufe aus dem Wiki, die **Wahl der Unterklasse** auf der passenden Stufe (z. B. Magier 2,
Barbar 3), die **Attributswerterhöhung** (+2 / +1+1, max. 20) oder ein **Talent** auf den Stufen, für die das Wiki
eine Attributswerterhöhung vorsieht (eine höhere Konstitution erhöht die TP rückwirkend), **Zauberplätze** nach den
SRD-Tabellen (Voll-, Halbzauberer, Paktmagie), Übungsbonus und EP für die nächste Stufe. Neue Merkmale werden an „Klassenmerkmale“ angehängt, ein Talent an
„Weitere Merkmale“.

**Zauber wählen:** Assistent und Stufenaufstieg bieten die Zauber der Klasse aus der Zauberbibliothek an (in einer
Geschichte nur aus deren Quellen), nach Grad sortiert, mit Suche und Beschreibung (ⓘ). Wählbar sind nur Grade, für die
die Klasse auf ihrer Stufe Zauberplätze hat, und höchstens so viele Zauber, wie nach SRD erlaubt sind:

- **Barde, Zauberer, Hexenmeister, Waldläufer:** bekannte Zauber. Beim Aufstieg lässt sich zusätzlich **ein** bekannter
  Zauber austauschen. Barden ab Stufe 10 können „Auch Zauber anderer Klassen“ einblenden (Magische Geheimnisse).
- **Kleriker, Druide, Paladin, Magieschmied:** vorbereitete Zauber (Attributsmodifikator + Stufe bzw. halbe Stufe). Steht
  ein Zauber schon unvorbereitet im Bogen, wird er vorbereitet statt doppelt eingetragen.
- **Magier:** sechs Zauber im Zauberbuch, je Stufe zwei weitere, und daraus die vorbereiteten.
- **Eigene Klassen:** keine feste Anzahl, es gelten ihre Zauberlisten, Zauberplätze und Zaubertricks aus dem Wiki.

Zaubertricks kommen nach der Klassentabelle hinzu. Beim Aufstieg zählt, was schon im Bogen steht (ohne Bonuszauber); wer
früher weniger gewählt hat, kann es nachholen. Bei mehreren zauberwirkenden Klassen zählt nur der Zuwachs der
aufsteigenden Klasse. Die Wahl ist freiwillig: Fehlende Zauber lassen sich später im Reiter „Zauber“ ergänzen, ebenso
Bonuszauber und das Mystische Arkanum des Hexenmeisters.

**Multiclassing:** Oben im Dialog wählst du, **welche Klasse aufsteigt** – eine vorhandene oder „Neue Klasse
hinzunehmen“. „Klasse & Stufe“ enthält dann alle Klassen, z. B. „Kleriker (Domäne des Lebens) 4 / Magier 1“
(getrennt mit „/“; die Gesamtstufe steht unter „Stufe“). Beim Hinzunehmen prüft der Dialog die **Voraussetzungen nach
SRD** (z. B. Magier: Intelligenz 13; die bisherigen Klassen müssen ihre ebenfalls erfüllen) – fehlen sie, lässt sich
der Aufstieg nur mit „Trotzdem hinzunehmen“ (Hausregel) übernehmen. Die neue Klasse bringt nur die
**Multiclassing-Übungen** mit (z. B. Kleriker: leichte und mittelschwere Rüstung, Schilde – werden angehakt; Wahl-Übungen
wie „eine Fertigkeit“ landen als Hinweis in den Klassenmerkmalen). Merkmale, Unterklasse und Attributswerterhöhung
richten sich nach der **Klassenstufe**, Übungsbonus und EP nach der Gesamtstufe. Trefferpunkte und Trefferwürfel
kommen von der aufsteigenden Klasse („3W8 + 1W6“). **Zauberplätze:** Eine einzelne zauberwirkende Klasse nutzt ihre
eigene Tabelle; mehrere addieren ihre Zauberwirkerstufen (Vollzauberer ganz, Paladin/Waldläufer halb, Arkaner
Betrüger/Eldritch-Ritter ein Drittel, jeweils abgerundet) und nutzen die Tabelle des Vollzauberers, Paktmagie kommt
hinzu.

Der Bogen ist wie der D&D-5e-Charakterbogen in vier Reiter gegliedert:

| Reiter | Inhalt |
|---|---|
| **Charakter** | Klasse & Stufe, Hintergrund, Volk, EP · Attribute · Inspiration, Übungsbonus · Rettungswürfe und Fertigkeiten (Kreis anklicken: nicht geübt → geübt → Expertise) · RK, Initiative, Bewegungsrate · Trefferpunkte, Trefferwürfel, Todesrettungswürfe · **Kurze/Lange Rast** · **Ressourcen** · Angriffe · Persönlichkeit · Übungen & Sprachen · Klassenmerkmale |
| **Merkmale & Inventar** | Volksmerkmale, Sinne, Lebensstil, Hoch-/Weitsprung, Feinde, weitere Merkmale · Inventar mit Teilgewicht, eingestimmte Gegenstände, Münzen, Traglast |
| **Hintergrund** | Alter, Glaube, Größe, Gewicht, Gesinnung, Aussehen … · Porträt und Symbol (Bild-Upload) · Verbündete, Aussehen, Hintergrundgeschichte, zusätzliche Ausrüstung, Werdegang |
| **Notizen** | Persönliche Notizen wie auf der Infotafel: Titel, Kategorie (Allgemein, Auftrag, Person, Ort, Wissen & Geheimnisse, Beute, Erledigen), formatierter Text mit Querverweisen, anpinnen, Suche und Filter. Privat für Besitzer und Mitbearbeiter; einzelne Notizen lassen sich „für den DM sichtbar“ machen – der DM der Geschichte (und Admin/Moderator) liest dann nur diese, ohne sie ändern zu können. Nicht im Druck, in der Gesamtsicherung enthalten |
| **Zauber** | Zauberwirkende Klasse und Attribut · Zauberplätze je Grad (verbrauchte Plätze anklickbar, „lange Rast“ setzt zurück) · Zauberlisten mit „vorbereitet“, Namensvorschlägen aus der Bibliothek, Link zur Zauberbeschreibung und Übernahme aus „Mein Zauberbuch“ |

**Automatisch berechnet** werden die benötigten Erfahrungspunkte für die nächste Stufe (laut Spielerhandbuch;
reichen die EP für einen Stufenaufstieg, bietet der Bogen an, die Stufe zu erhöhen), Attributsmodifikatoren,
Übungsbonus (aus der Gesamtstufe, überschreibbar),
Rettungswürfe, Fertigkeiten, passive Wahrnehmung, Initiative, Angriffsbonus, Zauber-Rettungswurf-SG und
-Angriffsbonus, Sprungweiten, Gewichte (50 Münzen = 1 lb) und Traglastgrenzen.

Änderungen werden automatisch gespeichert (kurz nach der letzten Eingabe sowie beim Verlassen der Seite).
Bilder (JPG, PNG, WebP, GIF; iPhone-Fotos wandelt das Gerät beim Auswählen um) werden im Browser verkleinert
(Porträt max. 700 px, Symbol max. 500 px, Drehung aus den Kamera-Daten wird übernommen) und mit dem Bogen
gespeichert – Fotos als JPEG, Bilder mit transparentem Hintergrund (z. B. Wappen) als PNG. Admin und Moderator sehen alle
Bögen auf der Seite **Charakterbogen** unter „Charakterbögen weiterer Spieler“ – nur lesend. Der Bogen lässt sich über das Drucker-Symbol drucken.

### Waffenangriffe würfeln

In der Angriffstabelle des Charakterbogens hat jede Zeile neben dem Angriffsbonus einen **Würfel-Knopf**. Er zeigt
Angriff (1W20 + Bonus) und Schaden und würfelt beides auf einmal, wahlweise mit **Vorteil** oder **Nachteil**; „Nur
Schaden“ für Angriffe, die automatisch treffen. Eine **natürliche 20** ist ein kritischer Treffer (Schadenswürfel
doppelt), eine **natürliche 1** verfehlt. Das Schadensfeld versteht z. B. „1W8 + 3“, „2d6“ oder „1W6 + 1W4 + mod“;
steht dort nur ein Würfel, kommt der Attributsmodifikator automatisch dazu. In einer Geschichte landen die Würfe im
gemeinsamen Würfelverlauf.

**Munition:** Unter jedem Angriff lässt sich ein Inventar-Eintrag als Munition wählen (z. B. „Pfeile“). Jeder
Angriffswurf zieht einen Schuss ab; ist nichts mehr da, wird nicht gewürfelt. Verschossene Munition wird gemerkt –
nach dem Kampf holt „Hälfte einsammeln“ (wie im SRD) die Hälfte zurück ins Inventar.

### Begleiter und Tiergestalt

Der Reiter **Begleiter** im Charakterbogen führt Tiergefährten, Vertraute, Reittiere und Beschworenes mit eigenen
Werten (RK, LP, Bewegung, Attribute, Angriffe mit Würfel-Knopf). Als Vorlage stehen Tiere aus dem SRD 5.1 bereit
(Wolf, Rabe, Eule, Reitpferd, Braunbär …); alle Werte lassen sich anpassen.

Mit **„Kämpft mit“** betritt ein Begleiter jeden Kampf zusammen mit seinem Charakter, siehe
[Begleiter im Kampf](#begleiter-im-kampf).

Druiden sehen dort zusätzlich die **Tiergestalt**: Die Auswahl zeigt nur Tiere, die zur Stufe passen (Stufe 2 bis
HG 1/4 ohne Fliegen/Schwimmen, Stufe 4 bis HG 1/2 ohne Fliegen, ab Stufe 8 HG 1; Zirkel des Mondes höher). „Verwandeln“
verbraucht eine Anwendung der Ressource „Tiergestalt“ und übernimmt RK, LP, STÄ/GES/KON und Angriffe der Gestalt.
Schaden geht – auch in der Kampfhilfe – zuerst auf die LP der Gestalt; fällt sie auf 0, verwandelt sich der Charakter
zurück und der übrige Schaden trifft seine normalen LP. In der Kampfhilfe zeigt ein Abzeichen die aktive Gestalt.

### Zauber wirken und Konzentration

Im Reiter **Zauber** hat jeder Zauber einen Knopf **„Wirken“** (✨). Der Dialog schlägt den niedrigsten freien
Zauberplatz vor; höhere Grade lassen sich wählen (Hochstufen), Grade ohne freie Plätze sind gesperrt. Rituale (laut
Zauberbibliothek) lassen sich **ohne Platz** als Ritual wirken, Zaubertricks verbrauchen nie einen Platz.

**Zauberangriffe:** Steht in der Beschreibung „Fernkampf-Zauberangriff“ bzw. „Nahkampf-Zauberangriff“ (englisch
„ranged/melee spell attack“), würfelt „Wirken & würfeln“ gleich den **Angriff** (W20 + Zauberangriffsbonus, wahlweise
mit Vorteil/Nachteil) und bei einem Treffer den **Schaden**. Der Schaden berücksichtigt den Bonus „mod“, das
**Hochstufen** (zusätzliche Würfel aus „Auf höheren Graden“, z. B. „1W8 für jeden Grad über dem 1.“), die
**Zaubertrick-Skalierung** nach Charakterstufe (×2 ab Stufe 5, ×3 ab 11, ×4 ab 17) und verdoppelt die Würfel bei einer
natürlichen 20; bei einer 1 wird kein Schaden gewürfelt. Bei anderen Zaubern mit Schaden oder Heilung kann der Wurf
optional angehakt werden. Gehört der Bogen zu einer Geschichte, landen die Würfe im **gemeinsamen Würfelverlauf**.

**Vorbereitete und bekannte Zauber:** Oben im Zauber-Reiter steht nach SRD, wie viele Zauber erlaubt sind –
„Vorbereitet: 5 von 7“ bei Kleriker, Druide, Magier (Attributsmodifikator + Stufe) sowie Paladin und Magieschmied
(Modifikator + halbe Stufe), „Bekannte Zauber: 6 von 6“ bei Barde, Zauberer, Hexenmeister und Waldläufer, dazu die
Zaubertricks. Sind es mehr, wird der Hinweis rot. Grundlage sind die Zauberklasse („Klasse (Zauberwirken)“ bzw. die
Klasse in „Klasse & Stufe“), deren **Klassenstufe** (auch bei Multiclassing) und das Zauberattribut – das Volk spielt
keine Rolle. Zauber aus anderen Quellen (Volk, Domäne, Schwur, Talent …) markiert man mit ⊕ als **Bonuszauber**: Sie
zählen nicht mit, gelten als immer vorbereitet und stehen gesondert im Zähler („+ 2 Bonuszauber“).

**Zauberkarten drucken:** Im Zauber-Reiter („Zauberkarten drucken“, wahlweise „nur vorbereitete“) und in **Mein
Zauberbuch** („Als Karten drucken“) entstehen Karten im **Spielkartenformat 63 × 88 mm**, 9 je A4-Seite: Name, Grad und
Schule, K/R für Konzentration und Ritual, Zeitaufwand, Reichweite, Komponenten (mit Material), Wirkungsdauer,
Beschreibung und „Auf höheren Graden“. Die Schrift wird automatisch kleiner, bis der Text passt; sehr lange Zauber
bekommen eine doppelt breite Karte, was dann immer noch nicht passt, wird am Bildschirm rot markiert. Sprache (DE/EN)
und Schnittlinien sind wählbar; Zauber ohne Verknüpfung zur Zauberbibliothek erscheinen nur mit Name und Grad. Beim
Drucken 100 % Skalierung wählen.

Bei **Konzentrationszaubern** (laut Zauberbibliothek, markiert mit „K“) merkt sich der
Bogen die Konzentration und zeigt sie oben im Zauber-Reiter und auf der Hauptseite – mit „Beenden“. Ein neuer
Konzentrationszauber beendet den alten, die lange Rast ebenso. **Sinken die Lebenspunkte**, nennt der Bogen den
Rettungswurf auf Konstitution (SG 10 oder halber Schaden); bei 0 LP endet die Konzentration automatisch. In der
**Kampfhilfe** erscheint sie als Zustand „Konzentration“ mit dem Zaubernamen; entfernt der DM sie dort, endet sie
auch im Bogen.

### Inspiration vom DM

Der DM der Geschichte gibt **Inspiration** mit einem Klick: in der Kampfansicht über den ⭐-Knopf auf der Karte eines
Spielercharakters oder oben am Bogen („Inspiration geben/entziehen“), optional mit Grund („tolles Rollenspiel“). Der
Spieler wird benachrichtigt, sein offener Bogen zeigt das Häkchen sofort, im laufenden Kampf erscheint ein Eintrag im
Protokoll. Alle sehen auf der Kampfkarte, wer Inspiration hat; einsetzen kann sie der Spieler wie gewohnt selbst.

### Versionen des Charakterbogens

Über das Uhr-Symbol oben am Bogen (für Besitzer und Mitbearbeiter) öffnen sich die **Versionen**: Der Bogen sichert
seinen Stand automatisch **höchstens alle 30 Minuten** (die letzten 50), dazu kommen **von Hand gesicherte** Fassungen
mit Beschreibung („vor dem Stufenaufstieg“), die bleiben, bis man sie löscht. **Vergleichen** zeigt die Unterschiede zum
aktuellen Stand (Stufe, EP, Attribute, TP, RK, Trefferwürfel, Münzen, Inventar und Zauber neu/weg, Merkmale);
**Wiederherstellen** setzt den Bogen auf die Fassung zurück und sichert den aktuellen Stand vorher.

### Rast und Ressourcen

- **Ressourcen** (Reiter „Charakter“ unter den Trefferwürfeln): z. B. Ki-Punkte, Kampfrausch oder eigene Zähler mit
  Name, Maximum und „Zurücksetzen bei“ (kurze Rast, lange Rast, nie). Bis 12 Punkte als anklickbare Kreise, darüber
  als Zähler. **„Aus der Klasse“** schlägt die Ressourcen der erkannten Klasse und Stufe nach SRD vor (Kampfrausch,
  Bardische Inspiration, Göttliche Macht fokussieren, Tiergestalt, Zweite Luft, Tatendrang, Ki, Handauflegen,
  Zauberpunkte, Arkane Erholung).
- **Kurze Rast:** Trefferwürfel einzeln ausgeben (gewürfelt wird im Dialog; je Würfel Ergebnis + KON-Modifikator),
  Ressourcen „kurze Rast“ werden wieder voll; Hexenmeister erhalten ihre Zauberplätze zurück.
- **Lange Rast:** Trefferpunkte voll, temporäre TP und Todesrettungswürfe zurückgesetzt, die Hälfte der
  Trefferwürfel (mindestens 1) zurück, alle Zauberplätze und alle Ressourcen mit kurzer oder langer Rast wieder voll.
- **Gemischte Trefferwürfel (Multiclassing):** Steht unter „Trefferwürfel gesamt“ z. B. „3W10 + 2W8“, zeigt die kurze
  Rast je Würfelart einen eigenen Knopf mit dem Vorrat („2/3 W10 · 0/2 W8“) – man wählt also, welchen Würfel man
  ausgibt. „Verbleibend“ wird dann je Art gespeichert („2W10 + 1W8“); eine einfache Zahl gilt weiter (große Würfel
  zählen zuerst). Die lange Rast gibt zuerst die großen Würfel zurück.
- **Ladungen** magischer Gegenstände kommen bei der Rast zurück, wie es am [Gegenstand](#magische-gegenstände) steht; den
  Wurf (z. B. 1W6+1) macht die App. Das gilt auch für „Lange Rast für alle“.
- Danach fasst ein Hinweis zusammen, was sich geändert hat.
- **Lange Rast für alle (DM):** Der Knopf steht im DM-Bereich im **Überblick** bei der Gruppe und im
  [Kampagnenkalender](#kampagnenkalender). Der Dialog zeigt je Charakter, was er zurückbekommt; wer nicht mitrastet,
  wird abgewählt (Charaktere mit drei gescheiterten Todesrettungswürfen sind es schon). **„Rasten“** füllt die
  angekreuzten Bögen wie die lange Rast im Bogen auf, beendet ihre Effekte bis zur Rast und lässt 8 Stunden vergehen.
  Offene Bögen ziehen sofort nach, die Spieler bekommen eine Meldung in der Glocke. Der Stand davor liegt als Fassung
  „vor Gruppen-Rast“ in den [Versionen](#versionen-des-charakterbogens) des Bogens (die letzten 10).

### Laufende Effekte

Was außerhalb des Kampfes weiterläuft (Magierrüstung, Segen, Trank, Fluch), steht auf dem Bogen im Kasten **„Laufende
Effekte“** und beim DM auf dem [DM-Bildschirm](#dm-bildschirm):

- **Ende nach Zeit:** Dauer in Stunden oder Tagen der Spielwelt. Sie läuft mit dem
  [Kampagnenkalender](#kampagnenkalender) ab, auch an Reisetagen; stellt der DM die Zeit zur Korrektur zurück, läuft der
  Effekt wieder. Wird der Kalender zum ersten Mal eingestellt oder umgebaut, bleibt die Restdauer.
- **Ende bei Rast:** bei kurzer oder erst bei langer Rast, über die Rast-Knöpfe im Bogen oder die „lange Rast für
  alle“ des DMs. Ohne beides bleibt der Effekt, bis ihn jemand beendet.
- **Aus Zaubern:** Beim Wirken eines Zaubers ab einer Stunde Dauer (ohne Konzentration) trägt der Dialog den Effekt mit
  der passenden Dauer ein. Den Haken wegnehmen, wenn der Zauber jemand anderem gilt.
- **DM:** Auf dem DM-Bildschirm Effekte für einen oder mehrere Charaktere eintragen, auch **verdeckt**: Den Spielern
  bleibt ein solcher Fluch verborgen, bis der DM ihn aufdeckt. Vom DM Eingetragenes kann nur der DM beenden.

Endet ein Effekt, meldet es die Glocke dem Besitzer des Bogens, bei verdeckten nur dem DM. Werte wie die RK ändert die
App nicht von selbst; dafür ist die Notiz am Effekt da („RK 13 + GES“).

### Lebensstil & tägliche Kosten

Der **Lebensstil** wird im Bogen (Seite „Merkmale & Inventar“) aus einer Liste gewählt, die **täglichen Kosten**
kommen automatisch aus einer Tabelle:

- Ohne Geschichte gelten die Standardwerte aus dem Spielerhandbuch: Jämmerlich —, Ärmlich 1 SM, Schlecht 2 SM,
  Einfach 1 GM, Komfortabel 2 GM, Wohlhabend 4 GM, Edel 10 GM min.
- Jede **neue Geschichte** startet mit diesen Standardwerten. Unter **Verwaltung → Geschichten → Geschichte
  bearbeiten** lassen sich Namen und Kosten anpassen, Lebensstile hinzufügen oder entfernen („Standardwerte“ setzt
  zurück).
- Ist ein Bogen einer Geschichte zugeordnet, gelten **deren** Werte. Ändert der DM die Kosten, zeigen alle Bögen der
  Geschichte sofort die neuen Werte.
- Ein früher frei eingetragener Lebensstil, den es in der Tabelle nicht gibt, bleibt erhalten und behält seine
  Kosten.

### Sprachen und Werkzeuge & andere

Im Kasten **„Übung und Sprachen“** auf Seite 1 werden **Sprachen** und **Werkzeuge & andere** je Eintrag aus einer
Liste gewählt; **„+ Weitere hinzufügen“** ergänzt eine Zeile, **×** entfernt sie. Bereits gewählte Einträge sind in den
anderen Zeilen gesperrt.

- **Sprachen kommen aus dem Wiki** (Reiter „Sprachen“, Standard-Datenbank, vorbefüllt mit den 16 SRD-Sprachen samt Art,
  typischen Sprechern und Schrift). Neue Geschichten starten mit allen Wiki-Sprachen; unter **Verwaltung →
  Geschichten → Geschichte bearbeiten → Sprachen** werden Wiki-Sprachen an-/abgewählt und eigene ergänzt („Alle aus dem
  Wiki“ setzt zurück). Bögen einer Geschichte sehen deren Sprachen, Bögen ohne Geschichte alle Wiki-Sprachen.
  Mindestens eine Sprache muss übrig bleiben. Steht ein Name mehrfach im Wiki (z. B. aus zwei Büchern), zählt er in
  der Geschichte einmal; das gilt auch für Götter.
- **Götter kommen ebenfalls aus dem Wiki** (Reiter „Götter“, vorbefüllt mit den 67 Gottheiten der vier
  fantasy-historischen Pantheons des SRD: keltisch, griechisch, ägyptisch, nordisch – mit Gesinnung, empfohlenen
  Domänen und Symbol). Unter **Geschichte bearbeiten → Götter** werden sie nach Pantheon gruppiert an-/abgewählt
  („alle“/„keine“ je Pantheon), eigene Götter ergänzt – auch eine Welt ganz ohne Götter ist möglich. Im
  Charakterbogen schlägt **„Glaube / Gottheit“** die Götter der Geschichte vor (ohne Geschichte: alle aus dem Wiki);
  steht die Gottheit im Wiki, öffnet ein Knopf ihre Karte. Freier Text bleibt möglich.
- Werkzeuge: Standardliste wie im Charakterbogen-PDF (36 Werkzeuge, Instrumente und Spielsätze), siehe unten.
- Jede neue Geschichte startet mit diesen Listen; unter **Verwaltung → Geschichten → Geschichte bearbeiten**
  lassen sich Einträge ergänzen oder entfernen („Standardwerte“ setzt zurück). Für Bögen der Geschichte gelten
  deren Listen.
- Gespeichert wird weiterhin ein Eintrag je Zeile; früher frei eingetragene Werte bleiben erhalten und wählbar.
- **Werkzeuge & andere sind mit dem Wiki verknüpft:** Die Auswahl kommt aus der Wiki-Ausrüstung (Gegenstands-Datenbank
  der Geschichte des Bogens bzw. Standard), gruppiert nach Art (Handwerkszeug, Spielset, Musikinstrument, sonstiges
  Werkzeug). Neben jedem Eintrag aus der Datenbank öffnet ein Knopf die Karte. Bezeichnungen der früheren
  Standardliste (z. B. „Satz Würfel“, „Tüftlerwerkzeuge“) werden automatisch dem passenden Wiki-Eintrag zugeordnet.
  Einträge der Werkzeugliste einer Geschichte, die es im Wiki nicht gibt (z. B. Drachenschach-Spielsatz), stehen
  unter „Weitere“.

### Gegenstände (Rüstung, Waffen, Ausrüstung)

- **Wiki → Rüstung / Waffen / Gegenstände / Ausrüstung** (für alle lesbar, bearbeitbar von Admin und Moderator) ist die **Standard-Datenbank**, aufgeteilt in die Reiter
  **Rüstung**, **Waffen**, **Gegenstände** und **Ausrüstung** in Kartenansicht mit Suche. Sie ist mit einer SRD-Grundausstattung
  vorbefüllt (Waffen, Rüstungen, Abenteurerausrüstung, Heiltränke).
  - Alle Einträge haben einen **Wert** (Freitext, z. B. „5 GM“); die Grundausstattung bringt die SRD-Preise mit.
  - Gegenstände: Name, Beschreibung, Gewicht, optional Heilung oder Schaden (z. B. Heiltrank 2W4+2 Heilung).
  - Waffen: Name, Schadenswürfel + Schadensart (wie bei den Zauberkarten), Gewicht, Beschreibung.
  - Ausrüstung (Werkzeuge nach SRD, z. B. Diebeswerkzeug): Name, **Art** (Handwerkszeug, Spielset, Musikinstrument,
    sonstiges Werkzeug), Gewicht, Wert, Beschreibung – vorbefüllt mit den 35 Werkzeugen und Werkzeug-Ausrüstungen des
    SRD (neue Kategorien werden bei Updates nachgetragen, solange sie leer sind).
  - Rüstung: Name, Rüstungsklasse (Text, z. B. „13 + GES (max. 2)“), benötigte **Stärke** (optional, z. B. 15 beim
    Plattenpanzer), Gewicht, Beschreibung.
- **Verwaltung → Geschichten → Geschichte bearbeiten → Gegenstände**: Jede Geschichte **erbt** die Standard-Datenbank
  live. Einträge lassen sich für die Geschichte anpassen, ausblenden, wieder auf den Standard zurücksetzen, und eigene
  Einträge kommen hinzu. Spätere Änderungen am Standard kommen automatisch an, außer ein Eintrag wurde angepasst.
- Im **Inventar des Charakterbogens** schlägt das Namensfeld (wie bei den Zaubern) Einträge aus der Datenbank der
  Geschichte des Bogens vor – ohne zugeordnete Geschichte aus der Standard-Datenbank. Beim Übernehmen wird der Text als
  „Name · Schaden · Beschreibung“ eingetragen, das Gewicht ins Gewichtsfeld übernommen und die Zeile mit der Karte
  verknüpft (Knopf neben dem Namen öffnet sie).
- **Heiltränke trinken:** Heiltränke im Inventar haben den Knopf **„Trinken“**. Nach einer Bestätigung würfelt die App die
  Heilung (in einer Geschichte im gemeinsamen Würfelverlauf), trägt sie bis zum Maximum ein und nimmt einen Trank aus dem
  Inventar. Wer bei 0 lag, steht wieder auf; in Tiergestalt heilt die Gestalt. Als Heiltrank zählt eine Zeile, die mit
  einem heilenden Eintrag verknüpft ist, genau so heißt oder die Heilung im Text nennt („Omas Trank · 1W8 Heilung“).

### Magische Gegenstände

- **Verwaltung → Magische Gegenstände** ist eine **allgemeine Datenbank für alle Geschichten**. Anlegen,
  bearbeiten und löschen dürfen Admin, Moderatoren und **alle Dungeon Master** (DMs erreichen die Verwaltung über das
  Benutzermenü). Gegenstände haben **Name**, **Beschreibung** (Markdown wie bei den Zaubern), **Gewicht** (lb),
  **Wert** (Freitext, z. B. „200 GM“) und den Haken „Einstimmung benötigt“.
- **Besitzer werden je Geschichte vergeben:** Oben „Besitzer vergeben in“ eine Geschichte wählen (DMs sehen nur die
  Geschichten, die sie leiten; Admin/Moderator alle), dann die Charakterbögen dieser Geschichte ankreuzen – auch
  mehrere. Derselbe Gegenstand kann so in mehreren Geschichten gleichzeitig vergeben sein; Besitzer aus Geschichten,
  die man nicht leitet, erscheinen nur als Anzahl („+1 in einer anderen Geschichte“). Gegenstände ohne Besitzer in
  der gewählten Geschichte liegen dort „beim DM“.
- **Karten wie bei den Zaubern:** Name, Textvorschau, Wert, Gewicht und Besitzer; ein Klick auf die Karte zeigt den
  Gegenstand vollständig im Vordergrund (im Charakterbogen dort auch Weitergeben/Zurückgeben). In der Verwaltung
  lassen sich dort die **Besitzer direkt per Haken zuordnen** – ohne den Bearbeiten-Dialog, jede Änderung wird sofort
  gespeichert und neue Besitzer werden benachrichtigt.
- Wer einen Gegenstand erhält, bekommt eine **Benachrichtigung** (Glocke); ein Klick öffnet den Bogen.
- Im Charakterbogen zeigt der Reiter **„Magische Gegenstände“** (vor „Einstellungen“) die Gegenstände des
  Charakters als Karten. Besitzer und Mitbearbeiter können einen Gegenstand **an einen anderen Charakter der
  Geschichte weitergeben** (dessen Spieler wird benachrichtigt) oder **an den DM zurückgeben** (die Dungeon Master
  der Geschichte werden benachrichtigt).
- **Gewicht:** Das Gewicht eines Gegenstands zählt bei jedem Charakter, der ihn besitzt, zur **Gesamtlast** und damit
  zu „belastet“/„stark belastet“; unter der Gesamtlast steht der Anteil der magischen Gegenstände.
- **Einstimmung:** Beim Gegenstand gibt es den Haken **„Einstimmung benötigt“**. Nur solche Gegenstände erscheinen in
  den drei Auswahllisten „Eingestimmte magische Gegenstände“ des Charakters; Gegenstände ohne Haken bleiben nur im
  Reiter „Magische Gegenstände“. Eingestimmte Gegenstände sind auf ihrer Karte markiert. (Beim Update auf diese Version
  bekommen bereits vorhandene Gegenstände den Haken, damit bestehende Einstimmungen erhalten bleiben.)
- **Ladungen:** Zauberstäbe u. Ä. bekommen eine Zahl an Ladungen (bis 99), dazu wann sie zurückkommen (nach langer Rast,
  nach jeder Rast, nie) und wie viele (Zahl, Wurf wie 1W6+1 oder leer für alle). Im Bogen streicht der Besitzer sie auf der
  Karte ab. Jeder Besitzer zählt für sich; beim Weitergeben wandert der Stand mit, zurück beim DM ist der Gegenstand
  wieder voll.
- **Magische Heiltränke:** Steht bei „Heilung beim Trinken“ ein Wurf (z. B. 8W4+8), zeigt die Karte im Bogen den Knopf
  **„Trinken“**; danach ist der Trank verbraucht. Solange ein Gegenstand unbekannt ist, sehen Spieler weder Ladungen noch
  Heilung.
- **Unbekannte Gegenstände:** Mit dem Haken **„Für Spieler erst unbekannt“** legt der DM fest, was Spieler vorerst sehen,
  z. B. „verzierter Ring“ und auf Wunsch eine Beschreibung. Name, Wirkung, Wert, Quelle und Einstimmung bleiben
  verborgen, im Bogen, in Truhen, in der Gruppenkasse, in Beute-Nachrichten und im Kampf-Protokoll. Das Gewicht stimmt
  immer. In Truhen steht auch nicht dabei, dass der Gegenstand magisch ist. **„Aufdecken“** (in der Detailansicht unter
  Verwaltung → Magische Gegenstände oder im Bogen, dazu in der Gruppenkasse) zeigt ihn der **ganzen Gruppe**: Inventare und
  Gruppenkasse bekommen den echten Namen, wer ihn hat, wird benachrichtigt. Ältere Einträge in Protokollen und
  Nachrichten bleiben, wie sie waren. „Wieder verbergen“ macht es rückgängig. Das Wissen gilt **je Geschichte**; wird ein
  Gegenstand erst nachträglich unbekannt, behalten andere Geschichten, die ihn schon haben, ihr Wissen. Wer die Datenbank
  verwaltet (Admin, Moderatoren, DMs anderer Geschichten), sieht dort weiterhin alle Gegenstände vollständig.

### Einstellungen eines Bogens

Die letzte Seite des Bogens, **Einstellungen**, sehen Besitzer, Moderator, Admin und der Dungeon Master der
zugeordneten Geschichte:

- **Geschichte:** ordnet den Bogen einer Geschichte der Infotafel zu. Der Besitzer wird dadurch automatisch
  **Mitspieler** dieser Geschichte (Infotafel, Kämpfe, Spieler-Monster-Datenbank). Im Kampf zeigt
  „Spieler hinzufügen“ dann zunächst nur die Bögen dieser Geschichte („Alle Bögen anzeigen“ blendet den Rest ein).
  Wird die Zuordnung entfernt, bleibt die Mitgliedschaft bestehen – die verwaltet der DM auf der Infotafel.
- **Mitbearbeiter:** ausgewählte Benutzer dürfen alle Werte des Bogens ändern; sie finden ihn auf ihrer Seite
  Charakterbogen unter **„Mit mir geteilt“**. Löschen, Duplizieren und die Einstellungen bleiben beim Besitzer
  (sowie DM und Admin).

**Gleichzeitig bearbeiten:** Besitzer und Mitbearbeiter können den Bogen zugleich offen haben. Änderungen erscheinen
nach etwa einer Sekunde bei allen, ohne Neuladen; dasselbe gilt für Schaden, Rast, Beute und EP vom DM. Gespeichert
werden nur die eigenen Änderungen, der Server führt sie mit denen der anderen zusammen:

- Verschiedene Felder, Gegenstände, Zauber, Angriffe usw. kommen sich nicht in die Quere.
- In langen Texten (Hintergrund, Merkmale, Notizen) bleiben Änderungen an verschiedenen Stellen erhalten.
- Ändern zwei im selben Moment genau denselben Wert, gilt der zuletzt gespeicherte.
- Löscht einer eine Zeile, die ein anderer gerade geändert hat, bleibt sie stehen.
- Offline geänderte Bögen übertragen beim Hochladen ebenfalls nur die eigenen Änderungen.

Beim Export/Import der Charakterbögen werden Geschichte (über den Namen) und Mitbearbeiter (über die
Benutzernamen) mitgenommen.

### Export & Import der Benutzer (Admin)

Unter **Verwaltung → Import / Export → Benutzer** exportiert der Admin alle Benutzer mit E-Mail, Rolle,
Zusatzrecht, Sprache und „Mein Zauberbuch“ (als Zauber-Slugs). Optional – und standardmäßig – werden die **verschlüsselten
Passwörter** (bcrypt-Hashes) mitexportiert, sodass sich nach einem Import alle mit ihrem bisherigen Passwort
anmelden können. Die Datei ist daher vertraulich zu behandeln.

Beim Import zeigt eine Vorschau jeden Benutzer mit Status. Vorhandene Benutzer (gleicher Benutzername) werden
übersprungen oder auf Wunsch aktualisiert (E-Mail, Rolle, Zusatzrecht, Sprache, Passwort; Zauberbuch wird ergänzt). Das
eigene Admin-Konto wird nie verändert. Für Einträge ohne Passwort-Hash kann ein Startpasswort vorgegeben
werden, sonst werden sie übersprungen. Einträge mit einer E-Mail-Adresse, die bereits ein anderer Benutzer hat,
werden als Konflikt übersprungen.

```json
{
  "format": "zauberbuch-users",
  "version": 1,
  "exportedAt": "2026-01-01T12:00:00.000Z",
  "includesPasswords": true,
  "users": [
    { "username": "jan", "email": "jan@example.com", "role": "user", "language": "de",
      "passwordHash": "$2b$12$…", "favorites": ["feuerball", "schild"], "createdAt": "2026-01-01T10:00:00.000Z" }
  ]
}
```

### Export & Import der Charakterbögen (Admin)

Unter **Verwaltung → Import / Export → Charakterbögen** exportiert der Admin alle Bögen aller Benutzer als
eine JSON-Datei (inkl. Porträts und Symbole) – z. B. als Sicherung oder für einen Umzug. Beim Import zeigt
eine Vorschau jeden Bogen mit Status:

- **Zuordnung:** Jeder Bogen wird über den Benutzernamen (`owner`) wieder seinem Spieler zugeordnet.
  Bögen, deren Spieler es nicht gibt, werden übersprungen oder einem wählbaren Benutzer zugeordnet.
- **Dubletten:** Vorhandene Charaktere werden nie überschrieben. Gibt es beim selben Spieler bereits einen
  Charakter mit gleichem Namen, wird der Bogen übersprungen oder auf Wunsch trotzdem neu angelegt.
- Ungültige Werte im Bogen werden wie beim Speichern bereinigt.

Format:

```json
{
  "format": "zauberbuch-characters",
  "version": 1,
  "exportedAt": "2026-01-01T12:00:00.000Z",
  "characters": [
    { "owner": "jan", "name": "Vaelor Blackcoil", "data": { "identity": { "name": "Vaelor Blackcoil", "level": 3 }, "abilities": { "int": 17 } } }
  ]
}
```

`data` ist der komplette Bogen; fehlende Felder werden mit Standardwerten gefüllt.

## Quellen

- **Verwaltung → Quellen** (Admin und Moderator): Liste der Bücher mit Name und Kürzel, die in der ganzen App als
  Quelle auswählbar sind. Vorbefüllt mit **Spielerhandbuch (SHB)**, **Tashas Kessel der Schöpfung (TKS)** und
  **Xanathars Ratgeber für alles (XRA)**; je Quelle wird angezeigt, wie viele Wiki-Einträge, Gegenstände, magische
  Gegenstände, Zauber und Monster sie verwenden.
- Im **Wiki** (Völker, Klassen, Rüstung, Waffen, Gegenstände …) hat jeder Eintrag das Feld **„Quelle“**; Karten zeigen
  das Kürzel, die Detailansicht den vollen Namen, und die Listen lassen sich nach Quelle filtern. Die mitgelieferte
  SRD-Grundausstattung (auch die Beispielzauber) ist dem Spielerhandbuch zugeordnet.
- **Magische Gegenstände** haben ebenfalls ein Quellen-Feld (Kürzel auf der Karte, voller Name in der Detailansicht).
- **Zauber** und **Monster** (Werteblock) wählen die Quelle aus einer Auswahlliste (Quellen der Liste plus
  „Homebrew“) und zeigen sie verknüpft an: Kürzel auf Zauberkarte und in der Zauberverwaltung, voller Name in der
  Detailansicht bzw. im Werteblock, mit Tooltip. Sie speichern die Quelle als Text; benennt man eine Quelle um, werden
  Zauber und Monster mit dem alten Namen automatisch angepasst. Ein Name, der nicht (mehr) in der Liste steht, bleibt
  erhalten und wird als „nicht in der Liste“ markiert. Löscht man eine Quelle, verlieren Wiki-Einträge und
  (magische) Gegenstände die Angabe, Zauber und Monster behalten ihren Text.

## Zweisprachige Inhalte (DE/EN)

Neben der Oberfläche lassen sich auch Inhalte zweisprachig pflegen – wie bei den Zaubern mit einem **DE/EN-Umschalter**
im jeweiligen Formular:

| Bereich | Englische Felder |
|---|---|
| Wiki (Völker, Klassen, Talente, Hintergründe, Sprachen, Götter, Regeln) | Name, Kurzbeschreibung, Beschreibung |
| Gegenstands-Datenbank (Standard und je Geschichte) | Name, Beschreibung |
| Magische Gegenstände | Name, Beschreibung, beides auch für „erst unbekannt“ |
| Quellen | Name, Kürzel |
| Lebensstile einer Geschichte | Name |

- Angezeigt wird die Sprache der Oberfläche; ist ein englisches Feld leer, erscheint die deutsche Fassung.
- **Gespeicherte Verweise bleiben deutsch**: Sprachen, Werkzeuge, Lebensstil und eingestimmte Gegenstände im
  Charakterbogen sowie die Auswahllisten einer Geschichte speichern weiterhin den deutschen Namen und zeigen ihn nur
  übersetzt an. So passen Bögen in beiden Sprachen zusammen. Der Charakter-Assistent schreibt Volk, Klasse und
  Hintergrund in der gewählten Sprache in den Bogen; der Stufenaufstieg erkennt Klassen an beiden Namen.
- Suche und Querverweise finden Einträge unter dem deutschen **und** dem englischen Namen; Listen werden nach dem
  angezeigten Namen sortiert.
- Die Detailfelder im Wiki (Merkmale, Unterklassen, Ausrüstung, Klassenmerkmale …) gelten für beide Sprachen.
- **Grundausstattung auf Englisch** (Namen nach dem SRD 5.1, CC-BY-4.0; Texte selbst formuliert): alle Völker,
  Klassen, Hintergrund und Talent (Name, Kurzbeschreibung, Beschreibung), Sprachen und Götter (Name, Kurzbeschreibung),
  alle Regeln (Titel und Kurzbeschreibung; die 15 Zustände vollständig), alle 120 Standard-Gegenstände, die
  Standard-Quellen (PHB, TCE, XGE …) und die Standard-Lebensstile. Bestehende Datenbanken werden beim Start
  (und nach einem Gesamt-Import) ergänzt – nur dort, wo noch keine englische Fassung hinterlegt ist.

## Wiki

- Hauptmenüpunkt **„Wiki“** (für alle angemeldeten Benutzer). Die Bereiche sind in einer **Seitenleiste** (am Handy
  ein Auswahlfeld „Bereich: …“) in drei Gruppen geordnet, jeweils mit Anzahl der Einträge:
  - **Charakter:** Völker, Klassen, Hintergründe, Talente
  - **Ausrüstung:** Rüstung, Waffen, Gegenstände, Ausrüstung (Gegenstands-Datenbank, siehe oben)
  - **Welt:** Sprachen, Götter, Regeln
- **Globale Suche** („Ganzes Wiki durchsuchen …“) über alle Bereiche gleichzeitig (ab 2 Zeichen): Treffer nach
  Bereich gruppiert (Namenstreffer zuerst, sonst mit Textausschnitt und hervorgehobener Fundstelle), Auswahl mit
  Maus oder Pfeiltasten + Enter öffnet den Eintrag im passenden Bereich. Innerhalb eines Bereichs filtert zusätzlich
  das Feld „In … suchen“ die Karten.
- Kartenansicht; ein Klick auf die Karte zeigt den vollständigen Eintrag (direkt verlinkbar über
  `?tab=class&entry=…`, Einträge der Gegenstands-Datenbank über `?tab=tool&item=…`).
- **Querverweise:** In Wiki-Einträgen, Zauberbeschreibungen, Monster-Werteblöcken und magischen Gegenständen werden
  Namen anderer Wiki-Einträge, von Rüstung, Waffen und Werkzeugen sowie von Zaubern automatisch verlinkt (gepunktet
  unterstrichen; je Textabschnitt das erste Vorkommen, auch mit deutschen Endungen wie „Rapiere“ oder
  „vergifteten“). Ein Klick öffnet den Eintrag – im Wiki im passenden Bereich, sonst als Dialog; Zauber öffnen als
  Zauberkarte. Allgemeine Abenteuerausrüstung („Seil“, „Buch“ …) wird bewusst nicht verlinkt; kurze Namen (unter
  5 Zeichen, z. B. „Tyr“) nur bei exakter Schreibweise.
- **Zauberliste je Klasse:** Die Detailansicht einer Klasse zeigt alle Zauber ihrer Zauberlisten aus der
  Zauberbibliothek, nach Grad gruppiert; ein Klick öffnet den Zauber. Die neun SRD-Zauberklassen werden am Namen
  erkannt; im Klassenformular lassen sich die genutzten Listen auch frei wählen (z. B. eine eigene Klasse nutzt die
  Artificer-Liste; „Artifizient“ wird als Artificer erkannt). Eigene **zaubernde** Wiki-Klassen (Zauberwirken im
  Klassenformular eingestellt) erscheinen außerdem im **Zauberformular** neben den neun Klassen – so lassen sich
  einzelne Zauber direkt einer eigenen Klasse zuordnen; Klassen ohne Zauberwirken (Barbar, Kämpfer …) erscheinen dort nicht.
- **Zauberplätze je Klasse:** Im Klassenformular unter „Zauberplätze & Zauberlisten“: Art des Zauberwirkens
  (automatisch nach Klassenname, kein Zauberwirken, Vollzauberer, Halbzauberer ab Stufe 2 bzw. ab Stufe 1,
  Drittelzauberer ab Stufe 3, Paktmagie) oder eine **eigene Tabelle** (Plätze je Stufe 1–20 und Grad 1–9, mit
  Vorlagen zum Übernehmen) sowie das Zauberattribut. Die Klassenansicht zeigt die Tabelle; Charakter-Assistent und
  Stufenaufstieg verwenden sie (auch für eigene Klassen).
- **Klassentabelle:** Zusätzlich zu den Zauberplätzen je Klasse die **bekannten Zaubertricks** je Stufe (bei den
  SRD-Klassen automatisch, sonst frei eintragbar) und bis zu **zwei frei benannte Spalten**, z. B. „Bekannte
  Infusionen“ und „Durchdrungene Gegenstände“ beim Artificer. Die Klassenansicht zeigt sie in der Tabelle, der
  Stufenaufstieg nennt die Änderung (z. B. „Bekannte Infusionen 4 → 6“).
- Felder nach dem **System Reference Document 5.1**:
  - **Volk:** Attributswerterhöhung, Alter, Gesinnung, Größe, Bewegungsrate, Sprachen, Merkmale (Name + Text) und
    Unterrassen (Name, Attributswerterhöhung, Beschreibung, eigene Merkmale).
  - **Klasse:** Trefferwürfel, TP auf der 1. und auf höheren Stufen, primäres Attribut, Übung (Rüstung, Waffen,
    Werkzeuge, Rettungswürfe, Fertigkeiten), Ausrüstung, Zauberwirken, Klassenmerkmale je Stufe sowie Unterklassen
    (Bezeichnung, z. B. „Arkane Tradition“, mit eigenen Merkmalen je Stufe und **eigener Quelle** – eine Klasse aus
    dem Spielerhandbuch kann so Unterklassen aus Tashas oder Xanathars enthalten).
  - **Sprache:** Art (Standard/Exotisch), typische Sprecher, Schrift – Standard für Geschichten und Charakterbögen.
  - **Gottheit:** Pantheon, Gesinnung, empfohlene Domänen, Symbol (Reiter mit Pantheon-Filter).
  - **Regel:** Kategorie (Grundregeln, Zustand, Kampf, Abenteuer, Rasten, Zauberwirken – auch als Filter) und
    optional ein **Zustand im Kampf**. Vorbefüllt mit 38 Regeln aus dem SRD: alle 15 Zustände (mit
    Erschöpfungstabelle), Vorteil/Nachteil, Attributs- und Rettungswürfe, Kampfablauf, Überraschung, Aktionen,
    Gelegenheitsangriff, Deckung, Kampf mit zwei Waffen, Ringen, Stoßen, kritische Treffer, 0 Trefferpunkte und
    Todesrettungswürfe, Sicht und Licht, Reisetempo, Fallschaden, Ersticken, Springen, kurze und lange Rast,
    Konzentration, Rituale und Zauberwirken. Im **Kampf** sind die Zustände an den Teilnehmern anklickbar und zeigen die
    verknüpfte Regel.
  - **Talent:** Kategorie (Herkunftstalent, Allgemeines Talent, Kampfstil-Talent, Epische Gabe – im Reiter auch als
    Filter), Voraussetzung, optionale Attributswerterhöhung (Halbtalente), Vorteile, „mehrfach wählbar“.
  - **Hintergrund:** Attributswerte (Auswahl aus den sechs Attributen, nach aktuellen Regeln drei), Talent
    (Herkunftstalent; Vorschläge aus den Wiki-Talenten, steht es im Wiki, ist es in der Detailansicht verlinkt), Fertigkeiten, Werkzeuge, Sprachen, Ausrüstung, Merkmal (Name + Text) und vorgeschlagene
    Charakterzüge – Persönlichkeitsmerkmale, Ideale, Bindungen und Makel, angezeigt als Würfeltabellen (W8/W6).
  - Dazu Kurzbeschreibung (für die Karte) und Beschreibung; Texte unterstützen Markdown.
- Beim ersten Start ist das Wiki mit den **9 Völkern, 12 Klassen, dem Talent „Ringer“ und dem Hintergrund
  „Tempeldiener“ des SRD 5.1** befüllt (mehr enthält das SRD nicht; neue Rubriken werden bei Updates einzeln
  nachgetragen, solange sie leer sind) (deutsche Zusammenfassung;
  SRD 5.1 von Wizards of the Coast LLC, lizenziert unter CC-BY-4.0).
- Einträge anlegen, bearbeiten und löschen dürfen nur **Admin und Moderator**.

## Infotafel

Unter **Infotafel** halten die Spieler wichtige Infos zum Spiel fest – Termine, Orte, NPCs, Quests, Gegenstände,
Lore. Jede **Geschichte** (Kampagne) hat ihre eigene Tafel, sodass mehrere Gruppen parallel spielen können.

- **Geschichten** legen Admin und Moderatoren unter **Verwaltung → Geschichten** an; sie erscheinen automatisch auf
  Infotafel und Kampf. Beim Bearbeiten trägt man Mitglieder mit ihrer Rolle ein (**Spieler** oder **Dungeon
  Master**) – diese Rollen sind die Ansichtsregeln für Infotafel und Kampf. Ein Moderator, der eine Geschichte
  anlegt, wird automatisch ihr Dungeon Master. Abgeschlossene Geschichten lassen sich **archivieren** (lesbar,
  aber schreibgeschützt; über „Archivierte anzeigen“ einblendbar). Endgültig löschen kann eine Geschichte nur der
  Admin. Spieler werden außerdem automatisch Mitglied, wenn sie ihren Charakterbogen der Geschichte zuordnen.
- **Quellen einer Geschichte:** Unter Verwaltung → Geschichten → bearbeiten legt man fest, welche Bücher gelten –
  „Alle Quellen“ (Standard, keine Einschränkung) oder eine Auswahl der Quellen aus Verwaltung → Quellen plus
  **„Homebrew / ohne Quelle“** (eigene Zauber und Einträge ohne Quellenangabe). Die Auswahl wirkt in der
  Geschichten-Ansicht (Zauberliste, Zauberbuch, Wiki) sowie im Charakter-Assistenten, im Charakterbogen
  (Zaubervorschläge) und im Stufenaufstieg (Unterklassen, Talente, Zauber) von Charakteren dieser Geschichte.
  Beim Ändern der Quellen werden die Einstellungen der Geschichte automatisch angepasst: Sprachen und Götter aus dem
  Wiki sowie Werkzeuge der Gegenstands-Datenbank eines abgewählten Buchs werden abgewählt, die eines neu gewählten
  Buchs angewählt (Hinweis mit der Anzahl). Eigene Einträge bleiben erhalten; einzelne Optionen lassen sich danach
  wie gewohnt an- und abwählen.
- **Dungeon Master** einer Geschichte (auch ohne Verwaltungsrolle) sehen unter Verwaltung → Geschichten ihre
  Geschichten und bearbeiten deren Einstellungen – Quellen, Beschreibung, Lebensstile, Sprachen, Götter,
  Werkzeuge. Name, Mitglieder, Archivieren und die Gegenstands-Datenbank der Geschichte bleiben Admin und
  Moderatoren vorbehalten.
- **Beiträge** haben einen optionalen Titel, eine **Kategorie** und Text mit Markdown. **Ersteller und
  Zeitstempel** setzt der Server automatisch; Änderungen werden mit „bearbeitet am … von …“ gekennzeichnet.
  Ändern und löschen dürfen der Ersteller und die Dungeon Master der Geschichte. Lange Beiträge werden eingeklappt.
- **Anheften** (📌, Dungeon Master der Geschichte) hält wichtige Beiträge oben.
- **Kommentare** unter jedem Beitrag; dieselben Rechte wie bei Beiträgen.
- **Gefällt mir / Gefällt mir nicht** (👍/👎) unter jedem Beitrag: je Mitspieler eine Reaktion, erneuter Klick nimmt
  sie zurück, ein Klick auf den anderen Knopf wechselt. Die Zahlen sehen alle, beim Darüberfahren erscheinen die
  Namen. In archivierten Geschichten nur lesbar.
- **Benachrichtigung:** Ein neuer Beitrag löst bei allen anderen Mitspielern der Geschichte die Glocke aus
  („frodo hat auf der Infotafel „…“ geschrieben: …“); ein Klick darauf öffnet die Infotafel der Geschichte.
- **Suche** über Beiträge und Kommentare, **Filter** nach Kategorie.
- **Ungelesen-Zähler** am Reiter und an jeder Geschichte (neue Beiträge und Kommentare anderer seit dem letzten
  Öffnen). Neue Beiträge, Kommentare und Reaktionen anderer erscheinen **sofort** (Live-Aktualisierung).
- **Papierkorb:** Gelöschte Beiträge kann der Admin unter **Infotafel → Papierkorb** **90 Tage** lang
  wiederherstellen; danach werden sie automatisch endgültig entfernt. Gelöschte Kommentare sind sofort weg.
- Wird ein Benutzer gelöscht, bleiben seine Beiträge erhalten („gelöschter Benutzer“).

### Termine (Terminabstimmung)

- Reiter **„Termine“** auf der Infotafel (für alle Mitglieder der Geschichte).
- Die **DMs** legen eine Abstimmung mit Titel, Hinweis (z. B. Ort) und mehreren Terminvorschlägen an („+1 Woche“
  füllt schnell Folgetermine). Alle Mitspieler werden über die Glocke benachrichtigt.
- Jeder stimmt je Termin mit **Ja / Vielleicht / Nein** ab (erneuter Klick nimmt die Antwort zurück); Zähler und Namen
  sind für alle sichtbar, der beste Termin ist als „Favorit“ markiert. Alles aktualisiert sich live.
- Ein DM **legt den Termin fest**: Dann entsteht automatisch ein Beitrag (Kategorie „Termine“) mit Datum und Zusagen
  auf der Infotafel, alle werden benachrichtigt, und **24 Stunden vorher** erinnert die Glocke. Abstimmungen lassen
  sich wieder öffnen, absagen oder löschen; vergangene erscheinen eingeklappt.
- Datum in Beitrag und Benachrichtigung nach der Zeitzone `TZ` des Containers (Standard `Europe/Berlin`).

### Gruppenkasse

Unter **Infotafel → Gruppe & Läden** verwaltet die Gruppe ihre gemeinsamen **Münzen** (PM, GM, EM, SM, KM mit
Gesamtwert in Gold) und ein **gemeinsames Inventar**. Alle Mitglieder der Geschichte (und der DM) können:

- **Einzahlen / Entnehmen** – ohne Charakter als Beute bzw. gemeinsame Ausgabe, mit einem eigenen Charakter direkt
  aus dessen Bogen bzw. in ihn hinein (die Kasse und der Bogen gehen nie ins Minus).
- **Gleichmäßig aufteilen** – je Münzart auf die gewählten Charaktere der Geschichte, der Rest bleibt in der Kasse.
- **Beute eintragen**, Gegenstände **aus dem eigenen Inventar einlagern** und **in den eigenen Bogen nehmen** (ganz
  oder teilweise; gleiche Gegenstände werden zusammengefasst), bearbeiten und entfernen.

Jede Änderung steht im **Verlauf** (wer, was, wann; die letzten 200 Einträge). Die Ansicht aktualisiert sich live;
ein gerade geöffneter Charakterbogen lädt Münzen und Inventar nach, wenn die Gruppenkasse sie geändert hat.


**Gegenstände übergeben:** Im Bogen unter „Merkmale & Inventar“ öffnet das Geschenk-Symbol neben einem Gegenstand den
Dialog „Übergeben“: Empfänger (andere Charaktere der Geschichte), Anzahl und optional eine Notiz. Nach der Bestätigung
wandert der Gegenstand sofort ins Inventar des anderen Charakters (gleiche Gegenstände werden zusammengeführt), dessen
Spieler bekommt eine Benachrichtigung, und die Übergabe steht im Verlauf der Gruppenkasse.

### Händler und Läden

Unter **DM-Bereich → Läden** richtet der DM Händler ein: Name, Beschreibung, **Preisfaktor** (z. B.
130 % für einen teuren Händler) und **Ankauf** in Prozent des Grundpreises. Waren kommen aus der
Gegenstands-Datenbank (Preis wie „15 GM“ wird übernommen) oder werden frei eingetragen, wahlweise mit begrenztem
Vorrat. Erst wenn der Laden **für Spieler geöffnet** ist, sehen ihn die Spieler.

Spieler kaufen aus der **eigenen Börse** oder der **Gruppenkasse** (mit Wechselgeld); die Ware landet im Inventar des
Charakters bzw. im gemeinsamen Inventar, der Vorrat sinkt, Käufe aus der Gruppenkasse stehen im Verlauf. Waren, die der
Händler selbst führt, lassen sich zum Ankaufspreis wieder verkaufen.

### Reise-Modus

Unter **Infotafel → Welt → Reisen** legt der DM eine Reise an: Start, Ziel, Strecke, **Reisetempo** (schnell 45 km,
normal 36 km, langsam 27 km pro Tag; schwieriges Gelände halbiert), Gebiet und die Chance auf eine Begegnung je Tag.
Mit **„Einen Tag reisen“** vergeht ein Reisetag:

- die Strecke wird gutgeschrieben, ein Fortschrittsbalken zeigt die restlichen Tage,
- das **Wetter** wird passend zum Gebiet gewürfelt (auf Wunsch direkt als Effekt auf der Tisch-Anzeige),
- ein **W100 auf eine Zufallsbegegnung** – bei einem Treffer schlägt die App passende SRD-Monster vor, die der DM mit
  einem Klick als Kampf anlegt (Spieler sehen die Begegnungswürfe nicht),
- je Charakter wird eine **Ration** abgezogen – erst aus dem eigenen Inventar, sonst aus dem gemeinsamen; wer leer
  ausgeht, wird rot markiert,
- der **Kampagnenkalender** läuft einen Tag weiter.

Spieler sehen öffentliche Reisen mit Fortschritt, Wetter und Vorräten. Der letzte Tag lässt sich zurücknehmen.

**Weg auf der Karte:** Mit **„Weg auf Karte einzeichnen“** wählt der DM eine Karte (z. B. die Weltkarte) und zeichnet den Weg
ein: Punkt für Punkt antippen oder mit gedrückter Taste bzw. dem Finger frei ziehen. Ein Tipp auf die Linie setzt einen Punkt
dazwischen, Punkte lassen sich verschieben und entfernen. Die Strecke der Reise verteilt sich gleichmäßig auf den Weg.

- Auf der Karte wandert die **Gruppe** (roter Kreis mit Fußspuren) mit jedem Reisetag ein Stück weiter, beim DM, bei den
  Spielern und auf der **Tisch-Anzeige**. Zelte markieren die Nachtlager, die noch offene Strecke ist gestrichelt.
- Ein Klick auf die Gruppe zeigt den Stand der Reise; der DM lässt dort auch gleich den nächsten Tag vergehen.
- Ohne **„Spieler sehen auch den Weg, der noch vor ihnen liegt“** sehen Spieler nur das Zurückgelegte, kein Ziel.
- Spieler sehen den Weg nur, wenn Karte und Reise für sie sichtbar sind. Der Weg liegt über dem Nebel; damit auch die Landschaft
  zu sehen ist, bietet das Fenster an, den Nebel der Karte auszuschalten.
- Es erscheint immer nur die laufende Reise. Im Kampf ist der Weg ausgeblendet.

### Kampagnenkalender

Unter **Infotafel → Kalender** führt jede Geschichte ihr **Spielwelt-Datum** mit Uhrzeit („1. März 1492 NR, Freitag ·
4 Uhr“). Der DM stellt den Kalender ein (Zahnrad): eigene **Monate** mit Tagen, **Wochentage**, Zusatz hinter dem Jahr –
mit Vorlagen „12 Monate à 30 Tage“ und „wie unser Kalender“. Mit den Knöpfen vergeht Zeit: **+1 Stunde**, **lange
Rast für alle** (+8 Stunden, füllt auch die [Bögen](#rast-und-ressourcen) auf), **+1 Tag**, **+1 Woche** (bzw. −1 Tag
zum Korrigieren) oder das Datum wird direkt gesetzt.

Die **Monatsansicht** zeigt den heutigen Tag und die **Ereignisse** (Feiertag, Auftrag, Frist, Ereignis); ein Klick auf
einen Tag legt eines an. Ereignisse sind einmalig oder **jährlich** und für Spieler sichtbar oder **nur für den DM**.
Rechts steht „Demnächst“ mit Abstand („in 4 Tagen“). Alles aktualisiert sich live für alle Mitglieder.

### Sitzungsberichte

Beendet der DM den **Spielabend**, öffnet sich der Bericht als fertiger **Entwurf**: Unter „Was geschah“ stehen Kämpfe
(besiegte Gegner, wer zu Boden ging, Notizen aus dem Kampfprotokoll), Beute und erledigte Quests in ganzen Sätzen, die
der DM vor dem Veröffentlichen ändert und ergänzt. Dieser Teil erscheint beim nächsten Spielabend als Rückblick auf dem
TV.

Jederzeit geht es auch von Hand: Unter **Infotafel → Beiträge** auf **„Sitzungsbericht“** klicken und den Abend wählen,
also einen gestarteten **Spielabend** (genauer Zeitraum und abgehakte Anwesenheit), einen festgelegten **Termin** aus der
Terminabstimmung (Zeitraum 2 Stunden vorher bis 14 Stunden danach) oder einen beliebigen Tag. Automatisch gesammelt
werden:

- **Teilnehmer**: Anwesende des Spielabends, sonst Zusagen zum Termin, Charaktere aus den Kämpfen und wer gewürfelt hat
- **Kämpfe** mit Link zur Kampfhilfe, Rundenzahl, besiegten Monstern und verteilten **EP**
- **Erledigte Quests** mit Belohnung (ohne Entwürfe und geheime Aufträge, denn den Beitrag lesen alle)
- **Beute**: Münzen und Gegenstände, die in die Gruppenkasse kamen
- **Würfelstatistik**: Anzahl der Würfe, natürliche 20er und 1er

Jeder Abschnitt lässt sich abwählen. „Entwurf erstellen“ öffnet einen normalen Beitrag (Kategorie
**Sitzungsberichte**) mit dem Erzähltext und diesen Fakten. Spieler sehen dabei nur, was sie auch sonst sehen dürfen (keine verdeckten Würfe und DM-Einträge).

### Quest-Übersicht

Unter **Infotafel → Quests** führt der DM die Aufträge der Gruppe: Titel, **Auftraggeber** (ein NPC aus dem
Verzeichnis – anklickbar – oder freier Text), **Belohnung**, Beschreibung (Markdown, `@[Name]` verweist auf NPCs),
**Status** (offen, aktiv, erledigt, gescheitert – direkt an der Karte umschaltbar) und optional eine **Frist** als
Datum der Spielwelt. Fristen offener Quests erscheinen im **Kampagnenkalender** (ein Klick führt zur Quest) und
zeigen „noch 8 Tage“ bzw. „überfällig“. Quests lassen sich vor Spielern verbergen; wird eine neue freigegeben,
bekommen die Mitglieder eine Benachrichtigung. Filter: offen, abgeschlossen, alle.

### NPC-Verzeichnis

Unter **Infotafel → NPCs** steht, wen die Gruppe kennengelernt hat: Karten mit **Porträt**, Rolle, Ort und **Haltung**
(freundlich, neutral, feindlich, unbekannt), durchsuchbar und filterbar. Ein Klick öffnet die Beschreibung mit
großem Bild.

- Der **DM** legt NPCs mit Bild an und **gibt sie frei**, wenn die Gruppe ihnen begegnet. Schneller geht es aus den
  **DM-Notizen** über **Freigeben → Ins NPC-Verzeichnis**: Das erste Bild im Abschnitt wird zum Porträt, der übrige Text
  zur Beschreibung (geheime Stellen werden entfernt). Erneutes Freigeben aktualisiert den Eintrag. Spieler bekommen eine
  Benachrichtigung, das Verzeichnis aktualisiert sich live.
- **Spieler** führen zu jedem NPC eine **private Notiz** (speichert automatisch) und legen **eigene Einträge** für
  Personen an, die der DM (noch) nicht freigegeben hat. Eigene Einträge und Notizen sieht nur, wer sie geschrieben hat –
  auch der DM nicht.
- **Verweise mit `@[Name]`:** In Beiträgen, Sitzungsberichten, Kommentaren, Chat und DM-Notizen wird `@[Gerstenmann
  Butterblume]` zu einem Verweis. Ein Klick öffnet den NPC mit Bild, Beschreibung und eigener Notiz. Das NPC-Fenster
  zeigt unter **„Erwähnt in“**, in welchen Beiträgen (DMs auch: DM-Notizen) die Person vorkommt; ein Klick springt dorthin.
  **„Verweis kopieren“** legt `@[Name]` in die Zwischenablage. Nicht freigegebene NPCs bleiben für Spieler verborgen.

### Karten mit Nebel des Krieges

**Werkzeugleiste (eine Zeile):** links **Ansehen, Ping, Zeichnen, Messen, Schablone, Sichtlinie, Notiz-Nadel** (für alle); die DM-Werkzeuge liegen im
Dropdown – unter Infotafel → Karten **„Bearbeiten“** (Aufdecken, Verdecken, Markierung, Figur, Mauern & Türen, Raster
anpassen und mehr), in der Kampfhilfe nur **„Nebel & Markierung“** (Aufdecken, Verdecken, Markierung; Raster, Mauern und freie
Figuren richtet man in der Vorbereitung ein). Rechts Zoom und **„Ganze Karte“**, **„Zeigen“** (Den Spielern zeigen,
Auf Tisch-Anzeige) und das **Zahnrad** mit den Karten-Einstellungen (Für Spieler freigegeben, Nebel des Krieges,
Automatischer Nebel, Sicht der Gruppe, Licht, Raster anzeigen, Bewegung anzeigen, Figuren anderer Kämpfe entfernen).
Auf **selbst gebauten Karten** ist „Bearbeiten“ kürzer: Mauern & Türen (samt „Innenhof“), Gelände, Übergänge und
Startplätze ändert man im Karten-Editor, den der Eintrag **„Umbauen im Karten-Editor“** öffnet. Wurde auf einer solchen Karte
schon etwas davon von Hand ergänzt, bleibt das passende Werkzeug da.
Zusatzoptionen (Pinsel, Mauer-Art, Schablonen-Form) erscheinen nur beim gewählten Werkzeug darunter. Bei „Nur Karte“
in der Kampfhilfe schwebt die Leiste über der Karte (auf dem Handy steht sie darüber). Auf schmalen Bildschirmen zeigen
Werkzeuge und Menüs nur Symbole (Beschriftung als Tooltip), damit nichts über den Rand ragt. Die **Namen der Figuren**
stehen auf dem Handy nur bei der eigenen Figur, der Figur am Zug und dem gewählten Ziel; jede andere zeigt ihren Namen
(samt Abstand) für 3 Sekunden, wenn man sie antippt – so überlappen die Schilder auf kleinen Karten nicht. **Tastenkürzel:** V Ansehen · P Ping · D Zeichnen · M Messen · T Schablone · S Sichtlinie;
DM: A Aufdecken · H Verdecken · N Markierung, in der Vorbereitung zusätzlich F Figur · W Mauern · Q Brief · B Behälter · R Raster.

Die offene Karte steht in der Adresse: Nach dem Neuladen und nach einem Wechsel in einen anderen Bereich ist sie wieder da.

**Neue Karte:** Im **DM-Bereich → Karten** legt **„Neue Karte“** fest, woher die Karte kommt: **„Karte hochladen“** nimmt
ein fertiges Bild (Dungeon-, Stadt- oder Weltkarte), **„Selbst bauen“** öffnet den Karten-Editor, **„Karte auswürfeln“**
erzeugt einen Dungeon, eine Wildnis oder ein Dorf zum Weiterbauen.

**Karten-Editor:** Start mit leerer Karte (16 × 12 bis 50 × 36 Felder, Untergrund wählbar) oder einem Beispiel
(Taverne, Gruft, Felsenpass). Es gibt sechs Werkzeuge (Tasten 1 bis 6): **Auswählen, Raum, Mauern & Türen, Boden &
Höhe, Objekte, Spielleitung**. Der **Radierer** (Taste E) steht oben neben „Rückgängig“.

**Suchen und Favoriten:** Ein Suchfeld (Taste F oder /) findet alles: Werkzeuge, Türen, Böden, Mauerarten, Vorlagen und Objekte,
auch über verwandte Wörter (z. B. „Schatz“). Ein Klick auf den Treffer stellt ihn gleich zum Zeichnen ein. Zuletzt Benutztes steht in
jeder Auswahl vorn, der **Stern** hält Favoriten dauerhaft dort. Beides merkt sich das jeweilige Gerät.

**Am Handy** bleibt die Karte groß: Die Einstellungen klappen beim Zeichnen weg und mit einem Tipp auf die Zeile über den
Werkzeugen wieder auf. Die Lupe öffnet die Suche, das „?“ die Erklärung zum Werkzeug.

- **Auswählen** (beim Öffnen einer Karte aktiv): Etwas antippen, dann öffnet sich direkt daneben ein Fenster mit seinen
  Einstellungen. **Tür, Tor, Fenster:** Art, Breite, Schloss, zumauern. **Mauer:** Mauerart, Tür oder Fenster einsetzen,
  entfernen. **Raum:** Boden, Mauerart, Dach, verschieben oder kopieren. **Objekt:** drehen, löschen, dazu Beute, Treppenziel,
  Hebel oder Brett. **Falle, Notiz, Brief, Übergang, Startplatz:** bearbeiten oder löschen. Noch ein Tipp auf dieselbe Stelle wählt, was
  darunter liegt. Ausgewählte Objekte und Symbole lassen sich ziehen, sonst verschiebt Ziehen die Karte.
- **Raum bauen** (bei „Raum“, auf einer leeren Karte gleich aktiv): Rechteck aufziehen, Boden und Mauern entstehen zusammen, wahlweise mit **schrägen oder runden
  Ecken** (Radius 1 bis 8, bei einem Quadrat mit halber Seitenlänge entsteht ein runder Turm). Räume nebeneinander
  teilen sich die Mauer. „Bodenart“ und „Mauerart“ schalten die Auswahl um.
- **Boden** (bei „Boden & Höhe“): 30 Böden mit Pinsel, vom Marmor über Teppich und Höhle bis Sumpf, Säure und Abgrund. Teilt eine schräge Mauer ein Feld, füllt der Pinsel 1 × 1 nur die Seite unter dem Zeiger.
- **Höhe** (bei „Boden & Höhe“): Berge, Hügel und Kliffs. Eine **Stufe von 0 (Grund) bis 6** wählen und auf die Felder malen. Wo zwei Höhen
  aneinandergrenzen, entsteht von selbst eine Felswand. An eine Kliffkante setzt ein Tipp **Rampe, Treppe oder
  Kletterstelle**, Ziehen setzt mehrere nebeneinander, ein zweiter Tipp entfernt sie. Solange das Werkzeug gewählt ist,
  steht auf jedem erhöhten Feld seine Stufe. **„Ecke runden“** macht die Ecken eines Bergs rund, siehe unten.
- **Mauern & Türen:** von Punkt zu Punkt ziehen, **gerade oder in jedem Winkel schräg**. Türen, Gittertore, Geheimtüren und Fenster kommen per Tipp
  auf eine Mauer, auch auf eine schräge, **1 bis 8 Felder breit**. Eine breite Tür (Tor, Geheimtür, Fenster) ist ein einziges Element: Sie geht
  als Ganzes auf und zu, hat ein Schloss und lässt sich als Ganzes mit einem Hebel verbinden. Ist die Mauer bis zur nächsten Ecke oder
  Abzweigung kürzer, wird die Öffnung schmaler. Ein Tipp auf eine vorhandene Öffnung gibt ihr die gewählte Art und Breite; zwei Türen
  nebeneinander werden so zu einer. Stimmt beides schon, macht der Tipp wieder Mauer daraus. **„Abschließen“** und ein Tipp auf eine
  Tür schließt sie ab oder wieder auf. Tippst du die Tür mit „Auswählen“ an, legst du Schlüssel und Schwierigkeit fest (siehe
  „Schlüssel und Schlösser“); ohne beides öffnet sie nur der DM.
  **17 Mauerarten:** Stein, dunkler Stein, Sandstein, Ziegel, Marmor, Holz, Fachwerk, Palisade, Fels, Hecke, Eis und Knochen
  versperren Weg und Sicht; über **niedrige Mauer, Ruine, Zaun, Gitter und Energiewand** kann man hinwegsehen, aber nicht
  hindurchgehen. Ein **Gittertor** ist eine Tür, durch die man auch geschlossen hindurchsieht. Ein Tipp mit dem Mauer-Werkzeug (oder darüberziehen) ändert die Art einer vorhandenen Mauer.
- **Ecke runden** (bei „Mauern & Türen“ und „Höhe“): Radius wählen und auf eine Ecke tippen oder über mehrere ziehen. Derselbe Radius
  noch einmal macht sie wieder eckig. Sicht, Licht, Bewegung und Dächer folgen dem Bogen, und jenseits davon liegt der Boden
  von der anderen Seite. Neben Türen, Fenstern, Abzweigungen, Aufgängen und Nachbarecken wird der Bogen so klein, wie Platz ist.
  Bei Mauern müssen genau zwei gerade Mauern aufeinandertreffen. Ob ein Feld betretbar ist, entscheidet seine Mitte.
- **Dach** (bei „Raum“): Ein Tipp in ein Gebäude schaltet sein Dach aus, noch einer setzt es wieder drauf. **„Ganzes Gebäude“** nimmt alle
  aneinandergrenzenden Räume, **„Nur diesen Raum“** einen einzelnen (z. B. einen Innenhof oder ein eingestürztes Zimmer). Ohne Dach fallen Tageslicht,
  Regen und Schnee hinein, und Spieler sehen von außen kein Dach; der Innenraum bleibt im Nebel, bis ihn jemand sieht. Rot
  heißt mit Dach, die Sonne ohne. Teilt eine neue Mauer einen offenen Raum, bleibt das größte Stück offen. Nötig ist
  „Räume sind überdacht“ in den Karten-Einstellungen.
- **Objekte:** 192 Möbel, Behälter, Lichter, Verlies-, Handwerks-, Natur- und Außenobjekte aufstellen, drehen (R),
  verschieben, löschen (Entf). Gruppen grenzen die Auswahl ein.
- **Verstreuen** (bei „Objekte“): Der Pinsel (1 × 1 bis 9 × 9 Felder) verteilt beim Malen zufällig, was du ankreuzt: Laub-, Herbst-, Nadel- und
  kahle Bäume, Palmen und Kakteen, Büsche und Farne, Felsen, Blumen und Pilze, locker, mittel oder dicht. Nichts landet auf
  Dielen oder Pflaster, in Mauern, vor Türen, an Aufgängen oder auf anderen Objekten; Felsen lassen ringsum einen Weg frei.
  Auf flachem Wasser wachsen mit „Blumen & Pilze“ Schilf und Seerosen. **„Entfernen“** nimmt mit demselben Pinsel alle Pflanzen
  und Felsen dieser Sorten weg, auch einzeln aufgestellte. Ein Strich ist ein Schritt für „Rückgängig“.
- **Truhen füllen:** eine Truhe (Fass, Schrank …) antippen, **„Befüllen“** wählen und Münzen, Gegenstände und Notiz
  eintragen. Ein goldener Punkt zeigt befüllte Behälter. Es ist derselbe Inhalt wie in der Kartenansicht; nimmt dort
  jemand etwas heraus, während der Editor offen ist, bleibt der Stand vom Spieltisch.
- **Eigene Objekte:** „Neu bauen“ öffnet den **Objekt-Baukasten**. Dort setzt du Formen aus 18 Materialien und vorhandene
  Objekte zusammen (ziehen, vergrößern, drehen, Reihenfolge) und legst Größe (bis 6 × 6 Felder), Licht, Hindernis, flach am
  Boden, Behälter, Hebel, Durchgang und schwarzes Brett fest. Der Stift nimmt ein eingebautes Objekt als Vorlage oder ändert ein eigenes. Die Sammlung teilen
  sich alle Dungeon Master. Jede Karte enthält eine Kopie: Ändern wirkt auf die gerade offene Karte, andere Karten und
  gelöschte Objekte bleiben dort, wie sie sind.
- **Hebel:** einen aufgestellten Hebel antippen, **„Verbinden“** wählen und auf Türen, Gittertore, Geheimtüren und Lichter
  tippen; Linien zeigen, was er schaltet. Je Hebel legst du fest, ob **Spieler ihn umlegen dürfen**. Eigene Objekte werden
  im Baukasten mit „Hebel oder Schalter“ dazu, etwa ein Bücherregal vor einer Geheimtür.
- **Treppen, Leitern und Co. verlinken:** Nach dem Aufstellen (oder per Tipp auf ein vorhandenes Objekt) **„Zielkarte
  festlegen“** wählen: Karte, Ankunftspunkt und auf Wunsch der **Rückweg**. Auf selbst gebauten Zielkarten rastet der
  Ankunftspunkt auf Treppen und Leitern ein, und der Rückweg hängt dort gleich an der passenden. Das geht mit Treppen,
  Wendeltreppen, Leitern, Falltüren, Gitterrosten, Gruben, Brunnen, Portalen und Teleportkreisen, bei eigenen Objekten mit
  „Treppe oder Durchgang“. Es sind dieselben Übergänge wie in der Kartenansicht; verschiebst du die Treppe, ziehen beide
  Richtungen mit. Kopien und Raumvorlagen haben kein Ziel. Die Zielkarte muss es schon geben.
- **Schwarzes Brett verknüpfen:** Nach dem Aufstellen (oder per Tipp auf ein vorhandenes) unter **„Verknüpftes Brett“** eins
  der schwarzen Bretter auswählen, die unter Quests angelegt sind, und festlegen, ob **Spieler es selbst öffnen dürfen**.
  Kopien auf derselben Karte behalten die Verknüpfung, Raumvorlagen nicht. Eigene Objekte werden im Baukasten mit „Schwarzes
  Brett“ dazu.
- **Spielleitung – Fallen, Notizen, Briefe:** Fallen, Raumnotizen und [Briefe](#briefe-und-zettel) schon beim Bauen setzen, verschieben und bearbeiten. Es sind
  dieselben wie in der Kartenansicht: Was dort eingetragen wurde, erscheint auch im Editor, und umgekehrt. Ein Brief auf
  einem Tisch oder Brett wandert mit, wenn das Objekt verschoben wird. Kopien behalten Briefe, Raumvorlagen nicht.
- **Spielleitung – Übergänge, Startplätze:** Ein **Übergang** auf freier Stelle führt ohne Treppe auf eine andere Karte, etwa am Ende eines
  Weges, am Kartenrand oder an einem Stadttor. Antippen, Zielkarte (auch ein hochgeladenes Bild), Ankunftspunkt und auf Wunsch
  den Rückweg wählen. Ein Tipp auf einen Übergang ändert ihn, Ziehen verschiebt ihn, und Wege, die dort ankommen, ziehen beim
  Speichern mit. Ein Tipp auf eine Treppe legt deren Ziel fest. In der Kartenansicht gesetzte Übergänge erscheinen hier
  ebenfalls. **Startplätze** legen fest, wo ein [Kampf](#karte-im-kampf) die Gruppe und die Gegner aufstellt.
- **Spielleitung – Monster:** Ein Monster aus der Monster-Datenbank wählen und auf die Felder tippen, auf denen es warten soll. Noch ein Tipp
  entfernt es, Ziehen verschiebt es, große Monster belegen gleich mehrere Felder. **„Verborgen“** lässt es im Kampf verborgen starten.
  Der Kampf startet später [mit einem Klick auf den Raum](#kampf-aus-dem-raum-starten). Kopien, Raumvorlagen und duplizierte Karten
  nehmen die Monster mit. Ein Tipp mit „Auswählen“ auf ein graues Monster, das schon gekämpft hat, stellt es **wieder auf**.
- **Bereich, Vorlagen** (bei „Auswählen“): Rahmen um ein Stück Karte ziehen, dann **verschieben** (einfach ziehen), **kopieren, drehen, löschen** oder
  **als Vorlage speichern**. Mit kommt alles, was ganz im Rahmen liegt: Böden, Höhen, Mauern samt Rand, Türen, Objekte,
  Fallen und Notizen. Hebel bleiben mit allem verbunden, was mitkommt. Eine Kopie schwebt, bis „Einsetzen“ sie festmacht (Pfeiltasten schieben sie feldweise, R dreht, Esc bricht ab).
  Leerer Fels im Stück überdeckt nichts, Türen in einer gemeinsamen Mauer bleiben. Wo etwas wegkommt, wird der Boden wie
  die Umgebung. Beim Verschieben behalten Truhen ihren Inhalt, Kopien sind leer. **Strg/⌘ + C** und **V** gehen auch.
- **Vorlagen** auf jeder Karte einsetzen, sortiert in drei Gruppen:
  - **Räume:** die eigenen Vorlagen, dazu Schankraum, Küche, Schlafzimmer, Altarraum, Grabkammer, Wachstube, Kerker,
    Schatzkammer, Ritualraum, Alchemielabor, Bibliothek, Thronsaal, Kapelle, Schmiede, Lagerraum, Pferdestall, Badehaus
    und Höhlenlager.
  - **Festung:** Torhaus, Wehrturm, Wehrgang, Bergfried, Kaserne, Rüstkammer, Burghof, Holzfort und Burgruine zum
    Zusammensetzen, dazu eine ganze Burg (24 × 17 Felder) und eine Bergfestung (20 × 16).
  - **Gebirge:** Hügel, Steilwand, Berggipfel, Schlucht mit Brücke, Gebirgspass, Bergsee, Mineneingang, Vulkan und
    Steinkreis, alle mit Höhenstufen, Rampen, Treppen und Kletterstellen.

  Hebel in Kerker, Torhaus und Burg sind schon mit ihren Gittertoren verbunden. Die Sammlung eigener Vorlagen teilen sich
  alle Dungeon Master; umbenennen und löschen geht, während die Vorlage schwebt. Karten behalten, was schon eingesetzt ist.
- **Größe ändern:** oben über die Feldzahl (z. B. „24 × 17“) oder unter „Bereich, Vorlagen“. An jeder Seite kommen Felder dazu
  oder fallen weg (4 × 4 bis 60 × 60), eine Vorschau zeigt das Ergebnis und was dabei verloren geht. Neue Felder bekommen
  den Boden, der am Rand vorherrscht. Beim Speichern rücken Nebel, Figuren, Markierungen, Nadeln, offene Türen, von Hand
  Ergänztes und Wege von anderen Karten mit; Figuren und Nadeln außerhalb landen am Rand.
- Zwei Finger oder das Mausrad zoomen immer, zwei Finger verschieben die Karte bei jedem Werkzeug. **Strg/⌘ + Z** macht rückgängig.

**Karte auswürfeln:** Dungeon, Wildnis oder Dorf, dazu Name, Größe und Stil wählen, „Neu würfeln“, bis die Vorschau gefällt,
dann „Im Editor öffnen“. Alles ist zu Fuß erreichbar. Gespeichert wird erst mit „Speichern“ oder „Fertig“.

- **Dungeon** (**Verlies, Gruft, Kanalisation, Höhle**): Räume, Gänge, Türen, Licht und Einrichtung sind gesetzt, dazu ein
  Eingang und möglichst weit davon eine Schatzkammer, manchmal hinter einer Geheimtür. Mit **„Raumvorlagen einbauen“** kommen
  eigene Vorlagen dazu (flache, zusammenhängende Räume bis zur halben Kartengröße, höchstens 14 × 14).
- **Wildnis** (**Wald, Herbstwald, Gebirge, Sumpf, Schneeland, Wüste**): Bewuchs locker, mittel oder dicht, auf Wunsch mit **Weg**
  und **Fluss** (wo sie sich kreuzen, liegt eine Brücke). Dazu kommen Fundorte wie Lager, Ruine, Steinkreis, Teich, Gräber
  oder eine Hütte. Das Gebirge hat Höhenstufen mit Rampen, Treppen und Kletterstellen.
- **Dorf** (**Bauerndorf, Fischerdorf, Schneedorf, Wüstendorf**): Häuser mit Türen, Fenstern, Dach und Einrichtung an Straßen und einem
  Platz mit Brunnen (Feuer, Springbrunnen) und schwarzem Brett. Auf Karten ab 24 × 17 stehen je nach Platz auch Taverne, Schmiede, Laden
  und Kapelle, dazu Scheunen, Felder und Weiden; am Fischerdorf liegen Steg und Boote. **„Palisade mit Toren“** umzäunt es.

**Speichern und Entwürfe:** **„Speichern“** (Strg/⌘ + S) sichert die Karte und lässt den Editor offen, **„Fertig“** zeigt
die Übersicht und schließt ihn. Wer mit ungespeicherten Änderungen geht, auch über „Zurück“ im Browser, wird gefragt.
Jede Änderung liegt außerdem kurz danach als **Entwurf auf dem Gerät** und übersteht Neuladen, Absturz und leeren Akku:
Beim nächsten „Weiterbauen“ oder in der Kartenliste lässt er sich fortsetzen oder verwerfen. Abmelden löscht Entwürfe.

**„Ausprobieren“** zeigt vor dem Speichern, was eine Figur sieht, hell oder dunkel. Beim Speichern entstehen das
Kartenbild und daraus **Mauern, Türen, Fenster, Lichtquellen und schwieriges Gelände** (Geröll, morsche Dielen, Eis, Sumpf, Wasser, Säure, Lava, Abgrund); Säulen,
Statuen, Felsen und ähnliche Objekte versperren Sicht und Weg. Danach verhält sich die Karte wie jede andere, Geheimtüren sind auch im
Bild als Mauer gezeichnet. **„Weiterbauen“** ändert die Karte später: Nebel, Figuren, Fallen, Notizen, offene Türen und
von Hand ergänzte Mauern bleiben. Das Raster ist fest, die Größe lässt sich ändern. Alle Böden und Objekte zeichnet die App selbst, es sind
keine fremden Grafiken enthalten.

**Karte duplizieren:** Der Knopf in der Kartenliste und in der Kartenansicht legt eine Kopie an, z. B. dieselbe Taverne nach
dem Brand oder das nächste Stockwerk mit gleichem Grundriss. Mauern, Türen, Objekte, Fallen, Notizen, Briefe, Startplätze, Übergänge
und auf Wunsch der Inhalt der Behälter kommen mit, Figuren, Nadeln, Aufgedecktes und die Zuordnung zu einem Gebäude
nicht. Die Kopie ist für Spieler verborgen, bis der DM sie freigibt.

**Hebel im Spiel:** Auf der Karte trägt jeder verbundene Hebel einen Knopf. Umlegen schaltet alles um, was daran hängt:
Offenes schließt, Geschlossenes öffnet, Lichter gehen aus oder an. Der DM legt jeden Hebel um, Spieler nur freigegebene im
aufgedeckten Bereich, wenn ihre Figur direkt daneben steht (nicht durch eine Mauer); der DM bekommt dann eine Meldung.
Türen an einem Hebel können Spieler nicht von Hand bewegen. Wohin ein Hebel führt, sehen sie nicht. Nicht verbundene
Hebel, auch die auf früher gebauten Karten, bleiben Dekoration. Das Beispiel „Gruft“ enthält einen.

**Schlüssel und Schlösser:** Eine abgeschlossene Tür bekommt im Karten-Editor (Tür antippen) oder auf der Karte (Klick auf das
Schloss) einen **Schlüssel** und eine **Schwierigkeit zum Knacken**. Schlüssel legst du dort an, einer kann in mehrere Türen
passen. „Schlüssel verwalten“ zeigt, wo jeder passt und wer ihn hat, und gibt ihn direkt einem Charakter. Beim Befüllen von
Truhen und beim Verteilen von Beute findet ihn die Suche. Es zählt nur der angelegte Schlüssel, ein gleichnamiger Gegenstand
passt nicht; Umbenennen im Bogen, Weitergeben und die Gruppenkasse schaden ihm nicht. **Spieler** klicken auf das Schloss, wenn
ihre Figur direkt davor oder schräg daneben steht: Mit dem Schlüssel im Inventar geht die Tür auf, sonst würfeln sie
W20 + Geschicklichkeit, mit Übung im Diebeswerkzeug plus Übungsbonus („Expertise“ dahinter verdoppelt ihn), oder tragen ihren eigenen Wurf ein. Dafür
brauchen sie Diebeswerkzeug im Inventar oder die Übung darin. Nach einem Fehlschlag ist für diesen Charakter Schluss, bis der DM
neue Versuche erlaubt; je Schloss lässt sich einstellen, dass gleich wieder gewürfelt werden darf. Den SG und den gesuchten
Schlüssel erfahren Spieler nicht, der DM bekommt bei jedem Versuch eine Meldung. Türen an einem Hebel lassen sich so nicht öffnen.

**Schwarzes Brett im Spiel:** Jedes verknüpfte Brett trägt auf der Karte einen Knopf. Klickt der **DM** darauf, zeigt die
Tisch-Anzeige das Brett mit seinen Zetteln. Über der Karte steht dann **„Zurück zur Karte“**, damit zeigt die Anzeige wieder
diese Karte (oder den Kampf, der dort vorher lief); Musik und Wetter laufen weiter. Briefe, die auf der Karte am Brett hängen, stehen dort mit Text und Bild dabei. Ein **Spieler** öffnet es selbst, wenn
seine Figur höchstens 2 Felder entfernt steht und keine Mauer dazwischen ist. Das Brett erscheint nur bei ihm, und er kann
dort Zettel annehmen, auch wenn das Brett unter Quests geschlossen ist. Entwürfe und geheime Aufträge für andere bleiben
verborgen. Im Nebel sehen Spieler den Knopf erst, wenn das Feld aufgedeckt ist.

**Höhenstufen im Spiel:** Wer höher steht, sieht hinunter und über alles hinweg, was gleich hoch oder niedriger ist. Von
unten sieht niemand, was oben liegt, weder den Boden noch Figuren, auch nicht an einem Aufgang; ein Berg verdeckt
außerdem, was dahinter liegt. Dasselbe gilt für Licht: Eine Fackel im Tal beleuchtet den Berg nicht. Mauern versperren
die Sicht weiterhin auf jeder Höhe. Die Bewegungsanzeige führt nur über Aufgänge hinauf und hinunter, der Schritt über
eine **Kletterstelle kostet doppelt**. Ziehen lassen sich Figuren trotzdem überallhin, etwa beim Fliegen oder Springen.
Das Werkzeug „Sichtlinie“ nennt „steht höher“ als Grund. Große Figuren zählen mit ihrer höchsten Stufe. Früher gebaute
Karten bleiben flach, bis der DM über „Weiterbauen“ Höhen malt; hochgeladene Kartenbilder haben keine Höhen.

**Lava und Säure:** Zieht jemand eine Figur auf einer selbst gebauten Karte in **Lava oder Säure** oder beginnt im Kampf
ihr Zug dort, bekommt der DM über der Karte einen **Schadensvorschlag** mit fertig gewürfeltem Schaden. Er kann die Zahl
ändern, **halbieren**, **anwenden** oder **verwerfen**; ohne seinen Klick passiert nichts, und Spieler sehen den Vorschlag
nicht. Vorgabe sind **10W10 Feuerschaden** für Lava und **4W10 Säureschaden** für Säure. Im Karten-Editor steht der Wert
beim gewählten Boden und lässt sich **für jede Karte ändern** (Würfel oder feste Zahl, 0 schaltet ihn ab). Bei Monstern
zählt der Werteblock: Immune lösen nichts aus, Resistenz halbiert, Anfälligkeit verdoppelt. Im Kampf steht der Schaden im
Protokoll und lässt sich rückgängig machen, außerhalb geht er direkt in den Charakterbogen. Es zählt das Feld, auf dem
die Figur abgesetzt wird, nicht der Weg dorthin. Schritte innerhalb der Lava lösen nicht erneut aus. Freie Figuren ohne
Charakter und ohne Kampf haben keine Lebenspunkte und lösen deshalb nichts aus.

**Bewegtes Wasser:** Auf selbst gebauten Karten bewegen sich **Wasser, tiefes Wasser, Lava und Säure**, beim DM, bei den
Spielern und auf der Tisch-Anzeige. Das gilt auch für früher gebaute Karten, neu speichern ist nicht nötig. Boote, Mauern und Ufer stehen still,
im Nebel bewegt sich nichts. Ist am Gerät „Bewegung reduzieren“ eingestellt (oder kann der Browser kein WebGL 2), bleibt
das Bild stehen. Auf hochgeladenen Kartenbildern weiß die App nicht, wo Wasser ist, dort gibt es keine Bewegung.

**Lebendige Karten:**

- **Licht:** Lampen, Feuer und getragene Fackeln leuchten warm und nach außen schwächer, Kristalle, Portale und Pilze farbig. Bei *dämmrig* und *dunkel* ist
  die ganze Karte entsprechend abgedunkelt (beim DM im Dunkeln etwas heller). Flammen flackern, Funken steigen auf. Das gilt
  auch auf hochgeladenen Karten. Spieler sehen Lampen und Flammen nur, wo sie gerade hinsehen.
- **Natur** (selbst gebaute Karten): Baumkronen wiegen sich, bei hellem Tag ziehen Wolkenschatten über alles unter freiem
  Himmel, bei *dämmrig* und *dunkel* fliegen Glühwürmchen über Wiesen.
- **Boden und Schatten:** Grasbüschel, Blumen, Schilf am Ufer, Wagenspuren und Moos, dazu Schatten von Häusern und Bäumen. Sie sind ins Bild
  gezeichnet, frühere Karten bekommen sie nach erneutem Speichern über „Weiterbauen“.
- **Dächer:** Mit **„Dächer von außen zeigen“** (Karten-Einstellungen, unter „Räume sind überdacht“) sehen Spieler und
  Tisch-Anzeige selbst gebaute Häuser von außen mit Dach. Es verschwindet, sobald eine Figur der Gruppe hineingeht; durch Fenster und
  offene Türen sieht man weiter hinein. Räume, die überwiegend im Fels liegen (Verlies, Höhle), bekommen keins. Nötig ist
  der automatische Nebel. Neue gebaute Karten haben den Schalter an, frühere bleiben unverändert, bis der DM ihn einschaltet.
- **Figuren gleiten** auf ihr neues Feld, statt zu springen.

„Bewegung auf der Karte“ in den Karten-Einstellungen schaltet all das (auch das Wasser) für das eigene Gerät ab. Bei
„Bewegung reduzieren“ im System steht ohnehin alles still, das Licht bleibt.

Über jede Karte liegt ein
Raster als **Nebel des Krieges**: Mit dem Pinsel **„Aufdecken“** (1, 3 × 3 oder 5 × 5 Felder) zieht der DM über die
Bereiche, die die Gruppe entdeckt hat, mit **„Verdecken“** nimmt er sie zurück; **„Alles aufdecken/verdecken“** geht in
einem Schritt, der Nebel lässt sich auch ganz abschalten. Der DM sieht den Nebel halbdurchsichtig, Spieler deckend.

**Markierungen** setzt der DM per Klick: Beschriftung, Farbe, für Spieler sichtbar oder versteckt und eine Notiz nur für
den DM. Spieler sehen eine Markierung erst, wenn ihr Bereich aufgedeckt ist. Karten sind zunächst nur für den DM;
**„Für Spieler freigegeben“** macht sie im Reiter sichtbar, **„Den Spielern zeigen“** öffnet sie zusätzlich bei allen
Mitgliedern sofort groß. Aufdecken und Markierungen aktualisieren sich bei allen live, mit Zoom bis 400 %.

**Raster anpassen:** Viele Karten haben ein aufgedrucktes Raster. Mit **„Raster anpassen“** zieht der DM einen
Rahmen genau über z. B. 3 × 3 aufgedruckte Felder; die Vorschau zeigt das Raster sofort. Feinjustieren geht mit den
Knöpfen oder Pfeiltasten (Umschalt = größere Schritte), **+/−** ändert die Feldgröße. Danach gilt **1 Feld = 1,5 m**;
Nebel, Figuren und Markierungen nutzen dieses Raster, angeschnittene Felder am Rand inklusive. Das Raster lässt sich
ein- und ausblenden. Übernehmen setzt den Nebel zurück, vorhandene Figuren rasten neu ein.

**Spielfiguren:** Mit dem Werkzeug **„Figur“** stellt der DM Figuren auf – verknüpft mit einem Charakter der Geschichte
oder frei (Monster, NPC) mit Name und Farbe, auf Wunsch für Spieler verborgen. Die **Größe** folgt den SRD-Regeln:
1 Feld (winzig bis mittelgroß), 2 × 2 (groß), 3 × 3 (riesig), 4 × 4 (gigantisch, z. B. ein alter Drache); Figuren
füllen fast ihr Feld und **rasten ein** (ungerade Größen in die Feldmitte, gerade auf eine Rasterkreuzung). Figuren lassen sich ziehen, ein Klick
bearbeitet oder entfernt sie. **Spieler bewegen die Figur ihres eigenen Charakters selbst** (auch Mitbearbeiter des
Bogens); fremde Figuren sind für sie fest. Figuren im Nebel sehen Spieler nicht – außer ihrer eigenen.

**Ping:** Mit dem Werkzeug **„Ping“** (für alle) klickt man auf eine Stelle – bei allen, die die Karte offen haben,
pulsiert dort kurz ein Ring mit dem eigenen Namen. Auf nicht freigegebenen Karten sehen nur DMs den Ping.

**Gemeinsam zeichnen:** Mit **„Zeichnen“** (Taste D, für alle) skizziert jeder Pfeile und Pläne auf die Karte: **Stift**
für freie Linien oder **Pfeil** für gerade Pfeile, sechs Farben, dünn oder dick. Alle, die die Karte offen haben, und die
Tisch-Anzeige sehen den Strich schon beim Ziehen, mit dem Namen daneben. Auf dem Handy zeichnet ein Finger, zwei zoomen.
Die Zeichnung bleibt stehen, auch nach dem Neuladen, bis jemand sie entfernt: **„Rückgängig“** nimmt den eigenen letzten
Strich zurück, Spieler wischen ihre eigenen weg, der DM mit **„Zeichnung wegwischen“** in der Ecke der Karte alles auf
einmal. Auf nicht freigegebenen Karten sehen nur DMs die Zeichnung, nach der Freigabe alle. Gezeichnetes liegt über dem
Nebel. Kopien einer Karte und der Geschichten-Export enthalten es nicht, Papierkorb und Gesamtsicherung schon.

**Mauern, Türen und Fenster:** Mit **„Mauern & Türen“** zeichnet der DM die Wände der Karte nach – Grundlage für die
Sichtberechnung. Arten: **Mauer** (Linienzug: Punkte nacheinander anklicken, Doppelklick/Rechtsklick/Esc beendet),
**Tür** und **Fenster** (je zwei Klicks), **Raum** (Rahmen ziehen = vier Mauern) und **Löschen** (Linie anklicken).
**Einrasten** wählbar: **Raster** (Rasterecken), **Kanten im Bild** (nächste deutliche Linie, z. B. gedruckte Mauern
ohne Raster) oder **Frei** (genau dort, wo man klickt – auch abseits des Rasters und schräg). Enden vorhandener Linien
rasten immer ein, damit Mauern lückenlos anschließen; **Alt** gedrückt halten zeichnet vorübergehend frei. Mauern zeichnet die App nur für den DM; Spieler erhalten die Linien im aufgedeckten Bereich nur für die
Bewegungsanzeige. **Türen** erscheinen
als Knopf: ein Klick öffnet/schließt sie, **Umschalt+Klick** schließt ab bzw. auf. Spieler sehen Türen im aufgedeckten
Bereich und öffnen unverschlossene selbst. Eine automatische Erkennung von Mauern gibt es bewusst nicht – gedruckte
Karten sind dafür zu unterschiedlich (Texturen, Schatten, Möbel).

**Sicht, Licht und automatischer Nebel:** Mit **„Automatischer Nebel“** (überall von Anfang an eingeschaltet, im Zahnrad
je Karte abschaltbar) deckt die App selbst auf,
was die Figuren der Spielercharaktere sehen: Sichtlinie vom Mittelpunkt der Figur, Mauern und geschlossene Türen
blockieren, Fenster und offene Türen nicht. Der Sichtbereich hat **gerade Kanten**: Durch ein Fenster oder eine Tür
fällt die Sicht als Kegel, Säulen und Statuen werfen einen Schatten, Dunkelsicht ist ein Kreis. Ob eine fremde Figur zu
sehen ist, entscheidet die Mitte ihres Felds. Streicht der DM mit dem Pinsel über ein angeschnittenes Feld, ist es ganz
offen bzw. verdeckt. Bereiche, die vor dieser Version erkundet wurden, bleiben in ganzen Feldern offen. Einmal Gesehenes bleibt **erkundet** – Spieler sehen es weiter, aber
**abgedunkelt**, und fremde Figuren darin nur, solange sie gerade sichtbar sind. Beim Update auf die Version mit dieser
Voreinstellung wurde der automatische Nebel auch auf allen vorhandenen Karten eingeschaltet; Aufgedecktes blieb erhalten,
und Karten ohne Nebel des Krieges bleiben ganz sichtbar. Jeder Spieler erhält die Sicht seiner
eigenen Figuren (das Bild wird pro Spieler eingebrannt). **Licht** der Karte: *hell* (Sicht unbegrenzt), *dämmrig* und
*dunkel* – im Dunkeln sieht eine Figur nur, was in ihrer **Dunkelsicht** liegt oder von einer **Lichtquelle**
beleuchtet wird (Figur bearbeiten: Kerze 1,5 m, Fackel/Licht 6 m, Laterne 9 m hell plus gleich weit dämmrig). Die
Dunkelsicht kommt aus dem Charakterbogen (Merkmale → „Dunkelsicht (m)“; leer = aus „Sinne“/Volksmerkmalen gelesen,
z. B. „Dunkelsicht 18 m“ oder „Darkvision 60 ft“); freie Figuren bekommen sie im Figuren-Dialog. Mit **„Sicht der
Gruppe“** sieht der DM, was die Gruppe gerade sieht.

**Tageslicht in Räumen:** *hell* und *dämmrig* gelten für draußen. Mit **„Räume sind überdacht“** (Karten-Einstellungen)
hat jeder rundum von Mauern, Türen und Fenstern umschlossene Bereich ein Dach. Durch **Fenster** und **offene Türen**
fällt Licht als Kegel hinein (bis 6 m, Mauern halten ihn auf), der Rest des Raums ist eine Stufe dunkler: bei *hell*
draußen also dämmrig, bei *dämmrig* draußen dunkel. Ohne Fenster und mit geschlossener Tür ist der Raum **dunkel** –
dort sieht nur, wer Dunkelsicht oder eine Lichtquelle hat. Über eine offene Tür zum Nebenraum geht es genauso eine
Stufe dunkler weiter. DM, Spieler und Tisch-Anzeige sehen dämmrige und dunkle Räume abgedunkelt. **Innenhöfe:** Im
Werkzeug „Mauern & Türen“ (hochgeladene Karten) nimmt **„Innenhof“** einem Bereich per Klick das Dach, ein zweiter Klick setzt es wieder
drauf. Auf selbst gebauten Karten geht das im Karten-Editor mit **„Dach“**, auch für ganze Gebäude. Zäune, Ruinen und niedrige Mauern tragen kein Dach, Gitter und Energiewände schon (auf früher gebauten Karten
erst nach erneutem Speichern über „Weiterbauen“). Hat eine Mauer eine Lücke, gilt der Bereich als draußen. Neue Karten
haben den Schalter an, Karten von früher bleiben unverändert, bis der DM ihn einschaltet. Auch das Probespiel im
Karten-Editor rechnet damit.

**Zoomen:** − / + (25 % bis 400 %) oder **Strg/⌘ + Mausrad**; **„Ganze Karte“** passt die Karte vollständig in die
verfügbare Höhe ein. In der Kampfhilfe mit **„Nur Karte“** nutzt die Karte fast die ganze Fensterhöhe und startet
eingepasst.

**Kartenebenen (Übergänge):** Mit **„Übergang“** (Bearbeiten-Menü, Taste U) setzt der DM eine Treppe, Tür oder einen
Höhleneingang, der zu einer **anderen Karte** führt – mit **Ankunftspunkt** (Klick ins Vorschaubild der Zielkarte) und
auf Wunsch gleich dem **Rückweg**. Auf selbst gebauten Karten geht das im Karten-Editor, für Treppen und Leitern ebenso wie auf freier Stelle. Übergänge lassen sich im Werkzeug „Übergang“ **per Ziehen verschieben** (auch der
automatisch angelegte Rückweg); der Ankunftspunkt des Gegenstücks auf der anderen Karte zieht mit. Ein Klick auf den
Übergang bietet **„Gruppe hinüberführen“** (alle Spielerfiguren wechseln auf die Zielkarte rund um den Ankunftspunkt;
die Zielkarte wird freigegeben) und in der Kampfhilfe als Hauptknopf **„Mit dem ganzen Kampf hinüber“** (auch die
Monster ziehen mit, der Kampf ist danach mit der neuen Karte verknüpft, die Spieler sehen sie sofort). Eine
Tisch-Anzeige, die die bisherige Karte oder diesen Kampf zeigt, wechselt mit. Ist die Kartenleiste schmal (z. B. Karte
neben den Kampfkarten auf dem Laptop), werden die Knöpfe kleiner und nur das aktive Werkzeug ist beschriftet. Spieler sehen Übergänge im aufgedeckten Bereich und können
die Zielkarte ansehen, sobald sie freigegeben ist.
Die Fenster an Übergängen und Markierungen bleiben immer ganz im Bild, auch wenn das Symbol am Rand der Karte sitzt; ein
Klick daneben oder Esc schließt sie.

**Geheimtüren, Fallen, Raumnotizen (nur DM):** Im Mauern-Werkzeug zeichnet der Modus **„Geheimtür“** eine Tür, die
Spieler als Wand sehen (auch bei Sicht und Bewegung), bis der DM sie öffnet – dann ist sie entdeckt. Das Werkzeug
**„Falle“** (Taste X) legt einen nur für den DM sichtbaren Bereich (1 Feld bis 13×13) mit Beschreibung und optionalem
Rettungswurf (Attribut + SG) an: Betritt eine Figur ihn, bekommt der DM eine Meldung samt Ping, ein Charakter sofort die
Rettungswurf-Aufforderung (würfeln oder eigenen Wert eintragen); standardmäßig löst sie nur einmal aus und ist danach
entschärft (grau). **„Raumnotiz“** (Taste O) setzt Nadeln mit Titel und Text – ein Klick zeigt z. B. den Vorlesetext
des Raums, ohne das Kampagnenbuch zu öffnen.

**Startplätze (nur DM):** Mit dem Werkzeug **„Startplätze“** (Taste Y, bei selbst gebauten Karten im
Karten-Editor unter „Spielleitung“) tippt der DM Felder an, auf denen die **Gruppe** (samt Verbündeten) oder die **Gegner** beginnen; noch ein
Tipp entfernt den Platz. Die Beispielkarten bringen Startplätze mit. Spieler erfahren nichts davon.

**Behälter mit Beute (Truhen, Fässer, Schränke):** Auf selbst gebauten Karten sind Truhen, Fässer, Kisten, Regale und
ähnliche Objekte von selbst Behälter: Der DM klickt sie in der Kartenansicht oder im Kampf an. Auf hochgeladenen Karten
setzt er sie mit dem Werkzeug **„Behälter“** (Taste B) und kann sie damit auch verschieben. Hinein kommen **Münzen** und
**Gegenstände**, dazu eine Notiz nur für den DM. Ein Tipp ins Gegenstandsfeld öffnet die **Bibliothek** (magische
Gegenstände, Rüstung, Waffen, Gegenstände und Ausrüstung der Geschichte), Tippen filtert nach deutschem und englischem
Namen oder Kategorie, freier Text geht weiterhin. Das gilt auch im Karten-Editor und beim Verteilen von Beute. Steht eine
Charakterfigur auf dem Feld oder direkt daneben, pulsiert ein befüllter Behälter. **„Öffnen“** zeigt den Inhalt sofort
den **angehakten Charakteren** (wer davor steht, ist vorausgewählt), dazu kommt eine Benachrichtigung. Alle anderen
sehen weder Behälter noch Inhalt. Die Spieler nehmen einzelne Stücke, Teilmengen oder alles in den **eigenen Bogen** oder in die
**Gruppenkasse**, Münzen auf Wunsch gleichmäßig aufgeteilt. Wer zuerst zugreift, bekommt es. Der DM sieht, wer was
genommen hat, und kann jederzeit nachlegen oder wieder schließen. Der Inhalt bleibt beim Weiterbauen erhalten: Der
Behälter wandert mit seinem Objekt mit, und wird das Objekt gelöscht, bleibt ein befüllter Behälter an der Stelle
stehen. Er steckt auch im Geschichten-Export (ohne die Angabe, für wen er offen war).

**Stockwerke (eine Karte mit Ebenen):** Über **„Ebene“** in der Kartenansicht ordnet der DM eine Karte einem Gebäude zu
und gibt Ebenen-Namen und Reihenfolge an (z. B. Keller −1, Erdgeschoss 0, Turm 2). Karten desselben Gebäudes erscheinen
in der Liste gruppiert und lassen sich oben in der Kartenansicht per Ebenen-Umschalter wechseln; nicht freigegebene
Ebenen sehen Spieler nicht. Treppen zwischen den Ebenen lassen sich weiterhin als Übergänge anlegen.

**Notiz-Nadeln für alle:** Mit dem Werkzeug **„Notiz-Nadel“** (Taste J) setzt jedes Mitglied eigene Nadeln auf eine
freigegebene Karte – z. B. „Hier war die Falle“ – mit Farbe und wahlweise **für die ganze Gruppe** oder **nur für sich**
(Schloss-Symbol). Geteilte Nadeln zeigen, wer sie gesetzt hat; ändern kann nur der Besitzer, der DM darf geteilte Nadeln
entfernen. Private Nadeln bleiben auch für den DM unsichtbar.

**Zauber-Zielhilfe:** Im Schablonen-Werkzeug bietet **„Aus Zauber …“** die Zauber der eigenen Charaktere an. Die Wahl
stellt Form und Größe der Schablone aus dem Zaubertext ein (z. B. Feuerball → Kugel 6 m, Kältekegel → Kegel 18 m) und
zeigt die Reichweite als gestrichelten Ring um die eigene Figur.

**Gemeinsame Schablonen und Zauberflächen, die bleiben:** Eine gelegte Zauber-Schablone lässt sich mit **„Für alle
zeigen“** teilen. Sie erscheint bei allen (auch auf der Tisch-Anzeige) mit dem Namen dessen, der sie gelegt hat, bis sie
abläuft oder entfernt wird (Spieler: eigene, DM: jede oder alle auf einmal). Vor dem Teilen stellt man ein, was die Wahl
„Aus Zauber …“ schon aus dem Zaubertext vorgibt; später ändert es ein Klick auf das Namensschild:

- **Runden:** So lange bleibt die Fläche im Kampf, das Schild zählt mit. Eine Runde vergeht jedes Mal, wenn die Reihe
  wieder bei dem ankommt, in dessen Zug sie entstand (auch wenn er besiegt ist). Das Ablaufen steht im Protokoll,
  „Rückgängig“ holt sie zurück. Endet der Kampf, verschwinden Flächen mit Dauer. Leer = bis sie jemand entfernt. Ab einer
  Stunde Wirkungsdauer bleibt das Feld leer.
- **Wandert mit:** Die Fläche bewegt sich mit dieser Figur, auch über Übergänge auf eine andere Karte, und verschwindet mit
  ihr. Eine Kugel hat die Figur in der Mitte. Spieler können nur Figuren wählen, die sie sehen.
- **Sicht:** Durch **Nebel** und **Dunkelheit** sieht niemand hinein, hindurch oder heraus, auch nicht mit Dunkelsicht; wer
  darin steht, sieht nur sein eigenes Feld. Dunkelheit löscht außerdem Fackeln und Laternen in der Fläche. Das gilt für den
  automatischen Nebel und das Werkzeug „Sichtlinie“; ohne automatischen Nebel ist die Fläche nur zu sehen. Ausnahmen wie
  Teufelssicht oder Wahrer Blick kennt die App nicht. Es zählt die gezeichnete Form, auch wenn sie über eine Mauer reicht.

Wandert eine Fläche mit einer Figur, die der DM verborgen hat, sehen Spieler weder sie noch ihre Wirkung, bis die Figur
aufgedeckt ist. Steht die Figur sichtbar, aber außer Sicht, erscheint die Fläche erst, wenn jemand bis an ihren Rand sieht.

**Schwieriges Gelände:** Mit **„Gelände“** (Taste G, auf hochgeladenen Karten) malt der DM Geröll, Sumpf oder Unterholz (schraffiert). Wo der gebaute Boden es schon zeigt (Wasser, Eis, Geröll …),
entfällt die Schraffur, außer der DM malt gerade Gelände. Jeder Schritt
hinein kostet doppelt – die grüne Bewegungsanzeige im Kampf rechnet das mit ein. Spieler sehen Gelände im aufgedeckten
Bereich.

**Feste Lichtquellen:** Mit **„Licht“** (Taste L) setzt der DM Kerzen, Fackeln, Laternen oder Lagerfeuer (helles Licht
plus gleich weit dämmriges). Sie zählen bei Dunkelheit für die Sicht der Gruppe; ein Klick schaltet sie an oder aus
(auch im Kampf), mit dem Licht-Werkzeug entfernt ein Klick sie. Mauern und geschlossene Türen halten das Licht auf,
auch im gelben Schein, den der DM sieht; durch Fenster, offene Türen, niedrige Mauern, Ruinen, Zäune, Gitter und
Energiewände fällt es hindurch.

**Bilder auf den Figuren:** Monster und NPCs siehe [Bilder für Monster und NPCs](#bilder-für-monster-und-npcs). Hat ein Charakter im Bogen ein Bild (Hintergrund → Charakterbild), zeigt seine Figur
auf der Karte dieses Bild als rundes Vorschaubild statt des Namenskürzels – auch auf der Tisch-Anzeige. Rahmen und
Markierungen (am Zug, Ziel, eigene Figur, Zustandsbalken) bleiben; besiegte Figuren zeigen weiter den Totenkopf.

**Taktik im Kampf:** Ist eine Karte mit dem Kampf verknüpft, zeigt sie für den Teilnehmer am Zug die **erreichbaren
Felder** grün an (Bewegungsrate aus dem Charakterbogen bzw. dem Monster-Werteblock, z. B. „9 m“ oder „30 ft.“; 1,5 m je
Feld, diagonal gleich; Mauern, Fenster und geschlossene Türen versperren den Weg, für Spieler zählen nur aufgedeckte Felder).
Spieler sehen das nur für ihre eigene Figur, der DM für alle; abschaltbar über das Häkchen „Bewegung …“. Fährt man über
eine andere Figur, steht neben ihrem Namen der **Abstand** zur Figur am Zug (Kante zu Kante, angrenzend = 1,5 m) –
beim gewählten Ziel immer. Das Werkzeug **„Schablone“** (für alle) legt Zauberflächen auf die Karte: **Kugel/Radius**
(Rasterkreuzung anklicken), **Kegel** (Ursprung drücken und in Richtung ziehen; am Ende so breit wie lang),
**Linie** (1,5 m breit) und **Würfel**, Größe wählbar (Vorgaben wie Feuerball 6 m, Brennende Hände 4,5 m, Blitz 30 m,
Donnerwoge 4,5 m). Die Fläche
erscheint orange als echte Form (Kreis, Kegel, Balken, Quadrat), betroffene Figuren werden hervorgehoben und mit Namen
aufgelistet. Getroffen ist eine Figur, wenn die Mitte eines ihrer Felder in der Fläche liegt.
Die anderen sehen sie erst nach „Für alle zeigen“.

**Sichtlinie und Deckung:** Das Werkzeug **„Sichtlinie“** (Taste S, für alle) prüft zwei Figuren: erst anklicken, wer
schaut oder angreift, dann das Ziel. Eine farbige Linie und die Zeile darunter zeigen für **beide Richtungen**, ob die
eine die andere sieht und welche Deckung gilt: **keine**, **halbe** (+2 auf RK und Geschicklichkeitsrettungswürfe),
**Dreiviertel** (+5) oder **volle** (nicht direkt anvisierbar). Gerechnet wird mit Linien von der günstigsten Ecke des
Angreifers zu den vier Ecken des Zielfelds: ein bis zwei verdeckt = halbe, drei = Dreiviertel, alle vier = volle Deckung.
Mauern und geschlossene Türen verdecken; durch ein Fenster gilt Dreivierteldeckung (wie bei einer Schießscharte), eine
Kreatur im Weg gibt halbe Deckung (besiegte Monster zählen nicht). Bei Dunkelheit zählen Lichtquellen und Dunkelsicht. Das
Ergebnis aktualisiert sich, sobald eine Figur zieht oder eine Tür aufgeht. Spieler können nur Figuren wählen, die sie
sehen; verborgene Figuren, Geheimtüren und die Dunkelsicht der Gegner verrät das Werkzeug nicht. Das Ergebnis ist eine
Hilfe, das letzte Wort hat der DM.

Der Nebel ist **serverseitig eingebrannt**: Spieler bekommen nie das Originalbild, sondern ein vom Server erzeugtes
Bild, in dem verdeckte Bereiche schwarz sind (auch über die direkte Bildadresse lässt sich nichts aufdecken).
Markierungen in verdeckten Bereichen schickt der Server gar nicht erst an Spieler. Nur der DM sieht das Original.

### Große Karten schneller laden

Bilder von Karten, Handouts, NPCs und aus dem Kampagnenbuch liefert der Server auf Wunsch verkleinert (`?w=480`,
`960`, `1600` oder `2560`, als WebP, im Speicher zwischengespeichert). Übersichten laden nur kleine Vorschaubilder;
eine geöffnete Karte erscheint sofort als kleine Vorschau und blendet dann die Auflösung ein, die zum Bildschirm
passt (Fensterbreite × Pixeldichte, beim Hineinzoomen höher). Das Original bleibt erhalten und wird z. B. für das
Einrasten von Mauern weiter verwendet.

### Tisch-Anzeige (TV am Spieltisch)

Für Runden am selben Tisch: Ein zweiter Bildschirm (TV, Beamer, Tablet) zeigt, was der DM dorthin schickt – der DM
behält am Laptop seine DM-Ansicht. Unter **DM-Bereich → Mehr → „Tisch-Anzeige“** (auch in der Kampfhilfe)
erzeugt der DM einen **geheimen Link** samt QR-Code. Am TV öffnen (QR-Code scannen oder Link eintippen) oder per
„In neuem Fenster öffnen“ ein Fenster auf den zweiten Bildschirm ziehen; **„Vollbild“** unten rechts. Eine Anmeldung
am TV ist nicht nötig, es braucht kein extra Benutzerkonto.

Umgeschaltet wird mit **„Auf Tisch-Anzeige“** bei einer Karte (Menü „Zeigen“), im Kampf und bei Handouts – in der
Kampfhilfe mit verknüpfter Karte steckt es im „Zeigen“-Menü der Karte und schickt dort den ganzen Kampf (Karte und
Initiative), ohne Karte ist es ein Knopf oben; im Dialog geht es zurück zum
**Wartebild** (Name der Geschichte). Der TV wechselt sofort (Live-Verbindung, verbindet sich nach WLAN-Aussetzern
selbst neu und fragt zusätzlich jede Minute nach) und hält den Bildschirm wach, wo der Browser das kann.

**Ausschnitt auf dem Fernseher:** Im Menü **„Zeigen“** über der Karte (auch im Kampf) wählt der DM, wie viel von ihr zu
sehen ist. Das gilt je Karte und bleibt gespeichert.

- **Automatisch folgen** (Voreinstellung, auch für vorhandene Karten): im Kampf alle Figuren, die die Spieler sehen
  können, sonst die Gruppe. Kleine Schritte lassen das Bild stehen, bei größeren gleitet es mit, und stehen alle weit
  auseinander, zoomt es heraus. Besiegte Gegner zählen nicht mehr. Verborgene Gegner beeinflussen den Ausschnitt nie.
- **Selbst festlegen:** Auf der Karte des DMs liegt ein blauer Rahmen „Das zeigt der Fernseher“, am Rand oder am Schild zu
  verschieben und an den Ecken größer oder kleiner zu ziehen. Er hat das Format 16:9; ist daneben noch Platz (z. B. im Kampf neben der
  Zugliste), zeigt der Fernseher etwas mehr, nie weniger.
- **Ganze Karte:** wie früher. Vom Rahmen führt auch der Knopf am Schild dorthin zurück.

Namen, Lebensbalken und Zustände an den Figuren wachsen mit.

**Bleibt die Karte schwarz?** Neue Karten beginnen mit eingeschaltetem **automatischen Nebel**; „Für Spieler freigegeben“
deckt noch nichts auf. Solange nichts aufgedeckt ist, steht auf dem TV „Noch liegt alles im Nebel …“, und der DM sieht
über der freigegebenen Karte einen Hinweis mit „Alles aufdecken“ und „Nebel ausschalten“. Figuren decken ihre
Sicht nur beim **automatischen Nebel** auf; stehen schon welche da, bietet der Hinweis an, ihn einzuschalten. Umgekehrt
braucht der automatische Nebel die Figur mindestens eines Spielercharakters auf der Karte.

- **Stimmungsbild:** im Dialog ein Bild mit Titel und Untertitel wählen (z. B. „Die Taverne zum Grünen Drachen“ oder
  „Pause – weiter in 10 Minuten“) – bildschirmfüllend mit langsamem Zoom, statt des schlichten Wartebilds.
- **Würfel rollen über den TV:** Würfe erscheinen zuerst als animierte Würfel (Form je Würfelart, taumelnd, Zahlen
  flackern), landen auf dem Ergebnis – danach die Karte mit Summe, Anlass und Erfolg.
- **Pausen-Timer und Zug-Uhr:** im Dialog einen Countdown starten (5/10/15 Minuten oder eigene Zeit, eigene
  Beschriftung) – groß unten auf dem TV, danach „Weiter geht’s!“. Die **Zug-Uhr** (30 s bis 3 min je Zug) läuft im Kampf
  als Ring oben rechts ab und beginnt bei jedem Zugwechsel neu.
- **Geräuschkulisse:** im Dialog eigene Audiodateien hochladen (MP3, OGG, WAV …, bis 20 MB je Datei), abspielen,
  anhalten, Lautstärke, Wiederholen. Der TV blendet weich über; weil Browser Ton erst nach einem Klick erlauben,
  zeigt der TV beim ersten Mal „Ton einschalten“.
- **Kurze Geräusche:** Der Knopf **„Geräusche“** oben im DM-Bereich öffnet eine kleine Leiste, die offen bleibt, während
  der DM zwischen Karte, Kampf und Ablauf wechselt. Ein Tipp spielt Türknarren, Tür fällt zu, Klopfen, Donner, Wolfsgeheul,
  Gebrüll, Klingen, Explosion, Glocke, Hornruf, Zauber oder Münzen auf dem TV – über der laufenden Musik, auch mehrere
  gleichzeitig. Eigene Geräusche (bis 5 MB) lassen sich dort hochladen; sie stehen getrennt von der Musik. Die Lautstärke
  ist unabhängig von der Musik, „Anhalten“ beendet nur die Geräusche. Mit „Auch auf diesem Gerät abspielen“ hört der DM
  sie zusätzlich selbst. Hat am TV noch niemand geklickt, erscheint dort „Ton einschalten“; das wartende Geräusch folgt dann.
- **Wetter und Stimmung:** Regen, Gewitter (mit Blitzen), Schnee, Nebel, Fackelschein oder Glut als animierte Ebene
  über allem, was die Anzeige gerade zeigt; Regen, Gewitter, Schnee und Nebel sparen überdachte Räume der Karte aus (bei „Bewegung reduzieren“ im System deutlich ruhiger).
- **Würfe groß:** öffentliche Würfe aus dem Würfelverlauf, Todesrettungswürfe und angeforderte Rettungswürfe der
  Spieler erscheinen einige Sekunden groß auf dem TV (Name, Anlass, Ergebnis, natürliche 20/1, Erfolg/Fehlschlag).
  Verdeckte Würfe nie. Im Dialog abschaltbar („Würfe groß einblenden“).
- **Karte:** ganze Karte bildschirmfüllend, wie Spieler sie sehen, bei automatischem Nebel mit der **Sicht der ganzen
  Gruppe** (alle Spielerfiguren zusammen); Figuren, Türen, Markierungen und Pings live.
- **Kampf:** die verknüpfte Karte (Figuren mit Zug, grobem Zustand und Bewegungsanzeige) und daneben die
  **Initiative-Reihenfolge** mit Runde, Teilnehmer am Zug, Zustandsbalken und Zuständen – Monsterwerte bleiben
  verborgen wie für Spieler. Ohne Karte nur die Initiative, groß.
- **Handout:** Bild und Text groß.
- **Fortschrittsuhren:** klein am Rand oder groß über dem ganzen Bild (siehe [Fortschrittsuhren](#fortschrittsuhren)).
- **Rückblick:** der letzte Sitzungsbericht als „Was bisher geschah“ (siehe [Spielabend starten](#spielabend-starten)).

Der Link zeigt nur den gerade geschickten Inhalt (andere Karten oder Handouts sind darüber nicht abrufbar). Mit
**„Neuer Link“** wird der alte ungültig, **„Widerrufen“** schaltet die Anzeige ab – ein offener TV zeigt dann „Link nicht
gültig“.

### Quests: Angebote, geheime Aufträge und schwarzes Brett

Unter **Infotafel → Quests** legt der DM Aufträge an – neue Quests starten als **Entwurf** (nur für den DM sichtbar).
Ausgegeben werden sie auf drei Wegen:

- **Auftrag an alle:** **„Anbieten“ → An alle Spieler**. Bei allen Spielern öffnet sich sofort ein Fenster (auch
  Benachrichtigung/Push) mit Auftraggeber, Belohnung und Beschreibung; **jeder entscheidet für sich**: *Annehmen* oder
  *Ablehnen* (optional mit Begründung, die nur der DM sieht). Wer annimmt, ist dabei („Dabei: Frodo“), die Quest wird
  aktiv. Der DM sieht alle Antworten an der Quest.
- **Geheimer Auftrag:** **„Anbieten“ → Geheim an einen Charakter**. Nur dieser Charakter (Spieler und Mitbearbeiter)
  sieht die Quest – auch nach dem Annehmen, auch nicht im Kalender. **„Für alle aufdecken“** macht sie später öffentlich.
- **Schwarzes Brett:** Der DM legt Bretter an (z. B. „Zum tänzelnden Pony“, „Grüner Drache“) und heftet Quests an
  („Zettel anheften“ oder im Quest-Formular „Schwarzes Brett“). Jede Quest hängt an höchstens einem Brett und ist nur dort
  zu bekommen – so gibt es je Ort eigene Aufträge.
  **„Brett öffnen“** (die Gruppe betritt das Wirtshaus) zeigt das Korkbrett sofort bei allen Spielern; jeder nimmt
  Zettel an oder ignoriert sie. **„Brett schließen“** (die Gruppe geht) lässt alles verschwinden, was jemand nicht
  angenommen hat – beim nächsten Öffnen hängen die ignorierten Zettel wieder da (vorher austauschbar). Mit **„Auf
  Tisch-Anzeige“** erscheint das Brett groß auf dem TV. Auf selbst gebauten Karten lässt es sich mit dem Objekt „Schwarzes
  Brett“ verknüpfen, dann lesen Spieler es dort aus der Nähe.

Angebote können eine **Frist** nach dem Kampagnenkalender haben („der Bote wartet bis zum 5. Tag“) und verfallen danach;
**„Zurückziehen“** beendet ein Angebot sofort, **„Erneut anbieten“** lässt Abgelehnte neu entscheiden. Quests, die
jemand angenommen hat, sehen die übrigen Spieler in der Übersicht (mit Teilnehmern) – außer geheimen.

**Abschließen mit Belohnung:** **„Abschließen“** (oder Status „Erledigt“) öffnet den bekannten Beute-Dialog: Münzen in die
Gruppenkasse, **unter den Teilnehmern aufgeteilt** oder an einen Charakter, Gegenstände (mit Verweis auf magische
Gegenstände und Wiki-Ausrüstung) in die Gruppenkasse oder direkt an Charaktere – dazu **EP je Teilnehmer** (einzeln
änderbar). Leer abschicken schließt die Quest ohne Belohnung ab. Empfänger werden benachrichtigt.

### Gruppenwurf und eigene Würfe

Im DM-Bereich und in der Kampfhilfe (Menü „Kampf“) fordert der DM mit **„Gruppenwurf“** eine
**Fertigkeitsprobe** (z. B. Wahrnehmung) oder einen **Rettungswurf** von ausgewählten Charakteren an – mit oder ohne SG
und Anlass. Im Dialog stehen bei jedem Charakter der Bonus laut Bogen und der **passive Wert** (10 + Bonus). **Verdeckt**
sehen Spieler nur den eigenen Wurf, ohne SG und Erfolg; der DM sieht alles. Bei den Spielern öffnet sich die
Aufforderung auf jeder Seite.

**Begegnungsvorlagen:** Unter „Hinzufügen ▾ → Vorlagen …“ speichert der DM die Gegner eines Kampfs unter einem Namen
(gleichnamige Monster mit gleichen Werten werden zur Gruppe, z. B. „3× Ork · 1× Ork-Häuptling“; Taktik, legendäre
Aktionen und Verknüpfung zur Monster-Datenbank bleiben erhalten). In jedem anderen Kampf – auch in anderen Geschichten –
fügt **„Übernehmen“** die Gruppen mit fortlaufenden Namen und frisch gewürfelter Initiative hinzu.

**Zufallsbegegnung:** In der Kampfhilfe unter „Hinzufügen ▾ → Zufallsbegegnung“ Gebiet (Wald, Gebirge, Sumpf,
Unterreich, Stadt, Dungeon …) und Schwierigkeit (niedrig/mittel/hoch) wählen. Die App rechnet mit den Stufen der
Charaktere der Geschichte das EP-Budget (SRD) aus und schlägt drei Zusammenstellungen vor – aus der **eigenen
Monster-Datenbank** (passend über das Feld „Lebensraum“, mit Werteblock) und/oder einer **eingebauten Liste von
SRD-5.1-Monstern** (Werte CC-BY-4.0, Gebiete von uns zugeordnet). „Neu würfeln“ für andere Vorschläge, „Übernehmen“
fügt die Monster mit gewürfelter Initiative hinzu.

**Flächenschaden in einem Schritt:** Liegt eine geteilte Schablone auf der Kampfkarte, zeigt die Kampfhilfe „Schablone
trifft: … → Rettungswurf + Schaden“. Im Dialog „Rettungswurf anfordern“ gibt man den Schaden als Zahl oder Würfel
(„8W6“, „2d10+3“) gleich mit – der Server würfelt ihn sofort – und kann ihn **automatisch anwenden** lassen, sobald
alle gewürfelt haben (Fehlschlag voll, Erfolg halb).

**Gelegenheitsangriff auslösen:** Verlässt eine Figur die Reichweite von Gegnern, erscheint beim DM eine Leiste mit
„Ork 1: Gelegenheitsangriff“ – ein Klick würfelt Angriff und Schaden aus dem Werteblock gegen die fliehende Figur und
hakt die Reaktion im Zug-Tracker ab.

**Monster-Taktik:** Beim Bearbeiten eines Monsters lässt sich eine Taktik-Notiz hinterlegen (z. B. „flieht bei halben
LP“). Sie steht auf der Kampfkarte (nur DM), wird hervorgehoben, wenn das Monster am Zug ist oder auf halbe LP fällt,
und meldet sich dann zusätzlich als Hinweis.

**Konzentrationswurf automatisch:** Bekommt ein konzentrierender Teilnehmer im Kampf Schaden, wird sofort gewürfelt
(SG 10 bzw. halber Schaden): **Monster** würfeln selbst (KON-Rettungswurf laut Werten), bei **Charakteren** öffnet sich
beim Spieler die Aufforderung (würfeln oder eigenen Wert eintragen). Misslungen endet die Konzentration – im Bogen
bzw. als Zustand –, bei 0 LP sofort. Alles steht im Kampfprotokoll.

**Gelegenheitsangriff-Hinweis:** Zieht jemand im Kampf eine Figur aus dem Nachbarfeld eines Gegners heraus, werden
die betroffenen Gegner auf der Karte kurz mit „Reaktion möglich“ markiert, und alle sehen einen Hinweis. Wer seine
Reaktion im Zug-Tracker schon abgehakt hat oder bei 0 LP ist, zählt nicht.

**Initiative per Aufforderung:** In der Kampfhilfe zeigt der Hinweis „… Teilnehmer ohne Initiative“ den Knopf
**„Anfordern“** (auch im Menü „Runde“). Spieler, deren Charaktere noch keine Initiative haben, bekommen auf jeder Seite
„Initiative würfeln“ (W20 + Initiative laut Bogen) – oder tragen ihren eigenen Wurf ein; der Wert landet sofort in der
Reihenfolge und im Kampfprotokoll.

Bei **jeder Wurf-Aufforderung** (Gruppenwurf, Initiative und Rettungswurf im Kampf) kann man in der App **würfeln** (W20 + Bonus
aus dem Bogen) **oder selbst würfeln und das Gesamtergebnis eintragen** – das Ergebnis ist dann als „selbst gewürfelt“
markiert. Offen gewürfelte Ergebnisse erscheinen auch groß auf der Tisch-Anzeige.

### Mit echten Würfeln spielen

Überall, wo die App am Spieltisch würfelt, lässt sich stattdessen ein eigener Wurf eintragen:

- **Gesamtergebnis mit allen Boni:** Waffen- und Zauberangriff, Schaden, Heilung, Heiltrank, Ladungen magischer
  Gegenstände bei der Rast (auch bei der Rast der ganzen Gruppe), Würfelbecher, Schloss knacken. Im Angriffsdialog hält
  „Eintragen“ nur fest, was dort steht; die App würfelt nichts dazu. Bei Zauber, Trank und Ladungen würfelt sie, was leer
  bleibt.
- **Augenzahl ohne Bonus:** Trefferwürfel bei der kurzen Rast, Todesrettungswurf, Zufallstabellen in den DM-Notizen und
  der W100 für Begegnungen auf Reisen.
- **Monster:** „Monster selbst würfeln“ im Zahnrad „Kampf-Einstellungen“ fragt beim Klick auf Angriff oder Schaden nach dem
  Ergebnis. Dieselbe Wahl im Dialog „Rettungswurf anfordern“ lässt auch die Rettungswürfe der Monster offen. Sie gilt
  für dieses Gerät.

Eingetragene Würfe stehen wie alle anderen im Würfelverlauf und auf der Tisch-Anzeige, aber ohne Einzelwürfel und mit dem
Zusatz „selbst gewürfelt“. In die Würfelstatistik zählen sie nicht. Die Aufladung von Monsterfähigkeiten („Aufladung
5–6“) würfelt die App zu Zugbeginn weiter selbst.

### Würfelstatistik

Im Würfelfenster zeigt **„Statistik“** neben „Würfe der Gruppe“, wie die Würfel heute Abend (letzte 12 Stunden) oder
insgesamt gefallen sind: Würfe, W20, **Ø W20**, natürliche 20 und 1 je Spieler bzw. Charakter, dazu **Glückspilz** und
**Pechvogel** (ab drei W20). Gezählt werden nur öffentliche Würfe; bei Vorteil/Nachteil nur der behaltene Würfel. Die
Gesamtzählung läuft weiter, auch wenn der Verlauf gekürzt wird. Der DM kann die Statistik des Abends über die
**Tisch-Anzeige** („Würfelstatistik zeigen“) groß auf den Fernseher bringen – sie aktualisiert sich mit jedem Wurf.

### DM-Bereich

Wer die gewählte Geschichte leitet, hat im Hauptmenü **„DM“** (`/dm`) statt „Kampf“. Dort liegt alles für den Dungeon
Master an einem Ort, links in einer festen Leiste (einklappbar; am Handy über den Knopf „Alle Bereiche“):

- **Spielabend:** Überblick ([DM-Bildschirm](#dm-bildschirm)), Ablauf, Kampf, [Uhren](#fortschrittsuhren)
- **Welt:** Karten, NPCs & Fraktionen, Quests, Handouts, Briefe & Zettel, Reisen
- **Gruppe:** Kasse & Beute, Läden
- **Vorbereitung:** Kampagnenbuch, Monster, Termine & Kalender

Oben stehen „Spielabend starten“, „Gruppenwurf“ und (bei Meilensteinen) „Stufe geben“; Tisch-Anzeige, Export/Import,
Geschichten verwalten und Papierkorb stecken unter **„Mehr“**. Die Infotafel zeigt dem DM nur noch **Beiträge** und
**Termine**; wo diese Anleitung „Infotafel → Karten“, „→ Quests“ usw. nennt, findet der DM den Bereich hier. Alte Adressen
(`/dm-screen/…`, `/board/…?tab=maps`, `/combat/…`) führen automatisch hierher. Wer in der Ansicht „Allgemein“ sowohl
leitet als auch mitspielt, sieht „DM“ und „Kampf“. Archivierte Geschichten bleiben vollständig auf der Infotafel.

### Fortschrittsuhren

**DM-Bereich → Uhren:** Eine Uhr ist ein Kreis mit 2 bis 12 Abschnitten, der sich nach und nach füllt, z. B. „Ritual: 3 von 6“.
**„Ritual“** legt eine fertige Uhr an, **„Verfolgungsjagd“** zwei, die gegeneinander laufen (Flucht und Verfolger), **„Uhr
anlegen“** eine eigene mit Name, Abschnitten, Bedeutung (Gefahr rot, Fortschritt grün, neutral gelb) und einer Notiz, die nur
der DM sieht („Bei 6 öffnet sich das Portal“).

- **Stellen:** mit − und + oder durch Antippen eines Abschnitts. Dieselben Knöpfe stehen als schmale Leiste über Überblick,
  Ablauf, Kampf und Karten, sobald es Uhren gibt. Ist eine Uhr voll, meldet die App das dem DM mit seiner Notiz.
- **Spieler:** Neue Uhren sieht nur der DM. Freigegebene erscheinen bei den Spielern auf der Infotafel und im Kampf.
- **Tisch-Anzeige:** je Uhr **„Am Rand“** (klein unten links, erscheint bei jeder Änderung kurz groß) oder **„Groß“** (über dem
  ganzen Bild, mehrere nebeneinander). Was dort steht, sehen auch die Spieler in der App. Schickt der DM etwas Neues auf die
  Anzeige, rücken große Uhren an den Rand.

### DM-Bildschirm

Der **Überblick** im [DM-Bereich](#dm-bereich) ist der Bildschirm für den Spieltisch:

- **Gruppe**: alle Charaktere der Geschichte mit RK, LP-Balken, **passiver Wahrnehmung, Einsicht und Nachforschungen**,
  Zauber-SG, Dunkelsicht, Bewegung und Sprachen; dazu Hinweise wie Inspiration, Konzentration, Tiergestalt oder
  Todesrettungswürfe. Die Werte kommen aus den Charakterbögen und aktualisieren sich laufend. **„Lange Rast für alle“**
  füllt [alle Bögen auf](#rast-und-ressourcen).
- **Laufender Kampf** mit Runde und wer am Zug ist (Klick öffnet die Kampfhilfe).
- **Verdeckte Schnellwürfe** (W20 normal/Vorteil/Nachteil, W100, 2W6, W4) – nur für DMs sichtbar. Die
  letzten acht bleiben stehen, bis der Tab geschlossen wird.
- **Schwierigkeitsgrade** (5–30) und Deckungsregeln auf einen Blick.
- **Regel-Spickzettel**: Zustände, Kampf, Abenteuer und Rasten aus dem Wiki zum Aufklappen, mit Suche.

### Feste Spielabende (Serien)

Unter Infotafel → **Termine** legt der DM mit **„Feste Spielabende anlegen“** eine Serie an – erster Termin, Uhrzeit,
Rhythmus (jede Woche bis alle 8 Wochen) und Ort, z. B. „alle 2 Wochen, Freitag 19:00, bei Anna“. Die nächsten sechs
Termine erscheinen als Karten; jeder sagt mit **Dabei / Vielleicht / Nicht dabei** zu oder ab, man sieht, wer schon
geantwortet hat und wer noch offen ist. Der DM kann einzelne Termine **absagen** (oder wieder ansetzen) – alle
werden benachrichtigt. Am Vortag erinnert die Glocke (und Push) an den nächsten Termin, mit Stand der Zusagen.


### Kalender-Abo (iCal)

Bisher gab es keinen Kalender-Export – jetzt kann jedes Mitglied unter **Infotafel → Termine → „Kalender abonnieren“**
einen persönlichen Abo-Link erzeugen (`…/api/calendar-feed/<geheim>.ics`). Google-, Apple-, Outlook- oder
Thunderbird-Kalender abonnieren ihn und aktualisieren ihn selbst. Enthalten sind die festen Spielabende der Geschichte
(8 Wochen zurück bis ein halbes Jahr voraus, in Ortszeit, je 4 Stunden; abgesagte Termine als „abgesagt“) und
festgelegte Terminabstimmungen. Der Link funktioniert ohne Anmeldung, aber nur solange der Benutzer Mitglied der
Geschichte ist; „Neuen Link erzeugen“ macht den alten sofort ungültig.

### Große Kampagnen: seitenweise laden

Lange Listen werden nicht mehr am Stück geladen und gezeichnet:

- **Chat** lädt die neuesten 60 Nachrichten; „Ältere Nachrichten laden“ holt die nächsten 60, ohne dass die
  Leseposition springt. Der Abgleich im Hintergrund (`?since=`) bleibt klein.
- **Kampf-Protokoll** zeigt die neuesten 150 Einträge (live aktualisiert), ältere auf Knopfdruck. „Auf der Infotafel
  veröffentlichen“ nimmt trotzdem das ganze Protokoll.
- **Wiki** zeichnet je Reiter 60 Karten, „Weitere anzeigen“ den Rest. Die Suche filtert über einen vorbereiteten
  Suchtext und läuft beim Tippen nach, damit nichts ruckelt.
- Die **Beiträge** der Infotafel werden schon seitenweise geladen.

### Zufallsgeneratoren

Im DM-Bereich unter **Kampagnenbuch** öffnet **„Zufallsgeneratoren“** vier Würfeltabellen (eigene Inhalte, keine Buchtabellen):
**NPC** (Name nach Volk, Beruf, Eigenart, Antrieb, Stimme), **Taverne** (Name, Wirt, Spezialität, Getränk, Stimmung,
Gäste), **Gerüchte** (drei auf einmal, mit Wahrheitsgehalt für den DM) und **Beute** nach Stufenbereich (Münzen,
Edelsteine, Kuriosität, Gegenstände aus der Gegenstands-Datenbank der Geschichte). „Neu würfeln“, „Kopieren“ – und mit
einem Klick übernehmen: NPC ins NPC-Verzeichnis (noch nicht freigegeben), Taverne/Gerüchte ins Kampagnenbuch, Beute in
die Gruppenkasse.

### Aufbau der Infotafel

Fünf Hauptreiter: **Beiträge** (mit „Chronik“ als Filter) · **Termine** (Terminabstimmung und Kalender auf einer Seite) ·
**Welt** (Unterpunkte Karten, Reisen, NPCs & Fraktionen, Handouts) · **Quests** · **Gruppe & Läden** (Gruppenkasse und
Läden). Der DM sieht hier nur Beiträge und Termine, alles andere liegt im [DM-Bereich](#dm-bereich). Für Spieler bleiben
leere Bereiche ausgeblendet – ohne gezeigte Handouts kein Unterpunkt „Handouts“, ohne sichtbare Fraktionen kein Abschnitt
„Fraktionen“. Auf dem Handy steht unter jedem Symbol ein kurzer Name. Alte Adressen (`?tab=npcs`, `?tab=factions`,
`?tab=chronicle`, `?tab=calendar` …) öffnen weiterhin den passenden Bereich.

### Quest-Ziele, Quest-Ketten und Ruf

- **Ziele**: Eine Quest kann eine Checkliste mit Teilzielen haben; der DM hakt sie direkt auf der Karte ab, die Spieler sehen den Fortschritt.
- **Folge-Quest**: Beim Abschluss wird eine verknüpfte Folge-Quest automatisch freigeschaltet – am selben schwarzen Brett bzw. als Angebot an dieselben Charaktere.
- **Ruf**: Pro Quest lässt sich festlegen, wie sich der Ruf bei Fraktionen beim Abschluss ändert (z. B. „Stadtwache +1“). Das Abschlussdatum der Spielwelt wird gespeichert.

### Fraktionen

Infotafel → **Welt → NPCs & Fraktionen** (Abschnitt unter den NPCs): Gilden, Häuser und Mächte mit einem Ruf von −3 (verfeindet) bis +3 (verbündet). Der DM ändert den Ruf mit −/+ und kann Fraktionen verbergen, bis die Gruppe sie kennt.

### Beziehungsnetz

Infotafel → **Welt → NPCs & Fraktionen**, Abschnitt **„Beziehungsnetz“**: Der DM verbindet NPCs, Fraktionen und
Spielercharaktere (Art: verbündet, Freundschaft, Familie, neutral, Rivalität, Feindschaft; mit optionaler Beschriftung wie
„schuldet Geld“). Das Netz zeigt die verbundenen Knoten im Kreis, Verbindungen farbig (gestrichelt für neutral und
Rivalität); ein Klick auf einen Knoten hebt seine Verbindungen hervor. Jede Verbindung ist zunächst nur für den DM
sichtbar und lässt sich per Auge freigeben – Spieler sehen nur freigegebene Verbindungen, deren beide Enden sie kennen
(freigegebene NPCs, sichtbare Fraktionen).

### Kampagnen-Chronik

Infotafel → **Beiträge**, Filter **„Chronik“**: eine Zeitleiste aus Sitzungsberichten (Beiträge der Kategorie „Sitzungen“), erfüllten Quests, beendeten Kämpfen und vergangenen Kalender-Ereignissen – nach Spielwelt-Datum sortiert, wo bekannt. Spieler sehen nur, was für sie sichtbar ist.

### Spielabend starten

Mit **„Spielabend starten“** im DM-Bereich oder im Kopf der Infotafel beginnt der DM den Abend in einem Schritt:

- **Wer ist da?** Alle Mitglieder zum Abhaken, mit ihren Charakteren. Gibt es heute einen Termin (feste Serie oder
  festgelegte Abstimmung), sind Absagen und „Vielleicht“ schon abgewählt.
- **Letzter Rückblick:** Der jüngste Sitzungsbericht erscheint auf Wunsch als **„Was bisher geschah“** groß auf der
  Tisch-Anzeige. Gezeigt wird der Erzählteil („Was geschah“), sonst der ganze Beitrag; lange Texte laufen langsam durch.
- **Ablauf:** Der gewählte Sitzungsplan öffnet sich beim ersten offenen Schritt. Der Rückblick bleibt auf dem TV, bis der
  DM den Schritt zeigt.

Solange der Abend läuft, stehen Beginn und Anwesende im Kopf der Infotafel. Die Anwesenheit lässt sich ändern, wenn
jemand später kommt. **„Beenden“** schließt den Abend ab; ein vergessener Abend gilt nach 16 Stunden als vorbei.

### Sitzungsplan (Ablauf)

DM-Bereich → **Ablauf**: Pläne mit Schritten – Notiz/Vorlesetext, Karte, Kampf, Handout oder schwarzes Brett. Am Spielabend schaltet der DM mit „Weiter“ durch; „Zeigen“ öffnet die Karte bzw. das Handout bei den Spielern, öffnet das Brett oder den Kampf und schaltet auf Wunsch die Tisch-Anzeige mit um. Schrittart **„Szene“**: Karte oder Stimmungsbild (mit Titel und Bild), Musik (unverändert, aus oder eine
Audiodatei) und Wetter – „Szene starten“ schaltet alles auf einen Klick um.
Mit **„Szenen und Kämpfe automatisch starten“** (Standard: an) startet ein Szenen-Schritt schon beim Weiterschalten –
Musik, Wetter und Anzeige wechseln, ohne dass der DM extra klicken muss.

**Schrittart „Kampf“:** Der DM wählt eine seiner **Begegnungsvorlagen** oder einen vorbereiteten Kampf, dazu eine
**Karte** und ob beim Start die **Initiative** angefordert wird. „Weiter“ (oder „Kampf starten“) legt den Kampf aus der
Vorlage an, verknüpft die Karte und gibt sie frei, setzt Gegner und Charaktere als Figuren darauf, würfelt für die
Gegner und schickt den Spielern die Aufforderung zum Würfeln. Läuft ein [Spielabend](#spielabend-starten), kommen nur
die Charaktere der Anwesenden dazu, sonst alle der Geschichte. Der Kampf heißt wie die Vorlage
(den Namen sehen auch die Spieler). Ein zweiter Klick öffnet denselben Kampf wieder. Ein Klick auf die Nummer eines Schritts
startet keinen Kampf.

**Geräusche je Karte:** Im Karten-Menü (Karten-Einstellungen) hinterlegt der DM für jede Karte eine **Musik** und ein
**Wetter**. Sobald die Karte auf der Tisch-Anzeige erscheint – per „Zeigen“, als Karte eines gezeigten Kampfs, über
einen Kartenübergang oder einen Ablauf-Schritt –, startet ihre Geräuschkulisse automatisch. Zeigt die Anzeige die Karte
bereits, wirkt eine neue Auswahl sofort („– keine –“ hält die Musik der Karte an); eine vom DM angehaltene Musik bleibt
beim erneuten Zeigen aus. Unter der Auswahl steht, ob die Anzeige die Karte gerade zeigt. Hat der DM im Dialog der
Tisch-Anzeige etwas anderes eingestellt, holt „Einstellung der Karte übernehmen“ Musik und Wetter der Karte zurück.

### Vorbereitungs-Check

Über dem Ablauf und im Dialog „Spielabend starten“ zeigt eine Zeile, ob für den nächsten Abend noch etwas fehlt;
aufgeklappt steht jeder Punkt mit einem Verweis zur passenden Stelle. Geprüft werden:

- **Ablauf:** offene Schritte ohne Auswahl, gelöschte Karten, Handouts, Vorlagen oder Musik, Kämpfe ohne Karte oder
  ohne Monster, leere Szenen und Notizen
- **Termin:** nächster Termin aus Serie oder Abstimmung, fehlende Antworten und Absagen
- **Gruppe:** Spieler ohne Charakter in der Geschichte, noch offene Stufenaufstiege
- **Vom letzten Mal:** fehlender Sitzungsbericht, nicht beendete Kämpfe

Nur der DM sieht den Check. Rot heißt, der Schritt lässt sich so nicht starten, Gelb ist ein Hinweis.

### Geschichte exportieren/importieren

DM-Bereich → **Mehr → „Export/Import“**: Die vorbereiteten Inhalte – Kampagnenbuch mit
Bildern, Karten (ohne Figuren der Runde), Kalender, Handouts, Briefe und Zettel, NPCs, Quests mit schwarzen Brettern, Fraktionen,
Sitzungspläne und Fortschrittsuhren (beim Import leer und verborgen) – als `.zauberbuch.json` herunterladen. Beim **Import** werden die Inhalte einer solchen Datei zu der
gewählten Geschichte hinzugefügt; alle Einträge bekommen neue Kennungen, Verweise untereinander (Bildadressen in
Texten, Folge-Quests, Bretter, Ruf, Kartenübergänge, Schritte im Ablauf) werden umgeschrieben. So lässt sich ein
vorbereitetes Abenteuer mit einer neuen Gruppe spielen. Charaktere, Chat, Würfe, Kämpfe, Gruppenkasse und
Mitglieder bleiben draußen.

### Handouts

Unter **Infotafel → Handouts** zeigt der DM den Spielern eine Karte, einen Brief oder ein Bild: Titel, Bild und/oder
Text eingeben, optional einzelne Empfänger wählen (keine Auswahl = alle Mitglieder) und **„Jetzt zeigen“**. Das
Handout öffnet sich bei allen Empfängern, die die App gerade offen haben, **sofort groß** – auf jeder Seite. Ein Klick
aufs Bild zeigt es in Originalgröße zum Verschieben. Wer die App nicht offen hat, bekommt eine Benachrichtigung
(Glocke bzw. Push). Alle Handouts bleiben im Reiter abrufbar; jeder sieht nur die, die ihm gezeigt wurden.
**„Erneut zeigen“** öffnet ein Handout noch einmal bei den Empfängern.

Aus den **DM-Notizen** geht es direkt über **Freigeben → Als Handout zeigen**: Das erste Bild im Abschnitt wird groß
angezeigt, der übrige Text darunter, geheime Stellen werden wie bei jeder Freigabe entfernt.


Im Handout-Fenster lässt sich das Bild **zoomen** (Plus/Minus bis 400 %, Doppeltipp, zwei Finger auf dem Handy) und
vergrößert mit dem Finger verschieben. Mit **„Merken“** legt sich jeder Spieler Handouts zurecht – unter Handouts
zeigt der Filter **„Gemerkt“** nur diese (für jeden einzeln, auf allen Geräten).
### Briefe und Zettel

Unter **DM-Bereich → Briefe & Zettel** schreibt der DM Briefe und Zettel mit Überschrift, Text (Markdown), Bild und
Absender. Sie kommen auf zwei Wegen zu den Spielern:

- **Auf der Karte:** Im Karten-Editor („Spielleitung“) oder in der Kartenansicht (Werkzeug **„Brief oder
  Zettel“**, Taste Q, auch auf hochgeladenen Karten) auf einen Tisch, ein schwarzes Brett oder eine andere Stelle legen.
  Spieler sehen im aufgedeckten Bereich nur, dass dort etwas liegt. Lesen und mitnehmen können sie es, wenn ihre Figur
  höchstens 2 Felder entfernt steht und keine Mauer dazwischen ist. Hängt es an einem verknüpften Brett, das Spieler
  öffnen dürfen, steht es dort zwischen den Quest-Zetteln. Zeigt der DM das Brett auf der Tisch-Anzeige, ist es auch dort
  zu lesen (sehr lange Texte gekürzt).
- **Übergeben:** Mit **„Übergeben“** landet der Brief direkt bei einem oder mehreren Charakteren, auf Wunsch „überbracht
  von“ einem NPC. Beim Spieler geht er sofort auf, dazu kommt eine Benachrichtigung. Die anderen erfahren nichts davon.

Ein mitgenommener Brief verschwindet von der Karte. Mit dem Häkchen **„Bleibt hängen“** bleibt er für die anderen da, und
jeder Charakter kann sich eine Abschrift nehmen. Im **Inventar** steht er als Gegenstand mit einem Umschlag-Knopf, der ihn
wieder öffnet. Er lässt sich wie jeder Gegenstand weitergeben oder in die Gruppenkasse legen, dort kann ihn die ganze
Gruppe lesen. Der DM sieht, auf welchen Karten ein Brief liegt und wer ihn hat. Ändert er den Text, gilt das auch für
schon verteilte Exemplare; löscht er ihn, ist er nirgends mehr lesbar.

### DM-Notizen (Kampagnenbuch)

Dungeon Master einer Geschichte (und der Admin, sofern er dort nicht Spieler ist) sehen auf der Infotafel den
zusätzlichen Reiter **„DM-Notizen“** – Spieler sehen ihn nicht, auch die API verweigert ihnen den Zugriff. Mehrere DMs
einer Geschichte teilen sich die Notizen. Links steht die Übersicht, rechts der gewählte Abschnitt (auf dem Handy
untereinander).

- **Kapitelbaum:** Abschnitte lassen sich beliebig verschachteln (z. B. Akt → Kapitel → Szene), auf- und zuklappen
  (wird im Browser gemerkt) und innerhalb ihrer Ebene mit Pfeilen sortieren. Brotkrumen zeigen den Pfad. Beim Löschen
  rücken Unterabschnitte eine Ebene nach oben.
- **Typ je Abschnitt** mit Symbol: Kapitel, Szene, Begegnung, Ort, NPC, Fraktion, Gegenstand, Hinweis/Rätsel, Lore,
  Sitzungsprotokoll, Zufallstabelle.
- **Status** (Vorbereitet, Aktiv, Erledigt, Verworfen – direkt im Abschnitt umschaltbar), **Schlagwörter** und
  **„Für die Sitzung anpinnen“**. Die Übersicht filtert nach Suche, Typ, Status, Schlagwort und Angepinnt.
- **Text** mit Markdown, dazu:
  - `[[Titel]]` verweist auf einen anderen Abschnitt (anklickbar); jeder Abschnitt zeigt „Erwähnt in“.
  - `- [ ]` erzeugt **Checklisten**, die sich direkt abhaken lassen.
  - Zeilen zwischen `:::geheim` und `:::` werden als **geheim** hervorgehoben und beim Freigeben entfernt.
  - **Bilder einfügen** (Karten, Handouts, Porträts; im Browser verkleinert).
  - Namen aus Wiki, Gegenstands-Datenbank und Zauberbibliothek werden wie überall automatisch verlinkt.
- **Verknüpfte Charaktere** der Spieler (Link zum Bogen).
- **Begegnung:** Monster aus der DM-Monster-Datenbank mit Anzahl hinterlegen; **„Kampf vorbereiten“** legt daraus
  einen Kampf in der Kampfhilfe an und öffnet ihn.
- **Zufallstabelle:** Einträge je Zeile, optional mit Bereich („1-3: Wolfsrudel“); **„Würfeln“** würfelt mit dem
  passenden Würfel und hebt das Ergebnis hervor.
- **Sitzungsprotokoll:** Datum des Spielabends und vergebene EP; die Ansicht **„Sitzungen“** listet alle Protokolle
  mit EP-Summe.
- **Zeitleiste:** Abschnitte mit „Datum in der Spielwelt“ in Reihenfolge des Kapitelbaums.
- **Freigeben:** einen Abschnitt als **Beitrag auf die Infotafel** (Kategorie passend zum Typ, mit Benachrichtigung)
  oder als **Chat-Nachricht an einzelne Spieler** schicken – mit Vorschau, geheime Stellen entfernt. Darin
  enthaltene Bilder werden für die Mitglieder sichtbar. Der Abschnitt zeigt danach, wann und wohin er freigegeben
  wurde.
- **Versionen:** Ändert sich Titel oder Text, wird die vorige Fassung gesichert (Änderungen derselben Person innerhalb
  von 10 Minuten zählen als eine; höchstens 30 je Abschnitt). Ältere Fassungen lassen sich ansehen und
  wiederherstellen.

### Chat

- Die **Sprechblase** oben in der Kopfzeile öffnet den Chat (rechts als Seitenleiste, auf dem Handy bildschirmfüllend);
  ein roter Zähler zeigt ungelesene Nachrichten.
- Chats gehören immer zu einer **Geschichte**: Oben wählt man die Geschichte (voreingestellt die aktive), darunter
  stehen alle anderen Mitglieder – zuletzt aktive Gespräche zuerst.
- **Direktnachrichten** sind privat zu zweit (Spieler ↔ DM, Spieler ↔ Spieler). Niemand sonst liest mit – auch der DM
  sieht Gespräche zwischen Spielern nicht.
- **Gruppen:** Jedes Mitglied einer Geschichte kann über „Neue Gruppe“ eine Gruppe mit Namen anlegen und andere
  Mitglieder der Geschichte (auch den DM) hinzufügen. Eine Gruppe und ihren Verlauf sehen **nur ihre Mitglieder** –
  DM und Admin nur, wenn sie hinzugefügt wurden. Über ⚙ verwalten der **Besitzer** (Ersteller) und die
  **Gruppenadmins** die Gruppe: Name, **Gruppenbild** (quadratisch zugeschnitten) und Mitglieder. Admins ernennt nur der
  Besitzer (auch schon beim Anlegen); Admins können Besitzer und andere Admins nicht entfernen. Löschen samt Verlauf
  kann nur der Besitzer. Alle anderen sehen dort Mitglieder mit „Besitzer“/„Admin“-Kennzeichnung und können die
  Gruppe verlassen. Verlässt der Besitzer die Gruppe, übernimmt der am längsten dabei befindliche Admin, sonst das am
  längsten dabei befindliche Mitglied. Entfernte Mitglieder
  sehen die Gruppe danach nicht mehr. In Gruppen steht über jeder Nachricht, wer (bzw. welcher Charakter) schreibt.
- **Als Charakter schreiben:** Wer eigene Charaktere in der Geschichte hat, wählt „Schreiben als“; die Nachricht
  zeigt dann Namen und Porträt des Charakters. Die Wahl wird **je Geschichte gespeichert** (auf dem Server, also auch
  auf anderen Geräten) und gilt für alle Gespräche dieser Geschichte, bis man sie selbst ändert. Angeboten werden nur
  eigene Charaktere dieser Geschichte; wechselt ein Charakter die Geschichte, gilt die Wahl dort nicht mehr. Im
  Charakterbogen öffnet die Sprechblase den Chat direkt als dieser Charakter (und merkt ihn ebenso).
- **Bilder im Chat:** Ist oben eine Geschichte gewählt, zeigen Kontaktliste und Nachrichten das **Charakterbild** des
  Mitglieds aus dieser Geschichte (bevorzugt der Charakter, als der es schreibt), sonst sein **Profilbild**; in
  „Allgemein“ zuerst das Profilbild, dann das Charakterbild. Ohne beides erscheint der Anfangsbuchstabe. Nachrichten
  „als Charakter“ zeigen immer dessen Bild.
- **Würfe teilen:** Im Würfelbecher schickt „In den Chat“ das Ergebnis (Ausdruck, Summe, Einzelwürfe) an einen
  wählbaren Gesprächspartner, optional mit Kommentar.
- **Bilder** schicken (📎, im Browser verkleinert; nur für die Gesprächspartner bzw. Gruppenmitglieder abrufbar, ein
  Klick öffnet die volle Größe).
- **Antworten** (↩ an einer Nachricht): Die Antwort zeigt die zitierte Nachricht, ein Klick springt zu ihr.
- **Reaktionen** (☺+): 👍 ❤️ 😂 😮 😢 🎲 ⚔️ 🔥 – erneut klicken nimmt die eigene Reaktion zurück; beim Darüberfahren steht,
  wer reagiert hat.
- **@Erwähnungen** in Gruppen: Nach „@“ schlägt der Chat die Mitglieder vor; Erwähnte sehen die Nachricht hervorgehoben
  und bekommen eine Benachrichtigung (Glocke bzw. Push).
- Eigene Nachrichten lassen sich **bearbeiten** (Text) und **löschen** („Nachricht gelöscht“ bleibt im Verlauf);
  gelesene Nachrichten erhalten ✓✓. Enter sendet, Umschalt+Enter fügt eine Zeile ein; Formatierung und Querverweise
  wie bei Notizen.
- Neue Nachrichten, Bearbeitungen und Lesebestätigungen erscheinen sofort (Live-Aktualisierung). In archivierten Geschichten ist
  der Verlauf nur lesbar. Der Chat ist in der Gesamtsicherung enthalten.

## Kampfhilfe

Unter **Kampf** führt der Dungeon Master einer Geschichte Kämpfe. Jeder Kampf gehört zu einer **Geschichte**; deren
Spieler sehen ihn – nur lesend – in derselben Ansicht.

**Schmale Zeilen (DM):** Der DM sieht alle Teilnehmer als **schmale Zeilen** mit Initiative, Name, LP, RK und Zuständen. Ein
Tipp auf eine Zeile oder auf die Figur klappt die ganze Karte auf, der Pfeil oben rechts wieder zu. Vor dem Start trägt er die
Initiative direkt in der Zeile ein. Spieler sehen immer alle Kampfkarten ganz.

**Laufender Kampf (DM):** Sobald die Züge laufen, steht die Karte dessen, der **am Zug** ist, immer oben (bzw. links).
Alle anderen folgen als Zeilen, beginnend mit dem Nächsten; besiegte Gegner rutschen ans Ende. Der Kopf der Seite schrumpft auf Name, Runde und Zeit neben den Knöpfen, „Kampf umbenennen“ steht dann unter
**„Kampf ▾“**. Am **Handy** bleibt unten eine Leiste mit **Nächster Zug**, Zurück und Rückgängig stehen.

**Bedienleiste (DM, eine Zeile):** **Zurück** und **Nächster Zug** (bzw. „Züge starten“), **„Runde ▾“** (Runden
zurücksetzen, Monster-Initiative würfeln/neu würfeln), das Tastatur-Symbol für die Kürzel, **„Hinzufügen ▾“** (Spieler,
Monster, Verbündete) und rechts **„Kampf ▾“** (Beute, EP verteilen, Kampf beenden/fortsetzen, Tisch-Anzeige, Kampf
löschen). Die **Schwierigkeit** ist vor dem Start eine schmale, aufklappbare Zeile; Karte und Ansicht stehen in einer Zeile, rechts
das **Zahnrad „Kampf-Einstellungen“** (Sortierung nach Initiative oder Alphabet, „Monsterwürfe offen zeigen“). Beim
Scrollen gleitet am Rechner und Tablet direkt unter dem App-Kopf eine **Zug-Leiste** herein (als zweite Kopfzeile) mit Kampfname, Runde
und Zeit, wer am Zug ist und den Zug-Knöpfen. Nach **„Kampf
beenden“** erinnert ein Hinweis an **Beute** und **EP verteilen**. Das **Kampf-Protokoll** lässt sich einklappen (der
Zustand wird je Browser gemerkt, ebenso bei der Schwierigkeit).

- **Spieler hinzufügen:** Auswahl aus den Charakterbögen der Geschichte und ihrer Mitglieder. Name,
  Rüstungsklasse und LP (aktuell/maximal, temporäre LP, Lebensbalken) kommen **live aus dem Bogen** und werden
  in der Kampfhilfe nie verändert. Ändert ein Spieler seine LP im Bogen, sieht man das nach wenigen Sekunden.
- **Initiative** trägt der DM vor dem Start direkt in der Zeile ein, später im Kreis auf der aufgeklappten Karte.
- **Monster** legt der DM selbst an (Name, Anzahl, RK, LP, Initiative). Mehrere gleiche Monster werden
  durchnummeriert. Schaden und Heilung per Zahl + „Schaden“/„Heilung“; LP bleiben zwischen 0 und Maximum.
- **Verbündete NPCs** („Verbündeten hinzufügen“) funktionieren genau wie Monster – Anzahl, RK, LP, Initiative,
  Schaden/Heilung, Zustände, verbergbare Werte –, sind aber blau als **„Verbündet“** gekennzeichnet. Ihre Werte
  sind standardmäßig für Spieler sichtbar; bei 0 LP gelten sie (wie Spieler) als bewusstlos.
- **Werte verbergen:** Pro Monster kann der DM RK und LP für Spieler ausblenden (Auge auf der Karte, beim Anlegen
  standardmäßig an). Spieler sehen dann nur „unverletzt / angeschlagen / schwer verletzt / besiegt“ – die Zahlen
  werden gar nicht erst an ihren Browser geschickt.
- **Verborgene Gegner:** „Verborgen starten“ beim Hinzufügen oder die Maske auf der Kampfkarte lässt einen Gegner (oder
  Verbündeten) für Spieler ganz verschwinden: nicht in der Kampfliste, nicht auf der Karte und der Tisch-Anzeige, nicht in
  Zugansage, Protokoll oder Teilnehmerzahl. Ist er am Zug, sehen Spieler niemanden am Zug. **„Aufdecken“** auf der Karte
  oder **„Alle aufdecken“** über den Kampfkarten zeigt ihn samt Figur, im Protokoll steht dann „Neu im Kampf“. Wer die Figur
  auf der Karte aus- oder einblendet, verbirgt den Gegner damit auch im Kampf. Frühere Einträge bleiben beim DM.
- **Runde & Zug:** „Kampf starten“ / „Nächster Zug“ / „Zurück“ springen in Initiative-Reihenfolge weiter (höchste
  zuerst, bei Gleichstand alphabetisch), besiegte Monster werden übersprungen, nach dem Letzten beginnt die
  nächste Runde. Wer am Zug ist, ist rot markiert.
- **Kampfzeit:** Neben der Runde steht die verstrichene Zeit (1 Runde = 6 Sekunden, 10 Runden = 1 Minute) – praktisch,
  um nachzusehen, wie lange ein Zauber noch wirkt.
- **Farbmarkierung** am linken Kartenrand: grün = Spielercharakter, blau = Verbündeter.
- **Initiative für Monster würfeln:** Beim Hinzufügen von Monstern/NPCs ohne feste Initiative würfelt die App
  **W20 + Initiativebonus** – wahlweise einzeln für jedes, einmal für die ganze Gruppe oder gar nicht. Der Bonus
  wird aus der Geschicklichkeit der Vorlage übernommen (auch bei „Kampf vorbereiten“ aus den DM-Notizen) und lässt
  sich auf der Karte ändern. Der Knopf **„Monster-Initiative würfeln“** würfelt für alle Monster und NPCs ohne
  Initiative, sind alle versorgt, würfelt er sie neu. Spielercharaktere würfeln selbst. Die Würfe erscheinen als
  Meldung (z. B. „Goblin 15 (13+2)“); den Bonus sehen Spieler nicht.
- **Zustände** (vergiftet, liegend, bewusstlos, Konzentration …) setzt der DM pro Karte.
  Jeder Zustand kann eine **Dauer in Runden** bekommen (leer = bis zur Aufhebung). Sie zählt am **Ende jedes
  eigenen Zugs** des Betroffenen herunter; läuft sie ab, verschwindet der Zustand und der DM erhält eine Meldung.
  Bei **Konzentration** lässt sich der Zauber eintragen (je Teilnehmer nur eine Konzentration). Erleidet ein
  konzentrierendes Monster Schaden, nennt die App den nötigen **Rettungswurf auf Konstitution (SG 10 oder halber
  Schaden)**; bei 0 LP endet die Konzentration automatisch.
- **Sortierung** der Karten wählt jeder für sich: nach Initiative oder alphabetisch.
- Die Ansicht aktualisiert sich alle 3 Sekunden; ein roter Punkt am Reiter zeigt laufende Kämpfe.
- Beendete Kämpfe bleiben in der Liste und lassen sich fortsetzen oder löschen.
- **Admin als Spieler:** Ist der Admin in einer Geschichte als Spieler eingetragen, sieht er deren Kämpfe wie ein
  Spieler (ohne verdeckte Werte, ohne Verwaltung). Gibt er diese Rolle auf, erhalten die Dungeon Master der
  Geschichte eine Benachrichtigung (Glocke oben rechts).

### Kampf aus dem Raum starten

Hat der DM beim Bauen [Monster in die Räume gestellt](#karten-mit-nebel-des-krieges), sieht er sie auf der Karte als rote Scheiben. **Spieler sehen
davon nichts**, bis der Kampf beginnt. Ein Klick in den Raum (oder auf ein Monster) zeigt, wer dort wartet. **„Kampf starten“** legt
einen Kampf mit dem Namen der Karte an, würfelt die Initiative der Monster, stellt sie an ihren Platz, holt die Gruppe dazu (am
Spielabend die Anwesenden), gibt die Karte frei und fordert die Spieler zur Initiative auf. Einzelne Monsterarten lassen sich abwählen.
Läuft auf der Karte schon ein Kampf, holt **„Dazuholen“** die Monster dort hinein, auch direkt aus der Kampfhilfe. Türen trennen Räume, auch
offene; im Freien gehören Monster zusammen, die höchstens sechs Felder auseinander stehen. „Rückgängig“ oder das Löschen eines
laufenden Kampfs stellt die Monster zurück in ihren Raum. Ist ein Monster aus der Datenbank gelöscht, meldet das die App.

### Begleiter im Kampf

Tiergefährten, Vertraute, Reittiere und Beschworenes haben im Kampf eine **eigene Karte, eine eigene Figur und einen Platz in
der Initiative**. Der Spieler steuert sie selbst, der DM kann jederzeit eingreifen.

- **Dabei sein:** Begleiter mit **„Kämpft mit“** (Reiter „Begleiter“ im Bogen) kommen mit ihrem Charakter in den Kampf. Im
  laufenden Kampf holt der Spieler oder der DM sie auf der **Karte des Charakters** dazu oder schickt sie weg. Verlässt der
  Charakter den Kampf, gehen sie mit.
- **Initiative:** Der Spieler würfelt für den Begleiter (W20 + GES) oder übernimmt mit **„Wie …“** die seines Charakters. Dann ist der
  Begleiter direkt nach ihm dran. „Monster-Initiative würfeln“ lässt Begleiter aus.
- **Am Zug:** Der Spieler bekommt den Zug-Hinweis, hakt Aktion, Bonusaktion und Reaktion ab, würfelt die Angriffe aus dem Bogen
  und trägt Schaden und Heilung ein. Angeforderte Rettungswürfe würfelt er mit dem Attribut des Begleiters.
- **Werte** kommen live aus dem Bogen, und die LP landen wieder dort. Mitspieler sehen RK und LP, aber keine Angriffe.
- **Karte:** Die grüne Figur steht neben dem Charakter, der Spieler zieht sie selbst. Beim automatischen Nebel sieht er auch, was
  der Begleiter sieht; das gilt danach für die Gruppe als erkundet. Türen mit Schloss, Hebel, Bretter und Briefe bedient nur der Charakter.

### Karte im Kampf

In der Kampfhilfe wählt der DM unter **„Karte“** eine Karte der Geschichte. Für alle Teilnehmer werden automatisch
**Figuren** aufgestellt (Spieler blau, Verbündete grün, Monster rot; Größe aus der Monster-Datenbank, z. B. riesig =
3 × 3), neue Teilnehmer kommen dazu, entfernte verschwinden. Steht ein Charakter schon auf der Karte, kämpft er von dort aus weiter. Hat die Karte **Startplätze**, steht dort je eine Figur ihrer
Seite; weitere rücken im selben Raum daneben. Ohne Startplätze stehen alle nahe der Kartenmitte, auf selbst gebauten Karten
nie in Fels, Wasser, Lava oder Säure. **„Auf Startplätze stellen“** holt später alle dorthin zurück. Die Karte erscheint **neben den Kampfkarten**
(umschaltbar: nebeneinander, nur Karte, nur Kampfkarten). Auf den Figuren sieht man, **wer am Zug ist** (roter Ring),
einen **TP-Balken** (bei verborgenen Werten nur grob), die Zahl der **Zustände** und **Besiegte** grau mit
Totenkopf. Ein Klick auf eine Figur macht sie zum Ziel der Tastenkürzel. Spieler sehen die Karte, sobald sie
freigegeben ist, und ziehen ihre eigene Figur.

**Zustände als Symbole und Zugreihenfolge:** Figuren zeigen ihre Zustände als kleine Symbole (z. B. liegend, vergiftet,
verängstigt, bis zu drei, dann „+n“; Namen beim Drüberfahren). Über der Karte läuft eine **Initiative-Leiste** mit
Porträts bzw. Kürzeln in Zugreihenfolge – wer am Zug ist, ist rot; ein Klick wählt das Ziel. Auf dem **Handy** zoomt
man die Karte mit **zwei Fingern** (die Seite selbst zoomt dabei nicht mit).

**Mehrere Kämpfe auf einer Karte:** Figuren eines anderen Kampfs erscheinen blasser; ein Klick öffnet den
Figuren-Dialog (bearbeiten oder löschen), und **„… Figuren aus anderen Kämpfen entfernen“** räumt alle auf einmal ab.
Wird ein Kampf mit einer anderen Karte verknüpft, von der Karte gelöst oder gelöscht, verschwinden seine Figuren
automatisch von der bisherigen Karte. (Läuft der andere Kampf noch weiter, stellt er seine Figuren bei der nächsten
Änderung wieder auf.)

**Angriff → Schaden aufs Ziel:** Ist ein Ziel gewählt (Klick auf Figur oder Initiative-Leiste, Pfeiltasten), zeigt ein
Angriffswurf eines Monsters gleich **„Treffer“ oder „Verfehlt“** gegen die RK des Ziels; ein Schadenswurf bietet
**„−X auf Ziel“** (oder halb, z. B. bei Resistenz). Schaden auf **Spielercharaktere** wendet der DM jetzt direkt an:
temporäre TP fangen zuerst ab, der Bogen aktualisiert sich live.

**Rettungswürfe anfordern:** **„Kampf ▾ → Rettungswurf anfordern“**: Attribut, SG, Anlass (z. B. Feuerball) und
Teilnehmer – vorausgewählt sind alle in den geteilten Schablonen der Karte. **Monster würfeln sofort** (Bonus aus den
Rettungswürfen des Werteblocks, sonst Attributsmodifikator), **Spieler** bekommen die Aufforderung (Fenster auf jeder Seite,
Push) und würfeln per Klick mit ihrem Bonus aus dem Bogen. Der DM sieht alle Ergebnisse, trägt den Schaden ein und wendet
ihn an: **Fehlschlag voll, Erfolg halb** (oder keiner).

**Zug-Tracker:** Auf der Karte des Teilnehmers am Zug stehen **Aktion, Bonus, Reaktion** zum Abhaken (DM und Spieler für
den eigenen Charakter) und die **Bewegung** – beim Ziehen der Figur zählt die App die Meter mit, die grüne Anzeige zeigt die
verbleibende Bewegung. Zu Beginn des eigenen Zugs ist alles wieder frei.

**Boss-Monster:** Im Bearbeiten-Formular eines Monsters lassen sich **legendäre Aktionen** und **legendäre Resistenzen**
(0–5) eintragen; sie erscheinen als Punkte zum Verbrauchen/Zurückgeben. Legendäre Aktionen füllen sich zu Beginn des
Monster-Zugs wieder auf.

**Begrenzte Fähigkeiten:** Steht im Werteblock „Feueratem (Aufladung 5–6)“ oder „Unsichtbarkeit (2/Tag)“ (auch „Recharge
5–6“, „2/Day“ oder nach einer Rast), erscheint die Fähigkeit beim Hinzufügen als Punkte zum Abhaken auf der Kampfkarte. Ist
eine **Aufladung** verbraucht, würfelt die App zu Beginn des Monster-Zugs einen W6 und meldet dem DM das Ergebnis; „pro Tag“
bleibt verbraucht. Im Bearbeiten-Formular lassen sich Fähigkeiten ergänzen und ändern. Spieler sehen davon nichts.

**Messen:** Mit dem Werkzeug **„Messen“** (für alle) zieht man eine Linie und sieht die Entfernung in Metern und Feldern
(1 Feld = 1,5 m; diagonal zählt jedes Feld wie in den Grundregeln).

### Beute aus dem Kampf

Mit **„Beute“** in der Kampfhilfe verteilt der DM Münzen und Gegenstände – je Posten mit eigenem **Ziel**:

- **Münzen:** in die Gruppenkasse, an einen Charakter oder **gleichmäßig aufgeteilt** auf die Spielercharaktere des
  Kampfs (der nicht teilbare Rest geht in die Gruppenkasse).
- **Gegenstände:** in die Gruppenkasse oder direkt an einen Charakter. Beim Tippen schlägt die Suche **magische
  Gegenstände** und die **Wiki-Ausrüstung** der Geschichte vor. Magische Gegenstände erscheinen beim Charakter unter
  „Magische Gegenstände“, Ausrüstung landet mit Gewicht und Verknüpfung (Karte) im Inventar; gleiche Gegenstände
  werden zusammengezählt. Aus der Gruppenkasse entnommene magische Gegenstände landen ebenfalls dort.

Empfänger bekommen eine Benachrichtigung („Du hast erhalten …“), offene Bögen aktualisieren sich sofort. Alles steht im
Kampf-Protokoll (mit Ziel) und – soweit es in die Gruppenkasse ging – im Sitzungsbericht.

### Todesrettungswürfe

Fällt ein Spielercharakter auf 0 TP, zeigt seine Karte in der Kampfhilfe die **Todesrettungswürfe** (je drei Kreise für
Erfolge und Fehlschläge). Spieler würfeln für ihren Charakter selbst, der DM für alle: **10 oder mehr** ist ein
Erfolg, darunter ein Fehlschlag, eine **natürliche 1** zählt als zwei Fehlschläge, eine **natürliche 20** bringt den
Charakter mit 1 TP zurück. Drei Erfolge: stabil; drei Fehlschläge: tot. Der Wurf erscheint im Würfelverlauf und im
Kampf-Protokoll, der Stand wird im Charakterbogen gespeichert (ein offener Bogen übernimmt ihn sofort). Der DM kann
die Kreise anklicken, um den Stand zu korrigieren (z. B. Fehlschlag durch Schaden bei 0 TP), oder alles zurücksetzen.

### Initiative-Ansage

Schaltet der DM in der Kampfhilfe zum nächsten Zug, bekommt der Spieler, dessen Charakter dran ist, einen großen
Hinweis **„Du bist dran!“** (mit „Danach: …“ und Link zum Kampf) – das Handy vibriert, wo der Browser das unterstützt.
Wer als Nächstes an der Reihe ist, bekommt einen kleinen Vorab-Hinweis. Auf der **Tisch-Anzeige** erscheint bei jedem
Zugwechsel fünf Sekunden lang groß, wer am Zug ist und wer folgt.

### Zug vorplanen

Wer als Nächstes dran ist, bekommt im Hinweis den Knopf **„Zug planen“** (er steht auch jederzeit auf der eigenen Karte
im Kampf): Aktion wählen, bei Angriff oder Zauber gleich den Eintrag aus dem Bogen, dazu Ziele, Bonusaktion und eine
Notiz. Fehlt ein freier Zauberplatz, sagt es der Dialog sofort. Am eigenen Zug steht der Plan auf der Karte;
**„Jetzt angreifen“** bzw. **„Jetzt wirken“** öffnet den gewohnten Würfeldialog, zieht Zauberplatz oder Munition im Bogen
ab und hakt die Aktion ab. Der Plan endet mit dem Zug.

Den Plan sehen nur der Spieler selbst und der DM, nicht die Mitspieler und nicht die Tisch-Anzeige.

### Ereignisse vorausplanen

Der DM legt vorher fest, was wann passiert: vor dem Start mit **„Ereignisse planen“**, im laufenden Kampf unter
**„Runde ▾“**. Ein Ereignis tritt **zu Beginn einer Runde** ein oder **nach einer Initiative** (nach allen mit diesem
Wert), einmalig oder **in jeder Runde** ab der gewählten. **„Hortaktion“** füllt das Formular passend vor: jede Runde
nach Initiative 20.

Ein Ereignis ist eine Erinnerung mit Notiz oder bringt **Monster aus der Monster-Datenbank** mit, auf Wunsch verborgen
oder verbündet. Sie **kommen von selbst** dazu, mit gewürfelter Initiative und auf der verknüpften Karte an den
Startplätzen, oder die App **erinnert nur** und der DM tippt **„Dazuholen“**. Ihre Werte stammen vom Zeitpunkt des
Eintreffens. Neue handeln frühestens nach dem Ereignis, das sie gebracht hat.

Was fällig ist, steht in einem Kasten über dem Kampf, bis der DM **„Erledigt“** tippt. Planung, Kasten und
Protokolleintrag sehen nur DMs, Spieler und Tisch-Anzeige sehen höchstens die neuen Monster. „Rückgängig“ nimmt mit dem
Zug auch das Ereignis und seine Monster zurück. Nach „Runden zurücksetzen“ steht alles wieder aus, außer Verstärkung,
die noch im Kampf ist. Begegnungsvorlagen speichern geplante Ereignisse nicht mit.

### Tastenkürzel in der Kampfhilfe

Der DM steuert den Kampf auch per Tastatur (Übersicht über das Tastatur-Symbol neben „Nächster Zug“ oder mit `?`):

| Taste | Wirkung |
|---|---|
| `Leertaste` | nächster Zug (startet auch die Zugreihenfolge) |
| `Umschalt` + `Leertaste` | vorheriger Zug |
| Zahl, dann `Enter` oder `−` | Schaden für das Ziel |
| Zahl, dann `+` | Heilung für das Ziel |
| `←` `→` (bzw. `↑` `↓`) | andere Karte als Ziel wählen (gestrichelt markiert) |
| `Strg` + `Z` | letzte Aktion rückgängig |
| `K` | Konzentration des Ziels an/aus |
| `Z` | Zustände des Ziels öffnen |
| `⌫` / `Esc` | letzte Ziffer löschen / Eingabe verwerfen, ohne Eingabe: Ziel zurück auf die Karte am Zug |

Ziel ist die Karte am Zug, bis mit den Pfeiltasten eine andere gewählt wird; beim nächsten Zug springt es zurück. Die getippte Zahl erscheint unten mit dem Namen des Ziels und verfällt nach 5 Sekunden. Solange ein Eingabefeld
oder ein Dialog aktiv ist, sind die Kürzel aus.

### Letzte Aktion rückgängig

Falsch eingetragener Schaden oder ein versehentlicher Zugwechsel? Der Knopf **„Rückgängig“** (nur DM, auch in der
mitlaufenden Zug-Leiste und mit **Strg+Z**) nimmt die letzte Aktion mit einem Klick zurück; daneben steht, was das ist,
z. B. „Ork 2: 14 Schaden (30 → 16)“. Es gehen die **letzten 20 Aktionen** nacheinander: Schaden und Heilung (auch im
Charakterbogen: LP, temporäre LP, Tiergestalt, Konzentration), Flächenschaden nach einem Rettungswurf, Zugwechsel samt
abgelaufener Zustände, geänderte Werte und Zustände, gewürfelte Initiative, hinzugefügte oder entfernte Teilnehmer (die
Figur steht wieder an ihrem Platz), Todesrettungswürfe des DM, Kampf beenden und verteilte EP. Zurückgesetzt wird nur,
was die Aktion geändert hat: Hat ein Spieler seine LP inzwischen selbst angepasst, wird nur der falsche Schaden
herausgerechnet. Das Protokoll verliert die Einträge der Aktion und vermerkt die Rücknahme. Beute, gelöschte Kämpfe
und Figurenzüge auf der Karte lassen sich so nicht zurücknehmen.

### Kampf-Protokoll

Unter den Karten jedes Kampfes steht das **Kampf-Protokoll** – eine Zeitleiste nach Runden, die automatisch entsteht:
wer am Zug ist, Schaden und Heilung (mit LP vorher → nachher; bei Spielercharakteren aus dem Bogen, schnelle
Änderungen beim Tippen werden zu einem Eintrag zusammengefasst), besiegt/bewusstlos, Zustände (gesetzt, aufgehoben,
abgelaufen), Konzentrationswürfe, Initiative, neue und entfernte Teilnehmer, Kampfende. Die **Würfe** der Geschichte
aus dem gemeinsamen Würfelverlauf erscheinen an der passenden Stelle (abschaltbar). Bei verdeckten Monstern sehen
Spieler nur „wird getroffen“, keine Zahlen.

Der DM ergänzt **eigene Einträge** („Frodo trifft den Ork mit Stich“) und kann das Protokoll mit einem Klick als
**Beitrag auf der Infotafel** veröffentlichen – ohne verdeckte Würfe, ohne Zahlen verdeckter Monster und
ohne Einträge zu verborgenen Gegnern.

### Monster-Aktionen würfeln

Im **Werteblock** (Kampfansicht → „Werteblock öffnen“) und auf der **Monsterkarte** sind Angriffsboni („+4 zum Treffen“,
„+4 to hit“) und Schadensangaben („5 (1W6 + 2)“) **anklickbar** und würfeln direkt: **Umschalt** = Vorteil, **Alt** =
Nachteil, **Strg/⌘** beim Schaden = kritischer Treffer (doppelte Würfel). Das Ergebnis erscheint als gut sichtbare **Karte am rechten Rand**, die bleibt, bis
der DM sie schließt (mehrere stapeln sich, „Alle schließen“; natürliche 20/1 farbig hervorgehoben), und im Würfelverlauf und Kampf-Protokoll – standardmäßig **verdeckt** (nur für den
DM); mit „Monsterwürfe offen zeigen“ sehen alle die Würfe.

### Erfahrungspunkte verteilen

Mit **„EP verteilen“** (Kampfansicht, nur DM) gehen die EP direkt in die Charakterbögen: Vorschlag aus den
**besiegten** Monstern, wahlweise aus **allen** Monstern oder ein **eigener Betrag**. Der Betrag wird gleichmäßig auf die
gewählten Charaktere verteilt; jeder Anteil lässt sich einzeln ändern (z. B. Bonus für gutes Rollenspiel). Optional
wird der Kampf dabei beendet. Die Spieler werden benachrichtigt, offene Bögen zeigen die neuen EP sofort, der Eintrag
steht im Kampf-Protokoll – und reichen die EP, bietet der Bogen den Stufenaufstieg an.

### Schwierigkeit von Begegnungen

Der DM sieht in jedem Kampf bis zum Start oben den Kasten **„Schwierigkeit“**: die EP aller Monster (verbündete NPCs zählen nicht)
gegen das **EP-Budget der Spielercharaktere** im Kampf (je nach Stufe, SRD 5.2) mit der Einstufung *sehr leicht,
niedrig, mittel, hoch* oder *über hoch – tödlich möglich*, einem Balken mit den drei Budgetgrenzen und den **EP je
Charakter** zum Verteilen nach dem Kampf. Die EP kommen aus dem **Herausforderungsgrad** der Monster: Er wird aus der
Vorlage der DM-Monster-Datenbank übernommen (Werteblock „Herausforderungsgrad“), lässt sich beim Hinzufügen und auf der
Karte (✎) eintragen und steht für den DM auf der Karte („HG 2 · 450 EP“). Monster ohne HG werden als „zählt nicht mit“
ausgewiesen. Spieler sehen weder HG noch Schwierigkeit.

Auch in den **DM-Notizen** zeigt eine geplante **Begegnung** die Schwierigkeit an – für die verknüpften Charaktere
oder, wenn keine verknüpft sind, für alle Charaktere der Geschichte.

### Monster-Datenbanken

Im Bereich **Kampf → Monster-Datenbank** gibt es zwei getrennte Datenbanken mit Name, RK, LP, Angriff
(z. B. „Krummsäbel +4 zum Treffen“), **Schaden** und Beschreibung. Der Schaden wird genau wie bei den Zaubern
hinterlegt – Würfelausdruck (z. B. `1d6+2` oder `2W8+4`) plus Schadensart aus derselben Liste – und erscheint im
gleichen Design (Symbol, Farbe der Schadensart, z. B. „1W6 + 2 Hieb“):

**Vollständiger Werteblock** (in beiden Datenbanken, alle Felder optional): Größe, Typ, Gesinnung, RK mit Zusatz
(z. B. „Lederrüstung, Schild“), LP mit Trefferwürfeln, Bewegungsrate, die sechs Attribute (Modifikator wird berechnet),
Rettungswürfe, Fertigkeiten, Schadensanfälligkeiten/-resistenzen/-immunitäten, Zustandsimmunitäten, Sinne, Sprachen,
Herausforderungsgrad (EP und Übungsbonus werden berechnet), beliebig viele **Merkmale, Aktionen, Bonusaktionen,
Reaktionen und legendäre Aktionen** (Name + Text mit Markdown) sowie Tags, Lebensraum und Quelle. Die Karte zeigt
eine Kurzfassung (RK, LP, HG, Merkmale/Aktionen); ein Klick öffnet den Werteblock im Stil des Monsterhandbuchs.
Der bisherige Angriff mit Schaden bleibt als „Kurzangriff für den Kampf“ erhalten.

- **DM-Datenbank:** Vorlagen – eine gemeinsame Datenbank aller Dungeon Master, aber **nur im Kontext einer
  Geschichte sichtbar, in der man Dungeon Master ist** (oben Geschichte wählen, dann zwischen DM- und
  Spieler-Datenbank umschalten). Wer in der gewählten Geschichte Spieler ist – auch wenn er anderswo leitet, und
  auch der Admin mit Spielerrolle –, sieht sie nicht; die API verlangt dafür `?storyId=` mit DM-Rolle.
  Beim Hinzufügen von Monstern oder Verbündeten im Kampf wählt der DM oben eine Vorlage; Name, RK, LP, Angriff und
  Beschreibung und Schaden werden übernommen (Anzahl und Initiative kommen dazu). Neue Monster lassen sich dort mit
  „Zusätzlich als Vorlage speichern“ direkt in die Datenbank übernehmen. Angriff, Schaden und Beschreibung stehen auf der
  Kampfkarte und sind **nur für den DM** sichtbar.
  Monster, die aus einer Vorlage stammen, bleiben mit ihr verknüpft: Auf der Kampfkarte erscheint für den DM der
  Link **„Werteblock öffnen“**, der den vollständigen Werteblock direkt auf der Kampfseite einblendet (Spieler sehen
  den Link nie; wird die Vorlage gelöscht, entfällt er, das Monster bleibt im Kampf).
- **Spieler-Datenbank je Geschichte:** gemeinsames Monster-Notizbuch der Mitspieler – ohne die Daten des DM. Alle
  Mitspieler dürfen Einträge anlegen, ergänzen und löschen (RK/LP dürfen leer bleiben, LP auch als Bereich wie
  „10-15“, wenn die Gruppe nur schätzen kann); angezeigt wird, wer einen
  Eintrag angelegt und zuletzt geändert hat. Die Dungeon Master der Geschichte können sie **nur lesen**.

### Bilder für Monster und NPCs

In der DM-Monster-Datenbank bekommt jedes Monster mit **„Bild auswählen“** ein Bild (JPG, PNG, WebP, GIF; im Browser
verkleinert). Alle Figuren und Kampfteilnehmer aus diesem Eintrag tragen es, auch in schon laufenden Kämpfen: auf der Karte,
in der Initiative-Leiste, in der Kampfliste und auf der Tisch-Anzeige. Auch beim Bauen aufgestellte Monster zeigen es dem DM.
Der Werteblock zeigt das ganze Bild, „Als Vorlage kopieren“ nimmt es mit.

**NPCs** bringen ihr Bild aus dem [NPC-Verzeichnis](#npc-verzeichnis) mit: beim Aufstellen einer Figur unter **„Wer ist das?“**
oder im Kampf beim Hinzufügen von Monstern und Verbündeten unter **„NPC aus dem Verzeichnis“** auswählen. Das Bild des NPCs geht
dem des Werteblocks vor. Ändert sich das Bild im Verzeichnis, ändert es sich auf der Figur.

Spieler bekommen ein Bild erst zu sehen, wenn sie der Figur oder dem Gegner begegnen; verborgene Gegner und Figuren bleiben es.
Die Datenbank und das Verzeichnis selbst öffnet das nicht für sie. In [Begegnungsvorlagen](#gruppenwurf-und-eigene-würfe) bleibt das
Monsterbild erhalten, die Verknüpfung mit einem NPC nicht.

### Werteblock einfügen

Beim Anlegen oder Bearbeiten eines Eintrags der DM-Monster-Datenbank steht ganz oben **„Werteblock einfügen“**: den Text
eines Monsters aus Buch, PDF, Webseite oder Markdown-Notiz hineinkopieren, **„Formular ausfüllen“** überträgt ihn in die
Felder. Gespeichert wird erst mit „Speichern“.

- Liest **Deutsch und Englisch** in der Schreibweise der Regeln von **2014** („Rüstungsklasse 15 (Lederrüstung)“) und
  **2024** („RK 15 Initiative +2 (12)“). Zeilenumbrüche mitten im Satz und Text ganz ohne Umbrüche sind erlaubt. Der Text
  wird nicht übersetzt.
- Vor dem Übernehmen zeigt die App, was sie **erkannt** hat, welche üblichen Angaben **fehlen** und welche Zeilen sie
  **nicht zuordnen** konnte.
- Ausrüstung, Hortaktionen, mythische Aktionen und eine Initiative, die vom GES-Modifikator abweicht, haben kein eigenes
  Feld und kommen in die **Beschreibung**.
- Bei einem vorhandenen Eintrag wird nur ersetzt, was im Text steht; die Beschreibung wird ergänzt.
- Es ist eine reine Mustererkennung auf dem eigenen Server, der Text geht an keinen fremden Dienst. Ungewöhnlich
  formatierte Blöcke deshalb kurz prüfen.

### Monster-Baukasten

Beim Anlegen oder Bearbeiten eines Eintrags der DM-Monster-Datenbank hilft oben im Formular der **Baukasten**:

- **Ziel-HG wählen:** zeigt Richtwerte für RK, LP, Schaden pro Runde, Angriffsbonus und Rettungswurf-SG neben den
  eingetragenen Werten. „Richtwerte übernehmen“ setzt HG, RK, LP und Trefferwürfel (nach Größe und Konstitution).
- **Errechneter HG:** Mittel aus Verteidigung (LP, RK, Resistenzen, Regeneration …) und Angriff. Schaden, Angriffsbonus
  und SG liest der Baukasten aus den Aktionen, auch Mehrfachangriff, Aufladung und legendäre Aktionen, auf Deutsch und
  Englisch; sie lassen sich von Hand überschreiben. Es ist ein **Richtwert** nach einer vereinfachten Formel.
- **Angriff hinzufügen:** erzeugt den fertigen Aktionstext, dessen Angriff und Schaden im Kampf anklickbar sind.
- **Merkmale:** häufige Eigenschaften wie Rudeltaktik oder Magieresistenz mit einem Klick.
- **Als Vorlage kopieren** nimmt ein vorhandenes Monster als Grundlage für ein neues.

### Geschichten-Ansicht

Rechts in der Kopfzeile schaltet jeder zwischen **„Allgemein“** und einer seiner Geschichten um (die Auswahl wird
im Konto gespeichert). In der Geschichten-Ansicht:

- **Charakterbogen:** Ist genau ein eigener Bogen der Geschichte zugeordnet und sieht man keine weiteren Bögen
  dieser Geschichte (geteilt oder als Dungeon Master), öffnet der Klick im Menü direkt diesen Bogen. Sonst zeigt die
  Übersicht nur die Bögen der Geschichte („Alle anzeigen“ hebt den Filter auf).
- **Infotafel:** öffnet direkt die Tafel der Geschichte.
- **Kampf:** zeigt nur die Kämpfe der Geschichte; läuft genau einer, führt der Klick im Menü direkt hinein.
- **Monster-Datenbank:** die Spieler-Datenbank der Geschichte ist vorausgewählt.
- **Zauber und Zauberbuch:** schränkt die Geschichte ihre Quellen ein, erscheinen nur Zauber aus diesen Quellen
  (Hinweis oberhalb der Liste mit den Quellen; „Allgemeine Ansicht (alles anzeigen)“ wechselt zurück zu allen
  Zaubern).
- **Wiki:** ebenso nur Einträge (Völker, Klassen, Unterklassen, Hintergründe, Talente, Rüstung, Waffen,
  Gegenstände …) aus den Quellen der Geschichte, auch in der globalen Suche und in der Zauberliste je Klasse.

Wer auf der Infotafel, im DM-Bereich oder in einem Kampf eine andere Geschichte öffnet, wechselt damit überall. In der
Ansicht **„Allgemein“** bleibt die Menüführung wie gewohnt.

**Einstieg:** Nach dem Anmelden und über das Logo landen DMs im DM-Bereich und Spieler auf ihrem Charakterbogen (bei
mehreren in der Übersicht), alle anderen bei den Zaubern. **Am Handy** führt eine feste Leiste unten zu Bogen, Kampf (bzw.
DM), Infotafel und Zaubern, der Rest steckt unter „Menü“. Öffnet man einen Bogen aus dem Kampf oder dem DM-Bereich,
führt „Zurück“ wieder dorthin. Auf dem iPhone halten Kopfzeile, untere Leiste, Fenster und Chat Abstand zu
Statusleiste, Kerbe und Home-Strich, im Hoch- und im Querformat.

### Benachrichtigungen

Die **Glocke** in der Kopfzeile zeigt ungelesene Benachrichtigungen; neue werden zusätzlich kurz eingeblendet.
Beim Öffnen gelten sie als gelesen, „Alle löschen“ leert die Liste. Gelesene Benachrichtigungen werden nach
30 Tagen automatisch entfernt, ungelesene nach 180 Tagen.

### Einladung per E-Mail

Ist der E-Mail-Versand eingerichtet (Admin → E-Mail oder `SMTP_*`), legt der Admin neue Benutzer standardmäßig per
**Einladung** an: Benutzername, E-Mail und Rolle eingeben, **„Einladung senden“** – ein Passwort muss der Admin nicht
mehr vergeben. Die Person bekommt eine E-Mail mit einem Link (**7 Tage gültig**), legt darauf ihr Passwort selbst fest
und ist danach **direkt angemeldet**. Bis dahin steht in der Benutzerliste „eingeladen“; über den Brief-Knopf lässt
sich die Einladung erneut senden (der alte Link wird ungültig). Bei Benutzern, die schon ein Passwort haben, schickt
derselbe Knopf einen Link zum Neusetzen. Ohne E-Mail-Versand bleibt es beim Anlegen mit Passwort.

Unter **„Gleich in Geschichten aufnehmen“** wählt der Admin beim Anlegen für jede Geschichte die Rolle (Spieler oder
DM). Die Person ist dann nach dem ersten Anmelden sofort in der Runde; die Einladungs-Mail nennt die Geschichten.

### Passwort vergessen

Den E-Mail-Versand richtet der Admin unter **Verwaltung → E-Mail** ein: SMTP-Server, Port, Verschlüsselung
(STARTTLS/SSL), Benutzer, Passwort, Absender und die öffentliche Adresse der App – mit **Vorlagen** für Gmail, GMX,
web.de, Outlook, iCloud, Strato und IONOS und einer **Testmail**, die bei einem Fehler die Meldung des Mailservers
anzeigt. Das Passwort wird verschlüsselt gespeichert (Schlüssel aus dem JWT-Geheimnis) und nie wieder angezeigt; nach
dem Wiederherstellen einer Sicherung auf einer anderen Installation muss es neu eingetragen werden. Einstellungen in
der Verwaltung gehen den Umgebungsvariablen (`SMTP_HOST` …) vor; ist dort kein Server eingetragen, gelten diese.

Ist der E-Mail-Versand eingerichtet, zeigt die Anmeldeseite **„Passwort vergessen?“**. Nach Eingabe von Benutzername oder E-Mail kommt – falls beim Konto eine E-Mail-Adresse hinterlegt ist –
ein Link, der **eine Stunde** gültig und **einmal** nutzbar ist. Die Antwort verrät nicht, ob es das Konto gibt.
Nach dem Zurücksetzen werden alle bisherigen Anmeldungen beendet; eine eingerichtete Zwei-Faktor-Anmeldung bleibt
bestehen. Die eigene **E-Mail-Adresse** lässt sich unter **Konto** ändern (mit dem aktuellen Passwort).

### Zwei-Faktor-Anmeldung

Unter **Konto → Zwei-Faktor-Anmeldung** lässt sich zusätzlich zum Passwort ein Code aus einer **Authenticator-App**
(Google/Microsoft Authenticator, Aegis, 1Password … – Standard TOTP, 6 Ziffern, 30 Sekunden) verlangen: QR-Code
scannen (oder Schlüssel abtippen), mit dem ersten Code bestätigen. Danach erscheinen **10 Wiederherstellungscodes**
(kopieren oder als Datei speichern – sie werden nur dieses eine Mal angezeigt); jeder funktioniert einmal, falls die
App nicht greifbar ist. Neue Codes und das Ausschalten verlangen das aktuelle Passwort (Ausschalten zusätzlich einen
Code). Ein Code lässt sich nicht zweimal verwenden. Hat jemand Handy und Codes verloren, setzt der **Admin** die
Zwei-Faktor-Anmeldung unter **Verwaltung → Benutzer** zurück (Schild-Symbol).

### Passkeys

Unter **Konto → Passkeys** lässt sich ein **Passkey** anlegen – Anmeldung ohne Passwort mit Fingerabdruck,
Gesichtserkennung, Geräte-PIN oder Sicherheitsschlüssel (Windows Hello, Touch ID/Face ID, Android, iCloud-/Google-
Schlüsselbund, 1Password, YubiKey …). Danach genügt auf der Anmeldeseite **„Mit Passkey anmelden“**; ein Passkey
ersetzt Passwort **und** Zwei-Faktor-Code. Passkeys lassen sich umbenennen und entfernen; angezeigt wird, wann sie
zuletzt benutzt wurden.

Passkeys funktionieren nur über **HTTPS** (bzw. `localhost`) und sind an die Domain gebunden: Sie gelten für die
Adresse aus `APP_URL` bzw. die aufgerufene Adresse (z. B. `zauberbuch.example.duckdns.org`). Wer die Domain wechselt,
muss Passkeys neu anlegen. In der Gesamtsicherung sind sie enthalten.

### Angemeldete Geräte

Unter **Konto → Angemeldete Geräte** steht jede aktive Anmeldung mit Browser und Betriebssystem (z. B. „Safari auf
iPhone“), letzter Aktivität, Anmeldedatum und IP-Adresse; das aktuelle Gerät ist markiert. Jedes Gerät lässt sich
einzeln **abmelden**, **„Überall sonst abmelden“** beendet alle anderen Anmeldungen auf einen Schlag. Abgemeldete
Geräte landen beim nächsten Aufruf auf der Anmeldeseite, ihre Live-Verbindung wird sofort getrennt.

**Hinweis bei neuem Gerät:** Meldet sich jemand von einem bisher unbekannten Gerät (andere Kombination aus Browser
und System) an, gibt es eine Benachrichtigung (Glocke/Push) und – wenn eine E-Mail-Adresse hinterlegt und der Versand
eingerichtet ist – eine E-Mail mit Gerät, Uhrzeit und IP. Ein Link darin meldet genau dieses Gerät ab, auch ohne
angemeldet zu sein (7 Tage gültig). Die allererste Anmeldung eines Kontos löst keinen Hinweis aus.

Eine Passwortänderung (selbst, per „Passwort vergessen“ oder durch den Admin) meldet ebenfalls alle anderen Geräte ab.
Anmeldungen aus älteren Versionen werden beim nächsten Aufruf automatisch in die Liste übernommen; Einträge, die
länger als die Cookie-Laufzeit nicht benutzt wurden, verschwinden. Damit hinter dem Reverse Proxy die echte IP
erscheint, muss der Proxy `X-Forwarded-For` setzen (Nginx Proxy Manager tut das).

### App installieren & Push-Benachrichtigungen (PWA)

Zauberbuch ist eine **installierbare Web-App**. Unter **Konto → App & Benachrichtigungen**:

- **Installieren:** Chrome/Edge/Android zeigen den Knopf „App installieren“, Safari auf dem Mac „Ablage → Zum Dock
  hinzufügen“. Auf **iPhone/iPad** in Safari „Teilen → Zum Home-Bildschirm“.
- **Push-Benachrichtigungen** je Gerät ein- und ausschalten, mit „Testnachricht“ prüfen. Gepusht wird alles, was
  auch in der Glocke landet (Beiträge, Kommentare, Erwähnungen, Termine, Erinnerungen …), dazu Chat-Nachrichten;
  ein Tipp auf die Nachricht öffnet die passende Stelle bzw. den Chat. Solange die App geöffnet ist, kommt
  **kein** zusätzlicher Push – die Hinweise erscheinen dann direkt in der App.
- Voraussetzungen: Die Seite muss über **HTTPS** erreichbar sein (z. B. über den Reverse Proxy mit DuckDNS-Zertifikat).
  Auf iPhone/iPad (ab iOS 16.4) funktioniert Push **nur aus der installierten App** vom Home-Bildschirm.
- Beim Abmelden werden das Push-Abo dieses Geräts und die zwischengespeicherten Daten entfernt.
- **Offline:** Die App selbst und zuletzt geöffnete Charakterbögen, Zauber, Wiki- und Infotafelseiten bleiben ohne
  Verbindung lesbar; ein Hinweisbalken zeigt den Offline-Zustand an.
- **Charakterbogen offline bearbeiten:** Änderungen ohne Netz werden auf dem Gerät gespeichert („Offline gespeichert“)
  und bleiben auch nach einem Neuladen erhalten. Sobald wieder Verbindung besteht, lädt die App sie automatisch hoch –
  auch wenn der Bogen gerade nicht offen ist – und meldet das. Haben andere den Bogen inzwischen
  geändert (Mitbearbeiter, DM, Gruppenkasse), bleibt das erhalten; hochgeladen werden nur die eigenen Änderungen.
  Den Bogen muss man dafür einmal online geöffnet haben.
- **Schnelles Laden:** Beim Start lädt die App nur die Zauberliste und das Nötigste (rund 280 KB komprimiert statt
  vorher 450 KB). Weitere Seiten kommen bei Bedarf; Charakterbögen, Infotafel, Wiki und Kampfhilfe werden nach dem
  Anmelden im Hintergrund vorgeladen (damit sie auch offline verfügbar sind). Bibliotheken liegen in eigenen Dateien
  und bleiben bei Updates im Browser-Cache; die englischen Texte werden nur geladen, wenn Englisch eingestellt ist.

Die nötigen VAPID-Schlüssel erzeugt der Server beim ersten Start selbst und speichert sie in `/data/vapid.json`
(gehören daher ins Backup des Datenordners). Optional lassen sie sich über `VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY` und `VAPID_SUBJECT` vorgeben.

### Export & Import der Infotafel (Admin)

Unter **Verwaltung → Import / Export → Infotafel** exportiert der Admin alle Geschichten mit Mitspielern,
Beiträgen und Kommentaren (ohne Papierkorb). Ersteller und Mitspieler werden über den Benutzernamen gespeichert –
nach einer Neuinstallation daher **zuerst die Benutzer importieren**. Beim Import werden Geschichten mit gleichem
Namen zusammengeführt; bereits vorhandene Beiträge werden übersprungen, ein erneuter Import erzeugt also keine
Dubletten.

## Umgebungsvariablen

| Variable | Standard | Beschreibung |
|---|---|---|
| `PUID` | `99` | Benutzer-ID, unter der die App läuft (Unraid: `nobody`) |
| `PGID` | `100` | Gruppen-ID (Unraid: `users`) |
| `UMASK` | `022` | UMASK für neu angelegte Dateien |
| `TZ` | `Europe/Berlin` | Zeitzone (Logs, Namen der Sicherungen) |
| `PORT` | `8080` | Interner HTTP-Port |
| `JWT_SECRET` | *(leer)* | Schlüssel für Login-Tokens. Leer ⇒ wird beim ersten Start zufällig erzeugt und in `/data/jwt_secret` gespeichert |
| `ADMIN_USERNAME` | *(leer)* | Erster Admin; wird nur angelegt, wenn noch **kein** Admin existiert. Existiert der Benutzer bereits, wird er zum Admin befördert |
| `ADMIN_PASSWORD` | *(leer)* | Passwort des ersten Admins (mind. 8 Zeichen empfohlen) |
| `ADMIN_EMAIL` | *(leer)* | Optionale E-Mail des ersten Admins |
| `DEFAULT_LANGUAGE` | `de` | Sprache für Gäste ohne gespeicherte Auswahl (`de`/`en`) |
| `SEED_EXAMPLES` | `false` (Image) / `true` (Compose, Template) | Legt 5 Beispielzauber an, solange die Datenbank leer ist |

Weitere, optionale Variablen:

| Variable | Standard | Beschreibung |
|---|---|---|
| `TRUST_PROXY` | `1` | Express-`trust proxy` (Anzahl Proxy-Hops, `true`/`false` oder Subnetz, z. B. `loopback, 172.16.0.0/12`) |
| `AUTH_RATE_LIMIT_MAX` | `10` | Max. Login-Versuche pro IP und Zeitfenster |
| `AUTH_RATE_LIMIT_WINDOW_MIN` | `15` | Zeitfenster des Rate-Limits in Minuten |
| `JWT_EXPIRES_IN` | `7d` | Gültigkeit der Login-Tokens |
| `COOKIE_MAX_AGE_DAYS` | `7` | Lebensdauer des Login-Cookies in Tagen |
| `BCRYPT_ROUNDS` | `12` | bcrypt-Kostenfaktor |
| `KEEP_BACKUPS` | `5` | Anzahl der aufbewahrten automatischen DB-Sicherungen |
| `LOG_TO_FILE` | `true` | Logs zusätzlich nach `/data/logs/zauberbuch.log` schreiben (Rotation ab 10 MB) |
| `APP_URL` | *(leer)* | Öffentliche Adresse der App, z. B. `https://zauberbuch.example.duckdns.org` – für Links in E-Mails und für Passkeys. Leer ⇒ aus der Anfrage (Reverse Proxy mit `X-Forwarded-Proto`/`Host`) |
| `SMTP_HOST` | *(leer)* | SMTP-Server für E-Mails („Passwort vergessen“) – einfacher über **Verwaltung → E-Mail**, das hat Vorrang. Leer (und nichts in der Verwaltung) ⇒ kein E-Mail-Versand |
| `SMTP_PORT` | `587` | Port des SMTP-Servers |
| `SMTP_SECURE` | `false` | `true` = TLS von Anfang an (meist Port 465), `false` = STARTTLS (Port 587) |
| `SMTP_USER` / `SMTP_PASS` | *(leer)* | Zugangsdaten des SMTP-Kontos (z. B. App-Passwort bei Gmail/GMX/web.de) |
| `SMTP_FROM` | *(SMTP_USER)* | Absenderadresse |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | *(leer)* | Schlüssel für Push-Benachrichtigungen; leer ⇒ werden erzeugt und in `/data/vapid.json` gespeichert |
| `VAPID_SUBJECT` | `mailto:admin@example.com` | Kontaktangabe für Push-Dienste (`mailto:` oder `https:`) |
| `DATABASE_URL` | `file:/data/zauberbuch.db` | SQLite-Datei (nur in Sonderfällen ändern) |

## Daten, Backup & Wiederherstellung

### Externe Sicherung (WebDAV, S3, SMB)

Unter **Verwaltung → Import / Export → Externe Sicherung** lässt sich ein zusätzliches Ziel einrichten. Jede
Sicherung (automatisch und manuell) wird danach dorthin kopiert:

- **WebDAV** – Nextcloud, ownCloud, Synology, QNAP, Hetzner Storage Box …: Ordner-URL, Benutzer, Passwort.
- **S3-kompatibel** – Amazon S3, Backblaze B2, Wasabi, Hetzner Object Storage, MinIO …: Endpoint, Region, Bucket,
  optional Präfix, Zugangsschlüssel; „Pfad-Stil“ für MinIO und ähnliche.
- **Ordner / SMB-Freigabe** – ein Pfad im Container. Für ein zweites NAS die SMB- oder NFS-Freigabe in Unraid einbinden
  (Plugin „Unassigned Devices“) und im Docker-Template als zusätzlichen Pfad einhängen, z. B. Host
  `/mnt/remotes/NAS_backup` → Container `/backup-nas`.

**„Verbindung testen“** schreibt eine kleine Testdatei, listet sie und löscht sie wieder. Am Ziel werden nur die
neuesten automatischen Sicherungen behalten (Anzahl einstellbar), manuelle bleiben. Passwörter und Schlüssel werden
verschlüsselt gespeichert und nie wieder angezeigt (leer lassen = behalten). Erfolg und Fehler stehen im Formular und
auf der Status-Seite. Schlägt die Übertragung fehl, warnt zusätzlich die **Glocke** alle Admins (siehe unten).

### Status-Seite

Unter **Verwaltung → Status** (nur Admin) steht der Zustand des Servers auf einen Blick: Version, Laufzeit,
Arbeitsspeicher, freier Speicherplatz im Datenordner (mit Balken), Größe von Datenbank, Uploads, Sicherungen und
Protokollen, letzte automatische Sicherung, E-Mail- und Push-Status sowie angemeldete Geräte und offene Verbindungen.
Oben erscheinen **Hinweise**, wenn etwas zu tun ist: weniger als 10 % Speicher frei, Sicherung aus, überfällig oder
fehlgeschlagen, kein E-Mail-Versand, `APP_URL` fehlt oder ohne HTTPS, Admin-Konten ohne Zwei-Faktor-Anmeldung bzw.
Passkey.

Unten steht der **Änderungsverlauf**: je Version Nummer, Datum und die Änderungen in Stichpunkten (DE/EN), die neueste
zuerst. Die laufende Version ist als „Installiert“ markiert. Gepflegt wird er wie unter
[Versionsnummern](#versionsnummern) beschrieben.

Alle persistenten Daten liegen **ausschließlich unter `/data`** (Unraid: `/mnt/user/appdata/zauberbuch`):

```
/data
├── zauberbuch.db          # SQLite-Datenbank (+ -wal/-shm im Betrieb)
├── jwt_secret             # automatisch erzeugtes JWT-Secret (falls JWT_SECRET leer)
├── backups/               # automatische Sicherungen vor Migrationen
├── logs/zauberbuch.log    # Access- und App-Log
└── uploads/               # reserviert für Datei-Uploads
```

**Automatische Sicherung:** Beim Containerstart prüft `start.sh` mit `prisma migrate status`, ob
Migrationen ausstehen (z. B. nach einem Update). Ist das der Fall, wird **vor** `prisma migrate deploy`
eine konsistente Kopie der Datenbank (`sqlite3 .backup`) als
`/data/backups/zauberbuch-JJJJMMTT-HHMMSS.db` abgelegt. Es werden die letzten 5 Sicherungen behalten.

**Manuelle Sicherung im laufenden Betrieb:**

```bash
docker exec zauberbuch sqlite3 /data/zauberbuch.db ".backup '/data/backups/manuell-$(date +%F).db'"
```

Alternativ den Container stoppen und den kompletten Ordner `/mnt/user/appdata/zauberbuch` sichern
(z. B. mit dem Unraid-Plugin „Appdata Backup“). Zusätzlich lässt sich unter
**Verwaltung → Import / Export** jederzeit ein JSON-Export aller Zauber herunterladen.

**Automatische Sicherungen:** Unter **Verwaltung → Import / Export → Automatische Sicherungen** legt die App
regelmäßig eine vollständige Gesamtsicherung (gzip-komprimiertes JSON, gleiches Format wie der Gesamt-Export) in
`/data/backups` an – Standard: **täglich**, die **letzten 14** automatischen Sicherungen bleiben erhalten. Abstand
(6 h bis wöchentlich), Aufbewahrung und Ein/Aus sind dort einstellbar. **„Jetzt sichern“** legt eine manuelle
Sicherung an, die beim Aufräumen nicht gelöscht wird. Jede Sicherung lässt sich **herunterladen**, **direkt
wiederherstellen** (mit Sicherheitskopie der aktuellen Datenbank vorher) oder löschen; heruntergeladene `.json.gz`-
Dateien lassen sich auch über „Gesamtsicherung importieren“ einspielen. Auf Unraid liegen die Dateien im gemappten
Datenordner (z. B. `/mnt/user/appdata/zauberbuch/backups`) und werden so auch von der Unraid-Sicherung erfasst.

**Warnung bei Fehlern:** Schlägt eine automatische oder externe Sicherung fehl, bekommen alle Admins eine Nachricht in
der **Glocke** (auf Wunsch auch als Push) mit dem Grund und einem Link zur Status-Seite: beim ersten Fehler sofort,
danach höchstens einmal pro Woche, bis es wieder klappt.

**Keine Größengrenze:** Sicherungen werden Stück für Stück geschrieben und eingelesen, auch mit vielen Karten und viel
Musik. Während des Sicherns kann normal weitergespielt werden. Beim Einspielen lädt der Browser die Datei in Stücken von
8 MB hoch, das passt auch durch einen Reverse Proxy mit `client_max_body_size 10m`. Große Sicherungen laufen auf dem
Server im Hintergrund weiter, auch wenn man die Seite verlässt; es läuft immer nur eine gleichzeitig. Im Datenordner
muss genug Platz für die Datei und die Sicherheitskopie frei sein.

**Gesamtsicherung (empfohlen für Umzug und Wiederherstellung):** Unter **Verwaltung → Import / Export →
Gesamtsicherung** lädt der Admin **alle Daten in einer JSON-Datei** herunter (`zauberbuch-gesamt-JJJJ-MM-TT.json`):
Benutzer (mit Passwort-Hashes – Datei sicher aufbewahren), Zauber und Zauberbücher, Charakterbögen mit Bildern,
Geschichten, Infotafel, DM-Notizen, Kämpfe, Bestiarium, magische Gegenstände, Gegenstands-Datenbank, Wiki und
Quellen. Der Import zeigt zuerst eine Vorschau (Anzahl je Bereich) und ersetzt nach Bestätigung **sämtliche** Daten
in einer Transaktion – schlägt etwas fehl, bleibt alles unverändert. Vorher legt der Server automatisch eine
Sicherheitskopie als `/data/backups/vor-import-JJJJMMTT-HHMMSS.db` an. Sicherungen älterer App-Versionen lassen sich
einspielen (neue Felder erhalten Standardwerte, fehlende Wiki-/Katalog-Grundausstattung wird ergänzt); Sicherungen
einer **neueren** Version werden abgelehnt. Ist danach kein Admin vorhanden, wird er wie beim Start aus
`ADMIN_USERNAME`/`ADMIN_PASSWORD` angelegt.

**Teil-Export:** Unter **Verwaltung → Import / Export** exportiert der Admin außerdem einzeln
Zauber, Benutzer und Charakterbögen als JSON-Dateien. Auf dem neuen Server in dieser Reihenfolge importieren:
**1. Zauber → 2. Benutzer → 3. Charakterbögen** (Benutzer verweisen über „Mein Zauberbuch“ auf Zauber,
Charakterbögen über den Benutzernamen auf Benutzer).

> Bei einem normalen Container-Update gehen keine Daten verloren – alles liegt in `/data`. Fehlen nach einem
> Update Benutzer oder Zauber, ist `/data` nicht persistent gemappt (Unraid: Pfad `/data` →
> `/mnt/user/appdata/zauberbuch` im Container-Template prüfen).

**Wiederherstellung aus einer DB-Sicherung:**

```bash
docker stop zauberbuch
cd /mnt/user/appdata/zauberbuch
rm -f zauberbuch.db-wal zauberbuch.db-shm
cp backups/zauberbuch-20250101-120000.db zauberbuch.db
docker start zauberbuch
```

## Einrichtungs-Assistent

Nach der Installation zeigt die App Admins oben einen Hinweis, dass die Einrichtung noch nicht abgeschlossen ist. Der Assistent unter
`/setup` führt in fünf Schritten durch das Nötigste:

1. **Willkommen** – kurzer Überblick, was eingerichtet wird.
2. **Passwort** – erinnert daran, das Start-Passwort aus `ADMIN_PASSWORD` zu ändern (wird erkannt, solange es noch gilt).
3. **Spieler** – mehrere Konten auf einmal anlegen; ist E-Mail-Versand eingerichtet, gehen Einladungen per Mail raus.
4. **Erste Geschichte** – Geschichte anlegen, dich als DM und die neuen Spieler als Mitglieder eintragen.
5. **E-Mail & Sicherung** – zeigt, ob SMTP und automatische/externe Sicherung aktiv sind, mit Links zur Einrichtung.

„Fertig“ öffnet die Infotafel der neuen Geschichte. „Später erledigen“ oder „Ausblenden“ blendet den Hinweis dauerhaft
aus; der Assistent bleibt über `/setup` erreichbar.

## Papierkorb

Gelöschte **Charaktere, Karten und Geschichten** landen für **90 Tage** im Papierkorb. Der Eintrag zeigt, wer ihn wann
gelöscht hat und wann er endgültig verschwindet; „Wiederherstellen“ bringt ihn vollständig zurück, mit allem, was dazu
gehört (bei einem Charakter z. B. Notizen, Versionen und Plätze in Kämpfen, bei einer Geschichte Infotafel, Karten,
Kämpfe, Quests, Chat und die Zuordnung der Charaktere).

- **Wo:** Knopf „Papierkorb“ bei den Charakteren, den Karten (DM) und unter Verwaltung → Geschichten (Admin).
- **Wer:** Jeder sieht seine eigenen Charaktere, der DM zusätzlich die Karten seiner Geschichten, der Admin alles.
- Wird ein **Benutzer** gelöscht, kommen seine Charaktere in den Papierkorb. Der Admin gibt sie beim Wiederherstellen
  einem anderen Benutzer.
- Ist die Geschichte einer Karte selbst gelöscht, muss zuerst die Geschichte wiederhergestellt werden.
- Der Papierkorb ist Teil der Sicherungen und belegt bis zum Ablauf Speicherplatz; „Endgültig löschen“ gibt ihn frei.

Gelöschte Beiträge der Infotafel haben weiterhin ihren eigenen [Papierkorb](#infotafel).

## Schnellsuche

Überall in der App öffnet die Taste **/** (oder **Strg/⌘+K**, oder die Lupe in der Kopfzeile) die Schnellsuche. Ab zwei
Zeichen erscheinen Treffer gruppiert nach Zauber, Charakteren, Geschichten, NPCs, Karten, Quests und Wiki – jeweils nur,
was du sehen darfst (eigene Charaktere, freigegebene NPCs und Karten, sichtbare Quests; DMs zusätzlich alles aus ihren
Geschichten). Mit ↑/↓ wählen, Enter öffnet den Treffer; bei
NPCs, Karten und Quests direkt den Eintrag.

## Live-Aktualisierung

Infotafel (Beiträge, Kommentare, Reaktionen, roter Punkt im Menü), Chat, Glocke und Kampf (Zugwechsel, Trefferpunkte
– auch aus den Charakterbögen –, neue/beendete Kämpfe) aktualisieren sich bei allen Beteiligten **sofort**, ohne
Neuladen. Technisch hält jeder angemeldete Tab eine schlanke Verbindung zu `/api/events` (Server-Sent Events). Der
Server schickt darüber nur kurze Signale wie „Infotafel der Geschichte X hat sich geändert“ – **keine Inhalte** –, und
der Browser lädt den Bereich über die normale API nach. So gelten immer die üblichen Rechte: private Chats und
DM-Inhalte erreichen nur, wer sie sehen darf.

- Ein Kommentar-Herzschlag alle 25 Sekunden hält die Verbindung durch Proxys und Router offen.
- **Drucken (Safari):** Safari/WebKit wertet die offene Verbindung als „Seite lädt noch“ und würde den Druck endlos
  verschieben. Der Drucken-Knopf und ⌘P bzw. Strg+P trennen sie deshalb vorher; sie verbindet sich wieder, sobald man
  danach klickt oder tippt (spätestens nach 2 Minuten). Das Drucken über das Safari-Menü „Ablage → Drucken“ läuft
  daran vorbei – dafür bitte ⌘P oder den Knopf verwenden.
- Nach einem Abbruch (WLAN-Wechsel, Neustart des Containers) verbindet sich der Browser selbst neu und lädt alle
  Bereiche einmal nach.
- Als Sicherheitsnetz fragen die Bereiche zusätzlich selten selbst nach (Infotafel, Glocke, Zähler alle 2 Minuten,
  offener Chat/Kampf alle 30 Sekunden).

## Reverse Proxy (Nginx Proxy Manager / SWAG)

Die App setzt `trust proxy` (Standard: ein Proxy-Hop), wertet also `X-Forwarded-Proto` und
`X-Forwarded-For` aus. Hinter einem HTTPS-Proxy wird das Login-Cookie automatisch mit `Secure`
gesetzt, und das Rate-Limiting sieht die echte Client-IP.

- **Nginx Proxy Manager:** Proxy Host → Forward Hostname `zauberbuch` (oder Server-IP), Port `8080`,
  „Block Common Exploits“ und SSL aktivieren. Weitere Einstellungen sind nicht nötig – auch nicht für die
  Live-Aktualisierung: Die App schickt dafür den Header `X-Accel-Buffering: no`, sodass nginx diese Verbindung nicht
  puffert, und hält sie mit einem Herzschlag alle 25 s unter dem nginx-Standard-Timeout von 60 s. (Getestet mit
  einem nginx in Standard-Proxy-Konfiguration mit eingeschalteter Pufferung.)
- **SWAG:** Beispiel `/config/nginx/proxy-confs/zauberbuch.subdomain.conf`:

  ```nginx
  server {
      listen 443 ssl;
      listen [::]:443 ssl;
      server_name zauberbuch.*;
      include /config/nginx/ssl.conf;
      client_max_body_size 10m;

      location / {
          include /config/nginx/proxy.conf;
          include /config/nginx/resolver.conf;
          set $upstream_app zauberbuch;
          set $upstream_port 8080;
          set $upstream_proto http;
          proxy_pass $upstream_proto://$upstream_app:$upstream_port;
      }
  }
  ```

Eigene nginx-Konfiguration: Wer die Pufferung oder Timeouts global verändert hat, kann für die Live-Verbindung
optional einen eigenen Block ergänzen (im Nginx Proxy Manager unter Proxy Host → Advanced → Custom Nginx
Configuration):

```nginx
location /api/events {
    proxy_pass http://SERVER-IP:8080;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;
    proxy_read_timeout 1h;
}
```

**FRITZ!Box / DuckDNS:** Für die Live-Aktualisierung ist keine zusätzliche Portfreigabe nötig – sie läuft über
dieselbe HTTPS-Verbindung (Port 443) wie die App. Fällt die Verbindung kurz weg, z. B. bei der täglichen
Zwangstrennung oder einer neuen IP über DuckDNS, verbindet sich der Browser nach wenigen Sekunden selbst neu.

Bei mehreren hintereinandergeschalteten Proxys `TRUST_PROXY` auf die Anzahl der Hops setzen.
Die App ist für den Betrieb unter einer eigenen (Sub-)Domain ausgelegt, nicht unter einem Unterpfad.

## JSON-Importformat

Unter **Verwaltung → Import / Export** können Zauber als JSON importiert werden. Akzeptiert wird
entweder ein **Array von Zaubern** oder ein **Export-Objekt** mit dem Feld `spells` (genau das Format
des JSON-Exports – Export und Import sind also verlustfrei austauschbar). Ältere Dateien ohne
`damageDice`/`damageType` bleiben gültig:

```json
{
  "format": "zauberbuch-spells",
  "version": 1,
  "exportedAt": "2025-01-01T12:00:00.000Z",
  "spells": [
    {
      "slug": "fireball",
      "level": 3,
      "school": "evocation",
      "castingTime": "action",
      "range": "150 ft",
      "components": { "verbal": true, "somatic": true, "material": true },
      "concentration": false,
      "ritual": false,
      "duration": "instantaneous",
      "classes": ["sorcerer", "wizard"],
      "source": "SRD",
      "isHomebrew": false,
      "damageDice": "8d6",
      "damageType": "fire",
      "translations": {
        "de": {
          "name": "Feuerball",
          "castingTimeText": "1 Aktion",
          "rangeText": "45 m",
          "durationText": "Unmittelbar",
          "materialDescription": "Eine winzige Kugel aus Fledermausguano und Schwefel",
          "description": "Ein heller Lichtstreif … **8W6 Feuerschaden** …",
          "higherLevels": "Auf höheren Graden steigt der Schaden um **1W6** je Grad über dem 3."
        },
        "en": {
          "name": "Fireball",
          "description": "A bright streak flashes … **8d6 fire damage** …"
        }
      }
    }
  ]
}
```

### Felder

| Feld | Typ | Pflicht | Beschreibung |
|---|---|---|---|
| `slug` | string | ✔ | Eindeutige ID für die URL; nur `a-z`, `0-9` und `-` (z. B. `magic-missile`). **Dubletten werden über den slug erkannt.** |
| `level` | int | ✔ | `0` = Zaubertrick, `1`–`9` |
| `school` | enum | ✔ | `abjuration` (Bannmagie), `conjuration` (Beschwörung), `divination` (Erkenntniszauber), `evocation` (Hervorrufung), `illusion` (Illusion), `necromancy` (Nekromantie), `transmutation` (Verwandlung), `enchantment` (Verzauberung) |
| `castingTime` | enum | ✔ | Kategorie für den Filter: `action`, `bonus_action`, `reaction`, `longer` |
| `range` | string | ✔ | Sprachunabhängige Reichweite, z. B. `150 ft`, `self`, `touch` (Anzeige-Fallback) |
| `components` | object | ✔ | `{ "verbal": bool, "somatic": bool, "material": bool }` |
| `concentration` | bool | ✔ | Konzentration erforderlich |
| `ritual` | bool | ✔ | Als Ritual wirkbar |
| `duration` | string | ✔ | Sprachunabhängige Dauer, z. B. `instantaneous`, `1 minute` (Anzeige-Fallback) |
| `wikiClasses` | string[] | – | Zusätzliche Zuordnung zu eigenen Wiki-Klassen (IDs) |
| `classes` | enum[] | ✔ | Beliebig viele aus `bard` (Barde), `druid` (Druide), `warlock` (Hexenmeister), `cleric` (Kleriker), `wizard` (Magier), `paladin` (Paladin), `ranger` (Waldläufer), `sorcerer` (Zauberer), `artificer` (Artificer); darf leer sein |
| `source` | string | ✔ | Quelle (Name aus der Quellenliste), z. B. `Spielerhandbuch`, `Homebrew` |
| `isHomebrew` | bool | ✔ | Homebrew-Badge und -Filter; wird beim Speichern aus `source` abgeleitet (`Homebrew` = true) |
| `damageDice` | string \| null | – | Schaden bzw. Heilung als Würfelausdruck: Würfel (`8d6`, auch `8W6`), ganze Zahlen und `mod` (Zauberattributsmodifikator), verbunden mit `+`/`-`, z. B. `1d4+1`, `2d8+1d6`, `1d4+mod`. Wird normalisiert gespeichert (klein, ohne Leerzeichen) und je Sprache angezeigt (DE „1W4 + Mod.“, EN „1d4 + mod“). |
| `damageType` | enum \| null | wenn `damageDice` | `acid` (Säure), `bludgeoning` (Wucht), `cold` (Kälte), `fire` (Feuer), `force` (Energie), `lightning` (Blitz), `necrotic` (Nekrotisch), `piercing` (Stich), `poison` (Gift), `psychic` (Psychisch), `radiant` (Gleißend), `slashing` (Hieb), `thunder` (Schall) oder `healing` (Heilung). `damageDice` und `damageType` werden nur gemeinsam angegeben. |
| `translations.de` / `translations.en` | object \| null | mind. eine | Texte je Sprache (siehe unten) |

Felder je Übersetzung:

| Feld | Pflicht | Beschreibung |
|---|---|---|
| `name` | ✔ | Name des Zaubers |
| `description` | ✔ | Beschreibung in **Markdown** |
| `higherLevels` | – | „Auf höheren Graden“ in Markdown |
| `castingTimeText` | – | Anzeigetext der Zauberzeit, z. B. „1 Aktion“ (sonst die übersetzte Kategorie) |
| `rangeText` | – | Anzeigetext der Reichweite, z. B. „45 m“ (sonst `range`) |
| `durationText` | – | Anzeigetext der Dauer, z. B. „Konzentration, bis zu 1 Minute“ (sonst `duration`) |
| `materialDescription` | wenn `components.material` | Beschreibung der Materialkomponente (in mindestens einer Sprache) |

**Ablauf:** Datei auswählen oder JSON einfügen → *Vorschau erstellen* zeigt je Eintrag den Status
**Neu**, **Dublette** (slug existiert bereits) oder **Ungültig** (mit Fehlermeldungen) → Umgang mit
Dubletten wählen (*Überspringen* oder *Überschreiben*) → *Importieren*. Ungültige Einträge werden nie
importiert; der Import läuft in einer Transaktion. Maximal 5000 Zauber bzw. 10 MB pro Import.

## REST-API

Alle Endpunkte liegen unter `/api` und sprechen JSON. Bis auf `/api/health`, `/api/config` und
`/api/auth/login|logout|me` erfordern alle eine Anmeldung. Fehler haben das Format
`{ "error": { "code": "…", "message": "…", "details": [...] } }` mit passenden Statuscodes
(400 Validierung, 401 nicht angemeldet, 403 keine Berechtigung/CSRF, 404, 409 Konflikt, 429 Rate-Limit).

**CSRF:** Schreibende Anfragen (POST/PUT/PATCH/DELETE) benötigen den Header
`X-Requested-With: zauberbuch`. Das Cookie ist zusätzlich `SameSite=Lax` und `httpOnly`.

| Methode & Pfad | Recht | Beschreibung |
|---|---|---|
| `GET /api/health` | – | Healthcheck (prüft DB-Verbindung) |
| `GET /api/config` | – | `defaultLanguage`, `version` |
| `POST /api/auth/login` | – | `{ identifier, password }` – identifier = Benutzername oder E-Mail |
| `POST /api/auth/logout` | – | Cookie löschen |
| `GET /api/auth/me` | – | Aktueller Benutzer oder `null` |
| `PATCH /api/auth/me` | User | `{ language: "de" \| "en" }` |
| `POST /api/auth/forgot` · `POST /api/auth/reset` · `PUT /api/auth/me/email` | – / – / angemeldet | Link anfordern `{ identifier }` (immer 204), neues Passwort `{ token, password }`, eigene E-Mail `{ email, currentPassword }` |
| `POST /api/auth/login/2fa` · `GET /api/auth/2fa` · `POST /api/auth/2fa/setup` · `…/enable` · `…/disable` · `…/recovery-codes` | – / angemeldet | Zwei-Faktor-Anmeldung: `/login` liefert bei aktivem 2FA `{ twoFactor: true, ticket }` statt der Anmeldung; zweiter Schritt `{ ticket, code }` (Code oder Wiederherstellungscode); einrichten (QR), bestätigen `{ code }`, ausschalten `{ currentPassword, code }`, neue Codes `{ currentPassword }`. Admin: `PATCH /api/users/:id` mit `{ resetTwoFactor: true }` |
| `GET /api/passkeys` · `POST …/register/options` · `POST …/register` · `PATCH`/`DELETE /api/passkeys/:id` · `POST …/login/options` · `POST …/login` | angemeldet / – | Passkeys (WebAuthn): eigene auflisten, registrieren (`{ response, name? }`), umbenennen, entfernen; Anmeldung mit `{ flowId, response }` |
| `GET /api/admin/status/changelog` | Admin | Änderungsverlauf, neueste zuerst: `{ entries: [{ version, date, de: [], en: [] }] }` |
| `GET /api/admin/status` | Admin | Status-Seite: Version, Speicher, Datenbank, Sicherungen, Mail/Push, Zähler und Hinweise (`warnings: [{ key, values? }]`) |
| `GET`/`PUT /api/mail-settings` · `POST /api/mail-settings/test` | Admin | SMTP-Einstellungen (`{ host, port, secure, user, pass?, from, appUrl }`; ohne `pass` bleibt das Passwort), Testmail `{ to? }` |
| `POST /api/auth/password` | User | `{ currentPassword, newPassword }` – meldet andere Sitzungen ab |
| `POST /api/auth/sessions/revoke-link` | – | `{ token }` aus der E-Mail „Neue Anmeldung“: meldet genau dieses Gerät ab |
| `GET /api/auth/sessions` · `DELETE /api/auth/sessions/:id` · `POST /api/auth/sessions/revoke-others` | User | Angemeldete Geräte `{ id, browser, os, mobile, ip, createdAt, lastSeenAt, current }`; einzelnes Gerät bzw. alle anderen abmelden |
| `GET /api/spells` | User | Suche & Filter, paginiert (siehe unten); `story=<id>` = nur Zauber aus den Quellen der Geschichte |
| `GET /api/spells/sources` | User | Liste aller Quellen |
| `GET /api/spells/:slug` | User | Zauber mit vollständigen Texten |
| `POST /api/spells` | DM/Admin | Zauber anlegen (Body = Importformat eines Zaubers) |
| `PUT /api/spells/:id` | DM/Admin | Zauber aktualisieren |
| `POST /api/spells/:id/duplicate` | DM/Admin | Kopie mit slug `…-copy` anlegen |
| `DELETE /api/spells/:id` | DM/Admin | Zauber löschen |
| `GET /api/spells/export` | Admin | JSON-Export aller Zauber |
| `POST /api/spells/import/preview` | Admin | `{ spells: [...] }` → Status je Eintrag |
| `POST /api/spells/import` | Admin | `{ spells: [...], mode: "skip" \| "overwrite" }` |
| `GET /api/favorites` | User | Eigenes Zauberbuch: `{ spellIds: [...] }` |
| `POST /api/favorites` | User | `{ spellId }` – Zauber ins Zauberbuch aufnehmen |
| `DELETE /api/favorites/:spellId` | User | Zauber aus dem Zauberbuch entfernen |
| `GET /api/spellbooks` | DM/Admin | Alle Benutzer mit Anzahl der Zauber im Zauberbuch |
| `GET /api/spells/names` | User | Alle Zaubernamen (slug, Grad, DE/EN) für Vorschläge; optional `?story=<id>` |
| `GET /api/characters` | User | Eigene Charaktere (Übersicht) |
| `POST /api/characters` | User | `{ name? }` – neuen Charakterbogen anlegen |
| `GET /api/characters/:id` | Besitzer, DM/Admin | Bogen inkl. `data` und `canEdit` |
| `PUT /api/characters/:id/inspiration` | DM der Geschichte | Inspiration geben/entziehen `{ inspiration, reason? }` |
| `GET`/`POST /api/characters/:id/versions` · `GET …/versions/:vid` · `POST …/versions/:vid/restore` · `DELETE …/versions/:vid` | Besitzer/Mitbearbeiter | Versionen: Liste, von Hand sichern `{ label? }`, ansehen, wiederherstellen (sichert vorher), löschen |
| `PUT /api/characters/:id` | Besitzer/Mitbearbeiter | `{ data, base }` – nur geänderte Abschnitte, `base` = dieselben Abschnitte vor der Änderung; der Server führt sie mit dem aktuellen Stand zusammen. Nur `{ data }`: ersetzt den kompletten Bogen (wird validiert/bereinigt) |
| `POST /api/characters/:id/duplicate` | Besitzer | Kopie anlegen |
| `DELETE /api/characters/:id` | Besitzer | Charakter löschen |
| `GET /api/characters/all` | DM/Admin | Alle Charaktere mit Besitzer |
| `GET /api/characters/export` | Admin | Alle Charakterbögen als JSON-Datei |
| `POST /api/characters/import/preview` | Admin | `{ characters: [...], fallbackOwnerId? }` → Status je Bogen |
| `POST /api/characters/import` | Admin | `{ characters: [...], fallbackOwnerId?, duplicates: "skip" \| "create" }` |
| `GET /api/stories` · `GET /api/stories/users` | Moderator/Admin | Verwaltung: alle Geschichten mit Rollen bzw. Benutzerliste |
| `POST /api/stories` · `PATCH /api/stories/:id` | Moderator/Admin | `{ name, description?, archived?, members?: [{ userId, role: "player" \| "dm" }] }` |
| `DELETE /api/stories/:id` | Admin | Geschichte samt Beiträgen und Kämpfen löschen |
| `GET /api/stories/mine` · `PUT /api/stories/active` | User | Geschichten zum Umschalten (mit Rolle, Sprachen, Werkzeugen, Göttern, Quellen) bzw. `{ storyId \| null }` (Geschichten-Ansicht) |
| `GET /api/board/stories?archived=true` | User | Sichtbare Geschichten inkl. Mitglieder mit Rolle, eigene Rolle, Beitragszahl, ungelesen |
| `GET /api/board/stories/:id/posts?q=&category=&page=` | Mitspieler, DM/Admin | Beiträge (angeheftete zuerst) inkl. Kommentare |
| `POST /api/board/stories/:id/posts` | Mitspieler, DM/Admin | `{ title?, body, category? }` |
| `GET /api/board/stories/:id/recap/sessions` · `GET /api/board/stories/:id/recap?pollId=` bzw. `?from=&to=` | Mitspieler, DM/Admin | Sitzungsbericht: festgelegte Termine; gesammelte Teilnehmer, Kämpfe (Runden, besiegt, EP), Beute und Würfelstatistik (Zeitraum höchstens 3 Tage) |
| `PATCH /api/board/posts/:id` · `DELETE /api/board/posts/:id` | Ersteller, DM/Admin | Bearbeiten bzw. in den Papierkorb |
| `POST /api/board/posts/:id/pin` | DM/Admin | `{ pinned }` |
| `PUT /api/board/posts/:id/reaction` | Mitspieler, DM/Admin | Gefällt mir / nicht: `{ value: 1 \| -1 \| 0 }` (0 nimmt zurück); Beiträge liefern `likedBy`, `dislikedBy`, `myReaction` |
| `POST /api/board/posts/:id/comments` · `PATCH`/`DELETE /api/board/comments/:id` | Mitspieler / Ersteller, DM/Admin | Kommentare |
| `GET /api/board/unread` · `POST /api/board/stories/:id/read` | User | Ungelesen-Zähler bzw. als gelesen markieren |
| `GET /api/board/deleted` · `POST /api/board/posts/:id/restore` · `DELETE /api/board/posts/:id/permanent` | Admin | Papierkorb |
| `GET /api/board/export` · `POST /api/board/import` | Admin | Infotafel exportieren/importieren |
| `GET /api/combat/encounters` · `GET /api/combat/encounters/:id` | Mitspieler, DM/Admin | Kämpfe bzw. ein Kampf (verdeckte Monsterwerte nur für DM/Admin) |
| `POST /api/combat/encounters` · `PATCH`/`DELETE /api/combat/encounters/:id` | DM/Admin | `{ storyId, name }` bzw. `{ name?, round?, turnCombatantId?, ended? }` |
| `POST /api/combat/encounters/:id/turn` | DM/Admin | `{ direction: 1 \| -1 }` – nächster/vorheriger Zug |
| `POST /api/combat/encounters/:id/characters` · `/monsters` | DM/Admin | Spielercharaktere bzw. Monster/verbündete NPCs (`allied: true`) hinzufügen; `cr` (leer = aus der Vorlage), `initiativeBonus`, `rollInitiative: each\|group\|none` würfelt fehlende Initiative |
| `POST /api/combat/encounters/:id/initiative` | DM/Admin | Initiative für Monster/NPCs würfeln: `{ which: missing\|all }`; Würfe in `notices` |
| `GET`/`POST /api/combat/encounters/:id/log` · `DELETE …/log/:entryId` · `POST …/log/publish` | Mitglied (schreiben: DM) | Kampf-Protokoll mit Würfen, neueste 150 Einträge (`?before=<Eintrags-id>` ältere, `?all=1` alles, `hasMore`); eigener Eintrag `{ text }`; als Infotafel-Beitrag `{ title, body }` |
| `POST /api/combat/encounters/:id/xp` | DM/Admin | EP verteilen `{ awards: [{ characterId, xp }], end? }` |
| `PATCH /api/combat/combatants/:id` · `POST …/hp` · `DELETE …` | DM/Admin | Initiative, Zustände (`conditions`: Namen oder `{ condition, rounds?, note? }`), Monster-/NPC-Werte; `{ delta }` Schaden/Heilung. Antworten von `…/hp` und `…/turn` enthalten `notices` (abgelaufene Zustände, Konzentrationswurf) |
| `GET`/`POST /api/bestiary/dm?storyId=` · `GET`/`PUT`/`DELETE /api/bestiary/dm/:id?storyId=` | DM der angegebenen Geschichte | DM-Datenbank (Vorlagen) |
| `GET /api/bestiary/images/:templateId?w=` | DM | Bild eines Monsters; gesetzt über `image` (Data-URL, `null` = entfernen, fehlt = bleibt) oder `imageFrom` (Kopie) beim Speichern |
| `GET`/`POST /api/bestiary/stories/:storyId` · `PUT`/`DELETE /api/bestiary/entries/:id` | Mitspieler (DM/Admin nur `GET`) | Spieler-Datenbank je Geschichte |
| `GET /api/combat/encounters/:id/candidates` | DM der Geschichte | Charakterbögen für „Spieler hinzufügen“ |
| `GET/POST /api/characters/:id/notes` · `PUT/DELETE …/notes/:noteId` | Besitzer/Mitbearbeiter (DM: freigegebene lesen) | Persönliche Notizen |
| `PUT /api/auth/me/avatar` · `GET /api/avatars/:userId?v=` | angemeldet | Eigenes Profilbild setzen (`{ avatar: Data-URL \| null }`, PNG/JPEG/WebP, im Browser auf 256 px zugeschnitten) bzw. abrufen |
| `GET`/`POST /api/polls/stories/:storyId` · `PUT /api/polls/:id/votes` · `POST …/decide` · `POST …/status` · `DELETE /api/polls/:id` | Mitglied (anlegen/festlegen/löschen: DM) | Terminabstimmung: `{ title, note?, options: [ISO] }`, Stimmen `{ votes: { optionId: yes\|maybe\|no\|null } }`, festlegen `{ optionId }`, Status `{ status: open\|cancelled }` |
| `GET`/`POST /api/map-objects?storyId=` · `PUT`/`DELETE /api/map-objects/:id?storyId=` | DM der angegebenen Geschichte | eigene Objekte für den Karten-Editor, gemeinsam für alle DMs (`{ name, w, h, light?, blocks?, flat?, container?, parts }`) |
| `GET`/`POST /api/map-rooms?storyId=` · `PUT`/`DELETE /api/map-rooms/:id?storyId=` | DM der angegebenen Geschichte | Raumvorlagen für den Karten-Editor, gemeinsam für alle DMs (`{ name, plan }`, plan = Bauplan des Ausschnitts; `PUT` ändert nur den Namen) |
| `GET`/`POST /api/npcs/stories/:storyId` · `PUT`/`DELETE /api/npcs/:id` · `PUT /api/npcs/:id/note` | Mitglied | NPC-Verzeichnis: `{ name, role?, location?, attitude?, description?, imageUrl?, revealed? }`. DM: Einträge für alle (sichtbar wenn `revealed`); Spieler: private eigene Einträge (ohne Bild/Freigabe). Notiz `{ body }` privat je Mitglied. DM-Notizen: `POST /api/dm-notes/:id/share` mit `{ to: "npc" }`; `GET /api/npcs/:id/mentions` listet Beiträge/DM-Notizen mit `@[Name]` |
| `PATCH /api/combat/encounters/:id` `{ mapId }` | DM | Karte verknüpfen (`null` = lösen); Figuren der Teilnehmer werden auf der Karte aufgestellt bzw. abgeglichen |
| `GET /api/combat/maps/:mapId/running` · `POST /api/combat/maps/:mapId/foes` `{ foeIds, encounterId? }` | DM | laufende Kämpfe auf einer Karte · Kampf mit beim Bauen aufgestellten Monstern starten oder sie zu einem laufenden dazuholen (`foes_gone`, wenn sie schon kämpfen; `foes_missing`, wenn es ihre Werteblöcke nicht mehr gibt) |
| `POST /api/combat/encounters/:id/place` · `POST /api/combat/encounters/:id/reveal` | DM | alle Figuren auf die Startplätze der Karte stellen (`no_starts`, wenn sie keine hat) · alle verborgenen Teilnehmer aufdecken (einzeln: `PATCH /api/combat/combatants/:id` `{ hidden }`) |
| `POST /api/combat/encounters/:id/loot` | DM | Beute verteilen `{ coins: { pp, gp, ep, sp, cp }, coinsTarget: party\|split\|<Charakter-ID>, splitAmong?, items: [{ name, qty, target, magicItemId?, catalogId? }] }` |
| `POST /api/combat/combatants/:id/death-save` | Besitzer/DM | Todesrettungswurf `{ action: "roll", own? }` (`own` = selbst gewürfelte Augenzahl) (bei 0 TP; Besitzer oder DM) bzw. Stand setzen `{ action: "set", successes, failures }` (DM) |
| `GET /api/display/stories/:storyId` · `POST`/`DELETE …/token` · `PUT …/state` · `PUT …/rolls` | DM | Tisch-Anzeige: Link (`{ path, state, rolls }`) erzeugen/erneuern/widerrufen, Inhalt umschalten `{ kind: idle\|map\|combat\|handout\|board, id? }`, Würfelstatistik `{ kind: 'stats' }` bzw. Stimmungsbild `{ kind: 'scene', imageUrl, title, subtitle }`, Würfe einblenden `{ rolls }` (Live-Ereignis `display_roll` nur an Anzeigen) |
| `GET`/`POST /api/sounds/stories/:storyId` · `PATCH`/`DELETE /api/sounds/:id` · `GET /api/sounds/:id/file` · `PUT /api/display/stories/:storyId/ambience` · `GET /api/display/t/:token/sounds/:id` | DM (Datei für die Anzeige über den Link) | Audiodateien (Upload als Rohdaten mit `Content-Type: audio/…` und `?name=`, bis 20 MB, `&kind=effect` = kurzes Geräusch bis 5 MB, Range-Abruf); Ambiente `{ soundId, playing, loop, volume, effectVolume, weather: none\|rain\|storm\|snow\|fog\|flicker\|embers }` |
| `POST /api/display/stories/:storyId/effects` · `GET /api/display/t/:token/effects/:id` | DM (Datei für die Anzeige über den Link) | Kurzes Geräusch über der Musik abspielen: `{ effect }` (eingebaut, z. B. `thunder`), `{ soundId }` (eigene Datei) oder `{ stop: true }`; Antwort `{ displays }` = verbundene Anzeigen |
| `GET /api/dm-notes/images/:id?w=` · `GET /api/maps/:id/image?w=` · `GET /api/display/t/:token/maps/:id/image?w=` | wie das Bild | verkleinerte Fassung (Breitenstufen 480/960/1600/2560, WebP); kleinere Bilder kommen unverändert |
| `GET /api/maps/:id/light` · `GET /api/display/t/:token/maps/:id/light` | wie das Bild | Lichtstimmung als kleines PNG (12 Punkte je Feld), das der Browser über die Karte multipliziert; für Spieler nur dort, wo sie gerade hinsehen |
| `GET /api/display/t/:token` · `…/events` · `…/maps/:id/image` · `…/handouts/:id/image` · `…/letters/:id/image` · `…/scene/:imageId` · `…/portraits/:characterId` | ohne Anmeldung (Link) | Inhalt der Tisch-Anzeige (Karte mit Gruppen-Sicht, Kampf wie für Spieler, Handout), Live-Signale (SSE) und Bilder – nur des gerade gezeigten Inhalts |
| `GET /api/maps/faces/combatant/:id` · `GET /api/maps/faces/npc/:id` · `GET /api/display/t/:token/faces/…` | Mitglied, sobald Gegner oder Figur für es sichtbar ist (Link: nur was der Fernseher gerade zeigt) | Bild eines Kampfteilnehmers oder NPCs als Vorschaubild (WebP, 320 px); Adressen stehen als `portraitUrl` an Figuren und Kampfteilnehmern |
| `GET /api/maps/portraits/:characterId` | Mitglied der Geschichte des Charakters | Charakterbild als Vorschaubild (WebP, 160 px) für Figuren; Figuren im Karten-DTO tragen dafür `portraitUrl` |
| `GET`/`POST /api/quests/stories/:storyId` · `PUT`/`DELETE /api/quests/:id` · `POST /api/quests/:id/offer` · `…/withdraw` · `…/reveal` · `…/respond` · `POST /api/quests/stories/:storyId/boards` · `PUT`/`DELETE /api/quests/boards/:id` | Mitglied (Antworten: Spieler mit Angebot; sonst DM) | Quests mit Entwurf, Brett (`boardId`), Angebot `{ characterId?, until? }` (an alle bzw. geheim an einen Charakter, Frist als Spielwelt-Datum), Antwort `{ accept, reason? }`; Bretter `{ name, description, open }` – beim Öffnen kommen ignorierte Zettel zurück. Live-Ereignisse `quest_offer`/`quest_board` öffnen das Angebot bzw. Brett bei den Spielern; `POST /api/quests/:id/reward` `{ loot?, xp: [{ characterId, xp }] }` (DM) verteilt die Belohnung und schließt ab |
| `GET /api/search?q=…&locale=de\|en` | angemeldet | Schnellsuche (ab 2 Zeichen): `{ hits: [{ kind: spell\|character\|story\|npc\|map\|quest\|wiki, id, title, subtitle, link }] }`, je Bereich bis zu 6 Treffer, nur Sichtbares |
| `GET /api/setup` · `PUT /api/setup` | Admin | Status des Einrichtungs-Assistenten (`done`, `initialPassword`, `users`, `stories`, `mail`, `autoBackup`, `remoteBackup`) bzw. `{ done }` setzen |
| `GET`/`POST /api/relations/stories/:storyId` · `PUT`/`DELETE /api/relations/:id` | Mitglied (ändern: DM) | Beziehungsnetz: `{ nodes, relations, canManage }`; Verbindung `{ fromKind, fromId, toKind, toId (npc\|faction\|pc), label, tone, public }` |
| `GET`/`POST /api/clocks/stories/:storyId` · `PATCH`/`DELETE /api/clocks/:id` · `POST /api/clocks/:id/tick` | Mitglied (ändern: DM) | Fortschrittsuhren: `{ clocks, canManage }`, Spieler nur sichtbare und ohne `note`; Uhr `{ name, segments (2…12), filled, tone: danger\|progress\|neutral, note, visible, tv: off\|edge\|large }`; `tick` stellt um `{ delta }` weiter oder zurück. Live-Ereignis `clocks` |
| `GET /api/game-nights/stories/:storyId` · `GET …/prepare` · `POST …/start` · `PUT /api/game-nights/:id` · `POST /api/game-nights/:id/end` | Mitglied (alles außer dem ersten: DM) | Spielabend: laufender Abend; Vorschlag für den Start; Start `{ title?, present: [userId], showRecap?, planId? }`; Anwesenheit `{ present }`; Ende |
| `GET`/`POST /api/story-tools/stories/:storyId/factions` · `PUT`/`DELETE /api/story-tools/factions/:id` · `GET`/`POST /api/story-tools/stories/:storyId/plans` · `PUT`/`DELETE /api/story-tools/plans/:id` · `POST /api/story-tools/plans/:id/steps/:stepId/start` · `GET /api/story-tools/stories/:storyId/chronicle` | Mitglied (Fraktionen ändern, Pläne: DM) | Fraktionen `{ name, description, reputation (−3…3), public }`; Sitzungspläne `{ title, steps: [{ id, kind, refId, text, done, scene?, combat?: { templateId, mapId, initiative } }], current }`; `start` legt den Kampf eines Kampf-Schritts an bzw. öffnet ihn; Chronik aus Sitzungsberichten, erfüllten Quests, beendeten Kämpfen und vergangenen Ereignissen. Quests haben zusätzlich `objectives`, `nextQuestId` und `reputation: [{ factionId, delta }]` |
| `GET`/`POST /api/roll-requests/stories/:storyId` · `POST /api/roll-requests/:id/roll` · `DELETE /api/roll-requests/:id` | Mitglied (Anfordern/Abschließen: DM; Würfeln: eigene Charaktere oder DM) | Gruppenwurf `{ kind: check\|save, skill?, ability?, dc?, label, hidden, characterIds }`; Wurf `{ characterId, total? }` – ohne `total` würfelt der Server, mit `total` gilt der eingetragene Wert (gilt ebenso für `…/save-request/roll`). Live-Ereignis `roll_request` |
| `POST /api/combat/encounters/:id/initiative-request` · `POST /api/combat/combatants/:id/initiative-roll` | DM · Besitzer des Charakters oder DM | Initiative anfordern (Live-Ereignis `initiative_request`, Antwort mit `requested`); Initiative würfeln oder `{ total }` eintragen |
| `POST /api/combat/encounters/:id/events` · `PUT`/`DELETE …/events/:eventId` · `POST …/events/:eventId/done` · `POST …/events/:eventId/arrive` | DM | Geplante Ereignisse: anlegen und ändern `{ title, note, round, initiative, repeat, monsters: [{ templateId, name, count, hidden, allied }], auto }` (`initiative: null` = Rundenbeginn), löschen, abhaken, Monster dazuholen |
| `GET /api/combat/templates` · `POST /api/combat/encounters/:id/template` · `POST /api/combat/encounters/:id/template/:templateId` · `DELETE /api/combat/templates/:templateId` | DM (eigene Vorlagen) | Begegnungsvorlagen: auflisten, Gegner des Kampfs speichern `{ name }` (gleicher Name überschreibt), Vorlage in einen Kampf übernehmen (Initiative gewürfelt), löschen |
| `POST /api/combat/random-encounter` | DM der Geschichte | `{ storyId, terrain, difficulty: low\|moderate\|high, levels?, builtin, database }` → `{ levels, poolSize, suggestions: [{ groups: [{ name, count, cr, ac, hp, init, templateId? }], totalXp, rating }] }` |
| `GET /api/characters/:id/give-targets` · `POST /api/characters/:id/give` | Besitzer/Mitbearbeiter des Gebers | Empfänger der Geschichte; Übergabe `{ index, name?, qty, toCharacterId, note? }` (Verlauf der Gruppenkasse `item_give`, Benachrichtigung `item_given`) |
| `GET`/`POST /api/series/stories/:storyId` · `PUT`/`DELETE /api/series/:id` · `POST /api/series/:id/rsvp` · `POST /api/series/:id/skip` | Mitglied (Anlegen/Ändern/Absagen: DM) | Serien `{ title, startDate, time, intervalWeeks, location, active }` mit den nächsten Terminen; Zusage `{ date, status: yes\|maybe\|no, note }`; Termin absagen `{ date, skipped }`; Erinnerung `series_reminder` am Vortag |
| `GET`/`POST`/`DELETE /api/calendar-feed/stories/:storyId` · `GET /api/calendar-feed/:token.ics` | Mitglied · öffentlich mit Token | Kalender-Abo: eigenen Link abfragen, (neu) erzeugen, löschen; der `.ics`-Abruf liefert Spielabende und festgelegte Termine als iCalendar |
| `GET /api/story-tools/stories/:storyId/export` · `POST /api/story-tools/stories/:storyId/import` | DM | Vorbereitete Inhalte der Geschichte als JSON (`format: "zauberbuch-story"`); Import fügt sie mit neuen Kennungen hinzu und antwortet mit `{ imported: { notes, maps, quests, … } }` (bis 300 MB) |
| `PUT /api/maps/:id` `{ building, floor, floorLabel }` | DM | Stockwerke: gleicher Gebäudename fasst Karten zu Ebenen zusammen (`floor` −20…50 = Reihenfolge) |
| `PUT /api/maps/:id` `{ soundId, weather }` | DM | Geräuschkulisse (Audiodatei der Geschichte oder `null`) und Wetter (`keep` = unverändert) der Karte – wirken sofort, wenn die Tisch-Anzeige die Karte zeigt (auch im Kampf), sonst sobald sie dort erscheint |
| `POST /api/maps/:id/hazards/:hazardId/apply` · `DELETE /api/maps/:id/hazards/:hazardId` | DM | Schadensvorschlag durch Lava oder Säure anwenden `{ amount }` → `{ map, notices }` oder verwerfen; offene Vorschläge stehen als `hazards` im Karten-DTO (nur DM), der Schaden je Karte als `hazards` im Bauplan |
| `POST /api/maps/:id/pins` · `PUT`/`DELETE /api/maps/:id/pins/:pinId` | Mitglied (Karte freigegeben) | Notiz-Nadeln `{ x, y, label, color, shared }`; ändern nur der Besitzer, löschen Besitzer oder DM (geteilte); `pins` im Karten-DTO enthält eigene und geteilte Nadeln |
| `POST /api/maps/:id/templates` · `PUT /api/maps/:id/templates/:templateId` · `DELETE /api/maps/:id/templates[/:templateId]` · `POST /api/maps/:id/links/:linkId/travel` | Mitglied (Reise: DM) | Geteilte Schablonen `{ shape, size, ox, oy, tx, ty, label?, rounds?, follow?, sight? }` (`sight`: `clear`, `fog`, `dark`; `PUT` ändert `label`, `rounds`, `follow`, `sight`; Spieler ändern und entfernen eigene, DM alle); Reise über einen Übergang `{ party, encounterId? }`. Übergänge `links`, Lichter `lights` und Gelände `terrain` (Bitfolge) ändert der DM über `PUT /api/maps/:id` |
| `POST /api/combat/encounters/:id/save-request` · `…/save-request/roll` · `…/save-request/apply` · `DELETE …/save-request` · `POST /api/combat/combatants/:id/turn-state` | DM (Würfeln: Spieler für eigenen Charakter; Zug-Tracker: auch Besitzer) | Rettungswurf `{ ability, dc, label?, combatantIds, rollMonsters? }` (`rollMonsters: false` = Monster warten auf einen eingetragenen Wurf) → `saveRequest` im Kampf; würfeln `{ combatantId }`; anwenden `{ damage, halfOnSuccess }`. Zug-Tracker `{ action?, bonus?, reaction? }`, Bewegung zählt beim Figurenzug. `POST /api/combat/combatants/:id/hp` gilt jetzt auch für Spielercharaktere (DM). Legendäre Aktionen/Resistenzen über `PATCH /api/combat/combatants/:id` |
| `GET`/`POST`/`DELETE /api/map-drawings/:mapId` · `POST /api/map-drawings/:mapId/live` · `DELETE /api/map-drawings/:mapId/strokes/:strokeId` | Mitglied | Zeichnungen auf einer Karte: Strich `{ id, color, thick?, arrow?, points: [x, y, …] }` (Anteile des Bildes, höchstens 500 Punkte, 300 Striche je Karte); `/live` zeigt einen entstehenden Strich, ohne zu speichern; `DELETE …?who=all\|mine` wischt alles (DM) oder die eigenen weg. Live-Ereignis `map_draw` |
| `GET`/`POST /api/maps/stories/:storyId` · `PUT`/`DELETE /api/maps/:id` · `POST /api/maps/:id/present` | Mitglied (ändern: DM) | Karten: anlegen `{ name, imageUrl, cols, rows }` (Bild aus dem DM-Notizen-Upload), ändern `{ name?, shown?, fogEnabled?, fog?, fogPainted?, markers?, roofs? }` (Nebel als Base64-Bitfeld, `fogPainted` = mit dem Pinsel übermalte Felder, Markierungen `{ id, x, y, label, color, visible, note }`). Spieler erhalten nur freigegebene Karten und sichtbare Markierungen in aufgedeckten Bereichen ohne Notizen; `GET /api/maps/:id/image` liefert Spielern das Bild mit eingebranntem Nebel (JPEG), DMs das Original. Figuren `tokens: [{ id, x, y, label, color, characterId, visible }]` über `PUT /api/maps/:id`; `PUT /api/maps/:id/tokens/:tokenId` `{ x, y }` bewegt (DM oder Besitzer des Charakters); `POST /api/maps/:id/ping` `{ x, y }`; `PUT /api/maps/:id/grid` `{ cell, offsetX, offsetY, aspect }` kalibriert das Raster (Bildbreiten); Mauern `walls: [{ id, x1, y1, x2, y2, kind: wall\|door\|window, open, locked }]` über `PUT /api/maps/:id`, `PUT /api/maps/:id/doors/:wallId` `{ open, locked? }` öffnet Türen (Spieler: nur unverschlossene, sichtbare); `autoFog`, `lighting: bright\|dim\|dark` und Figuren-Felder `light`/`darkvision` (m) über `PUT /api/maps/:id` – die Antwort enthält `visible` (aktuell sichtbare Zellen; Spieler: eigene Figuren, DM: ganze Gruppe); Spieler erhalten `walls` nur im aufgedeckten Bereich. Kampfteilnehmer (`GET /api/combat/encounters/:id`) enthalten `speed` (m; Monster nur für den DM) |
| `GET /api/quests/maps/:mapId/boards/:thingId` | DM; Spieler, wenn freigegeben und die eigene Figur höchstens 2 Felder entfernt steht | Verknüpftes schwarzes Brett einer selbst gebauten Karte mit seinen Zetteln lesen |
| `POST /api/maps/:id/duplicate` | DM | Karte kopieren `{ name, loot }` (`loot` = Inhalt der Behälter mitnehmen, Standard ja), liefert die Kopie |
| `POST /api/maps/:id/levers/:leverId/pull` | DM; Spieler, wenn freigegeben und die eigene Figur daneben steht | Hebel einer selbst gebauten Karte umlegen, liefert die Karte |
| `GET /api/maps/:id/doors/:wallId/lock` · `POST …/unlock` · `PUT …/lock` | Spieler mit Figur auf der Karte (Einstellen: DM) | Verschlossene Tür: was die eigenen Charaktere tun können; öffnen `{ characterId, how: key\|pick, total? }` → `{ map, result }`; Schloss einstellen `{ keyId?, dc?, retry?, reset? }` |
| `GET`/`POST /api/keys/stories/:storyId` · `PUT`/`DELETE /api/keys/:id` · `POST /api/keys/:id/give` | DM | Schlüssel `{ name }` mit Türen, Besitzern und Truhen; übergeben `{ characterIds }` |
| `GET`/`POST /api/effects/characters/:id` · `POST /api/effects/characters/:id/rest` · `PUT`/`DELETE /api/effects/:id` | Besitzer, Mitbearbeiter, DM der Geschichte | Laufende Effekte `{ name, note?, hours?, rest?: none\|short\|long, hidden? }` (verdeckt: nur DM); Rast `{ kind: short\|long }`; aufdecken `{ hidden }` (DM); beenden |
| `PUT /api/combat/combatants/:id/plan` | Besitzer des Charakters | Zug vorplanen: `{ plan: { kind, name?, targets?, bonus?, note? } \| null }`; `plan` im Kampf sehen nur Besitzer und DM |
| `GET /api/calendar/stories/:storyId` · `PUT …/config` · `PUT …/date` · `GET …/rest` · `POST …/advance` · `POST …/events` · `PUT`/`DELETE /api/calendar/events/:id` | Mitglied (ändern: DM) | Kampagnenkalender: Monate/Wochentage `{ months: [{ name, days }], weekdays, yearSuffix }`, Datum `{ year, month, day, hour }`, Zeit vergehen `{ hours, rest?, characterIds? }` (mit `characterIds` füllt die lange Rast diese Bögen auf, Vorschau über `…/rest`), Ereignis `{ title, description?, year, month, day, yearly?, public?, kind? }` |
| `GET /api/party/stories/:storyId` · `POST …/coins` · `POST …/split` · `POST …/items` · `PATCH`/`DELETE /api/party/items/:id` · `POST …/take` | Mitglied der Geschichte | Gruppenkasse: Münzen `{ delta: { pp, gp, ep, sp, cp }, characterId?, note? }` (positiv = einzahlen), aufteilen `{ characterIds }`, Gegenstand `{ name, qty, weight, note }` oder `{ characterId, index, qty }` (aus dem Bogen), nehmen `{ characterId, qty }` |
| `GET`/`POST /api/shops/stories/:storyId` · `PATCH`/`DELETE /api/shops/:id` · `POST /api/shops/:id/items` · `PATCH`/`DELETE /api/shops/items/:id` · `POST /api/shops/items/:id/buy` · `POST /api/shops/:id/sell` | Mitglied (Verwalten: DM) | Läden: Laden `{ name, description, open, priceFactor, buyback }`, Waren `{ items: [{ name, priceCp, stock, weight, ref }] }`, kaufen `{ characterId, qty, payFrom: character \| party }`, verkaufen `{ characterId, index, qty }` |
| `GET`/`POST /api/travel/stories/:storyId` · `PATCH`/`DELETE /api/travel/:id` · `POST`/`DELETE /api/travel/:id/day` | Mitglied (Verwalten: DM) | Reise-Modus: Reise `{ name, from, to, distance (km), pace, terrain, difficult, encounterChance, rations, showWeather, public, mapId?, route: [{ x, y }], routeAhead }`, Reisetag `{ note? }` (Wetter, Begegnung, Rationen, Kalender), letzten Tag zurücknehmen |
| `GET`/`POST /api/handouts/stories/:storyId` · `GET /api/handouts/:id` · `POST …/show` · `DELETE /api/handouts/:id` | Mitglied (anlegen/zeigen/löschen: DM) | Handouts: `{ title, body?, imageUrl? (/api/dm-notes/images/…), recipientIds? }` – leere Empfängerliste = alle |
| `GET`/`POST /api/letters/stories/:storyId` · `PUT`/`DELETE /api/letters/:id` · `POST /api/letters/:id/give` | DM | Briefe und Zettel: `{ title, body?, imageUrl?, kind?: letter\|note, sender?, stays?, note? }`; übergeben mit `{ characterIds, from? }` |
| `GET /api/letters/:id` | DM; wer ihn im Inventar oder in der Gruppenkasse hat | Brief wieder öffnen |
| `GET /api/letters/maps/:mapId/:markId` · `POST …/take` | DM; Spieler, wenn die eigene Figur höchstens 2 Felder entfernt steht | Brief auf der Karte lesen, mitnehmen mit `{ characterId }` |
| `GET /api/push/key` · `POST /api/push/subscribe` · `POST /api/push/unsubscribe` · `POST /api/push/test` | Angemeldet | Push: öffentlicher VAPID-Schlüssel und Zahl der eigenen Geräte, Abo `{ endpoint, keys: { p256dh, auth } }` an-/abmelden, Testnachricht an eigene Geräte |
| `GET`/`POST /api/dice/stories/:storyId` | Mitglied der Geschichte | Würfe der Gruppe (letzte 50, verdeckte nur für DMs/Würfelnde) bzw. auf dem Server würfeln (`{ pool, modifier?, mode?, label?, characterName?, visibility, own? }`; `own` = selbst gewürfeltes Gesamtergebnis) |
| `GET /api/dice/stories/:storyId/stats?range=session\|all` | Mitglied der Geschichte | Würfelstatistik öffentlicher Würfe je Spieler/Charakter (`rows` mit Anzahl, W20, Ø W20, natürlichen 20/1) plus `lucky`/`unlucky`; `session` = letzte 12 Stunden |
| `GET /api/dm-screen/stories/:storyId` | DM der Geschichte | DM-Bildschirm: Charaktere mit RK, LP, passiven Werten, Zauber-SG, Sinnen, Sprachen und Hinweisen sowie laufender Kampf |
| `GET /api/events` | angemeldet | Live-Aktualisierung (Server-Sent Events): Ereignis `change` mit `{ type: board \| chat \| combat, storyId }`, Zugwechsel als `{ type: turn, name, nextName, … }`, außerdem `shop` und `travel` bzw. `{ type: notifications }` |
| `GET /api/chat/unread` | angemeldet | Ungelesene Chat-Nachrichten (`{ total, byStory }`) |
| `GET /api/chat/stories/:storyId` · `GET …/portraits` | Mitglied der Geschichte | Gesprächspartner mit letzter Nachricht/Ungelesenen, eigene Charaktere, gespeicherte Wahl `speakAs`; Charakterporträts |
| `PUT /api/chat/stories/:storyId/speak-as` | Mitglied der Geschichte | „Schreiben als“ merken (`{ characterId }`, `null` = als Benutzer) |
| `GET`/`POST /api/chat/stories/:storyId/with/:userId` | Mitglied (nur die beiden Beteiligten) | Verlauf (neueste 60, `?before=ISO` ältere, `hasMore`; `?since=ISO` für Änderungen; markiert als gelesen) bzw. senden (`{ body, characterId?, dice? }`) |
| `POST /api/chat/stories/:storyId/groups` | Mitglied der Geschichte | Gruppe anlegen (`{ name, memberIds }`, Ersteller ist automatisch dabei) |
| `PUT /api/chat/groups/:id` | Besitzer, Gruppenadmins | Name/Mitglieder ändern (`{ name, memberIds, adminIds? }` – `adminIds` nur vom Besitzer) |
| `DELETE /api/chat/groups/:id` · `POST …/leave` | Besitzer / Gruppenmitglied | Gruppe löschen bzw. verlassen |
| `PUT`/`GET /api/chat/groups/:id/image` | Besitzer, Gruppenadmins / Gruppenmitglied | Gruppenbild setzen (`{ image: Data-URL \| null }`) bzw. abrufen |
| `GET`/`POST /api/chat/groups/:id/messages` | Gruppenmitglied | Verlauf (neueste 60, `?before=ISO` ältere; `?since=ISO`; markiert als gelesen) bzw. senden (`{ body, characterId?, dice? }`) |
| `PUT`/`DELETE /api/chat/messages/:id` | Absender | Eigene Nachricht bearbeiten (`{ body }`) bzw. löschen |
| `POST /api/chat/messages/:id/reactions` · `GET /api/chat/images/:id` | Gesprächspartner / Gruppenmitglied | Reaktion an/aus `{ emoji }` (👍 ❤️ 😂 😮 😢 🎲 ⚔️ 🔥); Bild einer Nachricht. Neue Nachrichten akzeptieren zusätzlich `replyToId` und `image` (Data-URL) |
| `PUT /api/characters/:id/milestone` | DM der Geschichte | Meilenstein-Aufstieg freigeben (`{ level }` bzw. `{ level: null }`, nur bei Meilensteinen) |
| `GET /api/trash` · `POST /api/trash/:id/restore` · `DELETE /api/trash/:id` | Besitzer / DM / Admin | Papierkorb: auflisten, wiederherstellen (`{ ownerId }` nur Admin bei gelöschtem Besitzer), endgültig löschen |
| `GET /api/story-tools/stories/:storyId/prep-check?planId=` | DM | Vorbereitungs-Check |
| `GET /api/stories/:id/levels`, `POST /api/stories/:id/level-up` | DM der Geschichte | Stufen der Gruppe; allen eine Stufe geben oder zurücknehmen (`{ action: "grant" \| "revoke" }`) |
| `GET`/`PUT /api/backup/remote` · `POST …/remote/test` · `POST …/remote/run` | Admin | Externe Sicherung: `{ enabled, type: webdav\|s3\|folder, keep, url, user, pass?, endpoint, region, bucket, prefix, accessKeyId, secretAccessKey?, pathStyle, folder }`, Verbindungstest, neueste Sicherung hochladen |
| `GET /api/backup/auto` · `PUT …/auto/settings` · `POST …/auto/run` | Admin | Automatische Sicherungen: Einstellungen (`{ enabled, intervalHours, keep }`) und Liste, jetzt sichern |
| `GET`/`DELETE /api/backup/files/:name` · `POST …/restore` | Admin | Sicherung herunterladen, löschen bzw. wiederherstellen (`{ confirm: true }`) |
| `GET /api/backup/export` · `POST /api/backup/import` | Admin | Gesamtsicherung (`{ backup, confirm: true }`); große Dateien besser über `uploads` |
| `POST /api/backup/uploads` · `PUT …/uploads/:id?offset=` · `POST …/:id/check` · `POST …/:id/restore` · `DELETE …/:id` | Admin | Sicherungsdatei in Stücken hochladen (`application/octet-stream`, höchstens 9 MB je Stück, `offset` = bisherige Größe), prüfen (Anzahl je Tabelle), einspielen (`{ confirm: true }`) oder verwerfen |
| `GET /api/backup/jobs/:id` | Kennung | Dauert Sichern, Prüfen oder Einspielen länger als 20 Sekunden, kommt `202 { job }`; hier das Ergebnis abfragen |
| `GET /api/sources` · `POST /api/sources` · `PUT`/`DELETE /api/sources/:id` | lesen: angemeldet; schreiben: Moderator/Admin | Quellen (`{ name, abbreviation? }`) |
| `GET /api/wiki` · `POST /api/wiki` · `PUT`/`DELETE /api/wiki/:id` | lesen: angemeldet; schreiben: Moderator/Admin | Wiki (`{ kind: 'race' \| 'class' \| 'feat' \| 'background' \| 'language' \| 'god', name, summary?, description?, data }`) |
| `GET`/`POST /api/dm-notes/stories/:storyId` · `PUT …/order` | DM der Geschichte | DM-Notizen auflisten/anlegen (`{ title, body?, parentId?, kind?, status?, tags?, pinned?, gameDate?, sessionDate?, xp?, tableRows?, monsters?, characterIds? }`); Reihenfolge `{ ids, parentId? }` |
| `PUT`/`PATCH`/`DELETE /api/dm-notes/:id` | DM der Geschichte | Abschnitt ändern (alles bzw. nur `status`/`pinned`/`body`) oder löschen |
| `GET /api/dm-notes/:id/versions` · `POST …/versions/:versionId/restore` | DM der Geschichte | Versionen ansehen bzw. wiederherstellen |
| `POST /api/dm-notes/:id/share` | DM der Geschichte | Freigeben: `{ to: "board" }` , `{ to: "chat", userIds }` oder `{ to: "handout", userIds? }` (ohne `:::geheim`-Stellen) |
| `POST /api/dm-notes/:id/encounter` | DM der Geschichte | Begegnung → neuer Kampf mit den hinterlegten Monstern (`{ encounterId }`) |
| `POST /api/dm-notes/stories/:storyId/images` · `GET /api/dm-notes/images/:id` | DM / nach Freigabe Mitglieder | Bild hochladen (`{ image: Data-URL }`) bzw. abrufen |
| `GET /api/catalog?storyId=` | angemeldet | Wirksame Gegenstands-Datenbank (Standard bzw. Geschichte) |
| `POST /api/catalog/standard` · `PUT`/`DELETE /api/catalog/:id` | Moderator/Admin | Standard-Datenbank bzw. eigene Einträge bearbeiten (`{ category, name, description?, weight?, value?, ac?, strength?, damageDice?, damageType? }`) |
| `GET`/`POST /api/catalog/stories/:storyId` · `PUT`/`DELETE …/override/:baseId` · `POST …/hide/:baseId` | Moderator/Admin | Liste einer Geschichte: anpassen, zurücksetzen, ausblenden, eigene Einträge |
| `GET /api/items/stories` · `GET`/`POST /api/items` · `PUT`/`DELETE /api/items/:id` · `PUT /api/items/:id/holders` | Moderator/Admin, alle DMs (Besitzer nur in eigenen Geschichten) | Allgemeine Datenbank (`{ name, description?, weight?, value?, attunement?, charges?, chargesRegain?, chargesReset?, healDice?, storyId?, holderIds? }`; Besitzer `{ storyId, holderIds }`) |
| `GET /api/items/character/:characterId` · `POST /api/items/:id/transfer` · `POST /api/items/:id/consume` | Besitzer/Mitbearbeiter (lesen auch DM) | Gegenstände eines Bogens; `{ fromCharacterId, toCharacterId \| null }`; Heiltrank verbrauchen `{ characterId }` |
| `GET /api/notifications` · `POST /api/notifications/read` · `DELETE /api/notifications` | User | Eigene Benachrichtigungen |
| `GET /api/users` | Admin | Benutzerliste |
| `POST /api/users` | Admin | `{ username, email?, password, role? }` – Benutzer anlegen; mit `{ invite: true, email }` ohne Passwort, Einladungs-Mail (Antwort `inviteSent`); `stories: [{ storyId, role: player\|dm }]` nimmt gleich in Geschichten auf |
| `POST /api/users/:id/invite` | Admin | Einladung bzw. Link zum Passwort-Setzen erneut per E-Mail senden |
| `GET /api/auth/reset-info?token=` | – | Link prüfen: `{ kind: "reset" \| "invite", username }`; `POST /api/auth/reset` meldet bei Einladungen direkt an (`{ user }`) |
| `GET /api/users/export?passwords=true\|false` | Admin | Alle Benutzer als JSON-Datei |
| `POST /api/users/import/preview` | Admin | `{ users: [...], mode?: "skip" \| "update", defaultPassword? }` → Status je Benutzer |
| `POST /api/users/import` | Admin | wie Vorschau; legt an bzw. aktualisiert |
| `PATCH /api/users/:id` | Admin | `{ role?: "admin" \| "dungeonmaster" \| "user", password? }` (letzter Admin geschützt) |
| `DELETE /api/users/:id` | Admin | Benutzer löschen (nicht sich selbst, nicht den letzten Admin) |

Parameter für `GET /api/spells` (Listen als Komma-Liste, z. B. `level=0,3`):
`query`, `nameOnly=true` (Suchbegriff nur in den Zaubernamen), `level`, `school`, `class`, `castingTime`, `damageType`,
`concentration`, `ritual`, `verbal`, `somatic`,
`material`, `homebrew` (je `true`/`false`), `source`, `favorites=true` (eigenes Zauberbuch),
`owner=<userId>` (Zauberbuch eines Benutzers, nur DM/Admin),
`sort=name|level|school`, `order=asc|desc`, `lang=de|en` (Sortiersprache), `page`, `pageSize` (max. 100).

Beispiel: `GET /api/spells?query=feuer&level=3&class=wizard&sort=level`

## Lokale Entwicklung ohne Docker

Voraussetzung: Node.js ≥ 22.12 (empfohlen: aktuelle LTS).

```bash
npm install
cp server/.env.example server/.env
npm run prisma:deploy --workspace server     # legt ./data/zauberbuch.db an
npm run dev                                  # Backend :8080 + Vite :5173
```

Dann **http://localhost:5173** öffnen; Vite leitet `/api` an das Backend weiter.
Frontend und Backend lassen sich auch getrennt starten (`npm run dev:server`, `npm run dev:client`).

Schemaänderungen: `server/prisma/schema.prisma` anpassen und
`npm run prisma:migrate --workspace server -- --name beschreibung` ausführen. Die neue Migration unter
`server/prisma/migrations/` committen – sie wird im Container beim nächsten Start automatisch
angewendet (mit vorheriger Sicherung).

Produktions-Build ohne Docker:

```bash
npm run build                                 # Server-Bundle + Frontend
cd server && DATA_DIR=../data DATABASE_URL=file:../../data/zauberbuch.db npm start
```

Der Server liefert das gebaute Frontend aus `client/dist` mit aus.

## Tests

```bash
npm test
```

Die API-Tests (Vitest + Supertest) laufen gegen eine eigene, temporäre SQLite-Datenbank
(`server/tests/.tmp`) und decken Authentifizierung (Login per Name/E-Mail, Logout, CSRF,
Passwortwechsel, keine Selbstregistrierung, Login-Pflicht), Benutzerverwaltung und Rollen
(Admin/Moderator/Benutzer, Rollen pro Geschichte), Suche & Filter (sprachübergreifend, Grad, Klasse, Zauberzeit,
Sortierung, Paginierung), Verwaltung (CRUD, Duplizieren, Import mit Dublettenprüfung, Export) sowie
Zauberbücher (eigene und fremde) sowie Charakterbögen (Rechte, Bereinigung ungültiger Werte, Lesezugriff
für DM/Admin) ab.

```bash
npm run typecheck   # TypeScript-Prüfung aller Pakete
```

**Browser-Tests (Playwright):** Smoke-Tests im Ordner `e2e/` starten den gebauten Server mit frischer Datenbank
(Port 8090) und prüfen im echten Browser u. a. Anmeldung, Schnellsuche, Infotafel-Sichtbarkeit, Begegnungsvorlagen,
Notiz-Nadeln auf Karten und das Handy-Menü. `e2e/play.spec.ts` spielt ganze Abläufe mit DM und Spieler in zwei
Browsern durch: Kampf (Schaden, Zugwechsel mit Ansage beim Spieler), Karte mit Nebel (verdeckte Figuren kommen erst
nach dem Aufdecken an), Charakterbogen (automatisch speichern, nach Neuladen erhalten), Einladung per E-Mail (der
Testserver schreibt Mails mit `SMTP_HOST=json` und `MAIL_OUTBOX_DIR` als `mails.jsonl`, der Test öffnet den Link und
setzt das Passwort) sowie Laden und Reise. `e2e/gamenight.spec.ts` spielt einen ganzen Spielabend vom Start bis
zum Sitzungsbericht. `e2e/charges.spec.ts` prüft Ladungen und Heiltränke, `e2e/own-rolls.spec.ts` das Eintragen eigener Würfe, `e2e/sight.spec.ts` prüft die geraden Sichtkanten durch ein Fenster, `e2e/daylight.spec.ts` das Tageslicht in Räumen, `e2e/map-mood.spec.ts` Licht, Dächer, gleitende Figuren und Wetter nur draußen, `e2e/editor-simple.spec.ts` Antippen, Suche, Favoriten und Handy-Bedienung im Karten-Editor und das kurze Menü selbst gebauter Karten, `e2e/roofs.spec.ts` das Dach einzelner Gebäude im Editor, `e2e/clocks.spec.ts` Fortschrittsuhren bei DM, Spieler und auf der Tisch-Anzeige, `e2e/letters.spec.ts` Briefe vom Editor bis ins Inventar, `e2e/openings.spec.ts` breite Türen, Tore und Fenster, `e2e/starts-hidden.spec.ts` Startplätze, verborgene Gegner und Aufladung, `e2e/combat-events.spec.ts` geplante Ereignisse im Kampf, `e2e/foes.spec.ts` Monster im Editor und den Kampfstart aus dem Raum, `e2e/tools.spec.ts` Sichtlinie, Rückgängig, Meilensteine, Monster-Baukasten, Werteblock einfügen,
Vorbereitungs-Check und Papierkorb. `e2e/mobile.spec.ts` prüft auf Handybreite, dass nichts seitlich übersteht,
kein Titel neben Knöpfe gequetscht wird und Aufklappmenüs im Bild bleiben. Außerdem
müssen Leiste, Kopfzeile, Fenster und Chat die sicheren Ränder des iPhones einhalten. In GitHub Actions läuft der Job „Browser-Tests“ für jeden neuen Stand einmal; das Image
wird nur gebaut, wenn er grün ist (bei Fehlern liegen Bericht, Screenshots und Traces als Artefakt bereit).

```bash
npm run build
npx playwright install chromium   # einmalig
npm run e2e
```

**Pakete aktualisieren:** `npm outdated` zeigt neue Versionen, `npm audit` Sicherheitsmeldungen. Prisma bleibt bewusst
bei Version 6: Version 7 braucht für SQLite einen zusätzlichen Treiber und behebt die Meldungen nicht vollständig. Die
betroffenen Unterpakete von Prisma hebt der Abschnitt `overrides` in `package.json` auf behobene Versionen an. Schemas
für Teiländerungen entstehen mit `patchSchema()` (`shared/src/patch.ts`) statt mit `.partial()`, weil zod 4 sonst
Vorgabewerte für fehlende Felder einsetzt.

### Versionsnummern

Jede Änderung an der App bekommt eine neue Nummer und einen Eintrag **ganz oben** in `server/src/changelog.json`. Das ist
die einzige Stelle für die Version: Image, Fußzeile und Status-Seite lesen sie dort.

| Stelle | Wann | Beispiel |
|---|---|---|
| **1**.0.0 | größere Änderungen, z. B. ein ganz neuer Bereich | 1.17.1 → 2.0.0 |
| 0.**1**.0 | Neuerungen, die den Betrieb nicht beeinflussen | 2.0.0 → 2.1.0 |
| 0.0.**1** | Fehlerbehebungen und Korrekturen | 2.5.0 → 2.5.1 |

Die Stellen rechts davon beginnen wieder bei 0. Ein Eintrag hat Datum und ein bis vier kurze Punkte auf Deutsch (`de`)
und Englisch (`en`), geschrieben für Admins und nicht für Entwickler. Ist inzwischen ein anderer Pull Request mit
derselben Nummer gemergt, rückt der eigene Eintrag eine Nummer weiter. `server/tests/changelog.test.ts` prüft
Reihenfolge, Lücken und beide Sprachen. Reine Änderungen an Tests, README oder CI brauchen keine neue Version.

## Image bauen & veröffentlichen

**Lokal (amd64):**

```bash
docker build -t zauberbuch:latest .
```

**arm64 (z. B. Raspberry Pi):** Das Image lässt sich für arm64 bauen, allerdings **nativ auf
einem ARM-Rechner**. Unter QEMU-Emulation (`--platform linux/arm64` auf einem x86-Host) bricht
`prisma generate` ab.

```bash
# auf einem arm64-Host
docker build -t zauberbuch:latest .
```

**GitHub Actions:** `.github/workflows/docker.yml` führt Typecheck und Tests aus und baut das Image
bei jedem Push auf `main` sowie bei Tags `v*.*.*`. Es wird nach `ghcr.io/jndmnk/zauberbuch` gepusht:

| Ereignis | Tags |
|---|---|
| Push auf `main` | `latest`, `sha-<kurz>` |
| Tag `v1.2.3` | `1.2.3`, `1.2`, `1`, `sha-<kurz>` |

Standardmäßig wird nur `linux/amd64` gebaut (das reicht für Unraid). Für ein zusätzliches
`linux/arm64`-Image unter *Settings → Secrets and variables → Actions → Variables* die
Repository-Variable `BUILD_ARM64` mit dem Wert `true` anlegen. arm64 wird dann nativ auf dem
GitHub-Runner `ubuntu-24.04-arm` gebaut, und beide Varianten werden zu einem Multi-Arch-Manifest
zusammengeführt. (Je nach GitHub-Plan sind ARM-Runner für private Repositories ggf. kostenpflichtig.)
Pull Requests werden nur gebaut, nicht gepusht.

Jeder Dateistand wird nur einmal geprüft: Ist ein Pull Request komplett grün und kommt genau dieser Stand auf `main`,
entfallen dort Typecheck, API-Tests und Browser-Tests, und das Image wird gleich gebaut. Wurde dazwischen etwas anderes
gemergt, laufen auf `main` alle Tests. Das gilt ebenso für Tags. Ein von Hand gestarteter Lauf (*Actions → Build & Push
Docker Image → Run workflow*) prüft immer alles. Vor dem Veröffentlichen startet der Lauf das fertige Image einmal mit
leerem Datenordner und wartet auf `/api/health`, damit kein Image als `latest` erscheint, das nicht hochfährt.

Release erstellen:

```bash
git tag v2.11.0 && git push origin v2.11.0   # Nummer wie oben in changelog.json
```

Nach dem ersten Push das Paket unter *GitHub → Packages → zauberbuch → Package settings* auf
**Public** stellen, damit Unraid es ohne Login ziehen kann.

## Projektstruktur

```
zauberbuch/
├── shared/                 # gemeinsame Enums, zod-Schemas & Typen (Frontend + Backend)
│   └── src/{enums,schemas,types}.ts
├── server/                 # Express + Prisma (TypeScript, gebündelt mit esbuild)
│   ├── prisma/             # schema.prisma + Migrationen
│   ├── src/
│   │   ├── routes/         # auth, spells, favorites, users
│   │   ├── middleware/     # Auth, Rollen, CSRF
│   │   ├── lib/            # Prisma, JWT/bcrypt, Suche, Logger, Fehler
│   │   ├── app.ts          # Express-App (helmet, trust proxy, statisches Frontend)
│   │   ├── bootstrap.ts    # erster Admin, Beispielzauber
│   │   └── index.ts        # Start
│   └── tests/              # Vitest + Supertest
├── client/                 # React + Vite + Tailwind + react-i18next
│   └── src/
│       ├── components/     # Karten, Detail/Modal, Filter, Header …
│       ├── pages/          # Liste/Mein Zauberbuch, Detail, Login, Konto, admin/*
│       ├── context/        # Auth + Zauberbuch, Theme, Toasts
│       ├── i18n/locales/   # de.json, en.json
│       └── lib/            # API-Client, Filter↔URL, Übersetzungs-Fallback
├── docker/                 # entrypoint.sh (PUID/PGID/UMASK) + start.sh (Backup, Migration)
├── Dockerfile
├── docker-compose.yml
├── zauberbuch.xml          # Unraid-Template
└── .github/workflows/docker.yml
```

## Lizenz & Hinweise

Code unter MIT-Lizenz (siehe `LICENSE`). Die Beispielzauber sind eigene, gekürzte Zusammenfassungen
angelehnt an das *System Reference Document 5.1* von Wizards of the Coast LLC
(CC-BY-4.0, https://creativecommons.org/licenses/by/4.0/). Die Schwierigkeit von Begegnungen nutzt die Tabelle
„Herausforderungsgrad → EP“ aus dem SRD 5.1 und das EP-Budget je Charakter aus dem *System Reference Document 5.2*
von Wizards of the Coast LLC, ebenfalls unter CC-BY-4.0. Dungeons & Dragons ist eine Marke von
Wizards of the Coast; dieses Projekt ist nicht offiziell mit Wizards of the Coast verbunden.
