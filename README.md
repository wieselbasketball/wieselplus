# WieselPlus

Team-App für alle Teams der Weddinger Wiesel: Termine, Zu-/Absagen, Kader und Anwesenheitsstatistik.
Läuft als GitHub-Pages-Seite unter `https://wieselbasketball.github.io/wieselplus/`.

## Teams und Termine
- **Teams**: jedes Vereinsteam hat eine eigene Adresse, z. B. `…/wieselplus/?team=herren-2`, `?team=damen-1`, `?team=mu14-2`.
  Ohne `?team=` öffnet sich das zuletzt benutzte Team bzw. die Teamauswahl.
- **Spiele**: live aus dem Repo [wiesel-spielplan](https://github.com/wieselbasketball/wiesel-spielplan), das jeden Morgen alle Vereinsspiele von basketball-bund.net abruft.
- **Trainings**: `sync.mjs` liest täglich den Block „Training“ der Teamseiten auf weddinger-wiesel.de (Unterseiten von „Teams“) und schreibt `docs/data/teams.json`.
  Das Kürzel des Teams (`herren-2`, `wu12-2` …) entspricht dem Seiten-Kürzel; Abweichungen in `config.json → slugs` eintragen (`"<DBB-Team-ID>": "<kürzel>"`).
  Zusätzliche Trainings und Ausfälle trägt der Trainer in der App ein.

## Einstieg, Logins und Rollen
Alle nutzen dieselbe Adresse `…/wieselplus/` und melden sich selbst an: **mit Google** oder **mit E-Mail und Passwort** (die E-Mail muss einmal per Link bestätigt werden).
Danach erscheint **„Meine Teams“** mit einer gemeinsamen Terminliste der nächsten drei Wochen (direkt zu-/absagen). Wer nur in einem Team ist, landet direkt dort.
Eine Person kann in beliebig vielen Teams sein (z. B. Spieler bei Herren 2 und Trainer der mU12).

**Trennung pro Person (in den Firestore-Regeln, nicht nur in der Oberfläche):** Man sieht nur Teams, in deren Kader die eigene E-Mail steht,
liest nur das eigene Verzeichnis „Meine Teams“ (`users/<e-mail>/teams`), sagt nur für sich selbst zu oder ab und kann sich keine Rechte selbst geben.
Trainer können nur ihr eigenes Team ändern. Geprüft mit `tests/regeln.test.mjs` (29 Fälle).
- **Admin** (alle Teams): in Firestore gibt es ein Dokument `admins/<e-mail>`.
- **Trainer** (ein Team): im Kader mit E-Mail eingetragen und Haken „darf das Team bearbeiten“.
- **Mitglied**: im Kader mit E-Mail eingetragen → sieht sein Team und sagt für sich zu oder ab.
Personen ohne E-Mail (z. B. Kinder) stehen trotzdem im Kader; für sie sagt der Trainer zu oder ab.
E-Mail-Adressen sehen nur Trainer und Admins.

## Firebase einrichten (einmalig)
1. [console.firebase.google.com](https://console.firebase.google.com) → Projekt hinzufügen, z. B. `wieselplus` (Analytics nicht nötig). Der kostenlose Spark-Tarif reicht.
2. **Authentication** → Jetzt starten → Anmeldeanbieter: **Google** aktivieren (Support-E-Mail auswählen) und **E-Mail/Passwort** aktivieren (ohne „E-Mail-Link“).
3. Authentication → Einstellungen → **Autorisierte Domains** → `wieselbasketball.github.io` hinzufügen.
4. **Firestore Database** → Datenbank erstellen (Standort `europe-west3`, Produktionsmodus) → Tab „Regeln“: Inhalt von `firestore.rules` einfügen, veröffentlichen.
5. Firestore → Daten → Sammlung starten: Sammlungs-ID `admins`, Dokument-ID = **deine E-Mail-Adresse in Kleinbuchstaben**, ein beliebiges Feld (z. B. `name` = dein Name). Damit bist du Admin.
6. Projekteinstellungen → Allgemein → Meine Apps → Web-App (`</>`) registrieren → das `firebaseConfig`-Objekt in `docs/firebase-config.js` statt `null` eintragen.

Danach: App öffnen, mit derselben Adresse wie in Schritt 5 anmelden, Team wählen, unter „Kader“ die Trainer mit E-Mail und Trainer-Haken eintragen. Die Trainer tragen dann ihre Spieler ein.
