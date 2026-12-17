// Profile über Saisons und Teams (Cloud Function profilZeitplan, täglich nachts; Rechnung in docs/profil.js).
// Für jede Person im Kader jedes Teams: Zahlen je Saison aus allen Teams, in denen dieselbe Person steht
// (verbunden über die Login-E-Mail in teams/{t}/zugang/{email}.mitglied). Ohne Login: nur das eigene Team.
// Ergebnis: teams/{t}/profile/{mid} = { teams: [{id, name, rolle, saisons: [...]}], stand } – lesen darf jeder im Team,
// schreiben nur dieser Lauf (Dienstkonto). E-Mail-Adressen werden nicht gespeichert.
// TROCKEN=1: nichts schreiben, nur ausgeben.
import { readFileSync, existsSync } from 'fs';
import { saisonsVon, saisonZeilen, profilTermine, mitAltTerminen, erstesDatum, aktuellerSaisonStart, wtRegel, altFrueh } from './docs/profil.js';

const IN_FUNCTION = process.env.IN_FUNCTION === '1', TROCKEN = !!process.env.TROCKEN;
const { initializeApp } = await import('firebase-admin/app');
const { getFirestore, FieldValue } = await import('firebase-admin/firestore');
const app = initializeApp(IN_FUNCTION && !process.env.FIRESTORE_EMULATOR_HOST ? {} : { projectId: process.env.PROJEKT || process.env.GCLOUD_PROJECT || 'demo-wp' });
const db = getFirestore(app);
const BASIS = process.env.BASIS_URL || 'https://app.wieselplus.de/';
const SPIELE = process.env.SPIELE_URL || 'https://spielplan.wieselplus.de/data/spiele.json';
const ds = d => d.toLocaleDateString('sv-SE');
const jetzt = new Date(process.env.JETZT || Date.now()), heute = ds(jetzt);
const datei = async n => { const f = process.env.DATEN_DIR ? `${process.env.DATEN_DIR}/${n}` : new URL(`./docs/data/${n}`, import.meta.url);
  return existsSync(f) ? JSON.parse(readFileSync(f)) : await (await fetch(`${BASIS}data/${n}?t=${Date.now()}`)).json(); };
const teams = (await datei('teams.json')).teams;
const alleSpiele = process.env.SPIELE_DATEI ? JSON.parse(readFileSync(process.env.SPIELE_DATEI)).spiele : (await (await fetch(SPIELE)).json()).spiele;
const offizielle = team => (team.trainings || []).map(t => ({ ...t, id: `o${t.tag}-${t.von.replace(':', '')}-${t.halle.toLowerCase().replace(/[^a-z0-9]+/g, '')}` }));

// 1. Daten aller Teams laden
const T = {};
const teamDocs = new Map(); (await db.collection('teams').get()).forEach(d => teamDocs.set(d.id, d)); // eine Abfrage statt je Team ein Abruf
for (const team of teams) {
  const tid = String(team.teamId), d = teamDocs.get(tid);
  if (!d) continue;
  const doc = { mitglieder: [], trainings: [], ausfall: {}, ...d.data() };
  const [tm, af, zg, bt, xs, rg] = await Promise.all(['termine', 'aufgaben', 'zugang', 'beitritte', 'extras', 'regeln'].map(c => db.collection(`teams/${tid}/${c}`).get()));
  const extras = new Set(xs.docs.map(x => x.id));
  const tant = {}, tv = {}, datum = {}, aufg = {}, email = {};
  tm.forEach(x => { const v = x.data(); tant[x.id] = v.a || {}; if (v.v) tv[x.id] = v.v; if (v.d) datum[x.id] = v.d; });
  // Aufgaben an gelöschten Extras (evId x<xid>_<datum>) nicht mehr zählen
  af.forEach(x => { const v = x.data(), m = /^x(.+)_\d{4}-\d{2}-\d{2}$/.exec(v.evId || ''); if (!m || extras.has(m[1])) aufg[x.id] = v; });
  zg.forEach(x => { if (x.data().mitglied) email[x.data().mitglied] = x.id; });
  const ids = new Set(doc.mitglieder.map(m => m.id));
  const mitglieder = [...doc.mitglieder, ...bt.docs.filter(x => !ids.has(x.id)).map(x => ({ id: x.id, name: x.data().name, rolle: x.data().rolle || 'Spieler' }))];
  const saison = aktuellerSaisonStart(doc, heute);
  const frueh = [Object.values(datum).sort()[0] || saison, saison].sort()[0];
  const termine = mitAltTerminen(profilTermine(offizielle(team), doc, alleSpiele.filter(s => String(s.teamId) === tid), frueh, heute), datum);
  const regeln = rg.docs.map(x => x.data());
  const ant = (evId, mid) => { const a = tant[evId]?.[mid], t = /^t.+_(\d{4}-\d{2}-\d{2})$/.exec(evId);
    if (!a?.status && t && wtRegel(regeln, mid, t[1])) return { ...(a || {}), status: 'n', auto: true };
    return !a?.status && t && (doc.stdZusage || []).some(z => t[1] >= z.ab && (!z.bis || t[1] <= z.bis)) ? { ...(a || {}), status: 'y', auto: true } : a; };
  // erster Tag mit einer Antwort im Team (wie team.js: teamSeit)
  const seit = [...Object.values(datum), ...(doc.stdZusage || []).map(z => z.ab)].filter(Boolean).sort()[0] || heute;
  T[tid] = { team, doc, tant, tv, datum, aufg, email, mitglieder, saison, termine, ant, seit };
}
// 2. Zeilen je Person und Team
const zeilen = {}; // `${tid}:${mid}` → {id, name, rolle, saisons}
for (const [tid, t] of Object.entries(T)) for (const m of t.mitglieder) {
  const saisons = saisonsVon(t.doc, [erstesDatum(t.datum, t.tant, m.id) || t.saison, altFrueh(t.doc, m.id) || t.saison, t.saison].sort()[0], heute);
  zeilen[`${tid}:${m.id}`] = { id: tid, name: t.team.name, rolle: m.rolle || 'Spieler', inaktiv: !!m.inaktiv,
    saisons: saisonZeilen({ doc: t.doc, termine: t.termine, ant: t.ant, tv: t.tv, aufg: t.aufg, mitglieder: t.mitglieder, mid: m.id, saisons, heute, jetzt: jetzt.getTime(), seit: t.seit }) };
}
// 3. Personen über die Login-E-Mail verbinden und je Team ein Profil-Dokument schreiben
const proEmail = {};
for (const [tid, t] of Object.entries(T)) for (const [mid, em] of Object.entries(t.email)) if (zeilen[`${tid}:${mid}`]) (proEmail[em] ??= []).push(`${tid}:${mid}`);
let n = 0, batch = db.batch(), imBatch = 0;
for (const key of Object.keys(zeilen)) {
  const [tid, mid] = key.split(':'), em = T[tid].email[mid];
  const keys = em ? proEmail[em] : [key];
  const daten = { teams: keys.map(k => zeilen[k]).filter(z => z.saisons.length || z.id === tid).map(({ inaktiv, ...z }) => z), stand: FieldValue.serverTimestamp() };
  if (TROCKEN) { console.log(key, JSON.stringify(daten.teams)); continue; }
  batch.set(db.doc(`teams/${tid}/profile/${mid}`), daten); n++;
  if (++imBatch === 400) { await batch.commit(); batch = db.batch(); imBatch = 0; }
}
if (imBatch) await batch.commit();
console.log(`Profile: ${n} geschrieben (${Object.keys(T).length} Teams).`);
process.exit(0);
