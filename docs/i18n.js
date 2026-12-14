// Sprachumschaltung Deutsch/Englisch. Die App ist auf Deutsch geschrieben; bei Englisch übersetzt diese Schicht
// sichtbare Texte (Textknoten, Platzhalter, Titel, alert/confirm) über ein Wörterbuch plus Muster für Texte mit Zahlen.
// Sprache: localStorage 'wp-sprache' ('de' | 'en'), sonst Gerätesprache (Deutsch nur, wenn das Gerät Deutsch spricht).
export const SPRACHE = () => { const s = localStorage.getItem('wp-sprache'); return s === 'de' || s === 'en' ? s : (navigator.language || 'de').toLowerCase().startsWith('de') ? 'de' : 'en'; };
export const LOCALE = () => SPRACHE() === 'en' ? 'en-GB' : 'de-DE';

const W = {
  // Navigation, Kopf, Grundbegriffe
  'Termine': 'Events', 'Kader': 'Squad', 'Kasse': 'Team fund', 'Erfolge': 'Achievements', 'Verein': 'Club', 'Links': 'Links', 'Teamseite': 'Team page', 'Vereinsseite': 'Club website', 'alle Spiele des Vereins': 'all club games', 'für Heimspiele (Trainer)': 'for home games (coach)', 'Coaching-Tool (Trainer)': 'coaching tool (coach)', 'Wiesel-Spielplan': 'Wiesel schedule', 'Admins verwalten': 'Manage admins', 'Aus dem Kader entfernen': 'Remove from squad', 'Trainer einladen': 'Invite a coach', 'Trainer-Link erzeugen': 'Create coach link', 'Als Admin hinzufügen': 'Add as admin', 'Login-E-Mail': 'Login e-mail', 'Name (optional)': 'Name (optional)', 'Entfernen': 'Remove', 'du': 'you', 'Statistik': 'Stats', 'Menü': 'Menu',
  'lädt …': 'loading …', 'Hilfe & Anleitung': 'Help & guide', 'Meine Teams': 'My teams', '‹ Meine Teams': '‹ My teams', 'Nächste Termine': 'Upcoming events', 'Alle Teams (Admin)': 'All teams (admin)',
  'Alle': 'All', 'Spiele': 'Games', 'Training': 'Training', 'Extras': 'Extras', 'Vergangene': 'Past', 'Trainer': 'Coach', 'Spieler': 'Player', 'Team': 'Team',
  'Zusage': 'Yes', 'Vielleicht': 'Maybe', 'Absage': 'No', 'Zusagen': 'Yes', 'Absagen': 'No', 'Keine Antwort': 'No reply', 'fällt aus': 'cancelled', 'Fällt aus': 'Cancelled',
  'Zeitraum zu-/absagen': 'Reply for a period', 'Verwalten': 'Manage', 'Heimspiel': 'Home game', 'Auswärtsspiel': 'Away game', 'Heim': 'Home', 'Auswärts': 'Away', 'Extra': 'Extra',
  'Keine Termine.': 'No events.', 'Halle noch offen': 'Venue not set yet', 'Halle offen': 'Venue TBD', 'Details': 'Details', 'Deine Aufgaben:': 'Your tasks:',
  'Meine Antwort': 'My reply', 'Kommentar': 'Comment', 'Kommentar (optional)': 'Comment (optional)', 'Kommentar zu meiner Antwort (optional)': 'Comment on my reply (optional)',
  'Speichern': 'Save', 'Löschen': 'Delete', 'Ändern': 'Edit', 'Hinzufügen': 'Add', 'Abbrechen': 'Cancel', 'Öffnen': 'Open', 'Schließen': 'Close', 'Bearbeiten': 'Edit',
  'Änderung speichern': 'Save changes', 'Festlegen': 'Set', 'Übernehmen': 'Take it', 'Abgeben': 'Give back', 'erledigt': 'done', '✓ erledigt': '✓ done', 'frei': 'open', 'offen': 'open',
  'Aufgaben': 'Tasks', 'Aufgabe': 'Task', 'Keine Aufgaben.': 'No tasks.', 'Aufgabe nur für diesen Termin': 'Task for this event only', 'für': 'for', 'Für': 'For', 'bei': 'for', 'von': 'from', 'bis': 'to', 'oder': 'or',
  'Training fällt aus': 'Cancel training', 'Training findet doch statt': 'Training is on after all', 'Findet doch statt': 'On after all', 'Dieser Termin fällt aus': 'Cancel this date',
  'Reihe bearbeiten': 'Edit series', 'Ganze Reihe löschen': 'Delete whole series', 'An diesem Tag ist auch ein Spiel.': 'There is also a game on this day.',
  'Zusagefristen': 'Reply deadlines', 'keine Frist': 'no deadline', 'Bis wann Spieler selbst zu- oder absagen können. Danach geht es nur noch über einen Trainer. Für Extra-Termine stellst du die Frist direkt am Extra ein.': 'Until when players can reply themselves. After that only a coach can change it. For extra events, set the deadline on the extra itself.',
  'Zusagefrist': 'Reply deadline', 'Frist abgelaufen': 'Deadline passed', 'voll': 'full', 'Plätze': 'spots', 'Alle Plätze sind vergeben.': 'All spots are taken.',
  'Die Zusagefrist ist abgelaufen – Änderungen nur noch über den Trainer.': 'The reply deadline has passed – only the coach can change it now.',
  'Du bist in diesem Team noch nicht im Kader – deshalb siehst du keine Zu-/Absage- und Kommentar-Knöpfe.': 'You are not in this squad yet – so you see no reply or comment buttons.',
  'Mich in den Kader eintragen': 'Add me to the squad', 'Noch kein Kader angelegt. Unter „Kader“ Spieler hinzufügen.': 'No squad yet. Add players under “Squad”.',
  'Noch keine Trainingszeiten hinterlegt – oben auf „Trainingszeiten“.': 'No training times yet – tap “Training times”.',
  'Kampfgericht-Einteilung automatisch aus dem Spielplan-Portal.': 'Table official duties come automatically from the schedule portal.',
  // Tour
  "Tour durch die App": "App tour", "Anleitung lesen": "Read the guide", "zeigt dir in einer Minute die wichtigsten Stellen": "shows you the key places in one minute", "alle Funktionen Schritt für Schritt, mit Suche": "every feature step by step, with search", "Überspringen": "Skip", "Zurück": "Back", "Weiter": "Next", "Los geht’s": "Let's go", "Willkommen bei WieselPlus!": "Welcome to WieselPlus!", "In einer Minute zeigen wir dir die wichtigsten Stellen. Du kannst die Tour jederzeit überspringen und später im Menü neu starten.": "In one minute we show you the most important places. You can skip the tour at any time and restart it later from the menu.", "Zu- und absagen": "Reply yes or no", "Ein Tipp auf ✓, ? oder ✗ genügt. Mit 💬 schreibst du einen kurzen Kommentar dazu, z. B. „komme später“.": "One tap on ✓, ? or ✗ is enough. With 💬 you add a short comment, e.g. “running late”.", "Termin-Details": "Event details", "Tippe auf einen Termin für Uhrzeit, Halle mit Karte und wer alles kommt.": "Tap an event for time, venue with map and who is coming.", "Filter": "Filter", "Zeig nur Spiele, Trainings oder Extras – oder schau dir vergangene Termine an.": "Show only games, trainings or extras – or look at past events.", "Urlaub? Zeitraum absagen": "Holiday? Reply for a period", "Sag für mehrere Tage oder Wochen auf einmal ab, statt jeden Termin einzeln.": "Decline several days or weeks at once instead of each event separately.", "Mannschaftskasse": "Team fund", "Hier siehst du deinen Kassenstand, deine Buchungen und den Strafenkatalog.": "See your balance, your bookings and the list of fines.", "Verein und Erfolge": "Club and achievements", "Deine Abzeichen, Serien und Preise – plus Links zum Spielplan und zur Vereinsseite.": "Your badges, streaks and prizes – plus links to the schedule and the club website.", "Wie oft wer zugesagt hat und, falls dein Trainer Regeln festgelegt hat, deine Anwesenheitsquote.": "Who said yes how often and, if your coach set rules, your attendance rate.", "Dein Menü": "Your menu", "Profil, Benachrichtigungen, Kalender-Abo, App installieren, die Anleitung und diese Tour findest du hier.": "Profile, notifications, calendar subscription, app install, the guide and this tour are here.", "Neu anlegen": "Create new", "Mit + legst du Extra-Termine, Zusatztrainings, Ausfälle und Aufgaben an.": "With + you create extra events, extra trainings, cancellations and tasks.", "Trainingszeiten, Dienste, Zusagefristen, Benachrichtigungen fürs Team und den Einladungslink findest du hier.": "Training times, duties, reply deadlines, team notifications and the invite link are here.", "Spieler eintragen, Trainer-Rechte und Kassenwart vergeben und neue Leute per Einladungslink ins Team holen.": "Add players, grant coach or treasurer rights and invite new people with a link.", "Fertig!": "Done!", "Tipp: Schalte im Menü die Benachrichtigungen ein, dann erinnert dich WieselPlus, wenn du noch nicht geantwortet hast.": "Tip: turn on notifications in the menu and WieselPlus reminds you when you haven't replied yet.", "📖 Zur ausführlichen Anleitung": "📖 Open the full guide",
  // Plus-Menü, Verwalten
  'Neu': 'New', 'Extra-Termin': 'Extra event', 'Zusätzliches Training': 'Extra training', 'Training ausfallen lassen': 'Cancel a training', 'Aufgabe anlegen': 'Create task',
  'Extra-Termin anlegen': 'Create extra event', 'Trainingszeiten': 'Training times', 'Aufgaben & Dienste': 'Tasks & duties', 'Einladungslink': 'Invite link', 'Benachrichtigungen fürs Team': 'Team notifications',
  'Training anlegen': 'Create training', 'Datum': 'Date', 'Halle': 'Venue', 'Ort': 'Place', 'Titel': 'Title', 'Text': 'Text', 'Name': 'Name', 'Rolle': 'Role', 'Art': 'Type', 'Anzahl': 'Count', 'Termin': 'Event',
  'Wochentag': 'Weekday', 'gilt ab (optional)': 'valid from (optional)', 'gilt bis (optional)': 'valid until (optional)', 'Training hinzufügen': 'Add training', 'Von der Vereinsseite': 'From the club website',
  'Zusätzliche Trainings': 'Additional trainings', 'Vereinsseite': 'Club website', 'einmalig': 'one-off', 'jede Woche': 'every week', 'alle 2 Wochen': 'every 2 weeks', 'jeden Monat': 'every month',
  'Keine Trainings in den nächsten 6 Wochen.': 'No trainings in the next 6 weeks.',
  'Die nächsten 6 Wochen. Ein Tipp schaltet um, alle sehen den Termin dann als „fällt aus“.': 'The next 6 weeks. One tap toggles it; everyone then sees the training as “cancelled”.',
  'Einmaliges Training an einem bestimmten Tag. Zählt wie ein normales Training (auch in Statistik und Quoten). Wöchentliche Trainings legst du unter Verwalten → Trainingszeiten an.': 'A one-off training on a specific day. Counts like a normal training (also in stats and attendance rules). Weekly trainings are set under Manage → Training times.',
  'Wiederkehrende Trainings. Sie erscheinen automatisch jede Woche in den Terminen; einzelne Ausfälle markierst du direkt am Termin.': 'Recurring trainings. They appear every week; cancel single dates directly on the event.',
  '– ohne Termin (mit Frist) –': '– no event (with deadline) –', 'Frist (nur ohne Termin, optional)': 'Deadline (only without event, optional)',
  'Eine Aufgabe für einen bestimmten Termin oder ohne Termin mit Frist, direkt einer Person zugeordnet (oder frei, dann kann sich jemand eintragen). Die Person sieht sie oben in den Terminen und am Termin.': 'A task for a specific event or with a deadline, assigned to a person (or open, so someone can take it). The person sees it at the top of the events and on the event.',
  'Aufgaben ohne Termin': 'Tasks without an event', 'Wiederkehrende Dienste': 'Recurring duties', 'Keine. Neue legst du über + → Aufgabe an.': 'None. Create one via + → Task.',
  'Aufgaben, die bei bestimmten Terminen anfallen.': 'Tasks that come up at certain events.', 'Reihum verteilen': 'Rotate', 'Personen pro Termin': 'People per event',
  'alle Spiele': 'all games', 'Heimspiele': 'home games', 'Auswärtsspiele': 'away games', 'Trainings': 'trainings', 'Extras (für alle)': 'extras (for everyone)', 'Kampfgericht-Dienste': 'table official duties', 'automatisch bei jedem Kampfgericht-Dienst': 'automatically for every table official duty', 'Kampfgericht-Dienste haben keine automatische Aufgabe.': 'Table official duties have no automatic task.', 'Wieder einschalten': 'Turn back on',
  'Automatische Kampfgericht-Aufgabe ausschalten? Bereits eingetragene Personen bleiben gespeichert, werden aber nicht mehr angezeigt.': 'Turn off the automatic table official task? People already signed up stay saved but are no longer shown.', 'alle Termine': 'all events',
  'Keine freien Plätze in den nächsten Terminen.': 'No open spots in the next events.',
  // Extras
  'Neuer Extra-Termin': 'New extra event', 'Wiederholung': 'Repeat', 'Reihe endet am': 'Series ends on', 'Max. Teilnehmer': 'Max. participants', 'Info (optional)': 'Info (optional)',
  'Wer ist eingeladen und sieht den Termin?': 'Who is invited and can see the event?', 'alle Personen': 'everyone', 'nur ausgewählte Personen': 'selected people only',
  'Nur diese Personen (und Trainer) sehen den Termin.': 'Only these people (and coaches) see the event.', 'Extra-Termin löschen?': 'Delete extra event?',
  'Bitte mindestens eine Person auswählen.': 'Please select at least one person.', 'Bitte angeben, bis wann die Reihe läuft (nach dem Startdatum).': 'Please set when the series ends (after the start date).',
  // Kader
  '+ Mitglied': '+ Member', 'Neues Mitglied': 'New member', 'Mitglied bearbeiten': 'Edit member', 'Trikotnummer': 'Jersey number', 'Trikotnummer (optional)': 'Jersey number (optional)',
  'E-Mail für den Login (optional)': 'Login e-mail (optional)', 'darf das Team bearbeiten (Trainer-Rechte)': 'may edit the team (coach rights)', 'verwaltet die Mannschaftskasse (Kassenwart, braucht E-Mail)': 'manages the team fund (treasurer, needs e-mail)',
  'inaktiv (taucht nicht mehr in Listen auf, Statistik bleibt)': 'inactive (hidden from lists, stats stay)', 'Persönlicher Banner (optional, sieht nur diese Person)': 'Personal banner (optional, only this person sees it)',
  '… oder ein Erfolgsbalken als Banner': '… or a progress bar as banner', 'keiner': 'none', 'keine': 'none', 'Noch niemand im Kader.': 'Nobody in the squad yet.', 'Zugang': 'Access', '· per Link': '· via link',
  'Die E-Mail-Adresse sehen nur Trainer. Inaktive verlieren ihren Zugang.': 'Only coaches see the e-mail address. Inactive members lose access.',
  'Wer eine E-Mail-Adresse eingetragen hat, kann sich mit genau dieser Adresse anmelden (Google oder Passwort) und sieht dann dieses Team. Ohne E-Mail (z. B. Kinder) sagst du als Trainer für die Person zu oder ab.': 'Anyone with an e-mail address here can sign in with exactly that address (Google or password) and then sees this team. Without e-mail (e.g. kids) you reply for them as coach.',
  'Profilbild ändern': 'Change profile picture', 'Mein Profil': 'My profile', 'Gilt in allen deinen Teams. Trainer sehen die Änderung sofort im Kader.': 'Applies in all your teams. Coaches see the change right away in the squad.', 'Foto auswählen oder aufnehmen': 'Choose or take a photo', 'Das Bild sieht nur dein Team. Es wird verkleinert gespeichert.': 'Only your team sees the picture. It is stored downsized.',
  // Einladung
  'Link kopieren': 'Copy link', 'Per WhatsApp teilen': 'Share via WhatsApp', 'Neuen Link erzeugen': 'Create new link', 'Deaktivieren': 'Deactivate', '7 Tage gültig': 'valid 7 days', '30 Tage gültig': 'valid 30 days',
  'Gerade gibt es keinen gültigen Link.': 'There is no valid link right now.', 'Ein neuer Link ersetzt die alten. Wer schon beigetreten ist, bleibt im Team.': 'A new link replaces the old ones. Anyone who already joined stays in the team.',
  'Der Link gibt keine Trainerrechte und gilt nur für dieses Team.': 'The link gives no coach rights and only applies to this team.', 'abgelaufen': 'expired', 'Beitreten': 'Join', 'Dein Name': 'Your name',
  'Dieser Einladungslink ist abgelaufen oder wurde deaktiviert. Bitte den Trainer um einen neuen.': 'This invite link has expired or was deactivated. Ask the coach for a new one.',
  // Einladungsmails
  'Einladung erneut senden': 'Send invitation again', 'Einladungen schicken': 'Send invitations', 'Einladungsmail an diese Adresse schicken (mit Link zum Anmelden)': 'Send an invitation e-mail to this address (with a sign-in link)',
  '✉️ Einladungsmail wird gerade verschickt.': '✉️ Invitation e-mail is being sent.',
  '✓ Hat schon ein Konto, darum keine Einladungsmail nötig.': '✓ Already has an account, so no invitation e-mail needed.',
  '⚠️ Einladungsmail konnte nicht verschickt werden. Bitte die Adresse prüfen.': '⚠️ The invitation e-mail could not be sent. Please check the address.',
  'Einladungsmail geschickt': 'Invitation e-mail sent', 'hat ein Konto': 'has an account', 'Einladungsmail fehlgeschlagen': 'Invitation e-mail failed', 'Willkommen bei': 'Welcome to',
  '! Melde dich mit Google an oder erstelle ein Konto – mit der Adresse, an die die Einladung ging.': '! Sign in with Google or create an account, using the address the invitation was sent to.',
  '1 Person mit E-Mail hat noch keine Einladungsmail bekommen.': '1 person with an e-mail address has not received an invitation yet.',
  'Wähl ein Passwort für dein Konto:': 'Choose a password for your account:', 'Passwort gespeichert': 'Password saved', 'Fertig! Du wirst zu deinem Team weitergeleitet …': 'Done! Taking you to your team …',
  'Link abgelaufen': 'Link expired', 'Der Knopf aus der Einladung ist abgelaufen oder wurde schon benutzt. Wir schicken dir einen neuen Link an': 'The button in the invitation has expired or was already used. We will send a new link to', 'Neuen Link schicken': 'Send new link',
  'Neuer Link ist unterwegs – schau in dein Postfach.': 'A new link is on its way – check your inbox.', 'Oder in der App mit Google anmelden.': 'Or sign in with Google in the app.',
  'Für diese Adresse gibt es schon ein WieselPlus-Konto. Nimm den Knopf „Passwort festlegen“ aus der Einladungsmail oder „Passwort vergessen“.': 'There is already a WieselPlus account for this address. Use the “Set password” button from the invitation e-mail or “Forgot password”.',
  'Noch nicht per Mail eingeladen:': 'Not invited by e-mail yet:', 'Sie bekommen eine Mail mit Knopf zum Anmelden. Wer sich schon einmal bei WieselPlus angemeldet hat, bekommt keine.': 'They get an e-mail with a sign-in button. Anyone who has signed in to WieselPlus before gets none.', 'Einladung schicken': 'Send invitation', '· noch nicht eingeladen': '· not invited yet',
  // Kasse
  'Beitrag buchen': 'Charge fee', 'Strafenkatalog & Beitrag': 'Fines & fee', 'Strafenkatalog': 'Fines', 'eingezahlt': 'paid in', 'noch offen': 'still open', 'Personen mit offenem Betrag': 'people owing money',
  'Stand': 'Balance', 'dein Kassenstand': 'your balance', 'Deine Buchungen': 'Your entries', 'Buchungen': 'Entries', 'Noch keine Buchungen.': 'No entries yet.', 'Buchen': 'Add entry', 'Personenkreis': 'Invitees', 'Alle im Team': 'Everyone in the team', 'Nur ausgewählte Personen:': 'Only selected people:', '👥 Personenkreis: alle': '👥 Invitees: everyone', 'Kampfgericht': 'Table officials', 'Position': 'Position', 'Geburtstag': 'Birthday', 'Dein Banner oben bei den Terminen': 'Your banner above the events', 'wie das Team': 'same as team', 'noch keine Abzeichen': 'no badges yet', 'Konto löschen': 'Delete account', 'Dein Konto ist gelöscht.': 'Your account has been deleted.', 'Name, Nummer, Position und Geburtstag gelten in allen deinen Teams. Vom Geburtstag speichern wir nur Tag und Monat. Den Banner wählst du pro Team.': 'Name, number, position and birthday apply to all your teams. We only store day and month of your birthday. You choose the banner per team.', 'Konto wirklich löschen? Du verlässt damit alle deine Teams und kannst dich mit diesem Login nicht mehr anmelden. Deine bisherigen Zu- und Absagen bleiben in der Team-Statistik.': 'Really delete your account? You will leave all your teams and can no longer sign in with this login. Your past replies stay in the team statistics.', 'Deine Team-Daten sind gelöscht. Zum Löschen des Logins melde dich bitte einmal neu an und tippe dann nochmal auf „Konto löschen“.': 'Your team data has been deleted. To delete the login, please sign in again and tap “Delete account” once more.', 'Einstellungen': 'Settings', '＋ Buchen': '＋ Add entry', 'aus Katalog': 'from fines list',
  'Betrag in €': 'Amount in €', 'Betrag in € (0 = nur Aufgabe)': 'Amount in € (0 = task only)', 'Beitrag': 'Fee', 'Strafe': 'Fine', 'Sonstiges': 'Other', 'Zahlung': 'Payment', 'Gutschrift': 'Credit',
  'ausgeglichen': 'settled', 'Für alle Ausgewählten buchen': 'Book for everyone selected', 'Für wen?': 'For whom?', 'Beitrag in €': 'Fee in €', 'Beitrag gilt': 'Fee applies', 'pro Monat': 'per month',
  'Zahlungsinfo für alle (z. B. PayPal oder Kontoverbindung)': 'Payment info for everyone (e.g. PayPal or bank details)', 'Noch keine Strafen.': 'No fines yet.', 'Noch kein Strafenkatalog hinterlegt.': 'No fines list yet.',
  'Folge-Aufgabe (optional)': 'Follow-up task (optional)', 'Aufgabe fällig': 'Task due', 'Frist in Tagen (bei „ohne Termin“)': 'Deadline in days (for “no event”)',
  'beim nächsten Training': 'at the next training', 'beim nächsten Spiel': 'at the next game', 'beim nächsten Termin': 'at the next event', 'ohne Termin, mit Frist': 'no event, with deadline',
  'Nur du (als Trainer oder Kassenwart) siehst alle Konten. Alle anderen sehen nur ihr eigenes.': 'Only you (as coach or treasurer) see all accounts. Everyone else only sees their own.',
  'Bitte einen Betrag größer 0 eingeben.': 'Please enter an amount greater than 0.', 'Bitte einen Betrag oder eine Folge-Aufgabe angeben.': 'Please enter an amount or a follow-up task.',
  'Buchung löschen?': 'Delete entry?', 'Beitrag bitte als Betrag, z. B. 10,00.': 'Please enter the fee as an amount, e.g. 10.00.',
  // Erfolge
  'Team-Erfolge': 'Team achievements', 'Deine Erfolge': 'Your achievements', 'Abzeichen anpassen': 'Edit badges', 'Abzeichen im Team': 'Badges in the team', 'Manuelle Abzeichen vergeben': 'Award manual badges',
  'Vergeben': 'Award', '+ Manuelles Abzeichen': '+ Manual badge', '+ Team-Ziel': '+ Team goal', 'Trainings in Folge zugesagt': 'trainings in a row confirmed', 'Längste Serien gerade': 'Longest current streaks',
  'Neues Abzeichen': 'New badge', 'Symbol (Emoji)': 'Symbol (emoji)', 'Bedingung': 'Condition', 'Abzeichen hinzufügen': 'Add badge', 'Standard wiederherstellen': 'Restore defaults', 'Einschalten': 'Turn on', 'Ausschalten': 'Turn off',
  'Für jede Person': 'Per person', 'Für das ganze Team': 'For the whole team', 'zurücknehmen': 'undo', '✓ abhaken': '✓ tick off', 'geschafft! ✓': 'done! ✓', 'noch nicht': 'not yet', 'noch nicht erreicht': 'not reached yet',
  'Noch kein manuelles Abzeichen. Lege eins an (z. B. „MVP des Spiels“) und vergib es dann hier an einzelne Spieler.': 'No manual badge yet. Create one (e.g. “MVP of the game”) and award it here to players.',
  'Team-Banner oben bei den Terminen (für alle ohne eigenen Banner)': 'Team banner above the events (for everyone without their own banner)',
  'Heiß gelaufen': 'On fire', 'Nicht zu stoppen': 'Unstoppable', 'Trainingsfleißig': 'Hard worker', 'Hallen-Inventar': 'Gym furniture', 'Matchday': 'Matchday', 'Dauerbrenner': 'Evergreen', 'Teamplayer': 'Team player', 'Mannschaftsdienst': 'Team service', 'Immer bereit': 'Always ready',
  'Preise': 'Prizes', 'Preis': 'Prize', 'Preis hinzufügen': 'Add prize', 'Noch keine Preise.': 'No prizes yet.', 'Noch hat niemand ihn erreicht.': 'Nobody has reached it yet.', 'erreicht! Der Trainer vergibt ihn.': 'reached! The coach awards it.',
  'Gutschrift in der Kasse (optional, €)': 'Credit in the team fund (optional, €)', '… bzw. Abzeichen': '… or badge',
  'Wer einen Preis erreicht, siehst du unter Statistik und vergibst ihn dort. Mit Gutschrift wird der Betrag beim Vergeben automatisch im Kassenkonto gutgeschrieben.': 'You see who reached a prize under Stats and award it there. With a credit, the amount is added to their fund account automatically.',
  // Statistik / Quoten
  'Zusagequote': 'Attendance rate', 'Ø Zusagen pro Termin': 'Ø yes per event', 'Zu- und Absagen': 'Replies', 'Regeln': 'Rules', 'Regeln für die Anwesenheitsquote': 'Attendance rules', 'Regel hinzufügen': 'Add rule',
  'Langfristig': 'Long-term', 'Kurzfristig': 'Short-term', 'mindestens (%)': 'at least (%)', 'mindestens … %': 'at least … %', 'mindestens einmal da': 'at least once present', 'in den letzten … Wochen': 'in the last … weeks', 'in den letzten … Wochen (0 = Saison)': 'in the last … weeks (0 = season)',
  '(optional, muss zusätzlich erfüllt sein)': '(optional, must also be met)', 'erfüllt ✓': 'met ✓', 'nicht erfüllt ✗': 'not met ✗', 'Noch keine Regeln.': 'No rules yet.', 'Zeitraum': 'Period', 'Person': 'Person', 'alle': 'all',
  'letzte Woche': 'last week', 'letzte 4 Wochen': 'last 4 weeks', 'letzte 30 Tage': 'last 30 days', 'nächste 30 Tage': 'next 30 days', '± 30 Tage': '± 30 days', 'Saison': 'season', 'frei wählen': 'custom',
  'Oben langfristig, darunter kurzfristig. Spieler sehen hier nur ihre eigene Quote.': 'Long-term on top, short-term below. Players only see their own rate here.',
  // Menü, Login, Push, Kalender, App
  'Benachrichtigungen': 'Notifications', 'Kalender abonnieren': 'Subscribe to calendar', 'Als App installieren': 'Install as app', 'Abmelden': 'Sign out', 'Hilfe': 'Help', 'Kalender-Abo ✓': 'Calendar subscription ✓', 'Profil ›': 'Profile ›', '‹ Kasse': '‹ Team fund', 'alles ausgeglichen': 'all settled', 'Strafenkatalog und Beitrag': 'Fines and fee', 'dein Stand:': 'your balance:', 'Verein, Kasse und Erfolge': 'Club, team fund and achievements', 'Hier findest du die Mannschaftskasse mit deinem Kassenstand, deine Abzeichen, Serien und Preise – plus Links zum Spielplan und zur Vereinsseite.': 'Here you find the team fund with your balance, your badges, streaks and prizes – plus links to the schedule and the club website.', 'Konto': 'Account', 'Benachrichtigungen, Kalender-Abo, Sprache und Abmelden findest du im Menü.': 'Notifications, calendar subscription, language and sign out are in the menu.', 'Sprache': 'Language',
  'Anmelden': 'Sign in', 'Mit Google anmelden': 'Sign in with Google', 'oder mit E-Mail': 'or with e-mail', 'Passwort vergessen': 'Forgot password', 'Konto erstellen': 'Create account', 'E-Mail bestätigen': 'Confirm e-mail',
  'Ich habe bestätigt': 'I have confirmed', 'Link nochmal schicken': 'Send link again', 'Link zum Zurücksetzen ist unterwegs.': 'The reset link is on its way.', 'Ungültige E-Mail-Adresse.': 'Invalid e-mail address.',
  'Zu viele Versuche – bitte kurz warten.': 'Too many attempts – please wait a moment.', 'Noch nicht bestätigt – bitte den Link in der E-Mail anklicken.': 'Not confirmed yet – please click the link in the e-mail.',
  'SR-Quittung 🚧': 'Referee receipt 🚧', 'im Aufbau · für Heimspiele (Trainer)': 'under construction · for home games (coach)', 'SR-Quittung (im Aufbau 🚧)': 'Referee receipt (under construction 🚧)',
  'Nimm die E-Mail-Adresse, die dein Trainer im Kader eingetragen hat.': 'Use the e-mail address your coach entered in the squad.',
  'WieselPlus hat eine neue Adresse:': 'WieselPlus has a new address:', '. Bitte melde dich hier einmal neu an. Hast du WieselPlus auf dem Startbildschirm? Dann lösch das alte Symbol und leg die App von app.wieselplus.de neu an. Kalender-Abos laufen einfach weiter.': '. Please sign in here once again. Do you have WieselPlus on your home screen? Delete the old icon and add the app again from app.wieselplus.de. Calendar subscriptions keep working.',
  'Auf diesem Gerät aktiv.': 'Active on this device.', 'Auf diesem Gerät noch aus.': 'Off on this device.', 'Gilt für alle deine Teams.': 'Applies to all your teams.', 'Benachrichtigungen aktivieren': 'Turn on notifications', 'Auf diesem Gerät ausschalten': 'Turn off on this device',
  'Erinnerung, wenn du vor einem Termin noch nicht geantwortet hast': 'Reminder if you have not replied before an event', 'Termin fällt aus': 'Event cancelled', 'Dir wurde eine Aufgabe zugeteilt': 'You were given a task',
  'Wird gespeichert …': 'Saving …', '✓ Gespeichert. Zur Probe kommt gleich eine Test-Benachrichtigung.': '✓ Saved. A test notification is on its way.', 'Benachrichtigungen sind auf diesem Gerät aktiv ✓': 'Notifications are on for this device ✓',
  'Dieser Browser kann keine Benachrichtigungen empfangen.': 'This browser cannot receive notifications.', 'iPhone: nur in der installierten App (Teilen → Zum Home-Bildschirm).': 'iPhone: only in the installed app (Share → Add to Home Screen).',
  'Benachrichtigungen sind für WieselPlus im Browser blockiert. Bitte in den Browser- bzw. Handy-Einstellungen erlauben.': 'Notifications are blocked for WieselPlus. Please allow them in your browser or phone settings.',
  'Erinnerung an offene Antworten': 'Reminder for missing replies', 'Aufgabe zugeteilt': 'Task assigned', 'Aufgabe aus Strafe (Text)': 'Task from a fine (text)', 'Erinnerung': 'Reminder', 'zweite Erinnerung': 'second reminder',
  'Eigene Texte (leer = Standard). Platzhalter: {team} {termin} {wann} {aufgabe} {grund}': 'Custom texts (empty = default). Placeholders: {team} {termin} {wann} {aufgabe} {grund}',
  'Adresse kopieren': 'Copy address', 'Google Kalender:': 'Google Calendar:', 'iPhone/Mac:': 'iPhone/Mac:', 'Knopf oben antippen und „Abonnieren“ bestätigen.': 'tap the button above and confirm “Subscribe”.',
  'am Computer unter „Weitere Kalender → Per URL“ diese Adresse einfügen:': 'on a computer, add this address under “Other calendars → From URL”:',
  'Enthält nur die öffentlichen Termine des Teams, keine Zu-/Absagen und keine Extras. Ausgefallene Trainings siehst du nur hier in der App. Kalender-Apps holen Änderungen meist alle paar Stunden.': 'Contains only the public team events, no replies and no extras. Cancelled trainings only show here in the app. Calendar apps usually fetch changes every few hours.',
  'Danach startet WieselPlus wie eine App vom Startbildschirm, ohne Browserleiste.': 'Then WieselPlus starts like an app from your home screen, without browser bar.',
  'Am Computer geht das in Chrome oder Edge über das Installations-Symbol in der Adressleiste.': 'On a computer, use the install icon in the address bar in Chrome or Edge.',
  'Spieldaten automatisch von basketball-bund.net.': 'Game data automatically from basketball-bund.net.', 'Mit + und − zählst du, wie oft jemand es bekommen hat.': 'Use + and − to count how often someone got it.',
  'Wird täglich automatisch von': 'Taken over daily from', 'übernommen. Ändern bitte dort.': '. Please change it there.', 'der Teamseite': 'the team page',
  'Weitere Termine laden': 'Load more events', 'Aufgaben, die regelmäßig anfallen (z. B. bei jedem Heimspiel), richtest du unter „Aufgaben & Dienste“ ein, dort auch „Reihum verteilen“.': 'Recurring tasks (e.g. at every home game) are set up under “Tasks & duties”, including “Rotate”.',
  '„Reihum verteilen“ besetzt die freien Plätze der nächsten 10 Termine nacheinander mit allen aktiven Spielern und überspringt, wer für den Termin abgesagt hat.': '“Rotate” fills the open spots of the next 10 events with all active players in turn and skips anyone who declined.',
  'Gilt für alle Termine im Zeitraum, die schon im Plan stehen. Einzelne Termine kannst du danach wieder ändern.': 'Applies to all events in the period that are already scheduled. You can change single events afterwards.',
  'Antwort': 'Reply', 'nur Spiele': 'games only', 'nur Trainings': 'trainings only', 'nur Extras': 'extras only', 'Im gewählten Zeitraum gibt es keine Termine.': 'There are no events in the chosen period.',
  'Deine Anwesenheit erfüllt die Regel': 'Your attendance does not meet the rule', 'gerade nicht.': 'right now.', 'Ziel: mindestens (Anzahl, % oder Tage; bei „manuell“: wie oft vergeben/gezählt)': 'Target: at least (count, % or days; for “manual”: how often awarded/counted)',

  // Nachträge aus dem Durchlauf aller Seiten
  'Zeitraum wählen.': 'Choose a period.', 'Noch keine.': 'None yet.', 'Spiel': 'Game', 'keine Antwort': 'no reply', 'Co-Trainer': 'Assistant coach', 'Halle': 'Venue', '↻ Reihe': '↻ series', 'Reihe': 'series', 'zählt': 'counts',
  'Bei einer Reihe gelten Änderungen für alle Termine; einzelne Termine sagst du direkt am Termin ab. Frist und Höchstzahl gelten für Spieler, Trainer können weiter für alle eintragen.': 'For a series, changes apply to all dates; cancel single dates on the event. Deadline and max. apply to players; coaches can still reply for everyone.',
  'Aufgaben, die bei bestimmten Terminen anfallen. Spieler sehen sie am Termin und können sich selbst eintragen; du kannst sie auch reihum verteilen.': 'Tasks that come up at certain events. Players see them on the event and can sign up; you can also rotate them.',
  'Wer den Link öffnet, meldet sich an (Google oder E-Mail), gibt seinen Namen ein und steht dann als Spieler im Kader von': 'Whoever opens the link signs in (Google or e-mail), enters their name and is then a player in the squad of',
  '. Der Link gibt keine Trainerrechte und gilt nur für dieses Team.': '. The link gives no coach rights and only applies to this team.',
  'Trainings in Folge zugesagt (Rekord)': 'trainings confirmed in a row (record)', 'Trainings in Folge zugesagt (aktuell)': 'trainings confirmed in a row (current)', 'Trainings zugesagt in der Saison': 'trainings confirmed this season',
  'Spiele zugesagt in der Saison': 'games confirmed this season', 'Termine insgesamt zugesagt': 'events confirmed in total', 'Trainingsquote der letzten 4 Wochen': 'training rate of the last 4 weeks', 'Aufgaben erledigt': 'tasks done',
  'alle Termine der nächsten Tage beantwortet': 'replied to all events of the next days', 'manuell vom Trainer vergeben (wie oft nötig)': 'awarded manually by the coach (how often)', 'manuell vom Trainer gezählt / abgehakt': 'counted / ticked off manually by the coach',
  'TEAM: Trainingsquote aller Spieler, letzte 4 Wochen': 'TEAM: training rate of all players, last 4 weeks', 'TEAM: Siege in Folge': 'TEAM: wins in a row', 'TEAM: manuell vom Trainer gezählt / abgehakt': 'TEAM: counted / ticked off by the coach',
  'Siege in Folge': 'wins in a row', 'Trainingsquote aller Spieler, letzte 4 Wochen': 'training rate of all players, last 4 weeks',
  'Alles wird aus den Zusagen und erledigten Aufgaben berechnet.': 'Everything is calculated from replies and completed tasks.', 'Neues Team-Ziel (Trainer hakt ab)': 'New team goal (coach ticks off)', 'Neues manuelles Abzeichen': 'New manual badge',
  'Trainings in Folge (mind.)': 'trainings in a row (min.)', 'Trainings zugesagt in der Saison (mind.)': 'trainings confirmed this season (min.)', 'Abzeichen erreicht': 'badge reached', 'die meisten Trainingszusagen der Saison': 'most training replies this season',
  'Noch keine Preise. Lege z. B. „Kiste Wasser für 10 Trainings in Folge“ oder „5 € Gutschrift für die meisten Trainings der Saison“ fest.': 'No prizes yet. Set e.g. “crate of water for 10 trainings in a row” or “€5 credit for most trainings this season”.',
  'Noch keine Regeln. Lege z. B. „Spielberechtigung: mind. 50 % der letzten 6 Wochen und mind. 1× in der letzten Woche“ an.': 'No rules yet. Create e.g. “Eligible to play: min. 50 % of the last 6 weeks and at least once last week”.',
  'So vergleichst du lang- und kurzfristige Anwesenheit, z. B. mind. 50 % der letzten 6 Wochen und mind. 1× in der letzten Woche. Gezählt wird, wer zugesagt hat, bei vergangenen, nicht ausgefallenen Terminen. Jeder Spieler sieht seine eigene Quote unter „Statistik“, du siehst alle.': 'This compares long- and short-term attendance, e.g. min. 50 % of the last 6 weeks and at least once last week. It counts who replied yes for past, not cancelled events. Each player sees their own rate under “Stats”, you see everyone.',
  'Saison': 'season', 'letzte Woche': 'last week', 'Trainings': 'trainings', 'Termine insgesamt': 'events', 'Spieltag': 'Matchday', 'Ergebnis': 'Result', 'Ort / Halle': 'Venue',
  'PH:z. B. Wiesenstraße': 'e.g. Main Street gym', 'z. B. Wiesenstraße': 'e.g. Main Street gym', 'z. B. komme 15 Min. später, krank, bringe Bälle mit': 'e.g. 15 min late, sick, bringing balls',
  'z. B. Danke fürs Trikotwaschen!': 'e.g. Thanks for washing the jerseys!', 'z. B. zu spät zum Training': 'e.g. late for training', 'z. B. Bälle aufpumpen, Trikots waschen': 'e.g. pump up balls, wash jerseys',
  'z. B. bar bezahlt, zu spät zum Training': 'e.g. paid cash, late for training', 'z. B. Frühaufsteher': 'e.g. Early bird', 'z. B. Kiste Wasser, Trikot mit Wunschnummer': 'e.g. crate of water, jersey with your number',
  'z. B. Ball-Netz mitbringen': 'e.g. bring the ball net', 'z. B. Trikots waschen': 'e.g. wash jerseys', 'z. B. Teamabend': 'e.g. team night', 'z. B. 2,00': 'e.g. 2.00', '5,00': '5.00', '2,00': '2.00',

  // Nachträge (zweiter Durchlauf)
  'Anwesenheitsquote': 'Attendance rate', 'Beitrag für alle': 'Fee for everyone', 'Bestätigen.': 'Confirm.', 'Betreuer': 'Team manager', 'Altes Extra': 'Old extra',
  'Admins sehen und bearbeiten alle Teams. Für ein einzelnes Team reicht es, die Person dort im Kader mit Trainer-Rechten einzutragen (oder per Trainer-Link).': 'Admins see and edit all teams. For a single team it is enough to add the person to that squad with coach rights (or via a coach link).',
  'Das Profilbild stellst du innerhalb eines Teams ein (Menü → Mein Profil).': 'Set your profile picture inside a team (Menu → My profile).',
  'Du bist selbst in keinem Team eingetragen – als Admin siehst du unten alle Teams.': 'You are not in any team yourself – as admin you see all teams below.',
  'Im Browser-Menü (⋮ oben rechts in Chrome)': 'In the browser menu (⋮ top right in Chrome) choose', 'App installieren': 'Install app', 'Zum Startbildschirm hinzufügen': 'Add to home screen', 'wählen.': '.',
  '„App installieren“': '“Install app”', '„Zum Startbildschirm hinzufügen“': '“Add to home screen”', '„Zum Home-Bildschirm“': '“Add to Home Screen”', 'wählen und „Hinzufügen“.': 'and tap “Add”.',
  'Diese Seite in': 'Open this page in', 'öffnen.': '.', 'Unten auf das': 'Tap the', 'Teilen-Symbol': 'Share icon', '(Quadrat mit Pfeil nach oben) tippen.': '(square with arrow up) at the bottom.', 'Safari': 'Safari',
  'Liga': 'League', 'Wann': 'When', 'Wo': 'Where', 'Status': 'Status', 'Stand:': 'Balance:', 'Quote:': 'Rate:', 'kurzfristig:': 'short-term:', 'langfristig:': 'long-term:', 'beantwortet': 'replied',
  'ganzes Team': 'whole team', 'ganze Saison': 'whole season', 'Preise festlegen': 'Set prizes', 'WieselPlus als App': 'WieselPlus as an app', 'Fahrdienst': 'Car pool',
  'Spiele, Trainingszeiten und Kampfgericht-Dienste von': 'Games, training times and table official duties from', 'automatisch im Handy- oder Computer-Kalender.': 'automatically in your phone or computer calendar.',
  'Tippe auf einen Namen für Konto und Buchungen. Nur du (als Trainer oder Kassenwart) siehst alle Konten, alle anderen nur ihr eigenes.': 'Tap a name for account and entries. Only you (as coach or treasurer) see all accounts, everyone else only their own.',
  'unbegrenzt': 'unlimited', 'z. B. 5,00': 'e.g. 5.00', 'z. B. Spielberechtigung, Startformation': 'e.g. eligible to play, starting five', 'z. B. Teamabend, Turnier, Athletiktraining': 'e.g. team night, tournament, conditioning',
  'z. B. Urlaub': 'e.g. holiday', 'z. B. name@gmail.com': 'e.g. name@gmail.com', 'Spielberechtigung': 'Eligible to play', 'Startformation': 'Starting five',
  'Trainings': 'trainings', 'Termine': 'Events', 'Spielen': 'games',

  'Entfernen nimmt der Person sofort den Zugang zum Team. Ihre bisherigen Zu-/Absagen bleiben gespeichert, tauchen aber in Listen nicht mehr auf. Wer nur pausiert, besser „inaktiv“ setzen.': 'Removing takes away the person’s access right away. Their past replies stay stored but no longer show in lists. For a break, better set them “inactive”.',
  '– wählen –': '– choose –', 'Strafe': 'Fine',
  // Standardzusage und MVP-Abstimmung
  'Saisonstart, Zusagen & Fristen': 'Season start, replies & deadlines', 'Saisonstart, Zusagen &amp; Fristen': 'Season start, replies & deadlines', 'Saisonstart': 'Season start',
  'Ab diesem Tag zählen Anwesenheitsquote, Statistik „ganze Saison“, Abzeichen, Serien, Preise und der Trend im Kader. Ohne eigene Einstellung gilt der 18.08.': 'From this day on, attendance rate, “whole season” statistics, badges, streaks, prizes and the squad trend are counted. Without your own setting, 18 Aug applies.',
  'Zusagen & Fristen': 'Replies & deadlines', 'Zusagen &amp; Fristen': 'Replies & deadlines', 'Standardzusage fürs Training:': 'Default yes for training:', 'Trainings gelten als zugesagt, bis jemand absagt': 'trainings count as yes until someone declines',
  'automatisch zugesagt – sag ab, wenn du nicht kannst': 'automatically yes – decline if you can’t make it', 'Automatisch zugesagt (Standardzusage im Team). Sag ab, wenn du nicht kannst.': 'Automatically yes (team default). Decline if you can’t make it.',
  '· automatisch': '· automatic', 'Standard (Zusage)': 'Default (yes)', 'Standardzusage: Trainings ohne Antwort zählen als Zusage.': 'Default yes: trainings without a reply count as yes.',
  'MVP-Abstimmung': 'MVP vote', 'Abstimmen': 'Vote', '🏅 Jetzt abstimmen': '🏅 Vote now', '🏅 MVP wählen': '🏅 Vote MVP', 'Wählen': 'Pick', 'MVP des Spiels': 'MVP of the game', 'MVP des Trainings': 'MVP of the training',
  'MVP-Titel': 'MVP titles', '🏅 Spiele': '🏅 Games', '⭐ Trainings': '⭐ Trainings', 'Im gewählten Zeitraum noch kein MVP.': 'No MVP in this period yet.', 'Keine Stimmen abgegeben.': 'No votes cast.',
  'Abstimmen kann, wer zugesagt hat.': 'Everyone who said yes can vote.', 'nach Spielen abstimmen': 'vote after games', 'nach Trainings abstimmen (eigenes Abzeichen „Trainings-MVP“)': 'vote after trainings (own badge “Training MVP”)',
  'Außer dir hat niemand zugesagt.': 'Nobody else said yes.', 'MVP-Abstimmung startet': 'MVP vote starts', 'MVP steht fest': 'MVP decided', 'Trainings-MVP': 'Training MVP',
  'MVP-Abstimmung startet und MVP steht fest (wenn du zugesagt hattest)': 'MVP vote starts and MVP is decided (if you said yes)', 'MVP-Titel bei Spielen (mind.)': 'MVP titles in games (min.)', 'MVP-Titel bei Trainings (mind.)': 'MVP titles in trainings (min.)',
  'MVP eines Spiels (Abstimmung)': 'MVP of a game (vote)', 'MVP eines Trainings (Abstimmung)': 'MVP of a training (vote)',
  // Konto-Seite (Links aus den E-Mails)
  'WieselPlus – Konto': 'WieselPlus – Account', 'Einen Moment …': 'One moment …', 'Der Link wird geprüft.': 'Checking the link.', 'Zur App': 'Open the app',
  'Kein gültiger Link': 'Invalid link', 'Diese Seite öffnet sich über die Links aus den WieselPlus-E-Mails.': 'This page opens from the links in WieselPlus e-mails.', 'Diesen Link kennt WieselPlus nicht.': 'WieselPlus does not know this link.',
  'Das hat nicht geklappt': 'That did not work', 'Der Link ist abgelaufen. Bitte in der App einen neuen anfordern.': 'The link has expired. Please request a new one in the app.',
  'Der Link wurde schon benutzt oder ist ungültig. Bitte in der App einen neuen anfordern.': 'The link was already used or is invalid. Please request a new one in the app.',
  'Dieses Konto ist gesperrt.': 'This account is disabled.', 'Zu diesem Link gibt es kein Konto mehr.': 'There is no account for this link any more.', 'Keine Verbindung – bitte später nochmal versuchen.': 'No connection – please try again later.',
  'Neues Passwort': 'New password', 'Für dein WieselPlus-Konto:': 'For your WieselPlus account:', 'Neues Passwort (mind. 6 Zeichen)': 'New password (min. 6 characters)', 'Passwort wiederholen': 'Repeat password',
  'Passwort speichern': 'Save password', 'Die beiden Passwörter sind nicht gleich.': 'The two passwords do not match.', 'Passwort geändert': 'Password changed',
  'Fertig – du kannst WieselPlus jetzt mit dem neuen Passwort benutzen.': 'Done – you can now use WieselPlus with your new password.',
  'E-Mail bestätigt': 'E-mail confirmed', 'Danke! Deine E-Mail-Adresse ist bestätigt.': 'Thanks! Your e-mail address is confirmed.',
  'E-Mail geändert': 'E-mail changed', 'Deine Login-E-Mail ist jetzt': 'Your login e-mail is now', '. Bitte melde dich damit neu an.': '. Please sign in again with it.',
  'E-Mail zurückgesetzt': 'E-mail restored', 'Deine Login-E-Mail ist wieder': 'Your login e-mail is back to', 'Warst du das nicht? Dann setz zur Sicherheit gleich dein Passwort neu.': 'Was that not you? Then reset your password right away to be safe.',
  'Passwort zurücksetzen': 'Reset password', 'Passwort zu kurz (mind. 6 Zeichen).': 'Password too short (min. 6 characters).',
};
const MUSTER = [
  [/^(.+) bis (.+) · (\d+) Termine?$/, '$1 to $2 · $3 events'], [/^Strafe: (.+)$/, 'Fine: $1'],
  [/^Gibt Trainer-Rechte für (.+)\. Gilt 48 Stunden und nur für eine Person: Nach dem ersten Beitritt ist der Link verbraucht\.$/, 'Gives coach rights for $1. Valid 48 hours and for one person only: after the first join the link is used up.'],
  [/^Trainer-Link, gültig bis (.+)$/, 'Coach link, valid until $1'], [/^Gültig bis (.+)$/, 'Valid until $1'],
  [/^✉️ Einladungsmail gesendet am (.+)$/, '✉️ Invitation e-mail sent on $1'], [/^(\d+) Personen mit E-Mail haben noch keine Einladungsmail bekommen\.$/, '$1 people with an e-mail address have not received an invitation yet.'],
  [/^(\d+) Einladungen schicken$/, 'Send $1 invitations'], [/^(\d+) Einladungsmails verschicken\? Wer schon ein WieselPlus-Konto hat, bekommt keine\.$/, 'Send $1 invitation e-mails? Anyone who already has a WieselPlus account gets none.'],
  [/^(\d+) aktiv$/, '$1 active'], [/^(\d+) Zusagen$/, '$1 yes'], [/^(\d+) Absagen$/, '$1 no'], [/^(\d+) vielleicht$/, '$1 maybe'], [/^(\d+) offen$/, '$1 open'],
  [/^(\d+) von (\d+) belegt$/, '$1 of $2 taken'], [/^1 Tag vorher$/, '1 day before'], [/^(\d+) Std\. vorher$/, '$1 h before'], [/^(\d+) Tage vorher$/, '$1 days before'], [/^1 Woche vorher$/, '1 week before'], [/^(\d+) Wochen vorher$/, '$1 weeks before'],
  [/^Keine Antwort \((\d+)\)$/, 'No reply ($1)'], [/^Zusagen \((\d+)\)$/, 'Yes ($1)'], [/^Absagen \((\d+)\)$/, 'No ($1)'], [/^Vielleicht \((\d+)\)$/, 'Maybe ($1)'],
  [/^Beitrag: (.+) pro Monat$/, 'Fee: $1 per month'], [/^Beitrag: (.+)$/, 'Fee: $1'], [/^jede Woche bis (.+)$/, 'every week until $1'], [/^alle 2 Wochen bis (.+)$/, 'every 2 weeks until $1'], [/^jeden Monat bis (.+)$/, 'every month until $1'],
  [/^\+ (mind\..+)$/, (m, r) => '+ ' + tr(r).trim()], [/^ganze Saison$/, 'whole season'], [/^(\d+) frei$/, '$1 open'], [/^(\d+)\/(\d+) Plätze$/, '$1/$2 spots'], [/^Frist (.+)$/, 'Deadline $1'], [/^bis (\d\d:\d\d)$/, 'until $1'], [/^bis (.+)$/, 'until $1'],
  [/^(\d+) von (\d+)( %)?$/, '$1 of $2$3'], [/^(\d+) Trainings in Folge zugesagt$/, '$1 trainings in a row'], [/^(\d+) Spiele zugesagt in der Saison$/, '$1 games confirmed this season'],
  [/^(\d+) Trainings zugesagt in der Saison$/, '$1 trainings confirmed this season'], [/^(\d+) Aufgaben erledigt$/, '$1 tasks done'], [/^mind\. (\d+) % Trainingsquote \(4 Wochen\)$/, 'min. $1 % training rate (4 weeks)'],
  [/^alle Termine der nächsten (\d+) Tage beantwortet$/, 'replied to all events of the next $1 days'], [/^(\d+)× vom Trainer gezählt$/, '$1× counted by the coach'], [/^Team-Ziel: (\d+)× vom Trainer gezählt$/, 'Team goal: $1× counted by the coach'],
  [/^ganzes Team mind\. (\d+) % Trainingsquote \(4 Wochen\)$/, 'whole team min. $1 % training rate (4 weeks)'], [/^(\d+) Siege in Folge$/, '$1 wins in a row'], [/^Rekord (\d+)$/, 'record $1'],
  [/^(.+) offen$/, '$1 owed'], [/^(.+) Guthaben$/, '$1 credit'], [/^(\d+) Termine? betroffen\.$/, '$1 event(s) affected.'], [/^Weitere Termine laden \(bis (.+)\)$/, 'Load more events (until $1)'],
  [/^Wer war MVP beim (Spiel|Training) (.+)\?$/, (m, a, x) => `Who was MVP at the ${a === 'Spiel' ? 'game' : 'training'} ${x}?`], [/^Abstimmen bis (.+) Uhr · geheim$/, 'Vote until $1 · secret'],
  [/^Läuft bis (.+) Uhr · (\d+) von (\d+) haben abgestimmt\.$/, 'Open until $1 · $2 of $3 have voted.'], [/^· (\d+) von (\d+) Stimmen$/, '· $1 of $2 votes'], [/^(\d+) Stimmen?$/, '$1 vote(s)'],
  [/^einmal MVP eines (Spiels|Trainings) \(Abstimmung\)$/, (m, a) => `once MVP of a ${a === 'Spiels' ? 'game' : 'training'} (vote)`], [/^(\d+)× MVP eines (Spiels|Trainings)( \(Abstimmung\))?$/, (m, n, a) => `${n}× MVP of a ${a === 'Spiels' ? 'game' : 'training'}`],
  [/^Keine Termine in den nächsten (\d+) Wochen\.$/, 'No events in the next $1 weeks.'], [/^(\d+) Std\. vorher$/, '$1 h before'], [/^(\d+) Plätze verteilt\.$/, '$1 spots assigned.'],
  [/^Aufgabe zugeteilt: (.+)$/, 'Task assigned: $1'], [/^Aufgabe „(.+)“ für (.+) am (.+) angelegt\.$/, 'Task “$1” created for $2 on $3.'], [/^Training · $/, 'Training · '], [/^Trainer · $/, 'Coach · '],
  [/^(.+) vergeben$/, 'Award $1'], [/^👥 Personenkreis \((\d+)\)$/, '👥 Invitees ($1)'], [/^(.+)\. Wer ist eingeladen\? Nur diese Personen können zu- oder absagen, werden in der Statistik gezählt und bekommen Erinnerungen\.$/, (m, a) => a + '. Who is invited? Only these people can reply, are counted in the statistics and get reminders.'], [/^KG: (.+)$/, 'Table officials: $1'], [/^noch offen$/, 'still open'], [/^🎂 Heute hat (.+) Geburtstag!$/, '🎂 Today is $1’s birthday!'], [/^(\d+) von (\d+) · 🔥 (\d+) in Folge ›$/, '$1 of $2 · 🔥 $3 in a row ›'], [/^(\d+) von (\d+) ›$/, '$1 of $2 ›'], [/^Angemeldet als (.+)$/, 'Signed in as $1'], [/^(\d+)× vom Trainer gezählt\. Mit \+ und − zählst du, wie oft jemand es bekommen hat\. Das Abzeichen ist erreicht bei (\d+)×; die Zahl änderst du unter „Abzeichen anpassen“\.$/, '$1× counted by the coach. Use + and − to count how often someone got it. The badge is reached at $2×; change the number under “Edit badges”.'], [/^Kasse: (.+)$/, 'Fund: $1'], [/^Spiele Stand (.+)$/, 'Games as of $1'], [/^heute$/, 'today'], [/^ · heute$/, ' · today'],
  [/^(\d+) von (\d+) (Trainings|Terminen|Spielen) zugesagt(.*)$/, (m, a, b, c, r) => `${a} of ${b} ${{ Trainings: 'trainings', Terminen: 'events', Spielen: 'games' }[c]} confirmed${r.replace(', nötig', ', needed')}`],
  [/^Dazu wird die Aufgabe „(.+)“ (.+) zugeteilt\.$/, (m, a, w) => `The task “${a}” will also be assigned ${W[w] || w}.`],
  [/^Gilt für alle in (.+)\. Jede Person kann einzelne Arten zusätzlich für sich abschalten\.$/, 'Applies to everyone in $1. Each person can also turn off single types for themselves.'],
  [/^(\d+)\/(\d+) Plätze – voll$/, '$1/$2 spots – full'], [/^(\d+) Personen$/, '$1 people'], [/^(\d+) Pers\.$/, '$1 ppl.'],
  [/^mind\. (\d+) % (.+)$/, (m, a, r) => `min. ${a} % ${tr(r).trim()}`], [/^mind\. 1× (.+)$/, (m, r) => `at least once ${tr(r).trim()}`], [/^letzte (\d+) Wochen$/, 'last $1 weeks'], [/^der letzten (\d+) Wochen$/, 'of the last $1 weeks'], [/^in der letzten Woche$/, 'last week'], [/^alle Termine der nächsten (\d+) Tage beantwortet$/, 'replied to all events of the next $1 days'],
  [/^(\d+) (Trainings in Folge zugesagt|Trainings zugesagt in der Saison|Spiele zugesagt in der Saison|Termine insgesamt zugesagt|Aufgaben erledigt)$/, (m, n, r) => `${n} ${W[r]}`],
  [/^(\p{Extended_Pictographic}\S*) (.+)$/u, (m, e, r) => W[r] ? `${e} ${W[r]}` : m],
  [/^(.+) \((.+)\)$/, (m, a, b) => W[a] && W[b] ? `${W[a]} (${W[b]})` : m],
];
const TAG_DE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'], TAG_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Datumsangaben, die noch im deutschen Format durchrutschen: "Mo, 14.12.2026" / "Mo 14.12. 19:00"
const datumEN = t => t.replace(/\b(So|Mo|Di|Mi|Do|Fr|Sa)(,?) (\d\d)\.(\d\d)\.(\d{4})?/g, (m, d, k, tt, mm, jj) => `${TAG_EN[TAG_DE.indexOf(d)]}${k} ${+tt} ${MON[+mm - 1]}${jj ? ' ' + jj : ''}`);

