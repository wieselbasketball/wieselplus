// Cloud Function für WieselPlus: verschickt die Einladungsmail sofort, sobald ein Trainer sie in der App beantragt.
// Auslöser: teams/{t}/einlademails/{email} bekommt status 'offen' (neu eingetragen oder „Einladung erneut senden“).
//   - Adresse steht nicht mehr (oder für eine andere Person) im Kader → status 'entfallen', keine Mail
//   - für die Adresse gibt es schon ein WieselPlus-Konto → status 'konto', keine Mail (die Person sieht das Team sowieso)
//   - sonst Mail über das IONOS-Postfach noreply@wieselplus.de → status 'gesendet', anzahl + 1
// Das Postfach-Passwort liegt im Secret Manager (firebase functions:secrets:set SMTP_PASS), nie im Code.
// Wer was darf, regelt firestore.rules (nur Trainer, nur Adressen im eigenen Kader, 1× pro Tag, 5× je Adresse).
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { defineSecret, defineString, defineInt, defineBoolean } from 'firebase-functions/params';
import { logger } from 'firebase-functions';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import nodemailer from 'nodemailer';
import { einladeMail, einladeLink } from './einladetext.js';

initializeApp();
const SMTP_PASS = defineSecret('SMTP_PASS');
const SMTP_USER = defineString('SMTP_USER', { default: 'noreply@wieselplus.de' });
const SMTP_HOST = defineString('SMTP_HOST', { default: 'smtp.ionos.de' });
const SMTP_PORT = defineInt('SMTP_PORT', { default: 465 });
const SMTP_SSL = defineBoolean('SMTP_SSL', { default: true });
const BASIS = defineString('BASIS_URL', { default: 'https://app.wieselplus.de/' });

// Teamnamen und Kürzel kommen aus der öffentlichen teams.json der App (wird täglich aktualisiert)
let teamsCache = null, teamsZeit = 0;
async function teamVon(tid) {
  if (!teamsCache || Date.now() - teamsZeit > 36e5) {
    const r = await fetch(BASIS.value() + 'data/teams.json');
    if (!r.ok) throw new Error('teams.json: HTTP ' + r.status);
    teamsCache = (await r.json()).teams; teamsZeit = Date.now();
  }
  return teamsCache.find(t => String(t.teamId) === String(tid));
}
async function hatKonto(email) {
  try { await getAuth().getUserByEmail(email); return true; }
  catch (e) { if (e.code === 'auth/user-not-found') return false; throw e; }
}
const maske = e => e.replace(/^(.)[^@]*@(.).*$/, '$1…@$2…');
const ohneAdressen = s => String(s).replace(/[^\s<>"']+@[^\s<>"']+/g, '…@…');

export const einladungsmail = onDocumentWritten({
  document: 'teams/{t}/einlademails/{email}',
  region: 'europe-west3',          // Frankfurt
  secrets: [SMTP_PASS],
  maxInstances: 2,                 // Schutz gegen Versehen: nie viele Versandprozesse gleichzeitig
  memory: '256MiB',
  timeoutSeconds: 60,
}, async event => {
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
    if (await hatKonto(email)) { logger.info(`${t}: ${maske(email)} hat schon ein Konto`); return ref.update({ status: 'konto' }); }
    const team = await teamVon(t);
    if (!team) throw new Error('Team nicht in teams.json');
    const m = einladeMail({ team: team.name, email, link: einladeLink(BASIS.value(), team.slug) });
    const post = nodemailer.createTransport({ host: SMTP_HOST.value(), port: SMTP_PORT.value(), secure: SMTP_SSL.value(), auth: { user: SMTP_USER.value(), pass: SMTP_PASS.value() } });
    await post.sendMail({ from: `WieselPlus <${SMTP_USER.value()}>`, to: email, subject: m.betreff, text: m.text, html: m.html });
    await ref.update({ status: 'gesendet', gesendet: FieldValue.serverTimestamp(), anzahl: FieldValue.increment(1), grund: FieldValue.delete() });
    logger.info(`${t}: Einladung an ${maske(email)} gesendet`);
  } catch (e) {
    logger.error(`${t}: Einladung an ${maske(email)} fehlgeschlagen: ${ohneAdressen(e.message)}`);
    await ref.update({ status: 'fehler', grund: ohneAdressen(e.response || e.message).slice(0, 200) });
  }
});
