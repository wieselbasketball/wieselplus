# WieselPlus

Team-App der Weddinger Wiesel (zuerst Herren 2): Termine, Zu-/Absagen, Kader und Anwesenheitsstatistik.
Läuft als GitHub-Pages-Seite unter `https://wieselbasketball.github.io/wieselplus/`, ohne claude.ai-Konto für die Mitglieder.

## Woher kommen die Termine?
- **Spiele**: live aus dem Repo [wiesel-spielplan](https://github.com/wieselbasketball/wiesel-spielplan), das jeden Morgen alle Vereinsspiele von basketball-bund.net abruft (inkl. Halle, Uhrzeit, Ergebnis, Absagen).
- **Trainings**: `sync.mjs` liest täglich den Block „Training“ der Teamseite auf weddinger-wiesel.de (z. B. `/teams/herren-2/`) und schreibt `docs/data/trainings.json`. Zusätzliche Trainings und Ausfälle trägt der Trainer in der App ein.
- **Zu-/Absagen, Kader, Anwesenheit**: Firebase (Projekt `wiesel-spielplan`), Regeln in `firestore.rules`.

## Zugang
- Mitglieder: Passwort von `spielplan@weddinger-wiesel.de` → sehen alles, sagen zu/ab („Ich bin …“ wählen).
- Trainer: Passwort von `sportwart@weddinger-wiesel.de` → Kader, zusätzliche Trainings, Ausfälle, Anwesenheit.

## Weiteres Team anschließen
1. In `config.json` unter `trainingsSeiten` die DBB-Team-ID und den Slug der Teamseite eintragen.
2. Link `…/wieselplus/?t=<Team-ID>` verteilen (ohne `?t=` öffnet sich Herren 2, ID 313394).

Nur Name, Trikotnummer und Rolle im Kader – keine Kontaktdaten, da der Zugang ein gemeinsames Passwort ist.
