// Texte der WieselPlus-Mails (Deutsch + Englisch in einer Mail), genutzt von der Cloud Function (index.js):
//   einladeMail: Einladung nach Eintrag im Kader, Knopf „Passwort festlegen“ (oder mit Google anmelden)
//   rolleMail:   „Du bist jetzt Trainer / Kassenwart / Admin“
// Links stehen nur hinter Knöpfen; im Text steht höchstens die kurze Adresse app.wieselplus.de.
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function einladeLink(basis, slug) {
  return `${basis}?team=${encodeURIComponent(slug)}&eingeladen`;
}

// Rollen: 'trainer' | 'kasse' | 'admin'
const ROLLE = {
  trainer: { de: 'Trainer', en: 'coach', tunDe: 'Du kannst jetzt Termine, Kader und Einstellungen des Teams bearbeiten.', tunEn: 'You can now edit the team’s events, squad and settings.' },
  kasse: { de: 'Kassenwart', en: 'treasurer', tunDe: 'Du verwaltest jetzt die Mannschaftskasse.', tunEn: 'You now manage the team fund.' },
  admin: { de: 'Admin', en: 'admin', tunDe: 'Du kannst jetzt alle Teams des Vereins bearbeiten und Admins verwalten.', tunEn: 'You can now edit all club teams and manage admins.' },
};

// ---------- Gemeinsame HTML-Vorlage für alle WieselPlus-Mails ----------
// Tabellen-Layout mit Inline-Styles (Gmail, Outlook, Apple Mail), schwarzer Kopf mit Ball + „WIESEL+“ wie in der App,
// roter Knopf als Tabellenzelle (funktioniert auch in Outlook), Fußzeile. Jede Mail hat zusätzlich eine Textversion.
const ROT = '#d0102b', SCHWARZ = '#111111', GRAU = '#6e6e76';
const SCHRIFT = "Barlow,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const KOPF = "'Barlow Condensed','Arial Narrow',Arial,sans-serif";
const knopf = (href, t) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 18px"><tr><td align="center" bgcolor="${ROT}" style="border-radius:10px;background:${ROT}">
  <a href="${esc(href)}" target="_blank" style="display:inline-block;padding:14px 26px;font-family:${KOPF};font-size:18px;font-weight:700;letter-spacing:.6px;text-transform:uppercase;color:#ffffff;text-decoration:none;border-radius:10px">${t}</a></td></tr></table>`;
const P = (t, extra = '') => `<p style="margin:0 0 12px;font-family:${SCHRIFT};font-size:16px;line-height:1.5;color:${SCHWARZ}${extra}">${t}</p>`;
const klein = t => `<p style="margin:0;font-family:${SCHRIFT};font-size:13px;line-height:1.45;color:${GRAU}">${t}</p>`;
const link = (href, t) => `<a href="${esc(href)}" target="_blank" style="color:${ROT};font-weight:600">${t}</a>`;
function rahmen(de, en) {
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>WieselPlus</title></head>
<body style="margin:0;padding:0;background:#f2f2f4">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f2f2f4" style="background:#f2f2f4"><tr><td align="center" style="padding:20px 10px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;border-collapse:separate">
    <tr><td bgcolor="${SCHWARZ}" style="background:${SCHWARZ};border-radius:14px 14px 0 0;padding:16px 22px">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="padding-right:10px"><img src="https://app.wieselplus.de/icons/ball-192.png" width="30" height="30" alt="" style="display:block;border:0"></td>
        <td style="font-family:${KOPF};font-size:26px;font-weight:800;letter-spacing:.5px;color:#ffffff;line-height:1">WIESEL<span style="color:${ROT}">+</span></td>
      </tr></table></td></tr>
    <tr><td bgcolor="#ffffff" style="background:#ffffff;padding:24px 22px 8px">${de}</td></tr>
    <tr><td bgcolor="#ffffff" style="background:#ffffff;padding:0 22px"><div style="border-top:1px solid #e7e7ea;font-size:0;line-height:0">&nbsp;</div></td></tr>
    <tr><td bgcolor="#ffffff" style="background:#ffffff;border-radius:0 0 14px 14px;padding:20px 22px 24px">${en}</td></tr>
    <tr><td align="center" style="padding:14px 10px 0;font-family:${SCHRIFT};font-size:12px;line-height:1.5;color:#9a9aa2">WieselPlus · Weddinger Wiesel Basketball<br><a href="https://app.wieselplus.de/" style="color:#9a9aa2">app.wieselplus.de</a></td></tr>
  </table>
</td></tr></table>
</body></html>`;
}

