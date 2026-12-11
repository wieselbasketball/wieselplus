// Firebase-Konfiguration von WieselPlus (eigenes Firebase-Projekt, getrennt vom Kampfgericht-Portal).
// Firebase-Konsole → Projekteinstellungen → Allgemein → Meine Apps → Web-App → Konfiguration.
// Der apiKey ist kein Geheimnis; geschützt wird über Login + Firestore-Regeln (firestore.rules).
export const firebaseConfig = {
  apiKey: "AIzaSyC11WWcCBY7EyJeRBqqbnXJvDpWlfspQIg",
  authDomain: "wieselplus-adaf7.firebaseapp.com",
  projectId: "wieselplus-adaf7",
  storageBucket: "wieselplus-adaf7.firebasestorage.app",
  messagingSenderId: "810216805093",
  appId: "1:810216805093:web:63be6570ed86c870007a0c"
};
