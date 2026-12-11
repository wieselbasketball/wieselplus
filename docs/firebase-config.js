// Firebase-Konfiguration von WieselPlus (eigenes Firebase-Projekt, getrennt vom Kampfgericht-Portal).
// firebaseConfig: Firebase-Konsole → Projekteinstellungen → Allgemein → Meine Apps → Web-App → Konfiguration.
// Der apiKey ist kein Geheimnis; geschützt wird über Login + Firestore-Regeln (firestore.rules).
export const firebaseConfig = null; // ← hier das Objekt { apiKey: "...", authDomain: "...", ... } einfügen

// Zwei Benutzer (Firebase → Authentication → Users → Nutzer hinzufügen). Die Adressen müssen nicht existieren.
// MITGLIED_EMAIL: gemeinsames Passwort fürs Team (sehen, zu-/absagen).
// TRAINER_EMAIL: Kader, zusätzliche Trainings, Ausfälle, Anwesenheit.
export const MITGLIED_EMAIL = 'team@wieselplus.de';
export const TRAINER_EMAIL = 'trainer@wieselplus.de';