// passwortLink: Knopf „Passwort festlegen“ (Konto ist schon angelegt); appLink: zur App (Google-Anmeldung)
// rollen: zusätzliche Rechte im Team, z. B. ['trainer']
export function einladeMail({ team, email, passwortLink, appLink, rollen = [] }) {
  const betreff = `Einladung: ${team} bei WieselPlus · Invitation to ${team}`;
  const rDe = rollen.map(r => ROLLE[r]?.de).filter(Boolean), rEn = rollen.map(r => ROLLE[r]?.en).filter(Boolean);
  const rolleDe = rDe.length ? ` als ${rDe.join(' und ')}` : '', rolleEn = rEn.length ? ` as ${rEn.join(' and ')}` : '';
  const text = `Hallo,

dein Trainer hat dich${rolleDe} bei ${team} (Weddinger Wiesel) in WieselPlus eingetragen. Dort siehst du Spiele und Trainings und sagst mit einem Tipp zu oder ab.

Dein Konto für ${email} ist schon angelegt. Leg hier dein Passwort fest:
${passwortLink}

Oder melde dich unter app.wieselplus.de mit Google an (mit genau dieser Adresse).

Du hast diese Mail bekommen, weil deine Adresse im Kader steht. Wenn du das nicht bist, ignoriere sie einfach.

----

Hi,

your coach added you${rolleEn} to ${team} (Weddinger Wiesel) in WieselPlus. There you see games and trainings and reply with one tap.

Your account for ${email} is ready. Set your password here:
${passwortLink}

Or sign in with Google at app.wieselplus.de (using exactly this address).

You got this e-mail because your address is on the squad list. If that's not you, just ignore it.

WieselPlus · Weddinger Wiesel Basketball
`;
  const block = (hallo, a, b, k, konto, oder, fuss) => P(hallo) + P(a) + P(b, ';margin-bottom:18px') + P(konto) + k + P(oder, ';margin-bottom:16px') + klein(fuss);
  const html = rahmen(
    block('Hallo,', `dein Trainer hat dich${esc(rolleDe)} bei <b>${esc(team)}</b> (Weddinger Wiesel) in WieselPlus eingetragen.`,
      'Dort siehst du Spiele und Trainings und sagst mit einem Tipp zu oder ab.', knopf(passwortLink, 'Passwort festlegen'),
      `Dein Konto für <b>${esc(email)}</b> ist schon angelegt. Du musst nur noch ein Passwort wählen:`,
      `Oder ${link(appLink, 'mit Google anmelden')} (mit genau dieser Adresse).`,
      'Du hast diese Mail bekommen, weil deine Adresse im Kader steht. Wenn du das nicht bist, ignoriere sie einfach.'),
    block('Hi,', `your coach added you${esc(rolleEn)} to <b>${esc(team)}</b> (Weddinger Wiesel) in WieselPlus.`,
      'There you see games and trainings and reply with one tap.', knopf(passwortLink, 'Set password'),
      `Your account for <b>${esc(email)}</b> is ready. You only need to choose a password:`,
      `Or ${link(appLink, 'sign in with Google')} (using exactly this address).`,
      'You got this e-mail because your address is on the squad list. If that’s not you, just ignore it.'));
  return { betreff, text, html };
}

// Neue Rechte. team = Teamname (bei Admin leer). passwortLink nur, wenn die Person noch nie angemeldet war.
export function rolleMail({ rolle, team, email, appLink, passwortLink = '' }) {
  const r = ROLLE[rolle];
  const woDe = team ? ` bei ${team}` : ' bei WieselPlus', woEn = team ? ` of ${team}` : ' at WieselPlus';
  const betreff = `Du bist jetzt ${r.de}${woDe} · You are now ${r.en}${woEn}`;
  const zielDe = passwortLink ? 'Passwort festlegen' : 'WieselPlus öffnen', zielEn = passwortLink ? 'Set password' : 'Open WieselPlus';
  const ziel = passwortLink || appLink;
  const text = `Hallo,

du bist jetzt ${r.de}${woDe}. ${r.tunDe}
${passwortLink ? `\nDein Konto für ${email} ist schon angelegt. Leg hier dein Passwort fest:\n${passwortLink}\n\nOder melde dich unter app.wieselplus.de mit Google an.\n` : '\nAlles Weitere findest du in der App: app.wieselplus.de\n'}
----

Hi,

you are now ${r.en}${woEn}. ${r.tunEn}
${passwortLink ? `\nYour account for ${email} is ready. Set your password here:\n${passwortLink}\n\nOr sign in with Google at app.wieselplus.de.\n` : '\nEverything else is in the app: app.wieselplus.de\n'}
WieselPlus · Weddinger Wiesel Basketball
`;
  const block = (a, b, k, fuss) => P(a.hallo) + P(a.satz) + P(b, ';margin-bottom:18px') + k + klein(fuss);
  const html = rahmen(
    block({ hallo: 'Hallo,', satz: `du bist jetzt <b>${esc(r.de)}</b>${esc(woDe)}.` }, r.tunDe, knopf(ziel, zielDe),
      passwortLink ? `Dein Konto für <b>${esc(email)}</b> ist schon angelegt. Oder ${link(appLink, 'mit Google anmelden')}.` : 'Die neuen Knöpfe siehst du, sobald du die App öffnest.'),
    block({ hallo: 'Hi,', satz: `you are now <b>${esc(r.en)}</b>${esc(woEn)}.` }, r.tunEn, knopf(ziel, zielEn),
      passwortLink ? `Your account for <b>${esc(email)}</b> is ready. Or ${link(appLink, 'sign in with Google')}.` : 'You’ll see the new buttons as soon as you open the app.'));
  return { betreff, text, html };
}

