// Text der Einladungsmail (Deutsch + Englisch in einer Mail), genutzt von der Cloud Function (index.js).
// Der Link steht nur als Knopf bzw. kurz lesbar im Text, nie als lange Adresse.
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function einladeLink(basis, slug) {
  return `${basis}?team=${encodeURIComponent(slug)}&eingeladen`;
}

export function einladeMail({ team, email, link }) {
  const kurz = link.replace(/^https:\/\//, '').replace(/&eingeladen$/, '');
  const betreff = `Einladung: ${team} bei WieselPlus · Invitation to ${team}`;
  const text = `Hallo,

dein Trainer hat dich bei ${team} (Weddinger Wiesel) in WieselPlus eingetragen. Dort siehst du Spiele und Trainings und sagst mit einem Tipp zu oder ab.

So geht's:
1. ${kurz} öffnen
2. Mit Google anmelden oder ein Konto erstellen, und zwar mit genau dieser Adresse: ${email}
3. Fertig, du siehst dein Team.

Du hast diese Mail bekommen, weil deine Adresse im Kader steht. Wenn du das nicht bist, ignoriere sie einfach.

----

Hi,

your coach added you to ${team} (Weddinger Wiesel) in WieselPlus. There you see games and trainings and reply with one tap.

How it works:
1. Open ${kurz}
2. Sign in with Google or create an account, using exactly this address: ${email}
3. Done, you'll see your team.

You got this e-mail because your address is on the squad list. If that's not you, just ignore it.

WieselPlus · Weddinger Wiesel Basketball
`;
  const knopf = (t) => `<a href="${esc(link)}" style="display:inline-block;background:#c8102e;color:#fff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:10px">${t}</a>`;
  const block = (hallo, a, b, knopfText, schritte, fuss) => `
    <p style="margin:0 0 12px">${hallo}</p>
    <p style="margin:0 0 12px">${a}</p>
    <p style="margin:0 0 18px">${b}</p>
    <p style="margin:0 0 18px">${knopf(knopfText)}</p>
    <ol style="margin:0 0 14px;padding-left:20px">${schritte.map(s => `<li style="margin:0 0 4px">${s}</li>`).join('')}</ol>
    <p style="margin:0;color:#6b7280;font-size:13px">${fuss}</p>`;
  const html = `<!DOCTYPE html><html><body style="margin:0;background:#f3f4f6;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#111827;font-size:15px;line-height:1.5">
  <div style="max-width:520px;margin:0 auto;padding:24px 14px">
    <div style="font-weight:800;font-size:20px;margin:0 0 14px">Wiesel<span style="color:#c8102e">Plus</span></div>
    <div style="background:#fff;border-radius:14px;padding:22px 22px 20px">
      ${block('Hallo,', `dein Trainer hat dich bei <b>${esc(team)}</b> (Weddinger Wiesel) in WieselPlus eingetragen.`,
        'Dort siehst du Spiele und Trainings und sagst mit einem Tipp zu oder ab.', 'Jetzt anmelden',
        ['Auf <b>Jetzt anmelden</b> tippen.', `Mit Google anmelden oder ein Konto erstellen, mit genau dieser Adresse: <b>${esc(email)}</b>`, 'Fertig, du siehst dein Team.'],
        'Du hast diese Mail bekommen, weil deine Adresse im Kader steht. Wenn du das nicht bist, ignoriere sie einfach.')}
      <hr style="border:0;border-top:1px solid #e5e7eb;margin:22px 0">
      ${block('Hi,', `your coach added you to <b>${esc(team)}</b> (Weddinger Wiesel) in WieselPlus.`,
        'There you see games and trainings and reply with one tap.', 'Sign in now',
        ['Tap <b>Sign in now</b>.', `Sign in with Google or create an account, using exactly this address: <b>${esc(email)}</b>`, 'Done, you’ll see your team.'],
        'You got this e-mail because your address is on the squad list. If that’s not you, just ignore it.')}
    </div>
    <p style="color:#9ca3af;font-size:12px;text-align:center;margin:14px 0 0">WieselPlus · Weddinger Wiesel Basketball · app.wieselplus.de</p>
  </div></body></html>`;
  return { betreff, text, html };
}
