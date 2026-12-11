// WieselPlus – Team-App: Termine (Spiele aus dem DBB-Sync + Trainings), Kader, Zu-/Absagen, Statistik.
// Spiele kommen live aus dem Repo wiesel-spielplan (täglicher DBB-Abruf, gleiche GitHub-Pages-Domain), alles andere aus Firebase (eigenes Projekt):
//   teams/{teamId}                       { mitglieder:[{id,name,nr,rolle}], trainings:[{id,tag,von,bis,halle,ab,bis_datum}], ausfall:{eventId:true} }
//   teams/{teamId}/antworten/{eventId__mitgliedId}   { status:'y'|'n'|'m', grund, anwesend }
//   Trainings: data/trainings.json (täglich von der Vereins-Website) + zusätzliche aus Firebase.
// Team wählen per ?t=<DBB teamPermanentId>; ohne Parameter gilt DEFAULT_TEAM.
import { firebaseConfig, MITGLIED_EMAIL, TRAINER_EMAIL } from './firebase-config.js?v=2';

const DEFAULT_TEAM = '313394'; // Herren 2
const SPIELPLAN = '/wiesel-spielplan/data/'; // GitHub Pages von wieselbasketball/wiesel-spielplan
const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';
const TAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const ROLLEN = ['Spieler', 'Trainer', 'Co-Trainer', 'Betreuer'];
const ST = { y: 'Zusage', n: 'Absage', m: 'Vielleicht' };
const TEAM = new URLSearchParams(location.search).get('t') || DEFAULT_TEAM;

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ds = d => d.toLocaleDateString('sv-SE');
const pd = s => new Date(s + 'T12:00:00');
const heute = ds(new Date());
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const fmtDay = d => `${TAGE[pd(d).getDay()]}, ${pd(d).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })}`;
const offen = h => !h || /^n\.?\s*n\.?$/i.test(h) || /terminabsprache/i.test(h);
const maps = (halle, adr) => adr && !offen(halle) ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(halle + ', ' + adr)}` : null;

const S = { spiele: [], offiziell: [], quelle: '', teamInfo: {}, stand: '', doc: { mitglieder: [], trainings: [], ausfall: {} }, ant: {}, me: '', admin: false, vergangen: false, offenId: null };
try { S.me = localStorage.getItem('wp_me_' + TEAM) || ''; } catch { }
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
  const sel = $('#meSel');
  sel.innerHTML = `<option value="">wählen …</option>` + aktive().map(m => `<option value="${esc(m.id)}"${m.id === S.me ? ' selected' : ''}>${esc(m.name)}</option>`).join('');
  $('#app').innerHTML = { termine: rTermine, kader: rKader, statistik: rStatistik }[view()]();
}

function rTermine() {
  const liste = alleTermine().filter(e => S.vergangen ? e.datum < heute : e.datum >= heute);
  if (S.vergangen) liste.reverse();
  let h = `<div class="bar"><label class="chip"><input type="checkbox" id="f-verg"${S.vergangen ? ' checked' : ''}> Vergangene</label><span class="sp"></span>${S.admin ? '<button class="btn alt" data-act="trainings">Trainingszeiten</button>' : ''}</div>`;
  if (!S.me && aktive().length) h += `<div class="note">Wähle oben bei „Ich bin“ deinen Namen, dann kannst du direkt zu- oder absagen.</div>`;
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
  ${ms.length ? `<table><tr><th>#</th><th>Name</th><th>Rolle</th></tr>${ms.map(m => `<tr class="${S.admin ? 'click' : ''}" data-m="${esc(m.id)}"${m.inaktiv ? ' style="opacity:.5"' : ''}><td class="nr">${esc(m.nr)}</td><td>${esc(m.name)}${m.inaktiv ? ' (inaktiv)' : ''}</td><td>${esc(m.rolle)}</td></tr>`).join('')}</table>` : '<div class="empty">Noch niemand im Kader.</div>'}`;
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

function dMitglied(id) {
  const m = S.doc.mitglieder.find(x => x.id === id) || { id: '', name: '', nr: '', rolle: 'Spieler' };
  zeige(m.id ? 'Mitglied bearbeiten' : 'Neues Mitglied', `<form id="mf" class="f">
    <label class="w">Name<input name="name" required value="${esc(m.name)}"></label>
    <label>Trikotnummer<input name="nr" inputmode="numeric" value="${esc(m.nr)}"></label>
    <label>Rolle<select name="rolle">${ROLLEN.map(r => `<option${r === m.rolle ? ' selected' : ''}>${r}</option>`).join('')}</select></label>
    ${m.id ? `<label class="w chk"><input type="checkbox" name="inaktiv"${m.inaktiv ? ' checked' : ''}> inaktiv (taucht nicht mehr in Listen auf, Statistik bleibt)</label>` : ''}
    <div class="w"><button class="btn">Speichern</button></div>
    <input type="hidden" name="id" value="${esc(m.id)}"></form>
    <p class="hint">Bitte nur Name, Nummer und Rolle – keine Telefonnummern o. Ä., der Zugang ist ein gemeinsames Passwort.</p>`);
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
    if (t.id === 'meSel') { S.me = t.value; try { localStorage.setItem('wp_me_' + TEAM, S.me); } catch { } return render(); }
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
      const m = { id: f.id || uid(), name: f.name.trim(), nr: f.nr.trim(), rolle: f.rolle, ...(f.inaktiv ? { inaktiv: true } : {}) };
      S.doc.mitglieder = [...S.doc.mitglieder.filter(x => x.id !== m.id), m];
      await saveDoc({ mitglieder: S.doc.mitglieder }); dlg.close(); render();
    }
    if (ev.target.id === 'tf') {
      const tr = { id: uid(), tag: Number(f.tag), von: f.von, bis: f.bis, halle: f.halle.trim(), ...(f.ab ? { ab: f.ab } : {}), ...(f.bis_datum ? { bis_datum: f.bis_datum } : {}) };
      S.doc.trainings = [...(S.doc.trainings || []), tr].sort((a, b) => ((a.tag + 6) % 7) - ((b.tag + 6) % 7) || a.von.localeCompare(b.von));
      await saveDoc({ trainings: S.doc.trainings }); render(); dTrainings();
    }
  } catch (e) { fehler(e); }
});
window.addEventListener('hashchange', render);

