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

const knopf = (href, t) => `<a href="${esc(href)}" style="display:inline-block;background:#c8102e;color:#fff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:10px">${t}</a>`;
const P = (t, extra = '') => `<p style="margin:0 0 12px${extra}">${t}</p>`;
const klein = t => `<p style="margin:0;color:#6b7280;font-size:13px">${t}</p>`;
function rahmen(de, en) {
  return `<!DOCTYPE html><html><body style="margin:0;background:#f3f4f6;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#111827;font-size:15px;line-height:1.5">
  <div style="max-width:520px;margin:0 auto;padding:24px 14px">
    <div style="font-weight:800;font-size:20px;margin:0 0 14px">Wiesel<span style="color:#c8102e">Plus</span></div>
    <div style="background:#fff;border-radius:14px;padding:22px 22px 20px">${de}<hr style="border:0;border-top:1px solid #e5e7eb;margin:22px 0">${en}</div>
    <p style="color:#9ca3af;font-size:12px;text-align:center;margin:14px 0 0">WieselPlus · Weddinger Wiesel Basketball · app.wieselplus.de</p>
  </div></body></html>`;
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
  const block = (hallo, a, b, k, konto, oder, fuss) => P(hallo) + P(a) + P(b, ';margin-bottom:18px') + P(konto) + `<p style="margin:0 0 16px">${k}</p>` + P(oder, ';margin-bottom:16px') + klein(fuss);
  const html = rahmen(
    block('Hallo,', `dein Trainer hat dich${esc(rolleDe)} bei <b>${esc(team)}</b> (Weddinger Wiesel) in WieselPlus eingetragen.`,
      'Dort siehst du Spiele und Trainings und sagst mit einem Tipp zu oder ab.', knopf(passwortLink, 'Passwort festlegen'),
      `Dein Konto für <b>${esc(email)}</b> ist schon angelegt. Du musst nur noch ein Passwort wählen:`,
      `Oder <a href="${esc(appLink)}" style="color:#c8102e">mit Google anmelden</a> (mit genau dieser Adresse).`,
      'Du hast diese Mail bekommen, weil deine Adresse im Kader steht. Wenn du das nicht bist, ignoriere sie einfach.'),
    block('Hi,', `your coach added you${esc(rolleEn)} to <b>${esc(team)}</b> (Weddinger Wiesel) in WieselPlus.`,
      'There you see games and trainings and reply with one tap.', knopf(passwortLink, 'Set password'),
      `Your account for <b>${esc(email)}</b> is ready. You only need to choose a password:`,
      `Or <a href="${esc(appLink)}" style="color:#c8102e">sign in with Google</a> (using exactly this address).`,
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
  const block = (a, b, k, fuss) => P(a.hallo) + P(a.satz) + P(b, ';margin-bottom:18px') + `<p style="margin:0 0 14px">${k}</p>` + klein(fuss);
  const html = rahmen(
    block({ hallo: 'Hallo,', satz: `du bist jetzt <b>${esc(r.de)}</b>${esc(woDe)}.` }, r.tunDe, knopf(ziel, zielDe),
      passwortLink ? `Dein Konto für <b>${esc(email)}</b> ist schon angelegt. Oder <a href="${esc(appLink)}" style="color:#c8102e">mit Google anmelden</a>.` : 'Die neuen Knöpfe siehst du, sobald du die App öffnest.'),
    block({ hallo: 'Hi,', satz: `you are now <b>${esc(r.en)}</b>${esc(woEn)}.` }, r.tunEn, knopf(ziel, zielEn),
      passwortLink ? `Your account for <b>${esc(email)}</b> is ready. Or <a href="${esc(appLink)}" style="color:#c8102e">sign in with Google</a>.` : 'You’ll see the new buttons as soon as you open the app.'));
  return { betreff, text, html };
}

// Push-Text für neue Rechte (an Geräte der Person, wenn sie welche angemeldet hat)
export function rollePush({ rolle, team, sprache = 'de' }) {
  const r = ROLLE[rolle];
  return sprache === 'en'
    ? { title: 'WieselPlus', body: `You are now ${r.en}${team ? ` of ${team}` : ''}. ${r.tunEn}` }
    : { title: 'WieselPlus', body: `Du bist jetzt ${r.de}${team ? ` bei ${team}` : ''}. ${r.tunDe}` };
}
