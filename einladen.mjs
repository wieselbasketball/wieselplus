// Einladungsmails für WieselPlus (läuft alle ~10 Minuten als GitHub Action, .github/workflows/einladen.yml).
// Trainer beantragen in der App eine Einladung: teams/{t}/einlademails/{email} {status:'offen', angefordert, von, mitglied}.
// Dieses Skript (Dienstkonto, Secret FIREBASE_SERVICE_ACCOUNT) prüft jede offene Einladung:
//   - Adresse steht nicht mehr (oder für eine andere Person) im Kader → status 'entfallen', keine Mail
//   - für die Adresse gibt es schon ein WieselPlus-Konto → status 'konto', keine Mail (die Person sieht das Team sowieso)
//   - sonst Mail über den IONOS-Postfach-Server (Secrets SMTP_USER, SMTP_PASS) → status 'gesendet', anzahl + 1
// Höchstens MAX_PRO_LAUF Mails pro Lauf (Schutz gegen Versehen). Ohne Secrets beendet sich das Skript ohne Fehler.
// TROCKEN=1: nichts senden/schreiben, nur ausgeben.
import { readFileSync } from 'fs';
import { einladeMail, einladeLink } from './einladetext.mjs';

const SA = process.env.FIREBASE_SERVICE_ACCOUNT;
const TROCKEN = !!process.env.TROCKEN;
const SMTP_USER = process.env.SMTP_USER, SMTP_PASS = process.env.SMTP_PASS;
if (!SA && !process.env.FIRESTORE_EMULATOR_HOST) { console.log('Kein FIREBASE_SERVICE_ACCOUNT – Einladungen übersprungen.'); process.exit(0); }
if (!TROCKEN && (!SMTP_USER || !SMTP_PASS)) { console.log('Kein SMTP_USER/SMTP_PASS – Einladungen übersprungen.'); process.exit(0); }

const BASIS = process.env.BASIS_URL || 'https://app.wieselplus.de/';
const ABSENDER = process.env.SMTP_FROM || `WieselPlus <${SMTP_USER || 'noreply@wieselplus.de'}>`;
const MAX_PRO_LAUF = 60;

const { initializeApp, cert } = await import('firebase-admin/app');
const { getFirestore, FieldValue } = await import('firebase-admin/firestore');
const { getAuth } = await import('firebase-admin/auth');
const app = initializeApp(SA ? { credential: cert(JSON.parse(SA)) } : { projectId: process.env.PROJEKT || 'demo-wp' });
const db = getFirestore(app), auth = getAuth(app);

const teams = JSON.parse(readFileSync(new URL('./docs/data/teams.json', import.meta.url), 'utf8')).teams;
const teamName = t => `${t.name}`;

let post = null;
if (!TROCKEN) {
  const nodemailer = (await import('nodemailer')).default;
  post = nodemailer.createTransport({ host: process.env.SMTP_HOST || 'smtp.ionos.de', port: 465, secure: true, auth: { user: SMTP_USER, pass: SMTP_PASS } });
  await post.verify();
}

async function hatKonto(email) {
  try { await auth.getUserByEmail(email); return true; }
  catch (e) { if (e.code === 'auth/user-not-found') return false; throw e; }
}

// Das Repo ist öffentlich und damit auch die Action-Protokolle: Adressen nie ausschreiben.
const maske = e => e.replace(/^(.)[^@]*@(.).*$/, '$1…@$2…');
const ohneAdressen = s => String(s).replace(/[^\s<>"']+@[^\s<>"']+/g, '…@…');

let gesendet = 0;
for (const t of teams) {
  const tid = String(t.teamId);
  const snap = await db.collection(`teams/${tid}/einlademails`).where('status', '==', 'offen').get();
  for (const d of snap.docs) {
    const email = d.id, x = d.data(), ref = d.ref;
    const setze = async patch => { if (TROCKEN) console.log('  →', patch); else await ref.update(patch); };
    const zug = await db.doc(`teams/${tid}/zugang/${email}`).get();
    if (!zug.exists || zug.data().mitglied !== x.mitglied) { console.log(`${t.slug}: ${maske(email)} nicht mehr im Kader`); await setze({ status: 'entfallen' }); continue; }
    if (await hatKonto(email)) { console.log(`${t.slug}: ${maske(email)} hat schon ein Konto`); await setze({ status: 'konto' }); continue; }
    if (gesendet >= MAX_PRO_LAUF) { console.log('Höchstzahl pro Lauf erreicht, Rest beim nächsten Lauf.'); break; }
    const m = einladeMail({ team: teamName(t), email, link: einladeLink(BASIS, t.slug) });
    try {
      if (TROCKEN) console.log(`${t.slug}: würde ${maske(email)} einladen („${m.betreff}“)`);
      else await post.sendMail({ from: ABSENDER, to: email, subject: m.betreff, text: m.text, html: m.html });
      gesendet++;
      await setze({ status: 'gesendet', gesendet: FieldValue.serverTimestamp(), anzahl: FieldValue.increment(1), grund: FieldValue.delete() });
      console.log(`${t.slug}: Einladung an ${maske(email)} gesendet`);
    } catch (e) {
      console.error(`${t.slug}: Versand an ${maske(email)} fehlgeschlagen:`, ohneAdressen(e.message));
      await setze({ status: 'fehler', grund: String(e.response || e.message).slice(0, 200) });
    }
  }
}
console.log(`${gesendet} Einladung(en) verschickt.`);
process.exit(0);
