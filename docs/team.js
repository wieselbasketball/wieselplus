// WieselPlus – Team-App für alle Teams der Weddinger Wiesel: Termine, Zu-/Absagen, Kader, Statistik.
// Team per Adresse: ?team=herren-2 (Kürzel aus data/teams.json, erzeugt von sync.mjs).
// Spiele: live aus dem Repo wiesel-spielplan (täglicher DBB-Abruf, gleiche GitHub-Pages-Domain).
// Trainings: data/teams.json (täglich von der Teamseite der Vereins-Website) + zusätzliche aus Firebase.
// Firebase (eigenes Projekt), Login per Google oder E-Mail/Passwort (E-Mail muss bestätigt sein):
//   admins/{email}                                   {}  → darf alle Teams bearbeiten (in der Konsole anlegen)
//   teams/{teamId}                                   { mitglieder:[{id,name,nr,rolle,inaktiv?}], trainings:[…], ausfall:{eventId:true} }
//   teams/{teamId}/zugang/{email}                    { email, rolle:'trainer'|'mitglied', mitglied:<mitgliedId> }
//   teams/{teamId}/antworten/{eventId__mitgliedId}   { status:'y'|'n'|'m', grund, anwesend }
import { firebaseConfig } from './firebase-config.js?v=3';

const SPIELPLAN = '/wiesel-spielplan/data/'; // GitHub Pages von wieselbasketball/wiesel-spielplan
const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';
const TAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const ROLLEN = ['Spieler', 'Trainer', 'Co-Trainer', 'Betreuer'];
const ST = { y: 'Zusage', n: 'Absage', m: 'Vielleicht' };
const QS = new URLSearchParams(location.search);
let TEAM = null; // DBB-Team-ID als String, gesetzt in start()

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ds = d => d.toLocaleDateString('sv-SE');
const pd = s => new Date(s + 'T12:00:00');
const heute = ds(new Date());
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const fmtDay = d => `${TAGE[pd(d).getDay()]}, ${pd(d).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })}`;
const offen = h => !h || /^n\.?\s*n\.?$/i.test(h) || /terminabsprache/i.test(h);
const maps = (halle, adr) => adr && !offen(halle) ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(halle + ', ' + adr)}` : null;

const S = { teams: [], team: null, email: '', istAdmin: false, zug: {}, zugFehler: null, spiele: [], offiziell: [], quelle: '', teamInfo: {}, stand: '', doc: { mitglieder: [], trainings: [], ausfall: {} }, ant: {}, me: '', admin: false, vergangen: false, offenId: null };
let fb = null;

// ---------- Termine ----------
function spielTermine() {
  return S.spiele.map(s => ({
    id: 'g' + s.id, typ: 'spiel', datum: s.datum, von: (!s.zeit || s.zeit === '23:59') ? '' : s.zeit,
    titel: `${s.heim} – ${s.gast}`, heimspiel: s.heimspiel, ergebnis: s.ergebnis && s.ergebnis !== '0:0' ? s.ergebnis : '',
    ort: s.halle, adresse: s.adresse, liga: s.liga, abgesagt: s.abgesagt || s.verzicht,
  }));
}
function trainingTermine() {
  const out = [], spielTage = new Set(S.spiele.map(s => s.datum));
  const start = pd(heute); start.setDate(start.getDate() - 120);
  const ende = pd(heute); ende.setDate(ende.getDate() + 120);
  for (const t of [...S.offiziell, ...(S.doc.trainings || [])]) {
    for (let d = new Date(start); d <= ende; d.setDate(d.getDate() + 1)) {
      const k = ds(d);
      if (d.getDay() !== Number(t.tag) || (t.ab && k < t.ab) || (t.bis_datum && k > t.bis_datum)) continue;
      const id = `t${t.id}_${k}`;
      out.push({ id, typ: 'training', datum: k, von: t.von, bis: t.bis, titel: t.halle || 'Training', ort: t.halle, abgesagt: !!S.doc.ausfall?.[id], spieltag: spielTage.has(k) });
    }
  }
  return out;
}
const alleTermine = () => [...spielTermine(), ...trainingTermine()].sort((a, b) => (a.datum + a.von).localeCompare(b.datum + b.von));
const aktive = () => S.doc.mitglieder.filter(m => !m.inaktiv);
const ant = (e, m) => S.ant[`${e}__${m}`];

function zaehle(e) {
  const c = { y: 0, n: 0, m: 0, o: 0 };
  for (const m of aktive()) c[ant(e.id, m.id)?.status || 'o']++;
  return c;
}

// ---------- Anzeige ----------
const view = () => ['termine', 'kader', 'statistik'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'termine';
function render() {
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.dataset.v === view()));
  const z = S.zug[S.email];
  S.admin = S.istAdmin || z?.rolle === 'trainer';
  S.me = z?.mitglied && S.doc.mitglieder.some(m => m.id === z.mitglied) ? z.mitglied : '';
  $('#wer').textContent = S.me ? S.doc.mitglieder.find(m => m.id === S.me).name : S.istAdmin ? 'Admin' : S.admin ? 'Trainer' : '';
  $('#app').innerHTML = { termine: rTermine, kader: rKader, statistik: rStatistik }[view()]();
}

function rTermine() {
  const liste = alleTermine().filter(e => S.vergangen ? e.datum < heute : e.datum >= heute);
  if (S.vergangen) liste.reverse();
  let h = `<div class="bar"><label class="chip"><input type="checkbox" id="f-verg"${S.vergangen ? ' checked' : ''}> Vergangene</label><span class="sp"></span>${S.admin ? '<button class="btn alt" data-act="trainings">Trainingszeiten</button>' : ''}</div>`;
  if (!S.me && !S.admin) h += `<div class="note">Deine E-Mail-Adresse ist noch keinem Spieler zugeordnet. Bitte den Trainer, sie bei dir im Kader einzutragen.</div>`;
  if (!aktive().length) h += `<div class="note">Noch kein Kader angelegt. ${S.admin ? 'Unter „Kader“ Spieler hinzufügen.' : 'Das macht der Trainer.'}</div>`;
  if (!S.offiziell.length && !(S.doc.trainings || []).length) h += `<div class="note">Noch keine Trainingszeiten hinterlegt${S.admin ? ' – oben auf „Trainingszeiten“.' : '.'}</div>`;
  let tag = '';
  for (const e of liste.slice(0, 80)) {
    if (e.datum !== tag) { h += `<h2 class="day${e.datum === heute ? ' today' : ''}">${fmtDay(e.datum)}${e.datum === heute ? ' · heute' : ''}</h2>`; tag = e.datum; }
    const c = zaehle(e), my = S.me ? ant(e.id, S.me)?.status : null;
    const kl = e.typ === 'training' ? 'tr' : e.heimspiel ? '' : 'aus';
    const badge = e.typ === 'training' ? 'Training' : e.heimspiel ? 'Heim' : 'Auswärts';
    const m = maps(e.ort, e.adresse);
    const ort = offen(e.ort) ? 'Halle noch offen' : m ? `<a href="${m}" target="_blank" rel="noopener">${esc(e.ort)}</a>` : esc(e.ort);
    h += `<div class="ev ${kl}${e.abgesagt ? ' abgesagt' : ''}" data-ev="${e.id}">
      <div class="time">${esc(e.von || 'offen')}</div>
      <div class="match"><span class="badge ${kl}">${badge}</span>${esc(e.titel)}${e.ergebnis ? ` <b>${esc(e.ergebnis)}</b>` : ''}${e.abgesagt ? ' (fällt aus)' : ''}</div>
      <div class="meta">${e.typ === 'training' ? `bis ${esc(e.bis)}` : `${esc(e.liga ?? '')} · ${ort}`}</div>
      <div class="cnt"><span class="y">${c.y}</span><span class="m">${c.m}</span><span class="n">${c.n}</span><span class="o">${c.o}</span></div>
      ${S.me && !e.abgesagt && e.datum >= heute ? `<div class="mine">${['y', 'm', 'n'].map(s => `<button class="${s}${my === s ? ' on' : ''}" data-rs="${s}" data-ev="${e.id}">${ST[s]}</button>`).join('')}</div>` : ''}
    </div>`;
  }
  if (!liste.length) h += `<div class="empty">Keine Termine.</div>`;
  return h;
}

function rKader() {
  const ms = [...S.doc.mitglieder].sort((a, b) => !!a.inaktiv - !!b.inaktiv || ROLLEN.indexOf(a.rolle) - ROLLEN.indexOf(b.rolle) || a.name.localeCompare(b.name));
  return `<div class="bar"><b>${aktive().length} aktiv</b><span class="sp"></span>${S.admin ? '<button class="btn" data-act="neu">+ Mitglied</button>' : ''}</div>
  ${S.admin ? '<div class="note">Wer eine E-Mail-Adresse eingetragen hat, kann sich mit genau dieser Adresse anmelden (Google oder Passwort) und sieht dann dieses Team. Ohne E-Mail (z. B. Kinder) sagst du als Trainer für die Person zu oder ab.</div>' : ''}
  ${ms.length ? `<table><tr><th>#</th><th>Name</th><th>Rolle</th>${S.admin ? '<th>Zugang</th>' : ''}</tr>${ms.map(m => { const z = zugVon(m.id); return `<tr class="${S.admin ? 'click' : ''}" data-m="${esc(m.id)}"${m.inaktiv ? ' style="opacity:.5"' : ''}><td class="nr">${esc(m.nr)}</td><td>${esc(m.name)}${m.inaktiv ? ' (inaktiv)' : ''}</td><td>${esc(m.rolle)}</td>${S.admin ? `<td class="hint">${z ? esc(z.email) + (z.rolle === 'trainer' ? ' · <b>Trainer</b>' : '') : '–'}</td>` : ''}</tr>`; }).join('')}</table>` : '<div class="empty">Noch niemand im Kader.</div>'}`;
}

function rStatistik() {
  const verg = alleTermine().filter(e => e.datum < heute && !e.abgesagt);
  const erfasst = verg.filter(e => aktive().some(m => ant(e.id, m.id)?.anwesend !== undefined));
  const kommend = alleTermine().filter(e => e.datum >= heute && !e.abgesagt).slice(0, 20);
  const rows = aktive().map(m => {
    const r = { m, tr: [0, 0], sp: [0, 0], antw: 0 };
    for (const e of erfasst) { const a = ant(e.id, m.id); const k = e.typ === 'training' ? 'tr' : 'sp'; r[k][0]++; if (a?.anwesend) r[k][1]++; }
    for (const e of kommend) if (ant(e.id, m.id)?.status) r.antw++;
    return r;
  });
  const pct = ([n, p]) => n ? Math.round(100 * p / n) : null;
  const bar = v => v == null ? '–' : `<div style="display:flex;gap:6px;align-items:center"><div class="meter" style="flex:1"><i style="width:${v}%"></i></div>${v} %</div>`;
  const schnitt = typ => { const ev = erfasst.filter(e => e.typ === typ); return ev.length ? (ev.reduce((s, e) => s + aktive().filter(m => ant(e.id, m.id)?.anwesend).length, 0) / ev.length).toFixed(1) : '–'; };
  rows.sort((a, b) => (pct(b.tr) ?? -1) - (pct(a.tr) ?? -1));
  return `<div class="kpis">
    <div class="kpi"><b>${schnitt('training')}</b><span>Ø im Training</span></div>
    <div class="kpi"><b>${schnitt('spiel')}</b><span>Ø beim Spiel</span></div>
    <div class="kpi"><b>${erfasst.length}</b><span>Termine mit Anwesenheit</span></div></div>
    ${erfasst.length ? '' : '<div class="note">Die Quoten erscheinen, sobald der Trainer bei vergangenen Terminen die Anwesenheit abhakt.</div>'}
    <table><tr><th>Name</th><th>Training</th><th class="hide-s">Spiele</th><th class="r" title="Antworten auf die nächsten ${kommend.length} Termine">Antworten</th></tr>
    ${rows.map(r => `<tr><td>${esc(r.m.name)}</td><td>${bar(pct(r.tr))}</td><td class="hide-s">${bar(pct(r.sp))}</td><td class="r">${r.antw}/${kommend.length}</td></tr>`).join('')}</table>`;
}

// ---------- Dialoge ----------
const dlg = $('#dlg');
const zeige = (titel, body) => { dlg.innerHTML = `<div class="dh"><h2>${esc(titel)}</h2><button class="x" data-act="zu">✕</button></div><div class="db">${body}</div>`; if (!dlg.open) dlg.showModal(); };

function dTermin(id) {
  const e = alleTermine().find(x => x.id === id); if (!e) return;
  S.offenId = id;
  const verg = e.datum < heute;
  const grp = (s, t) => { const ms = aktive().filter(m => (ant(id, m.id)?.status || 'o') === s); return ms.length ? `<div class="grp"><h3>${t} (${ms.length})</h3>${ms.map(m => {
    const a = ant(id, m.id) || {};
    return `<div class="row"><span class="nm">${esc(m.name)}${a.grund ? ` <span class="hint">– ${esc(a.grund)}</span>` : ''}</span>
      ${S.admin ? `<select data-set="${esc(m.id)}">${['', 'y', 'm', 'n'].map(v => `<option value="${v}"${(a.status || '') === v ? ' selected' : ''}>${v ? ST[v] : 'keine Antwort'}</option>`).join('')}</select>` : ''}
      ${S.admin && verg ? `<label class="chk"><input type="checkbox" data-anw="${esc(m.id)}"${a.anwesend ? ' checked' : ''}> da</label>` : a.anwesend ? '<span class="badge tr">anwesend</span>' : ''}</div>`; }).join('')}</div>` : ''; };
  const my = S.me ? ant(id, S.me) || {} : null;
  zeige(e.typ === 'training' ? 'Training' : e.titel, `
    <div class="hint">${fmtDay(e.datum)} · ${esc(e.von || 'Zeit offen')}${e.bis ? '–' + esc(e.bis) : ''} · ${esc(offen(e.ort) ? 'Halle offen' : e.ort)}${e.adresse ? ', ' + esc(e.adresse) : ''}</div>
    ${e.typ === 'spiel' ? '<div class="hint">Spieldaten automatisch von basketball-bund.net.</div>' : ''}
    ${e.typ === 'training' && e.spieltag ? '<div class="note" style="margin-top:8px">An diesem Tag ist auch ein Spiel.</div>' : ''}
    ${my && !e.abgesagt && !verg ? `<div class="f" style="margin-top:12px"><label class="w">Meine Antwort<span class="mine" style="margin:0">${['y', 'm', 'n'].map(s => `<button class="${s}${my.status === s ? ' on' : ''}" data-rs="${s}" data-ev="${id}">${ST[s]}</button>`).join('')}</span></label>
      <label class="w">Grund (optional)<input id="grund" value="${esc(my.grund)}" placeholder="z. B. krank, Arbeit"></label></div>` : ''}
    ${S.admin && e.typ === 'training' ? `<p><button class="btn alt small" data-act="ausfall">${e.abgesagt ? 'Training findet doch statt' : 'Training fällt aus'}</button></p>` : ''}
    ${grp('y', 'Zusagen')}${grp('m', 'Vielleicht')}${grp('n', 'Absagen')}${grp('o', 'Keine Antwort')}`);
}

const zugVon = mId => Object.values(S.zug).find(z => z.mitglied === mId);
function dMitglied(id) {
  const m = S.doc.mitglieder.find(x => x.id === id) || { id: '', name: '', nr: '', rolle: 'Spieler' };
  const z = zugVon(m.id);
  zeige(m.id ? 'Mitglied bearbeiten' : 'Neues Mitglied', `<form id="mf" class="f">
    <label class="w">Name<input name="name" required value="${esc(m.name)}"></label>
    <label>Trikotnummer<input name="nr" inputmode="numeric" value="${esc(m.nr)}"></label>
    <label>Rolle<select name="rolle">${ROLLEN.map(r => `<option${r === m.rolle ? ' selected' : ''}>${r}</option>`).join('')}</select></label>
    <label class="w">E-Mail für den Login (optional)<input name="email" type="email" value="${esc(z?.email)}" placeholder="z. B. name@gmail.com"></label>
    <label class="w chk"><input type="checkbox" name="trainer"${z?.rolle === 'trainer' ? ' checked' : ''}> darf das Team bearbeiten (Trainer-Rechte)</label>
    ${m.id ? `<label class="w chk"><input type="checkbox" name="inaktiv"${m.inaktiv ? ' checked' : ''}> inaktiv (taucht nicht mehr in Listen auf, Statistik bleibt)</label>` : ''}
    <div class="w"><button class="btn">Speichern</button></div>
    <input type="hidden" name="mid" value="${esc(m.id)}"></form>
    <p class="hint">Die E-Mail-Adresse sehen nur Trainer. Inaktive verlieren ihren Zugang.</p>`);
}

function dTrainings() {
  const ts = S.doc.trainings || [];
  const off = S.offiziell.map(t => `<div class="row"><span class="nm"><b>${TAGE[t.tag]}</b> ${esc(t.von)}–${esc(t.bis)} · ${esc(t.halle)}</span><span class="hint">Vereinsseite</span></div>`).join('');
  zeige('Trainingszeiten', `${off ? `<div class="grp"><h3>Von der Vereinsseite</h3>${off}<p class="hint">Wird täglich automatisch von <a href="${esc(S.quelle)}" target="_blank" rel="noopener">der Teamseite</a> übernommen. Ändern bitte dort.</p></div><div class="grp"><h3>Zusätzliche Trainings</h3></div>` : ''}<p class="hint">Wiederkehrende Trainings. Sie erscheinen automatisch jede Woche in den Terminen; einzelne Ausfälle markierst du direkt am Termin.</p>
    ${ts.map(t => `<div class="row"><span class="nm"><b>${TAGE[t.tag]}</b> ${esc(t.von)}–${esc(t.bis)} · ${esc(t.halle)}${t.ab || t.bis_datum ? ` <span class="hint">(${t.ab ? 'ab ' + esc(t.ab) : ''} ${t.bis_datum ? 'bis ' + esc(t.bis_datum) : ''})</span>` : ''}</span><button class="btn alt small" data-del-tr="${esc(t.id)}">Löschen</button></div>`).join('') || '<div class="hint">Noch keine.</div>'}
    <form id="tf" class="f" style="margin-top:14px">
      <label>Wochentag<select name="tag">${[1, 2, 3, 4, 5, 6, 0].map(i => `<option value="${i}">${TAGE[i]}</option>`).join('')}</select></label>
      <label>Halle<input name="halle" required placeholder="z. B. Wiesenstraße"></label>
      <label>von<input name="von" type="time" required value="19:30"></label>
      <label>bis<input name="bis" type="time" required value="21:30"></label>
      <label>gilt ab (optional)<input name="ab" type="date"></label>
      <label>gilt bis (optional)<input name="bis_datum" type="date"></label>
      <div class="w"><button class="btn">Training hinzufügen</button></div></form>`);
}

// ---------- Speichern ----------
async function saveDoc(patch) {
  const { doc, setDoc } = fb.fs;
  await setDoc(doc(fb.db, 'teams', TEAM), patch, { merge: true });
}
async function saveAnt(evId, mId, patch) {
  const { doc, setDoc, serverTimestamp } = fb.fs;
  S.ant[`${evId}__${mId}`] = { ...(S.ant[`${evId}__${mId}`] || {}), ...patch };
  await setDoc(doc(fb.db, 'teams', TEAM, 'antworten', `${evId}__${mId}`), { ...patch, geaendert: serverTimestamp() }, { merge: true });
}
const fehler = e => { console.error(e); alert('Speichern fehlgeschlagen: ' + (e.code || e.message)); };

document.addEventListener('click', async ev => {
  const t = ev.target.closest('button,[data-ev],[data-m],[data-act]'); if (!t) return;
  try {
    if (t.dataset.rs) {
      ev.stopPropagation();
      const g = $('#grund')?.value;
      await saveAnt(t.dataset.ev, S.me, { status: t.dataset.rs, ...(g !== undefined ? { grund: g } : {}) });
      render(); if (dlg.open) dTermin(t.dataset.ev); return;
    }
    const a = t.dataset.act;
    if (a === 'zu') return dlg.close();
    if (a === 'trainings') return dTrainings();
    if (a === 'neu') return dMitglied('');
    if (a === 'ausfall') {
      const weg = !!S.doc.ausfall?.[S.offenId];
      S.doc.ausfall = { ...(S.doc.ausfall || {}) }; if (weg) delete S.doc.ausfall[S.offenId]; else S.doc.ausfall[S.offenId] = true;
      await saveDoc({ ausfall: { [S.offenId]: weg ? fb.fs.deleteField() : true } }); render(); return dTermin(S.offenId);
    }
    if (t.dataset.delTr) { S.doc.trainings = S.doc.trainings.filter(x => x.id !== t.dataset.delTr); await saveDoc({ trainings: S.doc.trainings }); render(); return dTrainings(); }
    if (t.dataset.m && S.admin) return dMitglied(t.dataset.m);
    if (t.dataset.ev && t.classList.contains('ev')) return dTermin(t.dataset.ev);
  } catch (e) { fehler(e); }
});
document.addEventListener('change', async ev => {
  const t = ev.target;
  try {
    if (t.id === 'f-verg') { S.vergangen = t.checked; return render(); }
    if (t.id === 'grund' && S.me) return saveAnt(S.offenId, S.me, { grund: t.value });
    if (t.dataset.set) { await saveAnt(S.offenId, t.dataset.set, { status: t.value || null }); render(); return dTermin(S.offenId); }
    if (t.dataset.anw) { await saveAnt(S.offenId, t.dataset.anw, { anwesend: t.checked }); render(); }
  } catch (e) { fehler(e); }
});
document.addEventListener('submit', async ev => {
  ev.preventDefault();
  const f = Object.fromEntries(new FormData(ev.target));
  try {
    if (ev.target.id === 'mf') {
      const m = { id: f.mid || uid(), name: f.name.trim(), nr: f.nr.trim(), rolle: f.rolle, ...(f.inaktiv ? { inaktiv: true } : {}) };
      S.doc.mitglieder = [...S.doc.mitglieder.filter(x => x.id !== m.id), m];
      await saveDoc({ mitglieder: S.doc.mitglieder });
      const { doc, setDoc, deleteDoc } = fb.fs;
      const alt = zugVon(m.id), email = m.inaktiv ? '' : (f.email || '').trim().toLowerCase();
      if (alt && alt.email !== email) await deleteDoc(doc(fb.db, 'teams', TEAM, 'zugang', alt.email));
      if (email) await setDoc(doc(fb.db, 'teams', TEAM, 'zugang', email), { email, rolle: f.trainer ? 'trainer' : 'mitglied', mitglied: m.id });
      dlg.close(); render();
    }
    if (ev.target.id === 'tf') {
      const tr = { id: uid(), tag: Number(f.tag), von: f.von, bis: f.bis, halle: f.halle.trim(), ...(f.ab ? { ab: f.ab } : {}), ...(f.bis_datum ? { bis_datum: f.bis_datum } : {}) };
      S.doc.trainings = [...(S.doc.trainings || []), tr].sort((a, b) => ((a.tag + 6) % 7) - ((b.tag + 6) % 7) || a.von.localeCompare(b.von));
      await saveDoc({ trainings: S.doc.trainings }); render(); dTrainings();
    }
  } catch (e) { fehler(e); }
});
window.addEventListener('hashchange', render);

// ---------- Login ----------
const authFehler = c => /invalid-credential|wrong-password|user-not-found|invalid-login/.test(c) ? 'E-Mail oder Passwort falsch.'
  : /email-already-in-use/.test(c) ? 'Für diese E-Mail gibt es schon ein Konto – bitte anmelden (oder „Passwort vergessen“).'
  : /weak-password/.test(c) ? 'Passwort zu kurz (mind. 6 Zeichen).'
  : /invalid-email/.test(c) ? 'Ungültige E-Mail-Adresse.'
  : /too-many/.test(c) ? 'Zu viele Versuche – bitte kurz warten.'
  : /popup-closed|cancelled-popup/.test(c) ? '' : `Fehler (${c}).`;

function zeigeBereich(was) {
  $('#login').hidden = was !== 'login'; $('#app').hidden = was !== 'app'; $('#nav').hidden = was !== 'app';
}
function showLogin(msg = '', ok = '') {
  zeigeBereich('login');
  $('#login').innerHTML = `<h2>Anmelden</h2>
    <button class="google" data-login="google">Mit Google anmelden</button>
    <div class="oder">oder mit E-Mail</div>
    <form id="lf"><input type="email" id="em" placeholder="E-Mail" autocomplete="email" required>
    <input type="password" id="pw" placeholder="Passwort" autocomplete="current-password">
    <div class="err">${esc(msg)}</div><div class="ok">${esc(ok)}</div>
    <button>Anmelden</button></form>
    <p class="links"><a href="#" data-login="neu">Konto erstellen</a> · <a href="#" data-login="reset">Passwort vergessen</a></p>
    <p class="hint">Nimm die E-Mail-Adresse, die dein Trainer im Kader eingetragen hat.</p>`;
  $('#lf').addEventListener('submit', async e => {
    e.preventDefault(); e.stopPropagation();
    try { await fb.auth.signInWithEmailAndPassword(fb.authObj, $('#em').value.trim(), $('#pw').value); }
    catch (err) { showLogin(authFehler(err.code || err.message)); }
  }, true);
}
function showVerify(user, msg = '') {
  zeigeBereich('login');
  $('#login').innerHTML = `<h2>E-Mail bestätigen</h2>
    <p>Wir haben dir einen Link an <b>${esc(user.email)}</b> geschickt. Klick ihn an und komm dann hierher zurück.</p>
    <div class="err">${esc(msg)}</div>
    <button data-login="bestaetigt">Ich habe bestätigt</button>
    <p class="links"><a href="#" data-login="nochmal">Link nochmal schicken</a> · <a href="#" data-login="aus">Abmelden</a></p>`;
}
document.addEventListener('click', async ev => {
  const t = ev.target.closest('[data-login]'); if (!t) return;
  ev.preventDefault(); ev.stopImmediatePropagation();
  const A = fb.auth, a = fb.authObj, em = () => $('#em')?.value.trim(), pw = () => $('#pw')?.value;
  try {
    switch (t.dataset.login) {
      case 'google': await A.signInWithPopup(a, new A.GoogleAuthProvider()); break;
      case 'neu':
        if (!em() || !pw()) return showLogin('Für ein neues Konto E-Mail und ein Passwort (mind. 6 Zeichen) eingeben, dann „Konto erstellen“.');
        { const c = await A.createUserWithEmailAndPassword(a, em(), pw()); await A.sendEmailVerification(c.user); showVerify(c.user); } break;
      case 'reset':
        if (!em()) return showLogin('Erst oben die E-Mail eingeben, dann „Passwort vergessen“.');
        await A.sendPasswordResetEmail(a, em()); showLogin('', 'Link zum Zurücksetzen ist unterwegs.'); break;
      case 'bestaetigt':
        await a.currentUser.reload();
        if (!a.currentUser.emailVerified) return showVerify(a.currentUser, 'Noch nicht bestätigt – bitte den Link in der E-Mail anklicken.');
        await a.currentUser.getIdToken(true); angemeldet(a.currentUser); break;
      case 'nochmal': await A.sendEmailVerification(a.currentUser); showVerify(a.currentUser, 'Neuer Link verschickt.'); break;
      case 'aus': await A.signOut(a); break;
    }
  } catch (err) { const m = authFehler(err.code || err.message); if (m) showLogin(m); }
}, true);

// ---------- Teamauswahl ----------
function showPicker() {
  zeigeBereich('app'); $('#nav').hidden = true;
  $('#teamName').textContent = '';
  let letzt = ''; try { letzt = localStorage.getItem('wp_team') || ''; } catch { }
  const gruppe = n => n.startsWith('Herren') ? 'Herren' : n.startsWith('Damen') ? 'Damen' : 'Jugend';
  let h = '<h2 class="day">Team wählen</h2><div class="picker">', g = '';
  for (const t of S.teams) {
    if (gruppe(t.name) !== g) { g = gruppe(t.name); h += `<h3 class="hall">${g}</h3>`; }
    h += `<a href="?team=${encodeURIComponent(t.slug)}"${t.slug === letzt ? ' class="last"' : ''}>${esc(t.name)}<small>${esc(t.ligen?.[0] ?? '')}</small></a>`;
  }
  $('#app').innerHTML = h + '</div>';
}

// ---------- Daten ----------
function angemeldet(user) {
  fb.unsubs.forEach(u => u()); fb.unsubs = [];
  S.email = (user.email || '').toLowerCase();
  $('#stand').innerHTML = `<span id="wer"></span> <a href="./?wahl" title="Team wechseln">Teams</a><button id="logout">Abmelden</button>`;
  $('#logout').addEventListener('click', () => fb.auth.signOut(fb.authObj));
  const { fs } = fb;
  fs.getDoc(fs.doc(fb.db, 'admins', S.email)).then(d => { S.istAdmin = d.exists(); if (S.team) render(); }).catch(() => { });
  if (!S.team) return showPicker();
  zeigeBereich('app');
  const keinZugang = e => {
    console.error(e);
    $('#nav').hidden = true;
    $('#app').innerHTML = e.code === 'permission-denied'
      ? `<div class="empty">Du bist mit <b>${esc(S.email)}</b> angemeldet, hast aber noch keinen Zugang zu ${esc(S.team.name)}.<br>Bitte deinen Trainer, genau diese Adresse bei dir im Kader einzutragen.<br><br><a href="./?wahl">Anderes Team</a></div>`
      : `<div class="empty">Daten konnten nicht geladen werden (${esc(e.code || e.message)}).</div>`;
  };
  fb.unsubs.push(fs.onSnapshot(fs.doc(fb.db, 'teams', TEAM), d => {
    S.doc = { mitglieder: [], trainings: [], ausfall: {}, ...(d.data() || {}) };
    if (!dlg.open) render();
  }, keinZugang));
  // Eigener Zugang (darf jeder lesen); die ganze Liste mit E-Mail-Adressen nur Trainer/Admin
  fb.unsubs.push(fs.onSnapshot(fs.doc(fb.db, 'teams', TEAM, 'zugang', S.email), d => {
    if (d.exists()) S.zug[S.email] = d.data(); else delete S.zug[S.email];
    if (!dlg.open) render();
  }, keinZugang));
  fb.unsubs.push(fs.onSnapshot(fs.collection(fb.db, 'teams', TEAM, 'zugang'), snap => {
    const eigen = S.zug[S.email];
    S.zug = {}; snap.forEach(d => { S.zug[d.id] = d.data(); });
    if (eigen && !S.zug[S.email]) S.zug[S.email] = eigen;
    if (!dlg.open) render();
  }, () => { /* kein Trainer: Liste nicht lesbar, ist so gewollt */ }));
  fb.unsubs.push(fs.onSnapshot(fs.collection(fb.db, 'teams', TEAM, 'antworten'), snap => {
    S.ant = {}; snap.forEach(d => { S.ant[d.id] = d.data(); });
    if (!dlg.open) render();
  }, keinZugang));
}

async function start() {
  const [sp, tj] = await Promise.all([
    fetch(SPIELPLAN + 'spiele.json?t=' + Date.now()).then(r => { if (!r.ok) throw new Error('Spielplan: HTTP ' + r.status); return r.json(); }),
    fetch('data/teams.json?t=' + Date.now()).then(r => { if (!r.ok) throw new Error('Teams: HTTP ' + r.status); return r.json(); }),
  ]);
  S.teams = tj.teams;
  const wahl = (QS.get('team') || '').toLowerCase();
  S.team = S.teams.find(t => t.slug === wahl || String(t.teamId) === wahl) || null;
  if (!S.team && !wahl) { // ohne Adresse: zuletzt benutztes Team
    let letzt = ''; try { letzt = localStorage.getItem('wp_team') || ''; } catch { }
    if (letzt && !QS.has('wahl')) S.team = S.teams.find(t => t.slug === letzt) || null;
  }
  if (S.team) {
    TEAM = String(S.team.teamId);
    try { localStorage.setItem('wp_team', S.team.slug); } catch { }
    if (!QS.get('team')) history.replaceState(null, '', `?team=${S.team.slug}${location.hash}`);
    S.spiele = sp.spiele.filter(s => String(s.teamId) === TEAM);
    S.quelle = S.team.quelle || '';
    S.offiziell = (S.team.trainings || []).map(t => ({ ...t, id: `o${t.tag}-${t.von.replace(':', '')}-${t.halle.toLowerCase().replace(/[^a-z0-9]+/g, '')}` }));
    $('#teamName').textContent = S.team.name;
    document.title = `WieselPlus ${S.team.name}`;
  }
  S.stand = `Spiele Stand ${new Date(sp.stand).toLocaleDateString('de-DE')}`;

  if (!firebaseConfig) {
    zeigeBereich('app'); $('#nav').hidden = true;
    $('#app').innerHTML = `<div class="note">Firebase ist noch nicht eingerichtet: Konfiguration in <code>docs/firebase-config.js</code> eintragen (siehe README).</div>`;
    return;
  }
  const [{ initializeApp }, auth, fs] = await Promise.all([import(FB + 'firebase-app.js'), import(FB + 'firebase-auth.js'), import(FB + 'firebase-firestore.js')]);
  const app = initializeApp(firebaseConfig);
  fb = { auth, fs, authObj: auth.getAuth(app), db: fs.getFirestore(app), unsubs: [] };
  auth.onAuthStateChanged(fb.authObj, user => {
    fb.unsubs.forEach(u => u()); fb.unsubs = [];
    if (!user) { $('#stand').textContent = ''; return showLogin(); }
    if (!user.emailVerified) return showVerify(user);
    angemeldet(user);
  });
}
start().catch(e => { zeigeBereich('app'); $('#app').innerHTML = `<div class="empty">Konnte nicht laden (${esc(e.message)}).</div>`; });