// ---------- Login & Daten ----------
function showLogin(msg = '') {
  $('#app').hidden = true; $('#nav').hidden = true; $('#login').hidden = false;
  $('#login').innerHTML = `<h2>Login</h2><form id="lf"><input type="password" id="pw" placeholder="Passwort" autocomplete="current-password" autofocus>
    <div class="err">${esc(msg)}</div><button>Anmelden</button></form>`;
  $('#lf').addEventListener('submit', async e => {
    e.preventDefault(); e.stopPropagation();
    const pw = $('#pw').value; let last;
    for (const em of [MITGLIED_EMAIL, TRAINER_EMAIL]) {
      try { await fb.auth.signInWithEmailAndPassword(fb.authObj, em, pw); return; }
      catch (err) { last = err; if (!/invalid-credential|wrong-password|user-not-found|invalid-login/.test(err?.code || '')) break; }
    }
    const c = last?.code || '';
    showLogin(/invalid|wrong|not-found/.test(c) ? 'Passwort falsch.' : /too-many/.test(c) ? 'Zu viele Versuche – bitte kurz warten.' : `Anmeldung fehlgeschlagen (${c || last?.message}).`);
  }, true);
}

async function start() {
  const [sp, teams, tr] = await Promise.all([
    fetch(SPIELPLAN + 'spiele.json?t=' + Date.now()).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }),
    fetch(SPIELPLAN + 'teams-cache.json?t=' + Date.now()).then(r => r.ok ? r.json() : {}).catch(() => ({})),
    fetch('data/trainings.json?t=' + Date.now()).then(r => r.ok ? r.json() : {}).catch(() => ({})),
  ]);
  const tq = tr.teams?.[TEAM] || {};
  S.quelle = tq.quelle || '';
  S.offiziell = (tq.trainings || []).map(t => ({ ...t, id: `o${t.tag}-${t.von.replace(':', '')}-${t.halle.toLowerCase().replace(/[^a-z0-9]+/g, '')}` }));
  S.spiele = sp.spiele.filter(s => String(s.teamId) === TEAM);
  const ti = teams[TEAM] || {};
  const name = /senior/i.test(ti.ak || '') ? `${ti.geschlecht === 'w' ? 'Damen' : 'Herren'} ${ti.nummer ?? ''}` : `${ti.geschlecht === 'w' ? 'w' : 'm'}${ti.ak ?? ''}-${ti.nummer ?? ''}`;
  $('#teamName').textContent = ti.ak ? name : 'Team';
  document.title = `WieselPlus ${$('#teamName').textContent}`;
  S.stand = `Spiele Stand ${new Date(sp.stand).toLocaleDateString('de-DE')}`;

  if (!firebaseConfig) {
    $('#app').hidden = false;
    $('#app').innerHTML = `<div class="note">Firebase ist noch nicht eingerichtet: Konfiguration in <code>docs/firebase-config.js</code> eintragen (siehe README).</div>`;
    return;
  }
  const [{ initializeApp }, auth, fs] = await Promise.all([import(FB + 'firebase-app.js'), import(FB + 'firebase-auth.js'), import(FB + 'firebase-firestore.js')]);
  const app = initializeApp(firebaseConfig);
  fb = { auth, fs, authObj: auth.getAuth(app), db: fs.getFirestore(app), unsubs: [] };
  auth.onAuthStateChanged(fb.authObj, user => {
    fb.unsubs.forEach(u => u()); fb.unsubs = [];
    if (!user) return showLogin();
    S.admin = user.email === TRAINER_EMAIL;
    $('#login').hidden = true; $('#app').hidden = false; $('#nav').hidden = false;
    $('#stand').innerHTML = `${esc(S.stand)}${S.admin ? ' · Trainer' : ''}<button id="logout">Abmelden</button>`;
    $('#logout').addEventListener('click', () => auth.signOut(fb.authObj));
    const err = e => { console.error(e); $('#app').innerHTML = `<div class="empty">Daten konnten nicht geladen werden (${esc(e.code || e.message)}).</div>`; };
    fb.unsubs.push(fs.onSnapshot(fs.doc(fb.db, 'teams', TEAM), d => {
      S.doc = { mitglieder: [], trainings: [], ausfall: {}, ...(d.data() || {}) };
      if (!dlg.open) render();
    }, err));
    fb.unsubs.push(fs.onSnapshot(fs.collection(fb.db, 'teams', TEAM, 'antworten'), snap => {
      S.ant = {}; snap.forEach(d => { S.ant[d.id] = d.data(); });
      if (!dlg.open) render();
    }, err));
    render();
  });
}
start().catch(e => { $('#app').hidden = false; $('#app').innerHTML = `<div class="empty">Konnte nicht laden (${esc(e.message)}).</div>`; });
