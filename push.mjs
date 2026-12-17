// Push-Benachrichtigungen für WieselPlus (läuft stündlich als GitHub Action, Zeitzone Europe/Berlin).
// Liest mit dem Dienstkonto (Secret FIREBASE_SERVICE_ACCOUNT) die Team-Daten aus Firestore und verschickt über
// Firebase Cloud Messaging:
//   - Erinnerung: Termin beginnt in den nächsten 24 Std. und die Person hat noch nicht geantwortet oder „Vielleicht“ gesagt
//   - Ausfall: Termin in den nächsten 7 Tagen fällt aus (an alle, die nicht abgesagt haben)
//   - Aufgabe: dir wurde eine Aufgabe (nächste 14 Tage oder ohne Termin, auch aus Strafen) zugeteilt
//   - MVP: Abstimmung nach Spiel/Training startet bzw. MVP steht fest (nur an die, die zugesagt hatten)
//   - Dienste frei: Eintragefrist für Aufgaben (teams/{t}.aufgabenFrist) ist vorbei und es sind noch Plätze frei → an die Trainer
//   - Abzeichen: einmal am Tag ab 18 Uhr neue Abzeichen, Team-Erfolge und Preise (Rechnung wie in der App: docs/erfolge.js);
//     schon Gemeldetes steht dauerhaft in intern/abz-{team}. Beim ersten Mal wird nur gemerkt.
//     Mit Team-Option „Level & Meilensteine“ (teams/{t}.karriere.an) auch neue Meilensteine und Treue-Stufen über alle Teams der Person
//     (aus teams/{t}/profile/{mid}, nachts von profil.mjs geschrieben); Personen mit namen/{mid}.ohneLevel nicht.
// Nur an Trainer (zugang rolle trainer), jede Art schaltet jeder Trainer am Gerät ab (push/{id}.kurzAbsage/.voll/.wenige/.antworten):
//   - Kurzfristige Absage: Absage weniger als teams/{t}.push.kurzStd Std. (1–24, Standard 24) vor Beginn (je Person und Termin einmal, mehrere in einer Nachricht)
//   - Voll: Extra mit Höchstzahl (max) ist voll (je Termin einmal, nächste 7 Tage)
//   - Zu wenige: X Std. vor Spiel/Training weniger als N Spieler zugesagt (teams/{t}.push.mindest {spiel|training: {n, h}}, je Termin einmal)
//   - Jede Zu-/Absage (am Gerät standardmäßig aus): alle Antworten seit dem letzten Lauf, gebündelt je Termin.
//     Dafür schreibt die App beim Antworten t = Zeitpunkt ins Termin-/Tage-Dokument; gelesen wird nur, was sich seit dem
//     letzten Lauf geändert hat, und nur in Teams, in denen ein Gerät diese Option an hat.
// Standardzusage (teams/{t}.stdZusage): Trainings ohne Antwort gelten als Zusage, also keine Erinnerung.
// Was verschickt wurde, steht in intern/pushlog-{team} (für die App nicht lesbar), damit nichts doppelt kommt.
// Ohne Secret beendet sich das Skript ohne Fehler. TROCKEN=1: nichts senden/schreiben, nur ausgeben.
import { readFileSync, existsSync } from 'fs';
import { nachricht, wann, terminName, antwortTexte } from './docs/pushtexte.js';
import { fristZeit, beginnVon } from './docs/frist.js';
import { rechner as erfolgsRechner } from './docs/erfolge.js';
import { aktuellerSaisonStart, wtRegel } from './docs/profil.js';
import { meilensteine, treue } from './docs/karriere.js';

const SA = process.env.FIREBASE_SERVICE_ACCOUNT;
const TROCKEN = !!process.env.TROCKEN;
// IN_FUNCTION=1: von der Cloud Function gestartet (functions/index.js), dort gilt das Dienstkonto der Function
const IN_FUNCTION = process.env.IN_FUNCTION === '1';
if (!SA && !IN_FUNCTION && !process.env.FIRESTORE_EMULATOR_HOST) { console.log('Kein FIREBASE_SERVICE_ACCOUNT – Push übersprungen.'); process.exit(0); }

const { initializeApp, cert } = await import('firebase-admin/app');
const { getFirestore, FieldValue, Timestamp } = await import('firebase-admin/firestore');
const { getMessaging } = await import('firebase-admin/messaging');
const app = initializeApp(SA ? { credential: cert(JSON.parse(SA)) } : IN_FUNCTION && !process.env.FIRESTORE_EMULATOR_HOST ? {} : { projectId: process.env.PROJEKT || process.env.GCLOUD_PROJECT || 'demo-wp' });
const db = getFirestore(app), fcm = getMessaging(app);

const BASIS = process.env.BASIS_URL || 'https://app.wieselplus.de/';
const SPIELE = process.env.SPIELE_URL || 'https://spielplan.wieselplus.de/data/spiele.json';
const ds = d => d.toLocaleDateString('sv-SE');
const pd = s => new Date(s + 'T12:00:00');
const jetzt = new Date(process.env.JETZT || Date.now());
const heute = ds(jetzt);
const plus = n => ds(new Date(jetzt.getTime() + n * 864e5));
const start = e => new Date(`${e.datum}T${e.von || '12:00'}:00`);

