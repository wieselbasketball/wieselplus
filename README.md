# WieselPlus

Team-App der Weddinger Wiesel (zuerst Herren 2): Termine, Zu-/Absagen, Kader und Anwesenheitsstatistik.
Läuft als GitHub-Pages-Seite unter `https://wieselbasketball.github.io/wieselplus/`, ohne claude.ai-Konto für die Mitglieder.

## Woher kommen die Termine?
- **Spiele**: live aus dem Repo [wiesel-spielplan](https://github.com/wieselbasketball/wiesel-spielplan), das jeden Morgen alle Vereinsspiele von basketball-bund.net abruft (inkl. Halle, Uhrzeit, Ergebnis, Absagen).
- **Trainings**: `sync.mjs` liest täglich den Block „Training“ der Teamseite auf weddinger-wiesel.de (z. B. `/teams/herren-2/`) und schreibt `docs/data/trainings.json`. Zusätzliche Trainings und Ausfälle trägt der Trainer in der App ein.
- **Zu-/Absagen, Kader, Anwesenheit**: eigenes Firebase-Projekt (getrennt vom Kampfgericht-Portal), Regeln in `firestore.rules`.

## Firebase einrichten (einmalig)
1. [console.firebase.google.com](https://console.firebase.google.com) → Projekt hinzufügen, z. B. `wieselplus` (Google Analytics nicht nötig).
2. Authentication → Jetzt starten → Anmeldeanbieter **E-Mail/Passwort** aktivieren.
3. Authentication → Users → zwei Nutzer anlegen: `team@wieselplus.de` (Passwort fürs Team) und `trainer@wieselplus.de` (Trainer-Passwort).
4. Authentication → Einstellungen → Autorisierte Domains → `wieselbasketball.github.io` hinzufügen.
5. Firestore Database → Datenbank erstellen (Standort `europe-west3`, Produktionsmodus) → Regeln: Inhalt von `firestore.rules` einfügen, veröffentlichen.
6. Projekteinstellungen → Allgemein → Meine Apps → Web-App (`</>`) registrieren → das `firebaseConfig`-Objekt in `docs/firebase-config.js` statt `null` eintragen.

## Zugang
- Mitglieder: Passwort von `team@wieselplus.de` → sehen alles, sagen zu/ab („Ich bin …“ wählen).
- Trainer: Passwort von `trainer@wieselplus.de` → Kader, zusätzliche Trainings, Ausfälle, Anwesenheit.

## Weiteres Team anschließen
1. In `config.json` unter `trainingsSeiten` die DBB-Team-ID und den Slug der Teamseite eintragen.
2. Link `…/wieselplus/?t=<Team-ID>` verteilen (ohne `?t=` öffnet sich Herren 2, ID 313394).

Nur Name, Trikotnummer und Rolle im Kader – keine Kontaktdaten, da der Zugang ein gemeinsames Passwort ist.
