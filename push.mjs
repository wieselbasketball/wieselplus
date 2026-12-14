// Push-Benachrichtigungen für WieselPlus (läuft stündlich als GitHub Action, Zeitzone Europe/Berlin).
// Liest mit dem Dienstkonto (Secret FIREBASE_SERVICE_ACCOUNT) die Team-Daten aus Firestore und verschickt über
// Firebase Cloud Messaging:
//   - Erinnerung: Termin beginnt in den nächsten 24 Std. und die Person hat noch nicht geantwortet
//   - Ausfall: Termin in den nächsten 7 Tagen fällt aus (an alle, die nicht abgesagt haben)
//   - Aufgabe: dir wurde eine Aufgabe (nächste 14 Tage oder ohne Termin, auch aus Strafen) zugeteilt
//   - MVP: Abstimmung nach Spiel/Training startet bzw. MVP steht fest (nur an die, die zugesagt hatten)
//   - Dienste frei: Eintragefrist für Aufgaben (teams/{t}.aufgabenFrist) ist vorbei und es sind noch Plätze frei → an die Trainer
// Standardzusage (teams/{t}.stdZusage): Trainings ohne Antwort gelten als Zusage, also keine Erinnerung.
// Was verschickt wurde, steht in intern/pushlog-{team} (für die App nicht lesbar), damit nichts doppelt kommt.
// Ohne Secret beendet sich das Skript ohne Fehler. TROCKEN=1: nichts senden/schreiben, nur ausgeben.
import { readFileSync } from 'fs';
import { nachricht, wann, terminName } from './docs/pushtexte.js';
import { fristZeit, beginnVon } from './docs/frist.js';

const SA = process.env.FIREBASE_SERVICE_ACCOUNT;
const TROCKEN = !!process.env.TROCKEN;
if (!SA && !process.env.FIRESTORE_EMULATOR_HOST) { console.log('Kein FIREBASE_SERVICE_ACCOUNT – Push übersprungen.'); process.exit(0); }

const { initializeApp, cert } = await import('firebase-admin/app');
const { getFirestore, FieldValue } = await import('firebase-admin/firestore');
const { getMessaging } = await import('firebase-admin/messaging');
const app = initializeApp(SA ? { credential: cert(JSON.parse(SA)) } : { projectId: process.env.PROJEKT || 'demo-wp' });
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
  for (const s of spiele) out.push({ id: 'g' + s.id, typ: 'spiel', datum: s.datum, von: (!s.zeit || s.zeit === '23:59') ? '' : s.zeit, titel: `${s.heim} – ${s.gast}`, heimspiel: !!s.heimspiel, abgesagt: !!(s.abgesagt || s.verzicht) });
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
const passtAufg = (ty, e) => !e.abgesagt && e.alle !== false && (ty.fuer === 'alle' || (ty.fuer === e.typ && !(ty.fuer === 'extra' && e.art === 'kg'))
  || (ty.fuer === 'kg' && e.art === 'kg')
  || (ty.fuer === 'heim' && e.typ === 'spiel' && e.heimspiel) || (ty.fuer === 'aus' && e.typ === 'spiel' && !e.heimspiel));
const aufgTypen = doc => [...(doc.aufgabenTypen || []), ...(doc.kgAuto === false || (doc.aufgabenTypen || []).some(t => t.fuer === 'kg') ? [] : [{ id: 'kg', titel: 'Kampfgericht', fuer: 'kg', anzahl: 3 }])];
const fuer = (e, mid) => !e.personen || e.alle !== false || e.personen.includes(mid);
// wie in der App (team.js: stdGilt, mvpFenster)
const stdGilt = (doc, e) => e.typ === 'training' && (doc.stdZusage || []).some(z => e.datum >= z.ab && (!z.bis || e.datum <= z.bis));
// Terminart für die persönliche Push-Auswahl am Gerät (push/{id}.spiele/.training/.kg); eigene Extras: null = immer
const terminArt = e => !e ? null : e.typ === 'spiel' ? 'spiele' : e.typ === 'training' ? 'training' : e.art === 'kg' ? 'kg' : null;
const status = (doc, ant, e, mid) => ant[e.id]?.[mid]?.status || (stdGilt(doc, e) ? 'y' : undefined);
function mvpFenster(e) {
  const beginn = new Date(`${e.datum}T${e.von || '18:00'}:00`);
  const ende = e.bis && e.bis > (e.von || '') ? new Date(`${e.datum}T${e.bis}:00`) : new Date(beginn.getTime() + 2 * 36e5);
  return [ende, new Date(ende.getTime() + 24 * 36e5)];
}