export function tr(t) {
  if (t == null) return t;
  const s = String(t), k = s.trim();
  if (!k) return s;
  const n = k.replace(/\s+/g, ' ');
  if (W[n]) return s.replace(k, W[n]);
  for (const [re, ers] of MUSTER) if (re.test(n)) { const v = n.replace(re, ers); if (v !== n) return s.replace(k, v); }
  if (n.startsWith('· ')) { const t = '· ' + tr(n.slice(2)); if (t !== n) return s.replace(k, t); }
  if (/^(.+) und (mind\..+)$/.test(n)) { const [, a, b] = /^(.+) und (mind\..+)$/.exec(n); return s.replace(k, `${tr(a)} and ${tr(b)}`); }
  if (n.includes(' · ')) { const t = n.split(' · ').map(x => x ? tr(x) : x).join(' · '); if (t !== n) return s.replace(k, datumEN(t)); }
  return datumEN(s);
}

export function starteSprache() {
  if (SPRACHE() !== 'en') return;
  document.documentElement.lang = 'en';
  const ATTR = ['placeholder', 'title', 'aria-label'];
  const knoten = n => {
    if (n.nodeType === 3) { if (n.parentNode?.nodeName === 'SCRIPT' || n.parentNode?.nodeName === 'STYLE') return; const v = tr(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; return; }
    if (n.nodeType !== 1) return;
    for (const a of ATTR) if (n.hasAttribute?.(a)) { const v = tr(n.getAttribute(a)); if (v !== n.getAttribute(a)) n.setAttribute(a, v); }
    if (n.nodeName === 'INPUT' && (n.type === 'button' || n.type === 'submit') && n.value) n.value = tr(n.value);
    for (const c of n.childNodes) knoten(c);
  };
  knoten(document.body);
  new MutationObserver(ms => { for (const m of ms) { if (m.type === 'characterData') knoten(m.target); else m.addedNodes.forEach(knoten); } })
    .observe(document.body, { childList: true, subtree: true, characterData: true });
  const al = window.alert.bind(window), co = window.confirm.bind(window);
  window.alert = m => al(tr(m)); window.confirm = m => co(tr(m));
  const t0 = document.title; if (t0) document.title = tr(t0);
}
