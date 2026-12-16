// Holt die Kampfgericht-Einteilung aus dem Spielplan-Portal (Firebase-Projekt wiesel-spielplan, nur lesend)
// und schreibt docs/data/kg.json: { stand, kg: { <matchId>: "<Teamname, z. B. Herren 2>" } }.
// Anmeldung mit dem Lese-Konto des Portals; Passwort als GitHub-Secret KG_PASSWORT.
// Ohne Secret passiert nichts (kg.json bleibt, wie es ist).
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const OUT = 'docs/data/kg.json';
const cfg = JSON.parse(await readFile('config.json', 'utf8')).kampfgericht;
const pw = process.env.KG_PASSWORT;
if (!cfg || !pw) { console.log('Kampfgericht: kein KG_PASSWORT gesetzt – übersprungen.'); process.exit(0); }

const login = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${cfg.apiKey}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: cfg.email, password: pw, returnSecureToken: true }),
}).then(r => r.json());
if (!login.idToken) { console.error('Kampfgericht: Anmeldung fehlgeschlagen', login.error?.message); process.exit(1); }

const kg = {};
let token = '';
do {
  const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/einteilung?pageSize=300${token ? '&pageToken=' + token : ''}`;
  const d = await fetch(url, { headers: { Authorization: 'Bearer ' + login.idToken } }).then(r => r.json());
  if (d.error) { console.error('Kampfgericht: Lesen fehlgeschlagen', d.error.message); process.exit(1); }
  for (const doc of d.documents ?? []) {
    const v = doc.fields?.kg?.stringValue;
    // „Auf Vorbehalt“ (vom Admin im Portal noch nicht bestätigt): für Teams noch kein Kampfgericht-Dienst
    if (doc.fields?.vorbehalt?.booleanValue) continue;
    if (v) kg[doc.name.split('/').pop()] = v;
  }
  token = d.nextPageToken ?? '';
} while (token);

let alt = {};
try { alt = JSON.parse(await readFile(OUT, 'utf8')).kg ?? {}; } catch { }
if (JSON.stringify(alt) === JSON.stringify(kg)) { console.log(`Kampfgericht: keine Änderungen (${Object.keys(kg).length} Einteilungen).`); process.exit(0); }
await mkdir('docs/data', { recursive: true });
await writeFile(OUT, JSON.stringify({ stand: new Date().toISOString(), kg }, null, 1));
console.log(`Kampfgericht: ${Object.keys(kg).length} Einteilungen geschrieben.`);