// --- Daten laden ---
const teams = JSON.parse(readFileSync(new URL('./docs/data/teams.json', import.meta.url))).teams;
const kgListe = JSON.parse(readFileSync(new URL('./docs/data/kg.json', import.meta.url))).kg || {};
const alleSpiele = process.env.SPIELE_DATEI ? JSON.parse(readFileSync(process.env.SPIELE_DATEI)).spiele : (await (await fetch(SPIELE)).json()).spiele;
let gesendet = 0, fehler = 0;
const zugCache = {};
const zugMid = async (team, email) => {
  const k = `${team}|${email}`;
  if (!(k in zugCache)) zugCache[k] = (await db.doc(`teams/${team}/zugang/${email}`).get()).data()?.mitglied ?? null;
  return zugCache[k];
};

for (const team of teams) {
  const tid = String(team.teamId);
  const tdoc = await db.doc(`teams/${tid}`).get();
  if (!tdoc.exists) continue;
  const doc = tdoc.data();
  const [xs, tm, au, bt, logDoc] = await Promise.all([
    db.collection(`teams/${tid}/extras`).get(),
    db.collection(`teams/${tid}/termine`).where('d', '>=', plus(-3)).where('d', '<=', plus(2)).get(),
    db.collection(`teams/${tid}/aufgaben`).where('datum', '>=', plus(-2)).where('datum', '<=', plus(14)).get(),
    db.collection(`teams/${tid}/beitritte`).get(),
    db.doc(`intern/pushlog-${tid}`).get(),
  ]);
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
  const pe = doc.push || {}, an = art => pe.aus?.[art] !== true;
  const vorlauf = [...new Set((pe.vorlauf?.length ? pe.vorlauf : [24]).map(Number).filter(h => h > 0 && h <= 48))].sort((a, b) => a - b);
  const url = id => `${BASIS}?team=${encodeURIComponent(team.slug)}#termin=${encodeURIComponent(id)}`;
  const neu = []; // {key, art, mid, title, body, url, tag}
  for (const e of ts) {
    const bis = start(e) - jetzt, v = { team: team.name, wann: [e.datum, e.von] };
    for (const m of mitglieder) {
      if (!fuer(e, m.id)) continue;
      const a = status(doc, ant, e, m.id);
      // Erinnerung: je Vorlauf einmal; fallen mehrere zusammen (Termin kurzfristig angelegt), nur eine Nachricht
      const faellig = an('erinnerung') && !e.abgesagt && bis > 0 && !a ? vorlauf.filter(h => bis <= h * 36e5) : [];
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
        if (!fuer(e, m.id) || status(doc, ant, e, m.id) !== 'y') continue;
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
      const [zs, as] = await Promise.all([
        db.collection(`teams/${tid}/zugang`).where('rolle', '==', 'trainer').get(),
        db.collection(`teams/${tid}/aufgaben`).where('datum', '>=', heute).where('datum', '<=', plus(31)).get(),
      ]);
      const trainer = [...new Set(zs.docs.map(d => d.data().mitglied).filter(Boolean))], belegt = {};
      as.forEach(d => { if (d.data().mid) belegt[d.id] = true; });
      for (const { e, ty } of faellig) {
        const frei = ty.map(t => [t.titel, Array.from({ length: t.anzahl || 1 }, (_, n) => `${e.id}__${t.id}__${n}`).filter(id => !belegt[id]).length]).filter(([, n]) => n > 0);
        if (!frei.length) continue;
        const v = { team: team.name, wann: [e.datum, e.von], aufgabe: frei.map(([t, n]) => `${n}× ${t}`).join(', ') };
        for (const mid of trainer) neu.push({ key: `o:${e.id}:${mid}`, art: 'aufgaben', vorlage: 'aufgabenFrei', mid, e, v, url: url(e.id), tag: 'frei-' + e.id, still: erstLauf });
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
  const offen = neu.filter(n => !log[n.key]);
  const merken = {};
  // Empfänger: Geräte, die diese Person in diesem Team als Ziel haben (max. 30 Werte je Abfrage)
  const ziele = [...new Set(offen.filter(n => !n.still).map(n => `${tid}:${n.mid}`))];
  const geraete = {};
  for (let i = 0; i < ziele.length; i += 30) {
    const q = await db.collection('push').where('ziele', 'array-contains-any', ziele.slice(i, i + 30)).get();
    q.forEach(d => { geraete[d.id] = { ref: d.ref, ...d.data() }; });
  }
  for (const n of offen) {
    merken[n.key] = heute;
    if (n.still) continue;
    for (const g of Object.values(geraete)) {
      if (!(g.ziele || []).includes(`${tid}:${n.mid}`) || g[n.art] === false || g.weg) continue;
      // persönliche Wahl je Terminart (Spiele/Training/Kampfgericht); Aufgaben kommen immer
      if (n.art !== 'aufgaben' && g[terminArt(n.e)] === false) continue;
      if (await zugMid(tid, g.email) !== n.mid) continue; // Ziel muss zum echten Zugang passen
      const lang = g.sprache === 'en' ? 'en' : 'de';
      const txt = nachricht(n.vorlage || n.art, { ...n.v, termin: terminName(n.e, lang), wann: n.v.wann ? (n.art === 'aufgaben' && !n.e ? (lang === 'de' ? 'bis ' : 'due ') : '') + wann(n.v.wann[0], n.v.wann[1], lang) : '' }, lang, pe.texte || {});
      Object.assign(n, txt);
      if (TROCKEN) { console.log('[trocken]', g.email, '|', n.title, '|', n.body); gesendet++; continue; }
      try {
        await fcm.send({ token: g.token, data: { title: n.title, body: n.body, url: n.url, tag: n.tag }, webpush: { headers: { Urgency: 'high', TTL: '43200' }, fcmOptions: { link: n.url } } });
        gesendet++;
      } catch (err) {
        const c = err.code || err.errorInfo?.code || '';
        if (/registration-token-not-registered|invalid-registration-token|invalid-argument/.test(c)) { g.weg = true; await g.ref.delete().catch(() => {}); }
        else { fehler++; console.warn(tid, n.key, c || err.message); }
      }
    }
  }
  // Protokoll: neue Schlüssel dazu, alte (> 14 Tage) raus
  const grenze = plus(-14), alt = Object.entries(log).filter(([, d]) => d < grenze).map(([k]) => k);
  if ((Object.keys(merken).length || alt.length || erstLauf) && !TROCKEN) {
    const upd = { k: { ...Object.fromEntries(Object.entries(log).filter(([, d]) => d >= grenze)), ...merken }, stand: FieldValue.serverTimestamp() };
    await db.doc(`intern/pushlog-${tid}`).set(upd);
  }
  if (offen.length) console.log(`${team.name}: ${offen.length} neue Meldungen${erstLauf ? ' (erster Lauf: Ausfälle/Aufgaben nur vorgemerkt)' : ''}`);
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
console.log(`Push fertig: ${gesendet} gesendet, ${fehler} Fehler, ${anzahl} Geräte angemeldet.`);
process.exit(0);
