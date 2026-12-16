// Cloud Functions für WieselPlus (Region Frankfurt). Versand über das IONOS-Postfach noreply@wieselplus.de;
// das Passwort liegt im Secret Manager (firebase functions:secrets:set SMTP_PASS), nie im Code.
//
// einladungsmail  – teams/{t}/einlademails/{email} bekommt status 'offen' (Trainer hat jemanden mit E-Mail eingetragen
//                   oder „Einladung erneut senden“ getippt):
//   - Adresse steht nicht mehr (oder für eine andere Person) im Kader → 'entfallen', keine Mail
//   - Person hat sich schon einmal bei WieselPlus angemeldet → 'konto', keine Mail (sie sieht das Team sowieso)
//   - sonst: Konto anlegen (falls noch keins), Mail mit Knopf „Passwort festlegen“ → 'gesendet', anzahl + 1
// rollenmail      – teams/{t}/zugang/{email}: jemand wird Trainer oder Kassenwart → Mail + Push an ihre Geräte
// adminmail       – admins/{email} neu angelegt → Mail + Push
// kontomail       – aus der App aufgerufen: „E-Mail bestätigen“ (neues Konto) und „Passwort vergessen“ im WieselPlus-Design
//                   statt der festen Firebase-Vorlagen. Begrenzt je Adresse und insgesamt (intern/kontomail-…).
// Wer was darf, regelt firestore.rules (nur Trainer, nur Adressen im eigenen Kader, 1× pro Tag, 5× je Adresse).
// Rollen-Mails höchstens 1× pro Tag und Rolle je Person (intern/rollenmail-…, für die App nicht lesbar).
// pushZeitplan   – alle 10 Minuten: alle Push-Nachrichten (Erinnerungen, MVP, zu wenige Zusagen …), Logik in push.mjs
// profilZeitplan – jede Nacht 04:30: Profile über Saisons und Teams (profil.mjs, Rechnung in docs/profil.js)
// pushTeam…      – sofort, wenn sich im Team etwas tut (Ausfall, Antwort, Aufgabe): derselbe Lauf nur für dieses Team.
//                  push.mjs merkt sich in intern/pushlog-{team}, was raus ist; laufen zwei Durchgänge gleichzeitig, schickt nur einer.
import { onDocumentWritten, onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret, defineString, defineInt, defineBoolean } from 'firebase-functions/params';
import { logger } from 'firebase-functions';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { getMessaging } from 'firebase-admin/messaging';
import nodemailer from 'nodemailer';
import { einladeMail, einladeLink, rolleMail, rollePush, kontoMail, kaderPush, kaderMail } from './einladetext.js';

initializeApp();
const SMTP_PASS = defineSecret('SMTP_PASS');
const SMTP_USER = defineString('SMTP_USER', { default: 'noreply@wieselplus.de' });
const SMTP_HOST = defineString('SMTP_HOST', { default: 'smtp.ionos.de' });
const SMTP_PORT = defineInt('SMTP_PORT', { default: 465 });
const SMTP_SSL = defineBoolean('SMTP_SSL', { default: true });
const BASIS = defineString('BASIS_URL', { default: 'https://app.wieselplus.de/' });
const OPT = { region: 'europe-west3', secrets: [SMTP_PASS], maxInstances: 2, memory: '256MiB', timeoutSeconds: 60 };