// --- Termine wie in der App (team.js: spielTermine, trainingTermine, extraTermine) ---
const offizielle = team => (team.trainings || []).map(t => ({ ...t, id: `o${t.tag}-${t.von.replace(':', '')}-${t.halle.toLowerCase().replace(/[^a-z0-9]+/g, '')}` }));
function serienDaten(x) {
  if (!x.datum) return [];
  if (!x.wiederholung || x.wiederholung === 'keine') return [x.datum];
  const out = [], bis = [x.serieBis || x.datum, plus(400)].sort()[0];
  if (x.wiederholung === 'm1') {
    const s0 = pd(x.datum), tag = s0.getDate();
    for (let k = 0; k < 60; k++) { const d = new Date(s0.getFullYear(), s0.getMonth() + k, tag, 12); if (d.getDate() !== tag) continue; if (ds(d) > bis) break; out.push(ds(d)); }
  } else {
    const step = x.wiederholung === 'w2' ? 14 : 7;
    for (let d = pd(x.datum); ds(d) <= bis && out.length < 120; d.setDate(d.getDate() + step)) out.push(ds(d));
  }
  return out;
}
const normName = n => String(n).toLowerCase().replace(/[\s\-]/g, '');
function termine(team, doc, spiele, extras, bis, ab = heute, kgSpiele = []) {
  const out = [];
  for (const s of spiele) out.push({ id: 'g' + s.id, typ: 'spiel', datum: s.datum, von: (!s.zeit || s.zeit === '23:59') ? '' : s.zeit, titel: `${s.heim} – ${s.gast}`, heimspiel: !!s.heimspiel, ergebnis: s.ergebnis && s.ergebnis !== '0:0' ? s.ergebnis : '', abgesagt: !!(s.abgesagt || s.verzicht) });
  // Kampfgericht-Dienste des Teams (wie team.js: extraTermine)
  for (const s of kgSpiele) out.push({ id: 'k' + s.id, typ: 'extra', art: 'kg', datum: s.datum, von: (!s.zeit || s.zeit === '23:59') ? '' : s.zeit, titel: `Kampfgericht: ${s.heim} – ${s.gast}`, abgesagt: !!(s.abgesagt || s.verzicht) });
  for (const t of [...offizielle(team), ...(doc.trainings || [])]) {
    for (let d = pd(ab); ds(d) <= bis; d.setDate(d.getDate() + 1)) {
      const k = ds(d);
      if (d.getDay() !== Number(t.tag) || (t.ab && k < t.ab) || (t.bis_datum && k > t.bis_datum)) continue;
      const id = `t${t.id}_${k}`;
      out.push({ id, typ: 'training', datum: k, von: t.von, bis: t.bis, titel: `Training ${t.halle || ''}`.trim(), ort: t.halle || '', abgesagt: !!doc.ausfall?.[id] });
    }
  }
  for (const x of doc.extras || []) out.push({ ...x, typ: 'extra', titel: x.titel, abgesagt: !!doc.ausfall?.[x.id] });
  for (const [xid, x] of Object.entries(extras)) for (const d of serienDaten(x)) {
    if (d < ab || d > bis) continue;
    out.push({ id: `x${xid}_${d}`, xid, typ: 'extra', datum: d, von: x.von || '', titel: x.titel, alle: x.alle !== false, personen: x.personen || [], abgesagt: !!x.ausfall?.[d] });
  }
  // Personenkreis gesyncter Termine (teams/{t}.kreis), wie in der App
  return out.filter(e => e.datum >= ab && e.datum <= bis).map(e => !e.xid && doc.kreis?.[e.id] ? { ...e, alle: false, personen: doc.kreis[e.id] } : e);
}
// Aufgaben-Plätze wie in der App (team.js: passtAufg, kgAuto)
const passtAufg = (ty, e) => !e.abgesagt && (e.alle !== false || e.art === 'kg') && (ty.fuer === 'alle' || (ty.fuer === e.typ && !(ty.fuer === 'extra' && e.art === 'kg'))
  || (ty.fuer === 'kg' && e.art === 'kg')
  || (ty.fuer === 'heim' && e.typ === 'spiel' && e.heimspiel) || (ty.fuer === 'aus' && e.typ === 'spiel' && !e.heimspiel));
const aufgTypen = doc => [...(doc.aufgabenTypen || []), ...(doc.kgAuto === false || (doc.aufgabenTypen || []).some(t => t.fuer === 'kg') ? [] : [{ id: 'kg', titel: 'Kampfgericht', fuer: 'kg', anzahl: 3 }])];
const fuer = (e, mid) => !e.personen || e.alle !== false || e.personen.includes(mid);
// wie in der App (team.js: stdGilt, mvpFenster)
const stdGilt = (doc, e) => e.typ === 'training' && (doc.stdZusage || []).some(z => e.datum >= z.ab && (!z.bis || e.datum <= z.bis));
// Terminart für die persönliche Push-Auswahl am Gerät (push/{id}.spiele/.training/.kg); eigene Extras: null = immer
const terminArt = e => !e ? null : e.typ === 'spiel' ? 'spiele' : e.typ === 'training' ? 'training' : e.art === 'kg' ? 'kg' : null;
// Antwort: eigene > dauerhafte Absage nach Wochentag (regeln = teams/{t}/regeln) > Standardzusage
const status = (doc, ant, e, mid, regeln) => ant[e.id]?.[mid]?.status || (e.typ === 'training' && wtRegel(regeln, mid, e.datum) ? 'n' : stdGilt(doc, e) ? 'y' : undefined);
function mvpFenster(e) {
  const beginn = new Date(`${e.datum}T${e.von || '18:00'}:00`);
  const ende = e.bis && e.bis > (e.von || '') ? new Date(`${e.datum}T${e.bis}:00`) : new Date(beginn.getTime() + 2 * 36e5);
  return [ende, new Date(ende.getTime() + 24 * 36e5)];
}

// --- Daten laden ---
// Teams und Kampfgericht: aus dem Repo, in der Cloud Function von der App-Seite (dieselben Dateien, täglich aktualisiert)
// (DATEN_DIR: anderer Ordner mit teams.json/kg.json, z. B. für Tests im Emulator)
const datei = async n => { const f = process.env.DATEN_DIR ? `${process.env.DATEN_DIR}/${n}` : new URL(`./docs/data/${n}`, import.meta.url);
  return existsSync(f) ? JSON.parse(readFileSync(f)) : await (await fetch(`${BASIS}data/${n}?t=${Date.now()}`)).json(); };