// Push-Text für neue Rechte (an Geräte der Person, wenn sie welche angemeldet hat)
export function rollePush({ rolle, team, sprache = 'de' }) {
  const r = ROLLE[rolle];
  return sprache === 'en'
    ? { title: 'WieselPlus', body: `You are now ${r.en}${team ? ` of ${team}` : ''}. ${r.tunEn}` }
    : { title: 'WieselPlus', body: `Du bist jetzt ${r.de}${team ? ` bei ${team}` : ''}. ${r.tunDe}` };
}

// Mail, wenn ein Trainer jemanden mit vorhandenem Konto in seinen Kader holt (kaderUebernehmen)
export function kaderMail({ team, appLink }) {
  const betreff = `Du bist jetzt im Kader von ${team} · You are now in the squad of ${team}`;
  const text = `Hallo,

dein Trainer hat dich in WieselPlus in den Kader von ${team} (Weddinger Wiesel) geholt. Du findest das Team ab sofort unter „Meine Teams“ und kannst dort zu- oder absagen:
${appLink}

----

Hi,

your coach added you to the squad of ${team} (Weddinger Wiesel) in WieselPlus. You'll find the team under “My teams” right away and can reply there:
${appLink}

WieselPlus · Weddinger Wiesel Basketball
`;
  const block = (hallo, a, b, k, fuss) => P(hallo) + P(a) + P(b, ';margin-bottom:18px') + k + klein(fuss);
  const html = rahmen(
    block('Hallo,', `dein Trainer hat dich in WieselPlus in den Kader von <b>${esc(team)}</b> (Weddinger Wiesel) geholt.`,
      'Du findest das Team ab sofort unter „Meine Teams“ und kannst dort zu- oder absagen.', knopf(appLink, 'Team öffnen'),
      'Du bist dort falsch? Dann sag bitte deinem Trainer Bescheid.'),
    block('Hi,', `your coach added you to the squad of <b>${esc(team)}</b> (Weddinger Wiesel) in WieselPlus.`,
      'You’ll find the team under “My teams” right away and can reply there.', knopf(appLink, 'Open team'),
      'Not your team? Please let your coach know.'));
  return { betreff, text, html };
}

// Push, wenn ein Trainer jemanden mit vorhandenem Konto in seinen Kader holt
export function kaderPush({ team, sprache = 'de' }) {
  return sprache === 'en'
    ? { title: 'WieselPlus', body: `You are now in the squad${team ? ` of ${team}` : ''}. You'll find the team under “My teams”.` }
    : { title: 'WieselPlus', body: `Du bist jetzt im Kader${team ? ` von ${team}` : ''}. Das Team findest du unter „Meine Teams“.` };
}

// Konto-Mails: art 'bestaetigen' (neues Konto) oder 'passwort' (Passwort vergessen)
export function kontoMail({ art, email, link }) {
  const T = art === 'bestaetigen'
    ? { betreff: 'E-Mail bestätigen · Confirm your e-mail', de: ['Bitte bestätige deine E-Mail-Adresse für WieselPlus:', 'E-Mail bestätigen', 'Danach kannst du WieselPlus sofort benutzen.'], en: ['Please confirm your e-mail address for WieselPlus:', 'Confirm e-mail', 'After that you can use WieselPlus right away.'],
      fussDe: 'Du hast kein Konto bei WieselPlus angelegt? Dann ignoriere diese Mail einfach.', fussEn: 'You didn’t create a WieselPlus account? Just ignore this e-mail.' }
    : { betreff: 'Neues Passwort für WieselPlus · New password for WieselPlus', de: ['Du möchtest ein neues Passwort für WieselPlus:', 'Neues Passwort festlegen', 'Der Knopf funktioniert nur einmal.'], en: ['You want a new password for WieselPlus:', 'Set new password', 'The button works only once.'],
      fussDe: 'Du hast das nicht angefordert? Dann ignoriere diese Mail einfach, dein Passwort bleibt, wie es ist.', fussEn: 'You didn’t ask for this? Just ignore this e-mail, your password stays the same.' };
  const text = `Hallo,\n\n${T.de[0]} ${email}\n${link}\n\n${T.de[2]}\n${T.fussDe}\n\n----\n\nHi,\n\n${T.en[0]} ${email}\n${link}\n\n${T.en[2]}\n${T.fussEn}\n\nWieselPlus · Weddinger Wiesel Basketball\n`;
  const block = (hallo, t, fuss) => P(hallo) + P(`${t[0]}<br><b>${esc(email)}</b>`, ';margin-bottom:18px') + knopf(link, t[1]) + P(t[2]) + klein(fuss);
  return { betreff: T.betreff, text, html: rahmen(block('Hallo,', T.de, T.fussDe), block('Hi,', T.en, T.fussEn)) };
}