// Teamnamen und Kürzel aus der öffentlichen teams.json der App (wird täglich aktualisiert)
let teamsCache = null, teamsZeit = 0;
async function teamVon(tid) {
  if (!teamsCache || Date.now() - teamsZeit > 36e5) {
    const r = await fetch(BASIS.value() + 'data/teams.json');
    if (!r.ok) throw new Error('teams.json: HTTP ' + r.status);
    teamsCache = (await r.json()).teams; teamsZeit = Date.now();
  }
  return teamsCache.find(t => String(t.teamId) === String(tid));
}
const maske = e => e.replace(/^(.)[^@]*@(.).*$/, '$1…@$2…');
const ohneAdressen = s => String(s).replace(/[^\s<>"']+@[^\s<>"']+/g, '…@…');

// Konto der Person: null = keins; angemeldet = hat sich schon einmal angemeldet (Passwort oder Google)
async function kontoVon(email) {
  try { const u = await getAuth().getUserByEmail(email); return { uid: u.uid, angemeldet: !!u.metadata.lastSignInTime }; }
  catch (e) { if (e.code === 'auth/user-not-found') return null; throw e; }
}
// Für jemanden, der sich noch nie angemeldet hat: Konto anlegen (ohne Passwort) und einen Link „Passwort festlegen“
// erzeugen. Der Link führt auf unsere eigene Seite konto.html; nach dem Festlegen geht es direkt ins Team.
// Wer das Passwort über den Link setzt, hat damit auch seine Adresse bestätigt.
async function passwortLink(email, ziel) {
  if (!(await kontoVon(email))) {
    try { await getAuth().createUser({ email, emailVerified: false }); }
    catch (e) { if (e.code !== 'auth/email-already-exists') throw e; }
  }
  const roh = new URL(await getAuth().generatePasswordResetLink(email, { url: ziel }));
  const u = new URL(BASIS.value() + 'konto.html');
  u.searchParams.set('mode', 'resetPassword');
  u.searchParams.set('oobCode', roh.searchParams.get('oobCode'));
  u.searchParams.set('continueUrl', ziel);
  u.searchParams.set('einladung', '1');
  u.searchParams.set('e', email);
  return u.href;
}
function senden(email, m) {
  const post = nodemailer.createTransport({ host: SMTP_HOST.value(), port: SMTP_PORT.value(), secure: SMTP_SSL.value(), auth: { user: SMTP_USER.value(), pass: SMTP_PASS.value() } });
  return post.sendMail({ from: `WieselPlus <${SMTP_USER.value()}>`, to: email, subject: m.betreff, text: m.text, html: m.html });
}
// Push an alle Geräte der Person (push/{id}.email); abgelaufene Geräte werden entfernt
async function pushAn(email, text, url, tag) {
  const db = getFirestore(), snap = await db.collection('push').where('email', '==', email).get();
  let n = 0;
  for (const d of snap.docs) {
    const { title, body } = text(d.data().sprache);
    try { await getMessaging().send({ token: d.data().token, data: { title, body, url, tag }, webpush: { headers: { Urgency: 'high', TTL: '86400' }, fcmOptions: { link: url } } }); n++; }
    catch (e) { if (/registration-token-not-registered|invalid-registration-token|invalid-argument/.test(e.code || '')) await d.ref.delete().catch(() => {}); else logger.warn('Push', e.code || e.message); }
  }
  return n;
}
// Rollen-Mail höchstens 1× pro Tag je Person, Team und Rolle (auch wenn das Ereignis doppelt kommt)
async function rolleFrei(schluessel) {
  const ref = getFirestore().doc(`intern/rollenmail-${schluessel.replace(/[/]/g, '_')}`);
  return getFirestore().runTransaction(async tx => {
    const d = await tx.get(ref), alt = d.exists ? d.data().zeit?.toMillis() : 0;
    if (alt && Date.now() - alt < 864e5) return false;
    tx.set(ref, { zeit: Timestamp.now() });
    return true;
  });
}
async function rolleMelden({ email, rolle, team, slug }) {
  const app = slug ? einladeLink(BASIS.value(), slug) : BASIS.value();
  const konto = await kontoVon(email);
  // noch nie angemeldet: in der Mail gleich „Passwort festlegen“ anbieten
  const pl = konto?.angemeldet ? '' : await passwortLink(email, app);
  await senden(email, rolleMail({ rolle, team, email, appLink: app, passwortLink: pl }));
  const n = konto?.angemeldet ? await pushAn(email, sprache => rollePush({ rolle, team, sprache }), app, `wp-rolle-${rolle}`) : 0;
  logger.info(`Rolle ${rolle}${team ? ' ' + team : ''}: Mail an ${maske(email)}, ${n} Push`);
}

export const einladungsmail = onDocumentWritten({ ...OPT, document: 'teams/{t}/einlademails/{email}' }, async event => {
  const nach = event.data?.after;
  if (!nach?.exists || nach.data().status !== 'offen') return;
  const { t, email } = event.params, ref = nach.ref, db = getFirestore();
  // Ereignisse können doppelt kommen: Einladung erst übernehmen (offen → versand), dann senden
  const x = await db.runTransaction(async tx => {
    const d = await tx.get(ref);
    if (!d.exists || d.data().status !== 'offen') return null;
    tx.update(ref, { status: 'versand' });
    return d.data();
  });
  if (!x) return;
  try {
    const zug = await db.doc(`teams/${t}/zugang/${email}`).get();
    if (!zug.exists || zug.data().mitglied !== x.mitglied) { logger.info(`${t}: ${maske(email)} nicht mehr im Kader`); return ref.update({ status: 'entfallen' }); }
    if ((await kontoVon(email))?.angemeldet) { logger.info(`${t}: ${maske(email)} hat schon ein Konto`); return ref.update({ status: 'konto' }); }
    const team = await teamVon(t);
    if (!team) throw new Error('Team nicht in teams.json');
    const app = einladeLink(BASIS.value(), team.slug);
    const rollen = [zug.data().rolle === 'trainer' ? 'trainer' : '', zug.data().kasse ? 'kasse' : ''].filter(Boolean);
    await senden(email, einladeMail({ team: team.name, email, passwortLink: await passwortLink(email, app), appLink: app, rollen }));
    // Wer mit Rolle eingeladen wird, bekommt dafür keine zweite Mail
    for (const r of rollen) await rolleFrei(`${t}-${email}-${r}`);
    await ref.update({ status: 'gesendet', gesendet: FieldValue.serverTimestamp(), anzahl: FieldValue.increment(1), grund: FieldValue.delete() });
    logger.info(`${t}: Einladung an ${maske(email)} gesendet`);
  } catch (e) {
    logger.error(`${t}: Einladung an ${maske(email)} fehlgeschlagen: ${ohneAdressen(e.message)}`);
    await ref.update({ status: 'fehler', grund: ohneAdressen(e.response || e.message).slice(0, 200) });
  }
});

export const rollenmail = onDocumentWritten({ ...OPT, document: 'teams/{t}/zugang/{email}' }, async event => {
  const vor = event.data?.before?.exists ? event.data.before.data() : null;
  const nach = event.data?.after?.exists ? event.data.after.data() : null;
  if (!nach) return;
  if (!vor && nach.einladung) return; // selbst per Einladungslink beigetreten (auch Trainer-Link): weiß es schon
  const { t, email } = event.params;
  const neu = [];
  if (nach.rolle === 'trainer' && vor?.rolle !== 'trainer') neu.push('trainer');
  if (nach.kasse === true && vor?.kasse !== true && nach.rolle !== 'trainer') neu.push('kasse'); // Trainer verwalten die Kasse sowieso
  if (!neu.length) return;
  // Noch nie angemeldet und gerade erst eingetragen: dann kommt die Einladungsmail (mit Rolle), keine zweite
  if (!vor && !(await kontoVon(email))?.angemeldet) return;
  try {
    const team = await teamVon(t);
    for (const rolle of neu) if (await rolleFrei(`${t}-${email}-${rolle}`)) await rolleMelden({ email, rolle, team: team?.name || '', slug: team?.slug || '' });
  } catch (e) { logger.error(`Rollen-Mail an ${maske(email)} fehlgeschlagen: ${ohneAdressen(e.message)}`); }
});

export const adminmail = onDocumentCreated({ ...OPT, document: 'admins/{email}' }, async event => {
  const { email } = event.params;
  try { if (await rolleFrei(`admin-${email}`)) await rolleMelden({ email, rolle: 'admin', team: '', slug: '' }); }
  catch (e) { logger.error(`Admin-Mail an ${maske(email)} fehlgeschlagen: ${ohneAdressen(e.message)}`); }
});

// ---------- Konto-Mails (Bestätigen, Passwort vergessen) ----------
// Eigener Link auf konto.html (wie bei der Einladung), damit der Knopf auf app.wieselplus.de führt
function kontoLink(roh, mode, ziel) {
  const r = new URL(roh), u = new URL(BASIS.value() + 'konto.html');
  u.searchParams.set('mode', mode);
  u.searchParams.set('oobCode', r.searchParams.get('oobCode'));
  u.searchParams.set('continueUrl', ziel);
  return u.href;
}
// Gegen Missbrauch: je Adresse und Art höchstens 1 Mail pro Minute und 5 pro Tag, insgesamt höchstens 200 pro Stunde
async function kontoMailFrei(art, email) {
  const db = getFirestore(), jetzt = Date.now();
  const ref = db.doc(`intern/kontomail-${art}-${email.replace(/[/]/g, '_')}`), ges = db.doc(`intern/kontomail-gesamt-${new Date().toISOString().slice(0, 13)}`);
  return db.runTransaction(async tx => {
    const [d, g] = await Promise.all([tx.get(ref), tx.get(ges)]);
    const zeiten = (d.exists ? d.data().zeiten || [] : []).filter(z => jetzt - z < 864e5);
    if (zeiten.length && jetzt - zeiten[zeiten.length - 1] < 6e4) return false;
    if (zeiten.length >= 5 || (g.exists ? g.data().n || 0 : 0) >= 200) return false;
    tx.set(ref, { zeiten: [...zeiten, jetzt] });
    tx.set(ges, { n: FieldValue.increment(1) }, { merge: true });
    return true;
  });
}
// ziel: Rücksprung in die App, nur eigene Adresse
function zielUrl(z) {
  try { const u = new URL(z || '', BASIS.value()); if (u.origin === new URL(BASIS.value()).origin) return u.href; } catch { /* unten */ }
  return BASIS.value();
}
export const kontomail = onCall({ ...OPT, maxInstances: 5 }, async req => {
  const art = req.data?.art, ziel = zielUrl(req.data?.ziel);
  if (art === 'bestaetigen') {
    // nur für das eigene, angemeldete Konto
    const email = (req.auth?.token?.email || '').toLowerCase();
    if (!email) throw new HttpsError('unauthenticated', 'Nicht angemeldet');
    // aktueller Stand aus dem Konto (das Anmelde-Token kann noch „nicht bestätigt“ sagen)
    if ((await getAuth().getUser(req.auth.uid)).emailVerified) return { ok: true, schon: true };
    if (!(await kontoMailFrei(art, email))) throw new HttpsError('resource-exhausted', 'Zu viele Mails');
    const link = kontoLink(await getAuth().generateEmailVerificationLink(email, { url: ziel }), 'verifyEmail', ziel);
    await senden(email, kontoMail({ art, email, link }));
    logger.info(`Bestätigung an ${maske(email)}`);
    return { ok: true };
  }
  if (art === 'passwort') {
    const email = String(req.data?.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new HttpsError('invalid-argument', 'Ungültige E-Mail-Adresse');
    // Antwort immer gleich, damit niemand herausfinden kann, welche Adressen ein Konto haben
    if (!(await kontoVon(email))) return { ok: true };
    if (!(await kontoMailFrei(art, email))) return { ok: true };
    const link = kontoLink(await getAuth().generatePasswordResetLink(email, { url: ziel }), 'resetPassword', ziel);
    await senden(email, kontoMail({ art, email, link }));
    logger.info(`Passwort-Link an ${maske(email)}`);
    return { ok: true };
  }
  throw new HttpsError('invalid-argument', 'Unbekannte Art');
});

// ---------- Vorhandene Konten in den Kader holen ----------
// kaderSuche       – Trainer eines Teams suchen nach Namen (mind. 3 Buchstaben) Personen aus allen Teams, die schon ein
//                    WieselPlus-Konto haben und sich angemeldet haben. Antwort ohne E-Mail-Adressen: nur Name, Bild, Teams
//                    und ein Schlüssel {team}/{mitglied}.
// kaderUebernehmen – holt eine solche Person in den Kader: Kader-Eintrag, Teamzugang (uebernommen: true) und „Meine Teams“
//                    in einem Schritt, dazu Name/Position/Geburtstag und Bild aus ihrem Profil. Push an die Person
//                    und Mail an die Person (bei Trainer-/Kassenrechten schickt rollenmail die Nachricht).
//                    Mit vollständiger E-Mail-Adresse findet kaderSuche auch Konten, die noch in keinem Team sind (Schlüssel u/{uid}).
const KADER_OPT = { region: 'europe-west3', maxInstances: 3, memory: '256MiB', timeoutSeconds: 30 };
const ROLLEN = ['Spieler', 'Trainer', 'Co-Trainer', 'Betreuer'];
const norm = x => String(x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
async function trainerVon(req) {
  const email = (req.auth?.token?.email || '').toLowerCase(), team = String(req.data?.team || '');
  if (!email || req.auth.token.email_verified !== true) throw new HttpsError('unauthenticated', 'Nicht angemeldet');
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(team)) throw new HttpsError('invalid-argument', 'Team fehlt');
  const db = getFirestore();
  const [a, z] = await Promise.all([db.doc(`admins/${email}`).get(), db.doc(`teams/${team}/zugang/${email}`).get()]);
  if (!a.exists && z.data()?.rolle !== 'trainer') throw new HttpsError('permission-denied', 'Nur Trainer');
  return { email, team };
}
// Alle Personen mit Teamzugang: email → [{t, mid, name, nr, rolle}]; 2 Minuten zwischengespeichert (Tippen löst mehrere Suchen aus)
let kaderCache = null, kaderZeit = 0;
async function allePersonen() {
  if (kaderCache && Date.now() - kaderZeit < 12e4) return kaderCache;
  const db = getFirestore();
  const [teams, zug, namen, beitritte] = await Promise.all(['teams', 'zugang', 'namen', 'beitritte'].map(c => c === 'teams' ? db.collection('teams').get() : db.collectionGroup(c).get()));
  const tdoc = {}; teams.docs.forEach(d => { tdoc[d.id] = d.data(); });
  const extra = c => { const o = {}; c.docs.forEach(d => { o[d.ref.parent.parent.id + '/' + d.id] = d.data(); }); return o; };
  const nm = extra(namen), bt = extra(beitritte), out = new Map();
  for (const d of zug.docs) {
    const t = d.ref.parent.parent.id, z = d.data(), email = d.id;
    if (!z.mitglied || !tdoc[t]) continue;
    const m = (tdoc[t].mitglieder || []).find(x => x.id === z.mitglied) || bt[`${t}/${z.mitglied}`];
    if (!m || m.inaktiv) continue;
    const n = nm[`${t}/${z.mitglied}`];
    if (!out.has(email)) out.set(email, []);
    out.get(email).push({ t, mid: z.mitglied, name: n?.name || m.name || '', nr: m.nr ?? '', rolle: m.rolle || 'Spieler', pos: n?.pos || '', geb: n?.geb || '' });
  }
  kaderCache = out; kaderZeit = Date.now();
  return out;
}
// angemeldete Konten unter den Adressen (je 100 auf einmal)
async function mitKonto(emails) {
  const da = new Set();
  for (let i = 0; i < emails.length; i += 100) {
    const r = await getAuth().getUsers(emails.slice(i, i + 100).map(email => ({ email })));
    r.users.forEach(u => { if (u.metadata.lastSignInTime && u.email) da.add(u.email.toLowerCase()); });
  }
  return da;
}
async function personVon(l) {
  const p = l[0], b = await getFirestore().doc(`teams/${p.t}/bilder/${p.mid}`).get().catch(() => null);
  return { k: `${p.t}/${p.mid}`, name: p.name, nr: p.nr, rolle: p.rolle, bild: b?.data()?.bild || b?.data()?.url || '',
    teams: await Promise.all(l.map(async x => ({ name: await teamName(x.t), rolle: x.rolle }))) };
}
const teamName = async t => (await teamVon(t).catch(() => null))?.name || t;
export const kaderSuche = onCall(KADER_OPT, async req => {
  const { team } = await trainerVon(req);
  const roh = String(req.data?.q || '').trim().toLowerCase();
  const alle = await allePersonen(), db = getFirestore();
  const imTeam = new Set((await db.collection(`teams/${team}/zugang`).get()).docs.map(d => d.id));
  // Vollständige E-Mail-Adresse: genau diese Person, auch wenn sie noch in keinem Team ist (Antwort ohne Adresse)
  if (roh.includes('@')) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(roh) || roh.length > 200) return { personen: [] };
    if (imTeam.has(roh)) return { personen: [], schonImKader: true };
    let u = null; try { u = await getAuth().getUserByEmail(roh); } catch (e) { if (e.code !== 'auth/user-not-found') throw e; }
    if (!u?.metadata.lastSignInTime) return { personen: [] };
    const l = alle.get(roh);
    if (l) return { personen: [await personVon(l)] };
    return { personen: [{ k: `u/${u.uid}`, name: u.displayName || '', nr: '', rolle: 'Spieler', bild: '', teams: [] }] };
  }
  const w = norm(roh).split(/\s+/).filter(Boolean);
  if (w.join('').length < 3 || w.length > 5) throw new HttpsError('invalid-argument', 'Mindestens 3 Buchstaben');
  const treffer = [...alle].filter(([email, l]) => !imTeam.has(email) && l.some(p => w.every(x => norm(p.name).includes(x))));
  const konto = await mitKonto(treffer.map(([e]) => e));
  const liste = treffer.filter(([e]) => konto.has(e)).slice(0, 10);
  const personen = await Promise.all(liste.map(([, l]) => personVon(l)));
  personen.sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return { personen };
});
export const kaderUebernehmen = onCall({ ...KADER_OPT, secrets: [SMTP_PASS] }, async req => {
  const { email: von, team } = await trainerVon(req);
  const [st, mid] = String(req.data?.k || '').split('/');
  if (!st || !mid || /[^A-Za-z0-9_-]/.test(st + mid)) throw new HttpsError('invalid-argument', 'Person fehlt');
  const nr = String(req.data?.nr ?? '').trim().slice(0, 3), rolle = ROLLEN.includes(req.data?.rolle) ? req.data.rolle : 'Spieler';
  const db = getFirestore();
  let email, name, p = null, bild = null;
  if (st === 'u') {
    // per E-Mail-Adresse gefunden, noch in keinem Team: Name gibt der Trainer an (sonst Name aus dem Konto)
    const u = await getAuth().getUser(mid).catch(() => null);
    if (!u?.email || !u.metadata.lastSignInTime) throw new HttpsError('failed-precondition', 'Kein Konto');
    email = u.email.toLowerCase(); name = String(req.data?.name || u.displayName || '').trim().slice(0, 60);
  } else {
    const q = await db.collection(`teams/${st}/zugang`).where('mitglied', '==', mid).limit(1).get();
    if (q.empty) throw new HttpsError('not-found', 'Person nicht gefunden');
    email = q.docs[0].id;
    if (!(await kontoVon(email))?.angemeldet) throw new HttpsError('failed-precondition', 'Kein Konto');
    p = (await allePersonen()).get(email)?.find(x => x.t === st && x.mid === mid);
    const quelle = await db.doc(`teams/${st}`).get(), m = (quelle.data()?.mitglieder || []).find(x => x.id === mid);
    name = (p?.name || m?.name || '').slice(0, 60);
    bild = await db.doc(`teams/${st}/bilder/${mid}`).get();
  }
  if (!name) throw new HttpsError('invalid-argument', 'Name fehlt');
  const neu = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const zRolle = req.data?.trainer === true ? 'trainer' : 'mitglied';
  await db.runTransaction(async tx => {
    const tref = db.doc(`teams/${team}`), zref = db.doc(`teams/${team}/zugang/${email}`);
    const [td, zd] = await Promise.all([tx.get(tref), tx.get(zref)]);
    if (zd.exists) throw new HttpsError('already-exists', 'Schon im Kader');
    tx.set(tref, { mitglieder: [...(td.data()?.mitglieder || []), { id: neu, name, nr, rolle }] }, { merge: true });
    tx.set(zref, { email, rolle: zRolle, mitglied: neu, uebernommen: true, ...(req.data?.kasse === true ? { kasse: true } : {}) });
    tx.set(db.doc(`users/${email}/teams/${team}`), { rolle: zRolle, mitglied: neu });
    tx.set(db.doc(`teams/${team}/namen/${neu}`), { name, nr, pos: p?.pos || '', geb: p?.geb || '' });
    if (bild?.exists) tx.set(db.doc(`teams/${team}/bilder/${neu}`), bild.data());
  });
  kaderCache = null;
  logger.info(`Kader ${team}: ${maske(email)} übernommen von ${maske(von)}`);
  if (zRolle !== 'trainer' && req.data?.kasse !== true) try {
    const t = await teamVon(team).catch(() => null), app = t?.slug ? `${BASIS.value()}?team=${encodeURIComponent(t.slug)}` : BASIS.value();
    const n = await pushAn(email, sprache => kaderPush({ team: t?.name || '', sprache }), app, `wp-kader-${team}`);
    await senden(email, kaderMail({ team: t?.name || 'WieselPlus', appLink: app }));
    logger.info(`Kader ${team}: Mail an ${maske(email)}, ${n} Push`);
  } catch (e) { logger.warn(`Kader-Mail/Push: ${ohneAdressen(e.message)}`); }
  return { ok: true, mitglied: neu };
});

// ---------- Push-Benachrichtigungen ----------
// push.mjs (Repo-Wurzel) wird beim Deploy nach functions/push/ kopiert (push-kopieren.mjs, predeploy in firebase.json)
// und hier als eigener Prozess gestartet: so gelten Datum/Uhrzeit wie in der App (Europe/Berlin) und jeder Lauf startet frisch.
const PUSH_OPT = { region: 'europe-west3', maxInstances: 3, memory: '512MiB', timeoutSeconds: 120 };
function pushLauf(nurTeam = '', skript = 'push.mjs') {
  return new Promise((ok, fehler) => {
    const p = spawn(process.execPath, [fileURLToPath(new URL(`./push/${skript}`, import.meta.url))], {
      env: { ...process.env, IN_FUNCTION: '1', TZ: 'Europe/Berlin', BASIS_URL: BASIS.value(), NUR_TEAM: nurTeam, TROCKEN: process.env.PUSH_TROCKEN || '' },
    });
    let aus = '';
    p.stdout.on('data', d => { aus += d; }); p.stderr.on('data', d => { aus += d; });
    p.on('error', fehler);
    p.on('close', code => {
      const t = ohneAdressen(aus.trim()).replace(/\(node:\d+\) MetadataLookupWarning[^\n]*\n?/g, '');
      if (t) logger.info(`${skript === 'push.mjs' ? 'Push' : skript}${nurTeam ? ' Team ' + nurTeam : ''}: ${t.slice(-3000)}`);
      code ? fehler(new Error(`${skript} Exit ${code}`)) : ok();
    });
  });
}
// Profile über Saisons und Teams (teams/{t}/profile/{mid}), einmal pro Nacht neu gerechnet (profil.mjs)
export const profilZeitplan = onSchedule({ ...PUSH_OPT, timeoutSeconds: 300, schedule: 'every day 04:30', timeZone: 'Europe/Berlin', maxInstances: 1 }, () => pushLauf('', 'profil.mjs'));
export const pushZeitplan = onSchedule({ ...PUSH_OPT, schedule: 'every 10 minutes', timeZone: 'Europe/Berlin', maxInstances: 1 }, () => pushLauf());
// Nur bei Änderungen, aus denen eine Nachricht werden kann; sonst kein Lauf (spart Lesezugriffe)
const anders = (vor, nach, felder) => felder.some(f => JSON.stringify(vor?.[f] ?? null) !== JSON.stringify(nach?.[f] ?? null));
export const pushTeamDoc = onDocumentUpdated({ ...PUSH_OPT, document: 'teams/{t}' }, async ev => {
  if (anders(ev.data.before.data(), ev.data.after.data(), ['ausfall', 'extras', 'kreis'])) await pushLauf(ev.params.t);
});
// Antworten: nur wenn sich ein Status (Zusage/Absage/Vielleicht) geändert hat, nicht bei reinen Kommentaränderungen
const stati = d => Object.fromEntries(Object.entries(d?.a || {}).filter(([, x]) => x?.status).map(([mid, x]) => [mid, x.status]));
export const pushAntwort = onDocumentWritten({ ...PUSH_OPT, document: 'teams/{t}/termine/{ev}' }, async ev => {
  if (anders({ s: stati(ev.data.before?.data()) }, { s: stati(ev.data.after?.data()) }, ['s'])) await pushLauf(ev.params.t);
});
export const pushExtraAntwort = onDocumentWritten({ ...PUSH_OPT, document: 'teams/{t}/extras/{x}/tage/{d}' }, async ev => {
  if (anders({ s: stati(ev.data.before?.data()) }, { s: stati(ev.data.after?.data()) }, ['s'])) await pushLauf(ev.params.t);
});
export const pushExtra = onDocumentUpdated({ ...PUSH_OPT, document: 'teams/{t}/extras/{x}' }, async ev => {
  if (anders(ev.data.before.data(), ev.data.after.data(), ['ausfall', 'personen', 'alle'])) await pushLauf(ev.params.t);
});
export const pushAufgabe = onDocumentWritten({ ...PUSH_OPT, document: 'teams/{t}/aufgaben/{a}' }, async ev => {
  if (anders(ev.data.before?.data(), ev.data.after?.data(), ['mid'])) await pushLauf(ev.params.t);
});
