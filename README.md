# WieselPlus

Team-App für alle Teams der Weddinger Wiesel: Statistik, Termine, Zu-/Absagen (auch für Zeiträume, z. B. Urlaub) und Kader.
Die Statistik rechnet mit den Zusagen – Trainer müssen keine Anwesenheit abhaken.
Läuft als GitHub-Pages-Seite unter `https://app.wieselplus.de/` (eigene Domain, Datei `docs/CNAME`). Auf `wieselplus.de` selbst liegt die Startseite aller Wiesel-Apps (eigenes Repo `wieselplus-start`). Die alte Adresse `https://wieselbasketball.github.io/wieselplus/` leitet GitHub automatisch dorthin weiter, inklusive `?team=…`, Einladungslinks und Kalender-Abos.

## Teams und Termine
- **Teams**: jedes Vereinsteam hat eine eigene Adresse, z. B. `app.wieselplus.de/?team=herren-2`, `?team=damen-1`, `?team=mu14-2`.
  Ohne `?team=` öffnet sich das zuletzt benutzte Team bzw. die Teamauswahl.
- **Spiele**: live aus dem Repo [wiesel-spielplan](https://github.com/wieselbasketball/wiesel-spielplan), das jeden Morgen alle Vereinsspiele von basketball-bund.net abruft.
- **Teams und Trainings**: `sync.mjs` liest täglich die Team-API der Vereinsseite (`/wp-json/wiesel/v1/teams`, gepflegt im Control Panel)
  und schreibt `docs/data/teams.json`: Kürzel, Name, DBB-Team-ID und Trainingszeiten jedes aktiven Teams. Teams ohne DBB-ID (Freizeit, Kitasport) haben nur Trainings.
  Zusätzliche Trainings und Ausfälle trägt der Trainer in der App ein.

- **Extras**: Kampfgericht-Dienste des Teams kommen aus dem Spielplan-Portal (`kg.mjs`, nur lesend, tagsüber alle 2 Stunden → `docs/data/kg.json`).
  Dafür braucht das Repo das Secret `KG_PASSWORT` (Passwort des Lese-Kontos `spielplan@weddinger-wiesel.de`). Dazu kommen eigene Extra-Termine der Trainer (Teamabend, Turnier …).
  Termine lassen sich nach Spiele / Training / Extras filtern, die Statistik ebenso.

- **Standardzusage** (Team-Option, Verwalten → Zusagen & Fristen): Trainings ohne Antwort gelten als Zusage, ab dem Tag des Einschaltens (`teams/{t}.stdZusage` = Zeiträume, damit vergangene Trainings bleiben, wie sie waren). Keine Erinnerung für diese Trainings.
- **MVP-Abstimmung** (Team-Option, Verwalten → MVP-Abstimmung, für Spiele und Trainings getrennt): nach dem Termin 24 Stunden lang, nur wer zugesagt hatte, je eine geheime Stimme.
  Zähler im Termin-Dokument (`termine/{ev}.v = {z: {mid: Anzahl}, w: [wer schon gewählt hat]}`), die Stimme selbst in `termine/{ev}/stimmen/{mid}` (nur für die Person selbst lesbar).
  Gewinner bekommt das Abzeichen 🏅 MVP / ⭐ Trainings-MVP, zählt in der Statistik als MVP-Titel und taugt als Preis-Bedingung. Push bei Start und Ergebnis (nur an Zusagen).

## Einstieg, Logins und Rollen
Alle nutzen dieselbe Adresse `app.wieselplus.de` und melden sich selbst an: **mit Google** oder **mit E-Mail und Passwort** (die E-Mail muss einmal per Link bestätigt werden).
Danach erscheint **„Meine Teams“** mit einer gemeinsamen Terminliste der nächsten drei Wochen (direkt zu-/absagen). Wer nur in einem Team ist, landet direkt dort.
Eine Person kann in beliebig vielen Teams sein (z. B. Spieler bei Herren 2 und Trainer der mU12).

**Trennung pro Person (in den Firestore-Regeln, nicht nur in der Oberfläche):** Man sieht nur Teams, in deren Kader die eigene E-Mail steht,
liest nur das eigene Verzeichnis „Meine Teams“ (`users/<e-mail>/teams`), sagt nur für sich selbst zu oder ab und kann sich keine Rechte selbst geben.
Trainer können nur ihr eigenes Team ändern. Geprüft mit `tests/regeln.test.mjs` (inkl. Einladungslinks und MVP-Stimmen).
- **Admin** (alle Teams): in Firestore gibt es ein Dokument `admins/<e-mail>`.
- **Trainer** (ein Team): im Kader mit E-Mail eingetragen und Haken „darf das Team bearbeiten“.
- **Mitglied**: im Kader mit E-Mail eingetragen → sieht sein Team und sagt für sich zu oder ab.
**Einladungslink:** Trainer → Kader → „Einladungslink“ → Link (7 oder 30 Tage gültig) kopieren oder per WhatsApp teilen.
Wer ihn öffnet, meldet sich mit Google oder E-Mail an (geht dadurch auf allen Geräten), gibt seinen Namen ein und steht als Spieler im Kader.
Der Link gilt nur für dieses Team, gibt nie Trainerrechte und kann jederzeit deaktiviert oder durch einen neuen ersetzt werden.
Personen ohne E-Mail (z. B. Kinder) stehen trotzdem im Kader; für sie sagt der Trainer zu oder ab.
E-Mail-Adressen sehen nur Trainer und Admins, und zwar nur beim Bearbeiten eines Kader-Eintrags (nicht in der Kaderliste).

## Firebase einrichten (einmalig)
1. [console.firebase.google.com](https://console.firebase.google.com) → Projekt hinzufügen, z. B. `wieselplus` (Analytics nicht nötig). Der kostenlose Spark-Tarif reicht.
2. **Authentication** → Jetzt starten → Anmeldeanbieter: **Google** aktivieren (Support-E-Mail auswählen) und **E-Mail/Passwort** aktivieren (ohne „E-Mail-Link“).
3. Authentication → Einstellungen → **Autorisierte Domains** → `app.wieselplus.de` hinzufügen (die alte `wieselbasketball.github.io` darf drinbleiben).
4. **Firestore Database** → Datenbank erstellen (Standort `europe-west3`, Produktionsmodus) → Tab „Regeln“: Inhalt von `firestore.rules` einfügen, veröffentlichen.
5. Firestore → Daten → Sammlung starten: Sammlungs-ID `admins`, Dokument-ID = **deine E-Mail-Adresse in Kleinbuchstaben**, ein beliebiges Feld (z. B. `name` = dein Name). Damit bist du Admin.
6. Projekteinstellungen → Allgemein → Meine Apps → Web-App (`</>`) registrieren → das `firebaseConfig`-Objekt in `docs/firebase-config.js` statt `null` eintragen.

Danach: App öffnen, mit derselben Adresse wie in Schritt 5 anmelden, Team wählen, unter „Kader“ die Trainer mit E-Mail und Trainer-Haken eintragen. Die Trainer tragen dann ihre Spieler ein.

## Konto-E-Mails (Bestätigen, Passwort)
Firebase verschickt die Mails selbst. Damit sie nicht nach Spam aussehen, einmalig in der Firebase-Konsole (Projekt `wieselplus-adaf7`):
1. Projekteinstellungen → Allgemein → **Öffentlicher Name** = `WieselPlus` (steht sonst als `wieselplus-adaf7` in den Mails).
2. Authentication → **Vorlagen** → bei einer Vorlage auf den Stift → „Aktions-URL anpassen“ → `https://app.wieselplus.de/konto.html` (gilt für alle Vorlagen). Die Links führen dann auf unsere eigene Seite `docs/konto.html` statt auf firebaseapp.com.
3. Vorlagen → Stift → **Domain anpassen** → `wieselplus.de`. Firebase zeigt dann TXT- und CNAME-Einträge, die beim Domain-Anbieter (INWX) eingetragen werden. Nach der Prüfung (bis zu 48 Std.) gehen die Mails von `noreply@wieselplus.de` raus.
4. Je Vorlage (E-Mail-Adressbestätigung, Passwort zurücksetzen): Absendername `WieselPlus`, Antwortadresse (z. B. eine Vereinsadresse), Betreff und Text wie unten.

**Sprache:** Firebase kennt pro Vorlage nur *einen* eigenen Text; die Sprache, die die App mitschickt (`auth.languageCode`, Deutsch oder Englisch wie in der App), wirkt nur auf die Standardtexte von Firebase. Darum stehen in unseren Texten Deutsch und Englisch untereinander. Die Seite hinter dem Link (`konto.html`) zeigt sich in der Sprache der App. Nach dem Klick geht es zurück in die App.

**E-Mail-Adressbestätigung** – Betreff: `WieselPlus: Bitte E-Mail bestätigen / Please confirm your e-mail`
```
<p>Hallo %DISPLAY_NAME%,</p>
<p>du hast dich bei WieselPlus angemeldet, der Team-App der Weddinger Wiesel. Bitte bestätige deine E-Mail-Adresse:</p>
<p><a href='%LINK%'>E-Mail bestätigen</a></p>
<p>Du hast dich nicht angemeldet? Dann ignoriere diese Mail einfach.</p>
<hr>
<p>Hi %DISPLAY_NAME%,</p>
<p>you signed up for WieselPlus, the team app of Weddinger Wiesel. Please confirm your e-mail address:</p>
<p><a href='%LINK%'>Confirm e-mail</a></p>
<p>You didn't sign up? Just ignore this e-mail.</p>
<p>Sportliche Grüße / Best regards<br>WieselPlus · Weddinger Wiesel</p>
```
**Passwort zurücksetzen** – Betreff: `WieselPlus: Neues Passwort / New password`
```
<p>Hallo,</p>
<p>für dein WieselPlus-Konto %EMAIL% wurde ein neues Passwort angefordert. Hier kannst du es festlegen:</p>
<p><a href='%LINK%'>Neues Passwort festlegen</a></p>
<p>Das warst du nicht? Dann ignoriere diese Mail, dein Passwort bleibt wie es ist.</p>
<hr>
<p>Hi,</p>
<p>someone asked for a new password for your WieselPlus account %EMAIL%. You can set it here:</p>
<p><a href='%LINK%'>Set new password</a></p>
<p>That wasn't you? Just ignore this e-mail, your password stays the same.</p>
<p>Sportliche Grüße / Best regards<br>WieselPlus · Weddinger Wiesel</p>
```

## Domains (GitHub Pages)
DNS beim Domain-Anbieter:
- `@` (wieselplus.de, Startseite aus Repo wieselplus-start) **A**: `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
- `@` **AAAA**: `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`, `2606:50c0:8003::153`
- `www` **CNAME**: `wieselbasketball.github.io.` (Startseite; GitHub leitet www auf wieselplus.de um)
- `app` **CNAME**: `wieselbasketball.github.io.` (diese App)
- `spielplan` **CNAME**: `wieselbasketball.github.io.` (Repo wiesel-spielplan: Spielplan und Kampfgericht-Portal)
- `quittung` **CNAME**: `wieselbasketball.github.io.` (Repo sr-quittung)
- keine anderen A/AAAA/CNAME-Einträge für `@` und `www` (Parkseite des Anbieters löschen)

GitHub: Einstellungen → Pages → Custom domain steht durch `docs/CNAME` auf `app.wieselplus.de`; sobald das Zertifikat da ist, **Enforce HTTPS** anhaken.
Login und installierte App gelten je Adresse: nach dem Umzug meldet sich jeder einmal neu an und legt die App neu auf den Startbildschirm (Hinweis auf der Anmeldeseite bis Ende Februar 2027).

## Kalender-Abo und App

- `ical.mjs` schreibt nach jedem Abruf `docs/kalender/<kürzel>.ics` (Spiele, Trainingszeiten, Kampfgericht – nur öffentliche Daten) und je Auswahl eine eigene Datei (`<kürzel>-spiele.ics`, `-training`, `-kg`, `-spiele-kg` …). In der App unter Profil-Menü → Kalender-Abo mit Häkchen; alte Abo-Adressen (alles) laufen weiter.
- WieselPlus ist eine installierbare Web-App (`manifest.webmanifest`, `sw.js`): oben „App“ zeigt, wie man sie auf den Startbildschirm legt.

## Push-Benachrichtigungen

- In der App: Menü → **Benachrichtigungen** → aktivieren (iPhone: nur in der installierten App, iOS 16.4+).
- **Versand per Cloud Function** (`functions/index.js`, Region europe-west3), Logik in `push.mjs`:
  **sofort**, wenn im Team ein Termin ausfällt, jemand antwortet oder eine Aufgabe zugeteilt wird (`pushTeamDoc`, `pushAntwort`, `pushExtra`, `pushExtraAntwort`, `pushAufgabe`, jeweils nur für dieses Team),
  und **alle 10 Minuten** für alles Zeitgesteuerte (`pushZeitplan`, ein Cloud-Scheduler-Job). `push.mjs` wird beim Deploy nach `functions/push/` kopiert (`functions/push-kopieren.mjs`).
  Was raus ist, merkt sich `intern/pushlog-{team}` per Transaktion vor dem Senden; laufen zwei Durchgänge gleichzeitig, schickt nur einer. Findet ein Termin doch statt, wird der Ausfall-Merker gelöscht.
  Protokoll: Firebase-Konsole → Functions → Logs (bzw. Google Cloud → Logging), mit dem Grund, falls eine Meldung bei keinem Gerät ankommt.
- Verschickt werden: Erinnerung ~24 Std. vor einem Termin ohne Antwort oder mit „Vielleicht“, „fällt aus“-Meldungen, neu zugeteilte Aufgaben, MVP-Abstimmung startet / MVP steht fest (nur an die, die zugesagt hatten). Trainings mit Standardzusage bekommen keine Erinnerung.
- **Neue Abzeichen, Team-Erfolge und Preise**: einmal am Tag ab 18 Uhr (im Lauf von `pushZeitplan`), eine Nachricht je Person mit allem Neuen. Gerechnet wird wie in der App (`docs/erfolge.js`, von App und Server gemeinsam genutzt); schon Gemeldetes steht dauerhaft in `intern/abz-{team}`, beim ersten Lauf wird nur gemerkt. Am Gerät abschaltbar (`push/{id}.abzeichen`). Zusätzlich zeigt die App beim Öffnen einmal „Glückwunsch!“ (gemerkt im Browser).
- Welche Arten jemand bekommt, stellt **jede Person selbst** am Gerät ein. Verwalten → Benachrichtigungen fürs Team legt nur Zeitpunkte der Erinnerung, die Mindestzahl Zusagen und eigene Texte fest (das frühere `push.aus` wird ignoriert).
- **Nur für Trainer** (am Gerät unter „Benachrichtigungen → Als Trainer“ einzeln abschaltbar):
  kurzfristige Absage (weniger als 24 Std. vorher, mehrere gebündelt), Extra-Termin voll, zu wenige Zusagen (Grenze pro Team: `teams/{t}.push.mindest {spiel|training: {n, h}}`, Trainer/Betreuer zählen nicht) –
  je Termin nur einmal. Dazu **„Jede Zu-/Absage“** (am Gerät standardmäßig aus): alle Antworten seit dem letzten Lauf, eine Nachricht je Termin (z. B. „+3 zu, −1 ab“).
  Dafür schreibt die App beim Antworten `t` (Serverzeit) ins Termin-/Tage-Dokument; push.mjs liest nur Dokumente mit `t` nach dem letzten Lauf und nur in Teams, in denen ein Gerät die Option an hat.
- Die GitHub Action `.github/workflows/push.yml` läuft nicht mehr nach Zeitplan, nur noch von Hand (Actions → Push-Benachrichtigungen → Run workflow, mit „test“ = Test-Nachricht an alle Admin-Geräte). Sie braucht dafür das Secret **`FIREBASE_SERVICE_ACCOUNT`** (Firebase-Konsole → Project settings → Service accounts → Generate new private key).
- Der öffentliche Web-Push-Schlüssel (VAPID) steht in `docs/team.js` (`VAPID`).
- Geräte liegen in Firestore unter `push/{id}` (nur die Person selbst), das Versandprotokoll unter `intern/pushlog-{team}` (für die App gesperrt).

## Einladungsmails

- Trägt ein Trainer jemanden mit E-Mail im Kader ein (Haken „Einladungsmail an diese Adresse schicken“, standardmäßig an), entsteht `teams/{t}/einlademails/{email}` mit `status: 'offen'`. Für alle, die schon mit E-Mail im Kader stehen: Kader → „Einladungen schicken“.
- Die Cloud Function `einladungsmail` (`functions/index.js`, Region europe-west3) löst sofort aus und verschickt die Mail (Text: `functions/einladetext.js`, Deutsch + Englisch, Knopf „Jetzt anmelden“ → `app.wieselplus.de/?team=<kürzel>&eingeladen`). Keine Mail, wenn es für die Adresse schon ein Firebase-Konto gibt (`status: 'konto'`) oder die Adresse nicht mehr im Kader steht (`'entfallen'`).
- Wer sich noch nie angemeldet hat, bekommt ein Konto angelegt (ohne Passwort). Der Knopf „Passwort festlegen“ führt auf `konto.html?mode=resetPassword&…&einladung=1` (Link per Admin SDK `generatePasswordResetLink`); nach dem Speichern ist die Adresse bestätigt und man landet angemeldet im Team. Abgelaufen: dort „Neuen Link schicken“. Google-Anmeldung geht weiter.
- `rollenmail` / `adminmail`: Wird jemand Trainer, Kassenwart (`zugang/{email}`) oder Admin (`admins/{email}`), kommt eine Mail und – wer Geräte für Push angemeldet hat – eine Push-Nachricht. Höchstens 1× pro Tag und Rolle (`intern/rollenmail-…`). Wer mit Rolle neu eingeladen wird, bekommt nur die Einladung (mit Rolle im Text).
- Grenzen (in `firestore.rules`): nur Trainer, nur Adressen im eigenen Kader, höchstens 1× pro Tag und 5× insgesamt je Adresse; nur Trainer sehen den Status. Höchstens 2 Versandprozesse gleichzeitig. Logs zeigen Adressen nur gekürzt.
- `kontomail` (aus der App aufgerufen): „E-Mail bestätigen“ beim neuen Konto und „Passwort vergessen“ kommen ebenfalls im WieselPlus-Design (Knopf → `konto.html`), nicht mehr als Firebase-Vorlage. Je Adresse und Art höchstens 1 Mail pro Minute und 5 pro Tag, insgesamt 200 pro Stunde; bei „Passwort vergessen“ ist die Antwort immer gleich (verrät nicht, ob es ein Konto gibt). Ist die Function nicht erreichbar, schickt die App die normale Firebase-Mail.
- Alle Mails nutzen eine gemeinsame Vorlage in `functions/einladetext.js` (Tabellen-Layout mit Inline-Styles für Gmail/Outlook/Apple Mail, schwarzer Kopf „WIESEL+“, roter Knopf, Fußzeile) und haben eine Textversion.
- Versand über das IONOS-Postfach `noreply@wieselplus.de` (`smtp.ionos.de`, Port 465). Das Passwort liegt im Secret Manager als `SMTP_PASS`.
- Einrichten bzw. nach Änderungen an `functions/` neu hochladen: Firebase-Konsole → Cloud Shell (Firebase CLI ist dort schon angemeldet):
  ```
  git clone https://github.com/wieselbasketball/wieselplus.git && cd wieselplus
  firebase functions:secrets:set SMTP_PASS --project wieselplus-adaf7   # nur beim ersten Mal / neues Passwort
  firebase deploy --only functions,firestore:rules --project wieselplus-adaf7   # installiert die Pakete in functions/ selbst (predeploy)
  ```
- Warum nicht Firebase „E-Mail-Link-Anmeldung“: feste Vorlage ohne eigenen Text.

## Import und Export

Trainer: Verwalten → **Import & Export** (`docs/daten.js`, wird erst beim Öffnen geladen, keine fremde Bibliothek).
- **Mitglieder importieren** aus Excel (.xlsx), CSV oder eingefügter Liste. Spalten werden erkannt (Name / Vor- + Nachname, Nummer, E-Mail, Rolle, Geburtstag, Position) und lassen sich umstellen. Mit E-Mail entsteht gleich der Zugang als Mitglied (nie Trainer).
- **Termine importieren** aus einer iCal-Datei (.ics) als Extras. SpielerPlus hat keinen Daten-Export, nur den Kalender-Sync (Team → Einstellungen → Kalender-Sync); dessen Link im Browser öffnen und die .ics-Datei wählen.
- **Exportieren**: Kader, Termine & Zusagen (eine Spalte pro Person), Statistik, Kasse und Buchungen als Excel oder CSV (`;`, UTF-8 mit BOM, öffnet direkt in deutschem Excel).
- **Backup**: alle Firestore-Daten des Teams als JSON (ohne Einladungslinks und Push-Geräte).
- Keine Regeländerung nötig: Trainer dürfen das alles schon lesen und schreiben. Tests der Parser: `node tests/daten.test.mjs`.

## Hilfe & Anleitung

- `docs/hilfe.html`: Bedienungsanleitung für Spieler und Trainer (statische Seite, ohne Anmeldung lesbar, mit Stichwortsuche).
  Erreichbar über Menü → „Hilfe & Anleitung“ (Trainer landen bei `#trainer`) und auf der Anmeldeseite. Bei neuen Funktionen bitte mitpflegen.
- `docs/tour.js`: geführte Tour (Sprechblasen über den wichtigsten Stellen). Startet einmal beim ersten Öffnen eines Teams (gemerkt im Gerät, `localStorage wp-tour`), Trainer bekommen drei Extra-Schritte. Menü → „Hilfe & Anleitung“ bietet beides: Tour starten oder Anleitung lesen.