// NUR_TEAM=<teamId>: nur dieses Team (Cloud Function nach einer Änderung im Team)
const teams = (await datei('teams.json')).teams.filter(t => !process.env.NUR_TEAM || String(t.teamId) === process.env.NUR_TEAM);
const kgListe = (await datei('kg.json')).kg || {};
const alleSpiele = process.env.SPIELE_DATEI ? JSON.parse(readFileSync(process.env.SPIELE_DATEI)).spiele : (await (await fetch(SPIELE)).json()).spiele;
let gesendet = 0, fehler = 0, abgemeldet = 0;
const zugCache = {};
const laufStart = new Date(); // echte Zeit (nicht JETZT): Grenze für „Jede Zu-/Absage“
const ms = x => x?.toMillis?.() ?? (x instanceof Date ? x.getTime() : null);
// Teams, in denen ein Gerät „Jede Zu-/Absage“ an hat (eine Abfrage für alle Teams)
const antwortTeams = new Set();
(await db.collection('push').where('antworten', '==', true).get()).forEach(d => (d.data().ziele || []).forEach(z => antwortTeams.add(String(z).split(':')[0])));
const liste = xs => xs.map(x => x.name + (x.grund ? ` (${x.grund})` : '')).join(', ');
const zugMid = async (team, email) => {
  const k = `${team}|${email}`;
  if (!(k in zugCache)) zugCache[k] = (await db.doc(`teams/${team}/zugang/${email}`).get()).data()?.mitglied ?? null;
  return zugCache[k];
};

// Team-Dokumente: eine Abfrage über alle vorhandenen statt je Team aus teams.json ein Einzelabruf
// (Teams ohne WieselPlus-Dokument kosten so keinen Lesezugriff mehr; Sofort-Lauf: nur das eine Team)
const teamDocs = new Map();
if (process.env.NUR_TEAM) { const d = await db.doc(`teams/${process.env.NUR_TEAM}`).get(); if (d.exists) teamDocs.set(d.id, d); }
else (await db.collection('teams').get()).forEach(d => teamDocs.set(d.id, d));

for (const team of teams) {
  const tid = String(team.teamId);
  const tdoc = teamDocs.get(tid);
  if (!tdoc) continue;
  const doc = tdoc.data();
  const [xs, tm, au, bt, logDoc, rg] = await Promise.all([
    db.collection(`teams/${tid}/extras`).get(),
    db.collection(`teams/${tid}/termine`).where('d', '>=', plus(-3)).where('d', '<=', plus(2)).get(),
    db.collection(`teams/${tid}/aufgaben`).where('datum', '>=', plus(-2)).where('datum', '<=', plus(14)).get(),
    db.collection(`teams/${tid}/beitritte`).get(),
    db.doc(`intern/pushlog-${tid}`).get(),
    db.collection(`teams/${tid}/regeln`).get(),
  ]);
  const regeln = rg.docs.map(d => d.data());
  const extras = {}; xs.forEach(d => { extras[d.id] = d.data(); });
  const ant = {}, stimmen = {}; tm.forEach(d => { ant[d.id] = d.data().a || {}; if (d.data().v) stimmen[d.id] = d.data().v; });
  const ids = new Set((doc.mitglieder || []).map(m => m.id));
  const mitglieder = [...(doc.mitglieder || []), ...bt.docs.filter(d => !ids.has(d.id)).map(d => ({ id: d.id, name: d.data().name }))].filter(m => !m.inaktiv);
  const erstLauf = !logDoc.exists;
  const log = logDoc.data()?.k || {};
  const ts = termine(team, doc, alleSpiele.filter(s => String(s.teamId) === tid), extras, plus(7));
  // Antworten der Extras im 24-Std.-Fenster
  for (const e of ts.filter(e => e.xid && e.datum <= plus(1))) {
    const t = await db.doc(`teams/${tid}/extras/${e.xid}/tage/${e.datum}`).get();
    ant[e.id] = t.data()?.a || {};
  }
  // Welche Arten jemand bekommt, entscheidet jede Person am Gerät (push/{id}); das alte Team-Feld push.aus gilt nicht mehr
  const pe = doc.push || {}, an = () => true;
  const vorlauf = [...new Set((pe.vorlauf?.length ? pe.vorlauf : [24]).map(Number).filter(h => h > 0 && h <= 48))].sort((a, b) => a - b);
  const url = id => `${BASIS}?team=${encodeURIComponent(team.slug)}#termin=${encodeURIComponent(id)}`;
  // Trainer des Teams (Mitglieds-IDs), erst lesen, wenn eine Trainer-Nachricht fällig ist
  let trainerListe = null;
  const trainerVon = async () => trainerListe ??= [...new Set((await db.collection(`teams/${tid}/zugang`).where('rolle', '==', 'trainer').get()).docs.map(d => d.data().mitglied).filter(Boolean))];
  const nameVonM = Object.fromEntries(mitglieder.map(m => [m.id, m.name]));
  const neu = []; // {key, art, mid, title, body, url, tag}
  for (const e of ts) {
    const bis = start(e) - jetzt, v = { team: team.name, wann: [e.datum, e.von] };
    for (const m of mitglieder) {
      if (!fuer(e, m.id)) continue;
      const a = status(doc, ant, e, m.id, regeln);
      // Erinnerung (ohne Antwort oder mit „Vielleicht“): je Vorlauf einmal; fallen mehrere zusammen (Termin kurzfristig angelegt), nur eine Nachricht
      const faellig = an('erinnerung') && !e.abgesagt && bis > 0 && (!a || a === 'm') ? vorlauf.filter(h => bis <= h * 36e5) : [];
      faellig.forEach((h, i) => neu.push({ key: `r${h === 24 ? '' : h}:${e.id}:${m.id}`, art: 'erinnerung', mid: m.id, e, v, url: url(e.id), tag: e.id, still: i > 0 }));
      if (an('ausfall') && e.abgesagt && a !== 'n')
        neu.push({ key: `a:${e.id}:${m.id}`, art: 'ausfall', mid: m.id, e, v, url: url(e.id), tag: e.id, still: erstLauf });
    }
  }
  // MVP-Abstimmung (Team-Option doc.mvp): Start und Ergebnis, nur an die, die zugesagt hatten
  if (doc.mvp?.spiel || doc.mvp?.training) {
    // selbst geänderte Namen (teams/{t}/namen) nur lesen, wenn wirklich ein Ergebnis zu melden ist
    let namen = null;
    const nameVon = async k => { if (!namen) { namen = Object.fromEntries(mitglieder.map(m => [m.id, m.name])); (await db.collection(`teams/${tid}/namen`).get()).forEach(d => { if (d.data().name) namen[d.id] = d.data().name; }); } return namen[k]; };
    const verg = termine(team, doc, alleSpiele.filter(s => String(s.teamId) === tid), {}, heute, plus(-3));
    for (const e of verg) {
      if (!doc.mvp[e.typ] || e.abgesagt) continue;
      const [ab, bis] = mvpFenster(e), v = stimmen[e.id] || {}, z = v.z || {}, w = v.w || [];
      const max = Math.max(0, ...Object.values(z)), sieger = Object.keys(z).filter(k => max > 0 && z[k] === max);
      const ergebnis = an('mvpErgebnis') && jetzt >= bis && jetzt - bis < 24 * 36e5 && sieger.length > 0;
      if (!(jetzt >= ab && jetzt < bis) && !ergebnis) continue;
      const vv = { team: team.name, wann: [e.datum, e.von], mvp: ergebnis ? (await Promise.all(sieger.map(nameVon))).filter(Boolean).join(' & ') : '' };
      for (const m of mitglieder) {
        if (!fuer(e, m.id) || status(doc, ant, e, m.id, regeln) !== 'y') continue;
        if (an('mvp') && jetzt >= ab && jetzt < bis && bis - jetzt > 36e5 && !w.includes(m.id))
          neu.push({ key: `v:${e.id}:${m.id}`, art: 'mvp', mid: m.id, e, v: vv, url: url(e.id), tag: 'mvp-' + e.id, still: erstLauf });
        if (ergebnis)
          neu.push({ key: `w:${e.id}:${m.id}`, art: 'mvp', vorlage: 'mvpErgebnis', mid: m.id, e, v: vv, url: url(e.id), tag: 'mvp-' + e.id, still: erstLauf });
      }
    }
  }
  // Dienste nach Ablauf der Eintragefrist noch frei → Trainer teilen selbst ein (je Termin einmal)
  if (doc.aufgabenFrist != null && an('aufgabenFrei')) {
    const typen = aufgTypen(doc);
    const kgSpiele = alleSpiele.filter(s => s.heimspiel && kgListe[s.id] && normName(kgListe[s.id]) === normName(team.name));
    // ab 4 Wochen zurück, damit „n-letztes Training davor“ die Trainings kennt
    const alle = termine(team, doc, alleSpiele.filter(s => String(s.teamId) === tid), extras, plus(31), plus(-28), kgSpiele);
    const tr = alle.filter(e => e.typ === 'training' && !e.abgesagt).map(e => beginnVon(e).getTime());
    const faellig = [];
    for (const e of alle) {
      if (start(e) <= jetzt) continue;
      const bis = fristZeit(doc.aufgabenFrist, beginnVon(e), tr);
      if (!bis || jetzt < bis) continue;
      const ty = typen.filter(t => passtAufg(t, e));
      if (ty.length) faellig.push({ e, ty });
    }
    if (faellig.length) {
      const [trainer, as] = await Promise.all([
        trainerVon(),
        db.collection(`teams/${tid}/aufgaben`).where('datum', '>=', heute).where('datum', '<=', plus(31)).get(),
      ]);
      const belegt = {};
      as.forEach(d => { if (d.data().mid) belegt[d.id] = d.data().mid; });
      for (const { e, ty } of faellig) {
        // Kampfgericht: Zusagen von vor der Umstellung belegen noch leere Plätze (wie in der App)
        let alt = 0;
        if (e.art === 'kg') {
          const a = (await db.doc(`teams/${tid}/termine/${e.id}`).get()).data()?.a || {}, drin = new Set(Object.entries(belegt).filter(([id]) => id.startsWith(e.id + '__')).map(([, m]) => m));
          alt = Object.entries(a).filter(([mid, x]) => x?.status === 'y' && !drin.has(mid) && mitglieder.some(m => m.id === mid)).length;
        }
        const frei = ty.map(t => [t.titel, Array.from({ length: t.anzahl || 1 }, (_, n) => `${e.id}__${t.id}__${n}`).filter(id => !belegt[id]).length])
          .map(([t, n]) => { const weg = Math.min(n, alt); alt -= weg; return [t, n - weg]; }).filter(([, n]) => n > 0);
        if (!frei.length) continue;
        const v = { team: team.name, wann: [e.datum, e.von], aufgabe: frei.map(([t, n]) => `${n}× ${t}`).join(', ') };
        for (const mid of trainer) neu.push({ key: `o:${e.id}:${mid}`, art: 'aufgabenFrei', mid, e, v, url: url(e.id), tag: 'frei-' + e.id, still: erstLauf, trainer: true });
      }
    }
  }
  // --- Nachrichten an Trainer ---
  const merkenExtra = {}, loeschenExtra = new Set();
  // Kurzfristige Absage: Absage, die weniger als kurzStd Std. vor Beginn kam (teams/{t}.push.kurzStd, Standard 24, höchstens 24:
  // die Antworten der nächsten zwei Tage sind schon geladen)
  const kurzH = [1, 2, 3, 4, 6, 8, 12, 24].includes(Number(pe.kurzStd)) ? Number(pe.kurzStd) : 24;
  if (an('kurzAbsage')) for (const e of ts) {
    const b = start(e).getTime();
    if (e.abgesagt || b < jetzt.getTime() - 6 * 36e5 || b - jetzt.getTime() > kurzH * 36e5) continue;
    const wer = mitglieder.filter(m => { const a = ant[e.id]?.[m.id], g = ms(a?.geaendert);
      return fuer(e, m.id) && a?.status === 'n' && g != null && g < b && b - g <= kurzH * 36e5 && !log[`ka:${e.id}:${m.id}`]; });
    if (!wer.length) continue;
    wer.forEach(m => { merkenExtra[`ka:${e.id}:${m.id}`] = heute; });
    for (const mid of await trainerVon()) {
      const andere = wer.filter(m => m.id !== mid); if (!andere.length) continue;
      neu.push({ key: `kb:${e.id}:${mid}:${andere.map(m => m.id).join(',')}`, art: 'kurzAbsage', mid, e, url: url(e.id), tag: 'kurz-' + e.id, still: erstLauf, trainer: true,
        v: { team: team.name, wann: [e.datum, e.von], wer: liste(andere.map(m => ({ name: m.name, grund: ant[e.id][m.id].grund || '' }))) } });
    }
  }
  // Extra ist voll (nächste 7 Tage)
  if (an('voll')) for (const e of ts) {
    const x = e.xid && extras[e.xid];
    if (!x || x.max == null || e.abgesagt || start(e) <= jetzt || log[`f:${e.id}`]) continue;
    if (!ant[e.id]) ant[e.id] = (await db.doc(`teams/${tid}/extras/${e.xid}/tage/${e.datum}`).get()).data()?.a || {};
    const n = Object.values(ant[e.id]).filter(a => a?.status === 'y').length;
    if (n < Number(x.max)) continue;
    merkenExtra[`f:${e.id}`] = heute;
    for (const mid of await trainerVon()) neu.push({ key: `f:${e.id}:${mid}`, art: 'voll', mid, e, url: url(e.id), tag: 'voll-' + e.id, still: erstLauf, trainer: true, v: { team: team.name, wann: [e.datum, e.von], anzahl: String(x.max) } });
  }
  // Zu wenige Zusagen: h Std. vor Spiel/Training weniger als n Spieler (ohne Trainer/Betreuer im Kader)
  if (an('wenige')) for (const e of ts) {
    const r = pe.mindest?.[e.typ === 'spiel' ? 'spiel' : e.typ === 'training' ? 'training' : ''], n = Number(r?.n), h = Number(r?.h);
    if (!(n > 0 && h > 0 && h <= 48) || e.abgesagt || log[`z:${e.id}`]) continue;
    const bis = start(e) - jetzt; if (bis <= 0 || bis > h * 36e5) continue;
    const zu = mitglieder.filter(m => (!m.rolle || m.rolle === 'Spieler') && fuer(e, m.id) && status(doc, ant, e, m.id, regeln) === 'y').length;
    if (zu >= n) continue;
    merkenExtra[`z:${e.id}`] = heute;
    for (const mid of await trainerVon()) neu.push({ key: `z:${e.id}:${mid}`, art: 'wenige', mid, e, url: url(e.id), tag: 'wenige-' + e.id, still: erstLauf, trainer: true, v: { team: team.name, wann: [e.datum, e.von], anzahl: String(zu), mindest: String(n) } });
  }
  // Jede Zu-/Absage: nur Dokumente, die seit dem letzten Lauf geändert wurden (Feld t), gebündelt je Termin
  const mitAntworten = antwortTeams.has(tid) && an('antworten');
  if (mitAntworten) {
    const seit = logDoc.data()?.antwortenBis?.toDate?.() || new Date(laufStart.getTime() - 36e5), T = Timestamp.fromDate(seit);
    const docs = (await db.collection(`teams/${tid}/termine`).where('t', '>', T).get()).docs.map(d => [d.id, d.data().a || {}]);
    for (const xid of Object.keys(extras)) (await db.collection(`teams/${tid}/extras/${xid}/tage`).where('t', '>', T).get()).forEach(d => docs.push([`x${xid}_${d.id}`, d.data().a || {}]));
    if (docs.length) {
      const kgSpiele = alleSpiele.filter(s => s.heimspiel && kgListe[s.id] && normName(kgListe[s.id]) === normName(team.name));
      const zukunft = termine(team, doc, alleSpiele.filter(s => String(s.teamId) === tid), extras, plus(200), heute, kgSpiele);
      for (const [evId, a] of docs) {
        const e = zukunft.find(x => x.id === evId); if (!e || e.abgesagt || start(e) <= jetzt) continue;
        // Nur echte Statuswechsel melden: der zuletzt gemeldete Status steht im Protokoll (s:ev:mid:status).
        // Wer nur den Kommentar ändert, löst keine Nachricht aus (auch nicht mit älteren App-Versionen).
        const neuA = Object.entries(a).filter(([mid, x]) => ['y', 'n', 'm'].includes(x?.status) && ms(x.geaendert) > seit.getTime() && ms(x.geaendert) <= laufStart.getTime() && nameVonM[mid]
            && !log[`s:${evId}:${mid}:${x.status}`])
          .map(([mid, x]) => ({ mid, name: nameVonM[mid], status: x.status, grund: x.grund || '' }));
        for (const x of neuA) {
          merkenExtra[`s:${evId}:${x.mid}:${x.status}`] = heute;
          for (const k of ['y', 'n', 'm']) if (k !== x.status) loeschenExtra.add(`s:${evId}:${x.mid}:${k}`);
        }
        for (const tmid of neuA.length ? await trainerVon() : []) {
          const xs = neuA.filter(x => x.mid !== tmid); if (!xs.length) continue;
          const de = antwortTexte(xs, 'de'), en = antwortTexte(xs, 'en');
          neu.push({ key: `j:${evId}:${tmid}:${laufStart.getTime()}`, art: 'antworten', mid: tmid, e, url: url(e.id), tag: 'antw-' + e.id, still: erstLauf, trainer: true, ohneLog: true,
            v: { team: team.name, wann: [e.datum, e.von], anzahl: { de: de.anzahl, en: en.anzahl }, wer: { de: de.wer, en: en.wer } } });
        }
      }
    }
  }
  au.forEach(d => {
    const a = d.data(); if (!a.mid || a.erledigt) return;
    const e = ts.find(x => x.id === a.evId);
    if (!an('aufgaben')) return;
    neu.push({ key: `g:${d.id}:${a.mid}`, art: 'aufgaben', vorlage: a.typ === 'strafe' ? 'strafe' : 'aufgaben', mid: a.mid, e, v: { team: team.name, aufgabe: a.titel, grund: a.grund || '', wann: e ? [e.datum, e.von] : a.frist ? [a.frist, ''] : null },
      url: a.evId ? url(a.evId) : `${BASIS}?team=${encodeURIComponent(team.slug)}#termine`, tag: d.id, still: erstLauf });
  });
  // --- Neue Abzeichen/Preise: einmal am Tag ab 18 Uhr (nur im Zeitplan-Lauf; ABZ=1 erzwingt es, z. B. für Tests) ---
  const abzRef = db.doc(`intern/abz-${tid}`);
  if (!process.env.NUR_TEAM && (process.env.ABZ === '1' || jetzt.getHours() >= 18)) {
    const abzAlt = await abzRef.get();
    if (process.env.ABZ === '1' || abzAlt.data()?.tag !== heute) {
      // Saison-Daten wie in der App: alle Antworten, Stimmen, Aufgaben, Antworten der Extras
      const saison = aktuellerSaisonStart(doc, heute);
      const ab = [[saison, plus(-28)].sort()[0], plus(-400)].sort()[1];
      const spieleT = alleSpiele.filter(s => String(s.teamId) === tid);
      const kgSpiele = alleSpiele.filter(s => s.heimspiel && kgListe[s.id] && normName(kgListe[s.id]) === normName(team.name));
      // Kampfgericht-Dienste mit Aufgabe haben keine Zusagen mehr (Eintragen = Platz), zählen also nicht in Quote/Abzeichen
      const istDienst = e => e.art === 'kg' && aufgTypen(doc).some(t => passtAufg(t, e));
      const tsAbz = [...termine(team, doc, spieleT, extras, plus(30), ab, kgSpiele).filter(e => !istDienst(e)),
        // ältere Spiele (für „Siege in Folge“, die App kennt alle Spiele)
        ...spieleT.filter(s => s.datum < ab).map(s => ({ id: 'g' + s.id, typ: 'spiel', datum: s.datum, von: (!s.zeit || s.zeit === '23:59') ? '' : s.zeit, heimspiel: !!s.heimspiel, ergebnis: s.ergebnis && s.ergebnis !== '0:0' ? s.ergebnis : '', abgesagt: !!(s.abgesagt || s.verzicht) }))];
      const [alleT, alleA] = await Promise.all([db.collection(`teams/${tid}/termine`).get(), db.collection(`teams/${tid}/aufgaben`).get()]);
      const antA = {}, tv = {}, aufg = {};
      alleT.forEach(d => { antA[d.id] = d.data().a || {}; if (d.data().v) tv[d.id] = d.data().v; });
      alleA.forEach(d => { aufg[d.id] = d.data(); });
      for (const xid of Object.keys(extras)) (await db.collection(`teams/${tid}/extras/${xid}/tage`).get()).forEach(d => { antA[`x${xid}_${d.id}`] = d.data().a || {}; });
      const antVon = (evId, mid) => { const a = antA[evId]?.[mid], e = /^t.+_(\d{4}-\d{2}-\d{2})$/.exec(evId);
        if (a?.status || !e) return a;
        if (wtRegel(regeln, mid, e[1])) return { ...(a || {}), status: 'n', auto: true };
        return stdGilt(doc, { typ: 'training', datum: e[1] }) ? { ...(a || {}), status: 'y', auto: true } : a; };
      const btIds = new Set((doc.mitglieder || []).map(m => m.id));
      const mitR = [...(doc.mitglieder || []), ...bt.docs.filter(d => !btIds.has(d.id)).map(d => ({ id: d.id, name: d.data().name, rolle: d.data().rolle || 'Spieler' }))].filter(m => !m.inaktiv);
      const r = erfolgsRechner({ doc, termine: tsAbz.sort((a, b) => (a.datum + (a.von || '')).localeCompare(b.datum + (b.von || ''))), ant: antVon, tv, aufg, mitglieder: mitR, heute, jetzt: jetzt.getTime(), saisonStart: saison });
      const erreicht = Object.fromEntries(mitR.map(m => [m.id, r.erreicht(m.id)]));
      if (doc.karriere?.an) {
        const [prof, nm] = await Promise.all([db.collection(`teams/${tid}/profile`).get(), db.collection(`teams/${tid}/namen`).get()]);
        const ohne = new Set(nm.docs.filter(d => d.data().ohneLevel).map(d => d.id));
        prof.forEach(d => { if (!erreicht[d.id] || ohne.has(d.id)) return;
          const z = (d.data().teams || []).flatMap(t => t.saisons || []);
          erreicht[d.id].push({ k: 'km:an2', art: 'marker' }, ...meilensteine(z).erreicht.map(x => ({ k: `ms:${x.k}${x.s}`, t: `${x.icon} ${x.text}`, tEn: x.icon, art: 'meilenstein', zahl: x.zahl })),
            ...treue(z).stufen.filter(t => t.ok).map(t => ({ k: 'tr:' + t.n, t: `${t.icon} ${t.name}`, art: 'treue', n: t.n }))); });
      }
      // Gemeldetes vor dem Senden festhalten (Transaktion), damit nichts doppelt kommt
      // Meilensteine gerade eingeschaltet (noch keiner gemerkt): Altes nur merken, nicht alles auf einmal melden
      // Merker km:an2 steht im Protokoll, sobald einmal mit der Option gerechnet wurde (sonst würde der allererste echte Meilenstein still gemerkt)
      const neuVon = (l, alt = []) => { const kmErst = !alt.includes('km:an2'); return l.filter(x => x.art !== 'marker' && !alt.includes(x.k) && !(kmErst && /^(ms|tr):/.test(x.k))); };
      const neuAbz = TROCKEN ? Object.fromEntries(Object.entries(erreicht).map(([mid, l]) => [mid, neuVon(l, abzAlt.data()?.k?.[mid])]))
        : await db.runTransaction(async tx => {
          const f = await tx.get(abzRef), alt = f.data()?.k || {}, k = { ...alt }, out = {};
          for (const [mid, l] of Object.entries(erreicht)) { out[mid] = f.exists ? neuVon(l, alt[mid]) : []; k[mid] = [...new Set([...(alt[mid] || []), ...l.map(x => x.k)])]; }
          tx.set(abzRef, { k, tag: heute, stand: FieldValue.serverTimestamp() });
          return out;
        });
      const ART_T = { de: { abzeichen: 'Neues Abzeichen', team: 'Team-Erfolg', preisBekommen: 'Preis bekommen', preisErreicht: 'Preis erreicht', meilenstein: 'Meilenstein', treue: 'Treue' }, en: { abzeichen: 'New badge', team: 'Team achievement', preisBekommen: 'Prize received', preisErreicht: 'Prize reached', meilenstein: 'Milestone', treue: 'Loyalty' } };
      const zeile = (x, lang) => x.art === 'meilenstein' ? (lang === 'de' ? `Meilenstein: ${x.t} (${x.zahl})` : `Milestone: ${x.tEn} ${x.zahl.replace(/^(\d+)\. (.+)$/, (m, n, w) => `${n}. ${{ Training: 'practice', Spiel: 'game', Dienst: 'duty', 'MVP-Titel': 'MVP title' }[w] || w}`)}`)
        : x.art === 'treue' ? (lang === 'de' ? `Treue: ${x.t} (${x.n} Saisons dabei)` : `Loyalty: ${x.n} seasons in the club`) : `${ART_T[lang][x.art]}: ${x.t}`;
      for (const [mid, l] of Object.entries(neuAbz)) if (l.length) {
        const txt = lang => l.map(x => zeile(x, lang)).join(' · ');
        neu.push({ key: `b:${mid}:${heute}`, art: 'abzeichen', mid, e: null, url: `${BASIS}?team=${encodeURIComponent(team.slug)}#erfolge`, tag: 'abz-' + tid, ohneLog: true, still: false,
          v: { team: team.name, erfolg: { de: txt('de'), en: txt('en') } } });
      }
      console.log(`${team.name}: Abzeichen geprüft${abzAlt.exists ? `, ${Object.values(neuAbz).filter(l => l.length).length} Personen mit Neuem` : ' (erster Lauf: nur gemerkt)'}`);
    }
  }
  const offen = neu.filter(n => !log[n.key]);
  let ohneGeraet = 0; // Meldungen an Personen ohne Gerät mit Push für dieses Team
  // Termin findet doch statt: Ausfall-Merker vergessen, damit eine erneute Absage wieder eine Push auslöst
  const findetStatt = new Set(ts.filter(e => !e.abgesagt).map(e => e.id));
  const grenze = plus(-14);
  // Vor dem Senden im Protokoll reservieren (Transaktion): Laufen zwei Durchgänge gleichzeitig (Cloud Function bei einer
  // Änderung und der Zeitplan), verschickt nur einer. Was hier gemerkt ist, wird nicht noch einmal geschickt, auch wenn das Senden scheitert.
  let senden = offen;
  // Nichts zu senden und nichts im Protokoll zu ändern (Stand aus logDoc): Transaktion sparen (1 Lesezugriff je Team und Lauf)
  const protokollGleich = logDoc.exists && !offen.length && !mitAntworten
    && Object.entries(merkenExtra).every(([key, d]) => log[key] === d) && ![...loeschenExtra].some(key => key in log)
    && Object.entries(log).every(([key, d]) => d >= grenze && !(key.startsWith('a:') && findetStatt.has(key.slice(2, key.lastIndexOf(':')))));
  if (!TROCKEN && !protokollGleich) {
    const ref = db.doc(`intern/pushlog-${tid}`);
    senden = await db.runTransaction(async tx => {
      const f = await tx.get(ref), alt = f.data()?.k || {}, k = {};
      for (const [key, d] of Object.entries(alt)) if (d >= grenze && !(key.startsWith('a:') && findetStatt.has(key.slice(2, key.lastIndexOf(':'))))) k[key] = d;
      // „Jede Zu-/Absage“ nur, wenn kein anderer Durchgang dieses Zeitfenster schon verschickt hat
      const antwOk = mitAntworten && ms(f.data()?.antwortenBis) === ms(logDoc.data()?.antwortenBis);
      const ok = offen.filter(n => n.art === 'antworten' ? antwOk : !k[n.key]);
      for (const n of ok) if (!n.ohneLog) k[n.key] = heute;
      Object.assign(k, merkenExtra);
      for (const x of loeschenExtra) delete k[x];
      const geaendert = !f.exists || antwOk || Object.keys(k).length !== Object.keys(alt).length || Object.keys(k).some(x => alt[x] !== k[x]);
      if (geaendert) tx.set(ref, { k, stand: FieldValue.serverTimestamp(), ...(antwOk ? { antwortenBis: Timestamp.fromDate(laufStart) } : f.data()?.antwortenBis ? { antwortenBis: f.data().antwortenBis } : {}) });
      return ok;
    });
  }
  // Empfänger: Geräte, die diese Person in diesem Team als Ziel haben (max. 30 Werte je Abfrage)
  const ziele = [...new Set(senden.filter(n => !n.still).map(n => `${tid}:${n.mid}`))];
  const geraete = {};
  for (let i = 0; i < ziele.length; i += 30) {
    const q = await db.collection('push').where('ziele', 'array-contains-any', ziele.slice(i, i + 30)).get();
    q.forEach(d => { geraete[d.id] = { ref: d.ref, ...d.data() }; });
  }
  for (const n of senden) {
    if (n.still) continue;
    // Diagnose fürs Actions-Protokoll, falls die Meldung bei keinem Gerät ankommt (nur Mitglieds-IDs, keine Adressen: Repo ist öffentlich)
    const grund = [], vorher = gesendet + fehler;
    for (const g of Object.values(geraete)) {
      if (!(g.ziele || []).includes(`${tid}:${n.mid}`) || g.weg) continue;
      // „Jede Zu-/Absage“ nur, wenn am Gerät eingeschaltet; alle anderen Arten, solange nicht ausgeschaltet
      if (n.art === 'antworten' ? g.antworten !== true : g[n.art] === false) { grund.push(`am Gerät „${n.art}“ aus`); continue; }
      // persönliche Wahl je Terminart (Spiele/Training/Kampfgericht); Aufgaben und Trainer-Nachrichten kommen immer
      if (n.art !== 'aufgaben' && !n.trainer && g[terminArt(n.e)] === false) { grund.push(`am Gerät „${terminArt(n.e)}“ aus`); continue; }
      if (await zugMid(tid, g.email) !== n.mid) { grund.push('Gerät passt nicht zum Kader-Zugang'); continue; } // Ziel muss zum echten Zugang passen
      const lang = g.sprache === 'en' ? 'en' : 'de';
      const vl = Object.fromEntries(Object.entries(n.v).map(([k, x]) => [k, x && typeof x === 'object' && !Array.isArray(x) ? x[lang] : x]));
      const txt = nachricht(n.vorlage || n.art, { ...vl, termin: terminName(n.e, lang), wann: n.v.wann ? (n.art === 'aufgaben' && !n.e ? (lang === 'de' ? 'bis ' : 'due ') : '') + wann(n.v.wann[0], n.v.wann[1], lang) : '' }, lang, pe.texte || {});
      Object.assign(n, txt);
      if (TROCKEN) { console.log('[trocken]', g.email, '|', n.title, '|', n.body); gesendet++; continue; }
      try {
        await fcm.send({ token: g.token, data: { title: n.title, body: n.body, url: n.url, tag: n.tag }, webpush: { headers: { Urgency: 'high', TTL: '43200' }, fcmOptions: { link: n.url } } });
        gesendet++;
      } catch (err) {
        const c = err.code || err.errorInfo?.code || '';
        if (/registration-token-not-registered|invalid-registration-token|invalid-argument/.test(c)) { g.weg = true; abgemeldet++; grund.push(`Gerät abgemeldet (${c})`); await g.ref.delete().catch(() => {}); }
        else { fehler++; console.warn(tid, n.key, c || err.message); }
      }
    }
    if (gesendet + fehler === vorher) { if (grund.length) console.log(`${team.name}: ${n.key} nicht gesendet – ${[...new Set(grund)].join('; ')}`); else ohneGeraet++; }
  }
  if (offen.length) console.log(`${team.name}: ${offen.length} neue Meldungen, davon ${ohneGeraet} an Personen ohne Push-Gerät${erstLauf ? ' (erster Lauf: Ausfälle/Aufgaben nur vorgemerkt)' : ''}`);
}
// Testlauf (Actions → „Run workflow“ mit test = true): Test-Nachricht an alle Geräte der Admins. Keine Adressen im Log (Repo ist öffentlich).
if (process.env.TEST === 'true') {
  const admins = new Set((await db.collection('admins').get()).docs.map(d => d.id));
  let n = 0;
  for (const em of admins) for (const d of (await db.collection('push').where('email', '==', em).get()).docs) {
    try { await fcm.send({ token: d.data().token, data: { title: 'WieselPlus Test', body: 'Push vom Server kommt an ✓', url: BASIS, tag: 'wp-test' } }); n++; }
    catch (err) { console.warn('Test fehlgeschlagen:', err.code || err.message); }
  }
  console.log(`Test: ${n} Admin-Geräte angeschrieben.`);
}
const anzahl = (await db.collection('push').count().get()).data().count;
console.log(`Push fertig: ${gesendet} gesendet, ${fehler} Fehler, ${abgemeldet} ungültige Geräte entfernt, ${anzahl} Geräte angemeldet.`);
process.exit(0);
