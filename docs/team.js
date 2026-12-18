// WieselPlus – Team-App für alle Teams der Weddinger Wiesel: Termine, Zu-/Absagen, Kader, Statistik.
// Team per Adresse: ?team=herren-2 (Kürzel aus data/teams.json, erzeugt von sync.mjs).
// Spiele: live aus dem Repo wiesel-spielplan (täglicher DBB-Abruf, GitHub Pages; erlaubt Abruf von anderen Domains).
// Trainings: data/teams.json (täglich von der Teamseite der Vereins-Website) + zusätzliche aus Firebase.
// Firebase (eigenes Projekt), Login per Google oder E-Mail/Passwort (E-Mail muss bestätigt sein):
//   admins/{email}                                   {}  → darf alle Teams bearbeiten (in der Konsole anlegen)
//   users/{email}/teams/{teamId}                     { rolle, mitglied } → „Meine Teams“, nur selbst lesbar
//   teams/{teamId}                                   { mitglieder:[{id,name,nr,rolle,inaktiv?}], trainings:[…], ausfall:{eventId:true} }
//   teams/{teamId}/zugang/{email}                    { email, rolle:'trainer'|'mitglied', mitglied:<mitgliedId> }
//   teams/{teamId}/antworten/{eventId__mitgliedId}   { status:'y'|'n'|'m', grund (= Kommentar zur Antwort) }
//   teams/{teamId}/extras/{xid}                      { titel, datum, von, bis, ort, info, wiederholung:'keine'|'w1'|'w2'|'m1', serieBis,
//                                                      fristStd, max, alle:bool, personen:[mitgliedId], ausfall:{datum:true} }
//   teams/{teamId}/extras/{xid}/antworten/{datum__mitgliedId}  wie oben; nur sichtbar für Trainer + Personenkreis
import { firebaseConfig } from './firebase-config.js?v=50';
import { SPRACHE, LOCALE, starteSprache } from './i18n.js?v=58';
import { kontoMail } from './kontomail.js?v=1';
import { starteTour } from './tour.js?v=1';
import { fristZeit, beginnVon, regelOk } from './frist.js?v=1';
import { rechner as erfolgsRechnen, istTeamAbz, SCHUTZ_MAX, altVon, altGedeckt, altFrueh } from './erfolge.js?v=3';
import { level, meilensteine, treue, sammlung, teamRekorde, hallenLegende } from './karriere.js?v=4';
import { saisonName, saisonsVon, saisonZeilen, mitAltTerminen, erstesDatum, aktuellerSaisonStart, saisonAltNeu, aufgabenJeArt, wtRegel } from './profil.js?v=5';
starteSprache();

// Nachbar-Apps auf eigenen Subdomains von wieselplus.de (Repos wiesel-spielplan und sr-quittung)
const SPIELPLAN = 'https://spielplan.wieselplus.de/data/';
const SR_QUITTUNG = 'https://quittung.wieselplus.de/', SPIELPLAN_SEITE = 'https://spielplan.wieselplus.de/';
const ASSISTR = 'http://assistr.weddinger-wiesel.de/'; // Coaching-Tool des Vereins, Link nur für Trainer // GitHub Pages von wieselbasketball/wiesel-spielplan
const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';
const TAGE = SPRACHE() === 'en' ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] : ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const ROLLEN = ['Spieler', 'Trainer', 'Co-Trainer', 'Betreuer'];
const ST = { y: 'Zusage', n: 'Absage', m: 'Vielleicht' };
const QS = new URLSearchParams(location.search);
// Kurze Einladungslinks: ?e=<team>.<code> (Spieler) bzw. ?t=<team>.<code> (Trainer). Intern weiter als team/einladung/als,
// damit alte Links (?team=…&einladung=…[&als=trainer]) unverändert funktionieren.
for (const [k, als] of [['e', ''], ['t', 'trainer']]) {
  const m = /^([a-z0-9-]+)\.([A-Za-z0-9]{8,64})$/.exec(QS.get(k) || ''); QS.delete(k); if (!m) continue;
  QS.set('team', m[1]); QS.set('einladung', m[2]); if (als) QS.set('als', als); else QS.delete('als');
}
let TEAM = null; // DBB-Team-ID als String, gesetzt in start()
// Offene Einladung auf diesem Gerät merken (7 Tage): Kommt jemand nach Registrierung/Bestätigung ohne den Link zurück
// (z. B. über „Zur App“ oder das Startsymbol), geht es einmal automatisch zum Beitritt weiter.
if (QS.get('einladung') && QS.get('team')) localStorage.setItem('wp-einladung', JSON.stringify({ team: QS.get('team'), einladung: QS.get('einladung'), als: QS.get('als') || '', bis: Date.now() + 7 * 864e5 }));

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ds = d => d.toLocaleDateString('sv-SE');
const pd = s => new Date(s + 'T12:00:00');
const heute = ds(new Date());
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const fmtDay = d => `${TAGE[pd(d).getDay()]}, ${pd(d).toLocaleDateString(LOCALE(), { day: '2-digit', month: '2-digit', year: 'numeric' })}`;
const offen = h => !h || /^n\.?\s*n\.?$/i.test(h) || /terminabsprache/i.test(h);
const maps = (halle, adr) => adr && !offen(halle) ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(halle + ', ' + adr)}` : null;

const S = { kg: {}, art: 'alle', stat: { preset: 'v28', von: '', bis: '', art: 'alle', person: '' }, beitritte: {}, namen: {}, einladungen: [], mails: {}, teams: [], meine: {}, uebersicht: {}, team: null, email: '', istAdmin: false, zug: {}, zugFehler: null, spiele: [], offiziell: [], quelle: '', teamInfo: {}, stand: '', doc: { mitglieder: [], trainings: [], ausfall: {} }, ant: {}, tant: {}, tv: {}, tg: {}, extras: {}, xant: {}, regeln: [], kasse: {}, aufg: {}, bilder: {}, kkonf: {}, me: '', admin: false, vergangen: false, offenId: null, geladen: new Set() };
let fb = null;

// ---------- Termine ----------
function spielTermine(c = S) {
  return c.spiele.map(s => ({
    id: 'g' + s.id, typ: 'spiel', datum: s.datum, von: (!s.zeit || s.zeit === '23:59') ? '' : s.zeit,
    titel: `${s.heim} – ${s.gast}`, heimspiel: s.heimspiel, ergebnis: s.ergebnis && s.ergebnis !== '0:0' ? s.ergebnis : '',
    ort: s.halle, adresse: s.adresse, liga: s.liga, spieltag: s.spieltag, spielNr: s.spielNr, heim: s.heim, gast: s.gast, abgesagt: s.abgesagt || s.verzicht, frist: c.doc.fristen?.spiel ?? null, kg: s.heimspiel ? (S.kg[s.id] || 'offen') : '',
  }));
}
// Saisonstart des Teams (Trainer stellt ihn unter Verwalten → Saisonstart, Zusagen & Fristen ein: teams/{t}.saisonStart = 'JJJJ-MM-TT').
// Ab diesem Tag zählen Quoten, Statistik „ganze Saison“, Abzeichen, Serien, Preise und Kader-Trend. Ohne Einstellung: der letzte 18.08.
// Eingetragener Start rückt jährlich weiter; frühere Starts (saisonAlt) halten abgeschlossene Saisons fest (docs/profil.js)
const saisonStart = (c = S) => aktuellerSaisonStart(c.doc, heute);
const spaeter = (a, b) => a > b ? a : b;
function trainingTermine(c = S) {
  const out = [], spielTage = new Set(c.spiele.map(s => s.datum));
  // Trainings ab Saisonstart (mindestens die letzten 120 Tage, höchstens gut ein Jahr zurück)
  const start = pd(heute); start.setDate(start.getDate() - 120);
  const ss = pd(saisonStart(c)), grenze = pd(heute); grenze.setDate(grenze.getDate() - 400);
  if (ss < start) start.setTime(Math.max(ss.getTime(), grenze.getTime()));
  // Profil „Alle Teams & Saisons“: frühere Saisons ohne Grenze zurück erzeugen (c.trainingAb)
  if (c.trainingAb && pd(c.trainingAb) < start) start.setTime(pd(c.trainingAb).getTime());
  const ende = pd(heute); ende.setDate(ende.getDate() + 120);
  for (const t of [...c.offiziell, ...(c.doc.trainings || [])]) {
    for (let d = new Date(start); d <= ende; d.setDate(d.getDate() + 1)) {
      const k = ds(d);
      if (d.getDay() !== Number(t.tag) || (t.ab && k < t.ab) || (t.bis_datum && k > t.bis_datum)) continue;
      const id = `t${t.id}_${k}`;
      out.push({ id, typ: 'training', datum: k, von: t.von, bis: t.bis, titel: t.halle || 'Training', ort: t.halle, abgesagt: !!c.doc.ausfall?.[id], spielAmTag: spielTage.has(k), frist: c.doc.fristen?.training ?? null });
    }
  }
  return out;
}
// Extras: Kampfgericht-Dienste des Teams (aus dem Spielplan-Portal, data/kg.json) + eigene Extra-Termine des Trainers
// Teamnamen im Portal und auf der Website unterscheiden sich manchmal in Leerzeichen/Bindestrichen (mU10F ↔ mU10 F)
const normName = n => String(n).toLowerCase().replace(/[\s\-]/g, '');
// Coach des Teams, das Kampfgericht macht (Trainer-Namen aus dem Control Panel der Vereinswebsite, wie in der SR-Quittungs-App)
const kgCoach = name => name && name !== 'offen' ? S.teams.find(t => normName(t.name) === normName(name))?.trainer || '' : '';
function extraTermine(c = S) {
  const out = [], name = c.teamName ?? S.team?.name;
  for (const s of S.alleSpiele || []) {
    if (!s.heimspiel || !name || !S.kg[s.id] || normName(S.kg[s.id]) !== normName(name)) continue;
    out.push({ id: 'k' + s.id, typ: 'extra', art: 'kg', datum: s.datum, von: (!s.zeit || s.zeit === '23:59') ? '' : s.zeit,
      titel: `Kampfgericht: ${s.heim} – ${s.gast}`, ort: s.halle, adresse: s.adresse, liga: s.liga, spielVon: s.cpName || s.team, coach: kgCoach(S.kg[s.id]), abgesagt: s.abgesagt || s.verzicht });
  }
  // alte Extras (bis Dez. 2026 als Liste im Team-Dokument) – werden beim Bearbeiten in eigene Dokumente überführt
  for (const x of c.doc.extras || []) out.push({ ...x, typ: 'extra', art: 'eigen', legacy: true, abgesagt: !!c.doc.ausfall?.[x.id] });
  for (const [xid, x] of Object.entries(c.extras || {})) {
    const serie = !!x.wiederholung && x.wiederholung !== 'keine';
    for (const d of serienDaten(x)) out.push({ id: `x${xid}_${d}`, xid, typ: 'extra', art: 'eigen', datum: d, von: x.von || '', bis: x.bis || '',
      titel: x.titel, ort: x.ort, info: x.info, frist: x.fristStd ?? null, max: x.max ?? null, alle: x.alle !== false, personen: x.personen || [],
      serie, abgesagt: !!x.ausfall?.[d] });
  }
  return out;
}
// Termine einer Extra-Reihe (max. gut ein Jahr voraus)
function serienDaten(x) {
  if (!x.datum) return [];
  if (!x.wiederholung || x.wiederholung === 'keine') return [x.datum];
  const out = [], bis = [x.serieBis || x.datum, ds(new Date(Date.now() + 400 * 864e5))].sort()[0];
  if (x.wiederholung === 'm1') {
    const s0 = pd(x.datum), tag = s0.getDate();
    for (let k = 0; k < 60; k++) { const d = new Date(s0.getFullYear(), s0.getMonth() + k, tag, 12); if (d.getDate() !== tag) continue; if (ds(d) > bis) break; out.push(ds(d)); }
  } else {
    const step = x.wiederholung === 'w2' ? 14 : 7;
    for (let d = pd(x.datum); ds(d) <= bis && out.length < 120; d.setDate(d.getDate() + step)) out.push(ds(d));
  }
  return out;
}
const WIEDERHOLUNG = { keine: 'einmalig', w1: 'jede Woche', w2: 'alle 2 Wochen', m1: 'jeden Monat' };
// Personenkreis, Zusagefrist, Höchstzahl. Sichtbarkeit erzwingen die Firestore-Regeln, Frist und Höchstzahl die App.
// Termin gilt für die Person: Personenkreis und „Im Team seit“ (mitglieder[].seit; davor zählt nichts in Quote, Statistik, Trend, Abzeichen)
const fuer = (e, mid) => (!e.personen || e.alle !== false || e.personen.includes(mid)) && !(e.datum < seitVon(mid));
let seitC = { a: null, b: null, v: new Map() };
function seitVon(mid) {
  if (seitC.a !== S.doc.mitglieder || seitC.b !== S.beitritte) seitC = { a: S.doc.mitglieder, b: S.beitritte, v: new Map(alleMitglieder().map(m => [m.id, m.seit || ''])) };
  return seitC.v.get(mid) || '';
}
// Frist-Regeln (Stunden vorher, Wochentag + Uhrzeit, letztes Training davor) rechnet docs/frist.js; alleTermine() setzt fristBis/aufgBis
const fristEnde = e => e.fristBis !== undefined ? (e.fristBis == null ? null : new Date(e.fristBis)) : fristZeit(e.frist, beginnVon(e));
// Ab Beginn des Termins sind Zu-/Absagen immer gesperrt, auch ohne Frist (Termine ohne Uhrzeit: ab dem Folgetag).
// Trainer tragen danach im Termin über die Auswahlliste je Person nach.
const begonnen = e => e.von ? Date.now() >= beginnVon(e) : e.datum < heute;
const fristVorbei = e => { const f = fristEnde(e); return begonnen(e) || (!!f && Date.now() > f); };
const fmtFristZeit = f => `${TAGE[f.getDay()]} ${f.toLocaleDateString(LOCALE(), { day: '2-digit', month: '2-digit' })} ${f.toLocaleTimeString(LOCALE(), { hour: '2-digit', minute: '2-digit' })}`;
const fmtFrist = e => fmtFristZeit(fristEnde(e));
// Eintragefrist für Aufgaben/Dienste (teams/{t}.aufgabenFrist): danach tragen nur noch Trainer ein oder aus
const aufgZu = e => !S.admin && e.aufgBis != null && Date.now() > e.aufgBis;
const XRE = /^x([a-z0-9]+)_(\d{4}-\d{2}-\d{2})$/;
const zusagen = (c, e) => { const x = XRE.exec(e.id); if (!x) return 0;
  const alle = { ...Object.fromEntries(Object.entries(c.xantAlt?.[x[1]] || {}).filter(([k]) => k.startsWith(x[2] + '__')).map(([k, v]) => [k.slice(12), v])), ...(c.xant?.[x[1]]?.[x[2]] || {}) };
  return Object.values(alle).filter(v => v.status === 'y').length; };
const voll = (c, e, mid) => e.max != null && zusagen(c, e) >= e.max && antVon(c, e.id, mid)?.status !== 'y';
const passtArt = (e, art) => !art || art === 'alle' || e.typ === art;
// Personenkreis für gesyncte Termine (Spiele, Trainings, KG-Dienste): teams/{t}.kreis {evId: [mid…]}; eigene Extras haben ihren eigenen
const mitKreis = (e, c) => e.art !== 'eigen' && c.doc?.kreis?.[e.id] ? { ...e, alle: false, personen: c.doc.kreis[e.id] } : e;
const alleTermine = (c = S) => mitFristen([...spielTermine(c), ...trainingTermine(c), ...extraTermine(c)].map(e => mitKreis(e, c)).sort((a, b) => (a.datum + a.von).localeCompare(b.datum + b.von)), c);
// Fristen brauchen für „letztes Training davor“ die Trainings des Teams: hier einmal ausrechnen (ms oder null)
function mitFristen(list, c) {
  const tr = list.filter(e => e.typ === 'training' && !e.abgesagt).map(e => beginnVon(e).getTime()), af = c.doc?.aufgabenFrist ?? null;
  for (const e of list) {
    if (e.frist != null) e.fristBis = fristZeit(e.frist, beginnVon(e), tr)?.getTime() ?? null;
    if (af != null) e.aufgBis = fristZeit(af, beginnVon(e), tr)?.getTime() ?? null;
  }
  return list;
}
// Kader = vom Trainer gepflegte Liste + per Einladungslink Beigetretene (bis der Trainer sie bearbeitet)
// Selbst geänderte Namen/Nummern (teams/{t}/namen/{mid}) haben Vorrang
const mitNamen = m => { const n = S.namen[m.id]; return n ? { ...m, name: n.name || m.name, nr: n.nr ?? m.nr, ...(n.pos ? { pos: n.pos } : {}), ...(n.geb ? { geb: n.geb } : {}), ...(n.bannerAbz !== undefined ? { bannerAbz: n.bannerAbz || '' } : {}), ...(n.ohneLevel ? { ohneLevel: true } : {}) } : m; };
const POSITIONEN = { PG: 'Point Guard', SG: 'Shooting Guard', SF: 'Small Forward', PF: 'Power Forward', C: 'Center' };
const gebText = g => g ? `${g.slice(3, 5)}.${g.slice(0, 2)}.` : '';
// Alle Personenlisten alphabetisch (deutsch: Umlaute wie Grundbuchstabe, Groß-/Kleinschreibung egal)
const nachName = (a, b) => (a.name || '').localeCompare(b.name || '', 'de', { sensitivity: 'base' });
const alleMitglieder = () => {
  const ids = new Set(S.doc.mitglieder.map(m => m.id));
  return [...S.doc.mitglieder, ...Object.entries(S.beitritte).filter(([id]) => !ids.has(id))
    .map(([id, b]) => ({ id, name: b.name, nr: b.nr || '', rolle: b.rolle || 'Spieler', ...(b.seit ? { seit: b.seit } : {}), perLink: true }))].map(mitNamen).sort(nachName);
};
const aktive = () => alleMitglieder().filter(m => !m.inaktiv);
const teilnehmer = e => aktive().filter(m => fuer(e, m.id));
// Trainer, Co-Trainer und Betreuer: werden in Terminkarte, Termin und Statistik getrennt von den Spielern gezählt
const istStab = m => (m.rolle || 'Spieler') !== 'Spieler';
// Antworten gebündelt je Termin (spart Lesezugriffe): teams/{t}/termine/{eventId} {d: datum, a: {mid: {status, grund, geaendert}}},
// bei Extras teams/{t}/extras/{xid}/tage/{datum} {a: {…}}. Alte Einzel-Dokumente (antworten/{eventId__mid}) werden noch mitgelesen,
// bis ein Trainer das Team öffnet und sie überführt.
function antRoh(c, evId, mid) {
  const x = XRE.exec(evId);
  return x ? c.xant?.[x[1]]?.[x[2]]?.[mid] ?? c.xantAlt?.[x[1]]?.[`${x[2]}__${mid}`] : c.tant?.[evId]?.[mid] ?? c.ant?.[`${evId}__${mid}`];
}
// Standardzusage (Team-Option): teams/{t}.stdZusage [{ab, bis?}] = Zeiträume, in denen Trainings ohne Antwort als Zusage gelten.
// Als Zeiträume gespeichert, damit Ein-/Ausschalten nichts an vergangenen Trainings ändert (Quote, Abzeichen, Preise).
const TRE = /^t.+_(\d{4}-\d{2}-\d{2})$/;
const stdGilt = (c, datum) => (c.doc?.stdZusage || []).some(z => datum >= z.ab && (!z.bis || datum <= z.bis));
const stdAn = (c = S) => (c.doc?.stdZusage || []).some(z => !z.bis);
const stdTraining = (c, evId) => { const t = TRE.exec(evId); return !!t && stdGilt(c, t[1]); };
// Dauerhafte Absage nach Wochentag (Zeitraum-Dialog, Haken „Dauerhaft“): teams/{t}/regeln/{id} {mid, tag, ab, bis?, grund}
// (wtRegel in profil.js, gleich in push.mjs/profil.mjs). Aufheben setzt bis = gestern, damit Vergangenes bleibt.
const WT_ADV = ['sonntags', 'montags', 'dienstags', 'mittwochs', 'donnerstags', 'freitags', 'samstags'];
const wtAktiv = mid => (S.regeln || []).filter(r => r.mid === mid && (!r.bis || r.bis >= heute)).sort((a, b) => (a.tag + 6) % 7 - (b.tag + 6) % 7);
// Antwort: eigene Antwort > dauerhafte Absage (Training an dem Wochentag) > Standardzusage; die beiden letzten mit auto:true
function antVon(c, evId, mid) {
  const a = antRoh(c, evId, mid);
  if (a?.status) return a;
  const t = TRE.exec(evId), r = t && wtRegel(c.regeln, mid, t[1]);
  if (r) return { ...(a || {}), status: 'n', grund: a?.grund || r.grund || '', auto: true, regel: r };
  return t && stdGilt(c, t[1]) ? { ...(a || {}), status: 'y', auto: true } : a;
}
const ant = (e, m) => antVon(S, e, m);
const datumVon = (c, evId) => /_(\d{4}-\d{2}-\d{2})$/.exec(evId)?.[1] || alleTermine(c).find(e => e.id === evId)?.datum || '';
function antSchreiben(c, team, evId, mid, patch, batch = null) {
  const { doc, setDoc } = fb.fs, x = XRE.exec(evId);
  const ref = x ? doc(fb.db, 'teams', team, 'extras', x[1], 'tage', x[2]) : doc(fb.db, 'teams', team, 'termine', evId);
  // t = Zeitpunkt der letzten Antwort: push.mjs liest damit nur geänderte Termine (Trainer-Option „Jede Zu-/Absage“)
  const daten = x ? { a: { [mid]: patch }, t: fb.fs.serverTimestamp() } : { d: datumVon(c, evId), a: { [mid]: patch }, t: fb.fs.serverTimestamp() };
  return batch ? batch.set(ref, daten, { merge: true }) : setDoc(ref, daten, { merge: true });
}
function antMerken(c, evId, mid, patch) {
  const x = XRE.exec(evId), tab = x ? (((c.xant ??= {})[x[1]] ??= {})[x[2]] ??= {}) : ((c.tant ??= {})[evId] ??= {});
  tab[mid] = { ...(antRoh(c, evId, mid) || {}), ...patch };
}

// Spieler in c.y/m/n/o, Trainer und Betreuer getrennt in c.t
function zaehle(e) {
  const c = { y: 0, n: 0, m: 0, o: 0, t: { y: 0, n: 0, m: 0, o: 0, ges: 0 } };
  for (const m of teilnehmer(e)) { const st = ant(e.id, m.id)?.status || 'o'; if (istStab(m)) { c.t[st]++; c.t.ges++; } else c[st]++; }
  return c;
}
// Gastspieler: nur für einen Termin, vom Trainer eingetragen, ohne Kader-Eintrag. teams/{t}/termine/{ev}.g = {gid: {name, notiz}}.
// Sie zählen nirgends mit (Zusagen, Quote, Statistik, Abzeichen, Preise, MVP, Push „zu wenige“), werden nur angezeigt.
const gaeste = id => Object.entries(S.tg[id] || {}).map(([gid, g]) => ({ gid, ...g })).sort((a, b) => nachName(a, b));
const gastPille = e => { const n = e.abgesagt ? 0 : gaeste(e.id).length; return n ? `<span class="gastp" title="Gastspieler, zählen nicht mit">+${n} ${n === 1 ? 'Gast' : 'Gäste'}</span>` : ''; };
const stabPille = c => c.t.ges ? `<span class="stabp" title="Trainer und Betreuer: zugesagt von gesamt">Trainer ✓ ${c.t.y}/${c.t.ges}</span>` : '';

// ---------- MVP-Abstimmung (Team-Option teams/{t}.mvp {spiel, training}) ----------
// Stimmen liegen gebündelt im Termin-Dokument (keine zusätzlichen Lesezugriffe): teams/{t}/termine/{ev}.v = {z: {mid: Anzahl}, w: [mid, …]}.
// z zählt nur die Stimmen je Spieler, w sagt nur, wer schon abgestimmt hat. Wen man gewählt hat, steht in
// teams/{t}/termine/{ev}/stimmen/{mid} {fuer} – das darf nur die Person selbst lesen (geheim, wird von der App nie gelesen).
// Die Regeln erlauben je Person genau eine Stimme (+1 bei einem anderen, eigene ID in w), nur wer zugesagt hatte.
// Abstimmen: ab Ende des Termins (Spiel: Beginn + 2 Std.) 24 Stunden lang. Gewinner = meiste Stimmen (bei Gleichstand alle).
const mvpAn = (e, c = S) => (e.typ === 'spiel' || e.typ === 'training') && !e.abgesagt && !!c.doc?.mvp?.[e.typ];
function mvpFenster(e) {
  const beginn = new Date(`${e.datum}T${e.von || '18:00'}:00`);
  const ende = e.bis && e.bis > (e.von || '') ? new Date(`${e.datum}T${e.bis}:00`) : new Date(beginn.getTime() + 2 * 36e5);
  return [ende, new Date(ende.getTime() + 24 * 36e5)];
}
const dabei = (e, mid) => fuer(e, mid) && ant(e.id, mid)?.status === 'y';
const mvpWaehler = e => teilnehmer(e).filter(m => dabei(e, m.id));
// Trainer und Betreuer stehen nur zur Wahl, wenn das Team es eingestellt hat (teams/{t}.mvp.trainer)
const mvpKandidaten = e => mvpWaehler(e).filter(m => !istStab(m) || !!S.doc.mvp?.trainer);
function mvpStand(e) {
  const v = S.tv[e.id] || {}, z = v.z || {}, w = v.w || [], [ab, bis] = mvpFenster(e), t = Date.now();
  const max = Math.max(0, ...Object.values(z));
  const phase = t < ab ? 'vor' : t < bis ? 'laeuft' : 'fertig';
  return { phase, ab, bis, w, n: w.length, max, sieger: phase === 'fertig' && max > 0 ? Object.keys(z).filter(k => z[k] === max) : [] };
}
const darfMvp = (e, st = mvpStand(e)) => S.me && mvpAn(e) && st.phase === 'laeuft' && dabei(e, S.me) && !st.w.includes(S.me);
// abgeschlossene Abstimmungen mit Gewinner (zwischengespeichert, solange sich Termine/Stimmen nicht ändern)
let mvpC = {};
function mvpListe() {
  const k = Math.floor(Date.now() / 6e4);
  if (mvpC.tv === S.tv && mvpC.doc === S.doc && mvpC.k === k) return mvpC.l;
  const l = alleTermine().filter(e => (e.typ === 'spiel' || e.typ === 'training') && !e.abgesagt && S.tv[e.id]?.z).map(e => ({ e, ...mvpStand(e) })).filter(x => x.sieger.length);
  mvpC = { tv: S.tv, doc: S.doc, k, l }; return l;
}
const mvpZahl = (mid, typ, von, bis) => mvpListe().filter(x => x.e.typ === typ && x.sieger.includes(mid) && (!von || x.e.datum >= von) && (!bis || x.e.datum <= bis)).length;
const mvpNamen = ids => ids.map(nameVon).filter(Boolean).join(' & ');
const mvpWas = e => e.typ === 'spiel' ? `beim Spiel ${e.titel}` : `beim Training ${TAGE[pd(e.datum).getDay()]}, ${pd(e.datum).toLocaleDateString(LOCALE(), { day: '2-digit', month: '2-digit' })}`;
const fmtZeit = d => `${TAGE[d.getDay()]} ${d.toLocaleTimeString(LOCALE(), { hour: '2-digit', minute: '2-digit' })}`;
const mvpKey = id => `wp-mvp-${TEAM}-${id}`;
// Hinweise oben in den Terminen: offene Abstimmungen (für dich) und nur das Ergebnis der zuletzt beendeten Abstimmung (bis 3 Tage danach)
function mvpHinweise() {
  if (!S.doc.mvp?.spiel && !S.doc.mvp?.training) return '';
  const ts = alleTermine().filter(e => e.datum >= plusTage(-4) && e.datum <= heute && mvpAn(e));
  let h = '', letzt = null;
  for (const e of ts) { const st = mvpStand(e);
    if (darfMvp(e, st)) h += `<div class="note mvp">🏅 <span><b>Wer war MVP ${esc(mvpWas(e))}?</b> <span class="hint">Abstimmen bis ${fmtZeit(st.bis)} Uhr · geheim</span></span><button class="btn small" data-mvp="${esc(e.id)}">Abstimmen</button></div>`;
    else if (st.sieger.length && Date.now() - st.bis < 72 * 36e5 && (!letzt || st.bis > letzt.st.bis)) letzt = { e, st };
  }
  if (letzt) { const { e, st } = letzt;
    h += `<div class="note mvp ok">🏅 <span><b>${esc(mvpNamen(st.sieger))}</b> ${st.sieger.length > 1 ? 'sind' : 'ist'} MVP ${esc(mvpWas(e))}${st.sieger.includes(S.me) ? ' – Glückwunsch!' : ''} <span class="hint">${st.max} Stimme${st.max === 1 ? '' : 'n'}</span></span></div>`; }
  return h;
}
// Block im Termin-Dialog
function mvpBlock(e) {
  if (!mvpAn(e) && !S.tv[e.id]?.z) return '';
  const st = mvpStand(e), wa = mvpWaehler(e).length, meine = localStorage.getItem(mvpKey(e.id));
  let x;
  if (st.phase === 'vor') x = `Startet ${fmtDay(e.datum) === fmtDay(ds(st.ab)) ? `um ${st.ab.toLocaleTimeString(LOCALE(), { hour: '2-digit', minute: '2-digit' })} Uhr` : fmtZeit(st.ab)} und läuft 24 Stunden. Abstimmen kann, wer zugesagt hat.`;
  else if (st.phase === 'laeuft') x = `Läuft bis ${fmtZeit(st.bis)} Uhr · ${st.n} von ${wa} haben abgestimmt.<br>${darfMvp(e, st) ? `<button class="btn small" data-mvp="${esc(e.id)}">🏅 Jetzt abstimmen</button>` : st.w.includes(S.me) ? `<span class="plus">Du hast abgestimmt${meine ? ` (für ${esc(nameVon(meine))})` : ''} ✓</span>` : '<span class="hint">Abstimmen kann, wer zugesagt hat.</span>'}`;
  else x = st.sieger.length ? `<b>🏅 ${esc(mvpNamen(st.sieger))}</b> <span class="hint">· ${st.max} von ${st.n} Stimmen</span>` : '<span class="hint">Keine Stimmen abgegeben.</span>';
  return `<div class="mvpblock"><h3>MVP ${e.typ === 'spiel' ? 'des Spiels' : 'des Trainings'}</h3><div>${x}</div></div>`;
}
function dMvp(id) {
  const e = alleTermine().find(x => x.id === id); if (!e) return;
  if (!darfMvp(e)) return dTermin(id);
  const ks = mvpKandidaten(e).filter(m => m.id !== S.me);
  zeige(`MVP ${e.typ === 'spiel' ? 'des Spiels' : 'des Trainings'}`, `<p class="hint">${esc(mvpWas(e).replace(/^beim /, ''))}. Wähle, wer heute am besten war. Deine Stimme ist geheim: niemand sieht, wen du gewählt hast. Du hast eine Stimme und kannst sie nicht ändern.</p>
    ${ks.map(m => `<div class="row"><span class="nm mit">${pb(m.id, m.name)}${esc(m.name)}${m.nr ? ` <span class="hint">#${esc(m.nr)}</span>` : ''}</span><button class="btn small" data-mvp-wahl="${esc(m.id)}" data-ev="${esc(id)}">Wählen</button></div>`).join('') || `<div class="hint">${S.doc.mvp?.trainer ? 'Außer dir hat niemand zugesagt.' : 'Außer dir hat kein Spieler zugesagt. Trainer und Betreuer stehen nicht zur Wahl.'}</div>`}`);
}
async function mvpWaehlen(id, mid) {
  const e = alleTermine().find(x => x.id === id), m = alleMitglieder().find(x => x.id === mid);
  if (!e || !m || !darfMvp(e) || !confirm(`Deine Stimme für ${m.name}? Sie ist geheim und lässt sich nicht ändern.`)) return;
  // Zähler und geheime Stimme in einem Paket (die Regeln verlangen beides zusammen)
  const { doc, writeBatch, increment, arrayUnion } = fb.fs, b = writeBatch(fb.db);
  b.set(doc(fb.db, 'teams', TEAM, 'termine', id), { d: e.datum, v: { z: { [mid]: increment(1) }, w: arrayUnion(S.me) } }, { merge: true });
  b.set(doc(fb.db, 'teams', TEAM, 'termine', id, 'stimmen', S.me), { fuer: mid });
  await b.commit();
  localStorage.setItem(mvpKey(id), mid);
  const v = S.tv[id] || {}; S.tv = { ...S.tv, [id]: { z: { ...(v.z || {}), [mid]: (v.z?.[mid] || 0) + 1 }, w: [...(v.w || []), S.me] } };
  render(); dTermin(id);
}
// Gamification über Saisons ist eine Team-Option (teams/{t}.karriere {an, serienschutz}), Standard aus
const karriereAn = () => !!S.doc?.karriere?.an;
function dKarriereOptionen() {
  const k = S.doc.karriere || {};
  zeige('Level & Meilensteine', `<p class="hint">Level mit Punkten, Meilensteine (100. Training …), Treue-Stufen, Abzeichen-Sammlung, Rekorde aller Zeiten und die Hallen-Legende 👑. Alles wird aus Zusagen, Spielen, Diensten und MVP-Titeln berechnet; Ausschalten löscht nichts.</p>
    <form id="karrf" class="f"><label class="chk w"><input type="checkbox" name="an"${k.an ? ' checked' : ''}> Level & Meilensteine in diesem Team zeigen</label>
      <label class="chk w"><input type="checkbox" name="serienschutz"${k.serienschutz !== false ? ' checked' : ''}> Serienschutz: Absage mit Grund bis 24 Std. vorher bricht die Serie nicht (2× pro Saison)</label>
      <div class="w"><button class="btn">Speichern</button></div></form>`);
}
function dMvpOptionen() {
  const m = S.doc.mvp || {};
  zeige('MVP-Abstimmung', `<p class="hint">Nach jedem Spiel bzw. Training stimmen alle, die zugesagt hatten, 24 Stunden lang ab, wer am besten war. Die Stimmen sind geheim, jede Person hat eine. Der Gewinner steht am Termin, bekommt automatisch ein Abzeichen (🏅 MVP bzw. ⭐ Trainings-MVP) und zählt unter Statistik als MVP-Titel – den kannst du auch als Bedingung für Preise nehmen. Wer Benachrichtigungen an hat und zugesagt hatte, bekommt eine, wenn die Abstimmung startet und wenn der MVP feststeht.</p>
    <form id="mvpf" class="f"><label class="chk w"><input type="checkbox" name="spiel"${m.spiel ? ' checked' : ''}> nach Spielen abstimmen</label>
      <label class="chk w"><input type="checkbox" name="training"${m.training ? ' checked' : ''}> nach Trainings abstimmen (eigenes Abzeichen „Trainings-MVP“)</label>
      <label class="chk w"><input type="checkbox" name="trainer"${m.trainer ? ' checked' : ''}> Trainer und Betreuer stehen mit zur Wahl</label>
      <div class="w"><button class="btn">Speichern</button></div></form>`);
}

// ---------- Anzeige ----------
const view = () => location.hash.startsWith('#termin=') ? 'termine' : ['termine', 'kader', 'erfolge', 'statistik'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'termine';
// Einklappbare Abschnitte: jeder Abschnitt beginnt mit <h2 class="day">; welche einklappbar sind und ob sie anfangs offen sind,
// steht hier. Der Zustand wird je Gerät gemerkt.
const KLAPP = {
  erfolge: [['Links', 'links', true], ['Team-Erfolge', 'teamerf', true], ['Manuelle Abzeichen', 'manabz', false], ['Deine Erfolge', 'meinerf', true], ['Abzeichen im Team', 'abzteam', false], ['Preise', 'preise', false], ['Rekorde aller Zeiten', 'rekorde', true], ['Längste Serien', 'serien', true]],
  statistik: [['Anwesenheitsquote', 'quote', true]],
  kader: [['Erledigte Aufgaben', 'aufgerl', true]],
};
function klappbar(h, plan) {
  if (!plan.length) return h;
  return h.split(/(?=<h2 class="day">)/).map(t => {
    const m = /^<h2 class="day">([\s\S]*?)<\/h2>([\s\S]*)$/.exec(t); if (!m) return t;
    const titel = m[1].replace(/<button[\s\S]*?<\/button>/g, '').replace(/<[^>]+>/g, '').trim(), p = plan.find(([pre]) => titel.startsWith(pre));
    if (!p) return t;
    const z = localStorage.getItem('wp-k-' + p[1]), auf = z == null ? p[2] : z === '1';
    return `<details class="klapp" data-k="${p[1]}"${auf ? ' open' : ''}><summary><h2 class="day">${m[1]}</h2><span class="kp">▾</span></summary>${m[2]}</details>`;
  }).join('');
}
document.addEventListener('toggle', e => { const d = e.target; if (d.classList?.contains('klapp')) localStorage.setItem('wp-k-' + d.dataset.k, d.open ? '1' : '0'); }, true);
document.addEventListener('click', e => { if (e.target.closest('summary button')) e.preventDefault(); }, true);
// ---------- Geführte Tour ----------
// Anleitung in der App-Sprache (hilfe.html bzw. hilfe-en.html), Trainer landen beim Trainer-Teil
const hilfeSeite = (trainer = false) => (SPRACHE() === 'en' ? 'hilfe-en.html' : 'hilfe.html') + (trainer ? '#trainer' : '');
let tourGeplant = false;
function tour() {
  const nav = v => `#nav a[data-v=${v}]`;
  const schritte = [
    { titel: 'Willkommen bei WieselPlus!', text: 'In einer Minute zeigen wir dir die wichtigsten Stellen. Du kannst die Tour jederzeit überspringen und später im Menü neu starten.' },
    { ziel: '.ev .mine', titel: 'Zu- und absagen', text: 'Ein Tipp auf ✓, ? oder ✗ genügt. Mit 💬 schreibst du einen kurzen Kommentar dazu, z. B. „komme später“.' },
    { ziel: '.ev .match', titel: 'Termin-Details', text: 'Tippe auf einen Termin für Uhrzeit, Halle mit Karte und wer alles kommt.' },
    { ziel: '.chips', titel: 'Filter', text: 'Zeig nur Spiele, Trainings oder Extras – oder schau dir vergangene Termine an.' },
    { ziel: '.ansicht', titel: 'Liste oder Kalender', text: 'Schalte zwischen Liste und Monatskalender um. Im Kalender siehst du an jedem Tag, ob du schon geantwortet hast.' },
    { ziel: '.note.mvp', titel: 'MVP wählen', text: 'Nach Spielen (und je nach Team nach Trainings) wählst du 24 Stunden lang geheim, wer am besten war.' },
    { ziel: '[data-act=zeitraum]', titel: 'Urlaub? Zeitraum absagen', text: 'Sag für mehrere Tage oder Wochen auf einmal ab, statt jeden Termin einzeln.' },
    { ziel: nav('erfolge'), titel: 'Verein, Kasse und Erfolge', text: 'Hier findest du die Mannschaftskasse mit deinem Kassenstand, deine Abzeichen, Serien und Preise – plus Links zum Spielplan und zur Vereinsseite.' },
    { ziel: nav('statistik'), titel: 'Statistik', text: 'Wie oft wer zugesagt hat und, falls dein Trainer Regeln festgelegt hat, deine Anwesenheitsquote.' },
    { ziel: '.ich-knopf', titel: 'Dein Menü', text: 'Dein Profil, Benachrichtigungen, Kalender-Abo, App installieren und unter „Hilfe“ die Anleitung und diese Tour.' },
    ...(S.admin ? [
      { ziel: '.fab', titel: 'Neu anlegen', text: 'Mit + legst du Extra-Termine, Zusatztrainings, Ausfälle und Aufgaben an.' },
      { ziel: '[data-act=verwalten]', titel: 'Verwalten', text: 'Trainingszeiten, Dienste, Saisonstart, Standardzusage und Fristen, MVP-Abstimmung, Benachrichtigungen fürs Team sowie Import und Export.' },
      { ziel: nav('kader'), titel: 'Kader', text: 'Spieler eintragen, Trainer-Rechte und Kassenwart vergeben und neue Leute per Einladungsmail oder Einladungslink ins Team holen. Die Spalte Training zeigt jede Quote mit Trend, Aufg. die erledigten Aufgaben der Saison (aufgeteilt nach Art darunter).' },
    ] : []),
    { titel: 'Fertig!', text: S.admin ? 'Tipp: Schalte im Menü die Benachrichtigungen ein. Als Trainer kannst du dort auch Nachrichten bei kurzfristigen Absagen oder zu wenigen Zusagen wählen.'
      : 'Tipp: Schalte im Menü die Benachrichtigungen ein, dann erinnert dich WieselPlus, wenn du noch nicht geantwortet hast.' },
  ];
  window.scrollTo(0, 0);
  starteTour(schritte, { abschluss: `<p><a class="tour-link" href="${hilfeSeite(S.admin)}">📖 Zur ausführlichen Anleitung</a></p>`,
    ende: () => { localStorage.setItem('wp-tour', '1'); window.scrollTo(0, 0); } });
}
function render() {
  if (!S.team) { if (S.email) showUebersicht(); return; } // ohne Team immer „Meine Teams“, nie eine leere Team-Seite
  const kasseAuf = location.hash === '#kasse'; // alter Tab-Link (Lesezeichen, Push): jetzt Verein + Kassen-Dialog
  if (kasseAuf) history.replaceState(null, '', '#erfolge');
  if (kasseAuf || view() === 'erfolge') S.kasseStart?.();
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.dataset.v === view()));
  const z = S.zug[S.email];
  S.admin = S.istAdmin || z?.rolle === 'trainer';
  S.kw = S.admin || z?.kasse === true;
  if ($('#assistr')) $('#assistr').hidden = !S.admin;
  S.me = z?.mitglied && alleMitglieder().some(m => m.id === z.mitglied) ? z.mitglied : '';
  $('#wer').textContent = S.me ? alleMitglieder().find(m => m.id === S.me).name : S.istAdmin ? 'Admin' : S.admin ? 'Trainer' : '';
  setzeKopfBild();
  if (S.me && !profilAbgeglichen) profilUebernehmen().then(googleFotoUebernehmen);
  $('#app').innerHTML = klappbar({ termine: rTermine, kader: rKader, erfolge: rErfolge, statistik: rStatistik }[view()](), KLAPP[view()] || []);
  if (kasseAuf && !dlg.open) dKasse();
  abzMeldenBald();
  // Beim ersten Öffnen eines Teams einmal die Tour zeigen (pro Gerät gemerkt)
  if (!tourGeplant && !localStorage.getItem('wp-tour') && view() === 'termine' && S.doc.geladen && (S.me || S.admin) && !location.hash.startsWith('#termin=')) {
    tourGeplant = true; setTimeout(() => { if (!dlg.open && view() === 'termine') tour(); else tourGeplant = false; }, 800);
  }
  // Direktlink auf einen Termin (z. B. aus „Meine Teams“): #termin=<id>
  if (location.hash.startsWith('#termin=') && !dlg.open && S.doc.geladen && S.geladen.has('termine')) { // erst mit den Antworten, sonst steht alles auf „offen“
    const id = decodeURIComponent(location.hash.slice(8)), da = alleTermine().some(e => e.id === id);
    if (da || !XRE.test(id) || S.xGeladen) history.replaceState(null, '', location.pathname + location.search + '#termine');
    if (da) dTermin(id);
  }
}

function rTermine() {
  const liste = alleTermine().filter(e => (S.vergangen ? e.datum < heute : e.datum >= heute) && passtArt(e, S.art));
  if (S.vergangen) liste.reverse();
  const arten = { alle: 'Alle', spiel: 'Spiele', training: 'Training', extra: 'Extras' };
  const kal = S.ansicht === 'kalender';
  let h = `<div class="ansicht" role="group" aria-label="Ansicht"><button class="${kal ? '' : 'on'}" data-ansicht="liste" aria-pressed="${!kal}">${ICON.liste} Liste</button><button class="${kal ? 'on' : ''}" data-ansicht="kalender" aria-pressed="${kal}">${ICON.kal} Kalender</button></div>
  <div class="chips">${Object.entries(arten).map(([k, t]) => `<button class="chip${(S.art || 'alle') === k ? ' on' : ''}" data-art="${k}">${t}</button>`).join('')}${kal ? '' : `<label class="chip${S.vergangen ? ' on' : ''}"><input type="checkbox" id="f-verg"${S.vergangen ? ' checked' : ''} hidden>${ICON.uhr} Vergangene</label>`}</div>
  <div class="aktionen">${S.me || S.admin ? `<button class="btn alt" data-act="zeitraum">${ICON.kal} Zeitraum zu-/absagen</button>` : ''}${S.admin ? `<button class="btn alt" data-act="verwalten">${ICON.zahnrad} Verwalten</button>` : ''}</div>
  ${S.admin ? `<button class="fab" data-act="plus" title="Neu …" aria-label="Neu anlegen">+</button>` : ''}`;
  if (!S.me && !S.admin) h += `<div class="note">Deine E-Mail-Adresse ist noch keinem Spieler zugeordnet. Bitte den Trainer, sie bei dir im Kader einzutragen.</div>`;
  if (!S.me && S.admin) h += `<div class="note">Du bist in diesem Team noch nicht im Kader – deshalb siehst du keine Zu-/Absage- und Kommentar-Knöpfe. <button class="btn small" data-act="selbst">Mich in den Kader eintragen</button></div>`;
  const ich = S.me && alleMitglieder().find(m => m.id === S.me);
  if (ich?.inaktiv) h += `<div class="note">Du bist in diesem Team gerade inaktiv: Deine Zu-/Absagen zählen nicht mit und du bekommst keine Erinnerungen. Zurück auf aktiv stellt dich der Trainer.</div>`;
  const balken = (a, ich) => { if (!a || a.aus) return ''; const x = istTeamAbz(a) ? teamErfolge().find(y => y.id === a.id) : ich && erfolge(ich.id).abz.find(y => y.id === a.id);
    if (!x) return ''; const pct = x.ok ? 100 : x.ist == null ? 0 : Math.min(100, Math.round(100 * x.ist / x.wert));
    return `<a class="banner balken" href="#erfolge"><span>${esc(x.icon)} ${esc(x.name)}${istTeamAbz(x) ? ' · Team' : ''}</span><span class="bw">${x.ok ? 'geschafft! ✓' : x.ist == null ? 'noch nicht' : `${x.ist} / ${x.wert}${['quote', 'teamQuote'].includes(x.art) ? ' %' : ''}`}</span><div class="bm"><i style="width:${pct}%"></i></div></a>`; };
  const bannerH = ((ich?.banner ? `<div class="banner">${esc(ich.banner)}</div>` : '') + (ich?.bannerAbz ? balken(abzListe().find(a => a.id === ich.bannerAbz), ich) : '')) || (S.doc.teamBanner ? balken(abzListe().find(a => a.id === S.doc.teamBanner), ich) : '');
  if (bannerH) h = bannerH + h;
  const gebHeute = aktive().filter(m => m.geb && m.geb === heute.slice(5));
  if (gebHeute.length) h = `<div class="note ok">🎂 Heute hat ${gebHeute.map(m => esc(m.name)).join(' und ')} Geburtstag!</div>` + h;
  h = `<a class="zurueck" href="./?wahl">‹ Meine Teams</a>` + h;
  if (S.me && (!S.vergangen || kal)) {
    const meine = alleTermine().filter(e => e.datum >= heute).flatMap(e => aufgabenVon(e).filter(a => a.mid === S.me && !a.erledigt).map(a => ({ a, e }))).slice(0, 5);
    const frei = freieAufgaben().filter(a => a.mid === S.me && !a.erledigt);
    if (meine.length || frei.length) h += `<div class="note"><b>Deine Aufgaben:</b> ${[...frei.map(a => `<span class="frei${a.frist && a.frist < heute ? ' minus' : ''}">${esc(a.titel)}${a.frist ? ` (bis ${fmtDay(a.frist)})` : ''}${a.typ === 'strafe' && a.grund ? ` <span class="hint">· Strafe: ${esc(a.grund)}</span>` : ''} <button class="btn alt small" data-aufg-fertig="${esc(a.id)}">✓ erledigt</button></span>`),
      ...meine.map(({ a, e }) => `<a href="#" data-ev="${esc(e.id)}" class="row-link">${fmtDay(e.datum)}: ${esc(a.titel)}${a.typ === 'strafe' ? ' (Strafe)' : ''}</a>`)].join(' · ')}</div>`;
  }
  // Hinweis zur Anwesenheitsregel nur für Spieler, nicht für Trainer/Betreuer oder wer Trainer-Rechte hat
  if (S.me && !S.admin && ich?.rolle === 'Spieler' && (!S.vergangen || kal)) {
    const unter = (S.doc.quotenRegeln || []).map(r => ({ r, q: quote(r, S.me) })).filter(x => x.q.ok === false);
    if (unter.length) h += `<div class="note">Deine Anwesenheit erfüllt die Regel ${unter.map(({ r }) => `<b>${esc(r.name)}</b>`).join(', ')} gerade nicht. <a href="#statistik">Details</a></div>`;
  }
  if (!S.vergangen || kal) h += mvpHinweise();
  if (!aktive().length) h += `<div class="note">Noch kein Kader angelegt. ${S.admin ? 'Unter „Kader“ Spieler hinzufügen.' : 'Das macht der Trainer.'}</div>`;
  if (!S.offiziell.length && !(S.doc.trainings || []).length) h += `<div class="note">Noch keine Trainingszeiten hinterlegt${S.admin ? ' – oben auf „Trainingszeiten“.' : '.'}</div>`;
  if (kal) return h + kalender();
  let tag = '';
  for (const e of liste.slice(0, 80)) {
    if (e.datum !== tag) { h += `<h2 class="day${e.datum === heute ? ' today' : ''}">${fmtDay(e.datum)}${e.datum === heute ? ' · heute' : ''}</h2>`; tag = e.datum; }
    h += evKarte(e);
  }
  if (!liste.length) h += `<div class="empty">Keine Termine.</div>`;
  return h;
}
// Eine Terminkarte (Liste und Tagesansicht im Kalender)
function evKarte(e) {
  let h = '';
  {
    const c = zaehle(e), myA = S.me ? ant(e.id, S.me) || {} : {}, my = myA.status;
    const darf = S.me && fuer(e, S.me), zu = fristVorbei(e), vl = S.me && voll(S, e, S.me);
    const kl = e.typ === 'training' ? 'tr' : e.typ === 'extra' ? 'ex' : e.heimspiel ? '' : 'aus';
    const badge = e.typ === 'training' ? 'Training' : e.typ === 'extra' ? (e.art === 'kg' ? 'Kampfgericht' : 'Extra') : e.heimspiel ? 'Heim' : 'Auswärts';
    const m = maps(e.ort, e.adresse), mv = mvpAn(e) || S.tv[e.id]?.z ? mvpStand(e) : null;
    const mvpH = mv?.sieger.length ? ` <span class="mvp-name" title="MVP">🏅 ${esc(mvpNamen(mv.sieger))}</span>` : '';
    const ort = offen(e.ort) ? 'Halle noch offen' : m ? `<a href="${m}" target="_blank" rel="noopener">${esc(e.ort)}</a>` : esc(e.ort);
    h += `<div class="ev ${kl}${e.abgesagt ? ' abgesagt' : ''}" data-ev="${e.id}">
      <div class="time">${esc(e.von || 'offen')}</div>
      <div class="match"><span class="badge ${kl}">${badge}</span>${esc(e.art === 'kg' ? e.titel.replace(/^Kampfgericht: /, '') : e.titel)}${e.ergebnis ? ` <b>${esc(e.ergebnis)}</b>` : ''}${e.abgesagt ? ' (fällt aus)' : ''}${mvpH}</div>
      <div class="meta">${e.typ === 'training' ? [`bis ${esc(e.bis)}`, ...extraMeta(e)].filter(Boolean).join(' · ') : e.typ === 'extra' ? [e.art === 'kg' ? `Spiel von ${esc(e.spielVon)}` : e.bis ? `bis ${esc(e.bis)}` : '', e.ort ? ort : '', ...extraMeta(e)].filter(Boolean).join(' · ') : [esc(e.liga ?? ''), ort, S.admin && e.kg && e.kg !== 'offen' ? `KG: ${esc(e.kg)}` : '', ...extraMeta(e)].filter(Boolean).join(' · ')}</div>
      ${aufgabenZeile(e)}
      ${istDienst(e) ? dienstZeile(e) : `<div class="cnt" title="Spieler: Zusagen · Vielleicht · Absagen · offen"><span class="y">✓ ${c.y}</span><span class="m">? ${c.m}</span><span class="n">✗ ${c.n}</span><span class="o">– ${c.o}</span>${stabPille(c)}${gastPille(e)}</div>
      ${darf && !e.abgesagt && e.datum >= heute ? `<div class="mine">${['y', 'm', 'n'].map(s => `<button class="${s}${my === s ? ' on' : ''}" data-rs="${s}" data-ev="${e.id}"${zu || (s === 'y' && vl) ? ' disabled' : ''}>${ST[s]}</button>`).join('')}<button class="kom" data-kom="${e.id}" title="Kommentar">💬${myA.grund ? '' : '<span> Kommentar</span>'}</button></div>${myA.regel ? `<div class="auto">automatisch: dauerhafte Absage ${WT_ADV[myA.regel.tag]}</div>` : myA.auto ? '<div class="auto">automatisch zugesagt – sag ab, wenn du nicht kannst</div>' : ''}${myA.grund ? `<div class="komtext">„${esc(myA.grund)}“</div>` : ''}` : ''}`}
      ${mv && darfMvp(e, mv) ? `<div class="mine"><button class="mvpk" data-mvp="${e.id}">🏅 MVP wählen</button></div>` : ''}
    </div>`;
  }
  return h;
}
// Kampfgericht-Dienst in der Karte: belegte Plätze und Ein-/Austragen statt Zu-/Absage
function dienstZeile(e) {
  const pl = dienstPlaetze(e), bel = pl.filter(a => a.mid).length, ich = S.me && pl.some(a => a.mid === S.me);
  const darf = S.me && fuer(e, S.me) && !e.abgesagt && e.datum >= heute, zu = aufgZu(e) || begonnen(e);
  return `<div class="cnt" title="Kampfgericht: belegte Plätze"><span class="${bel >= pl.length ? 'y' : 'o'}">${bel} / ${pl.length} eingetragen${bel >= pl.length ? ' – besetzt' : ''}</span></div>
    ${darf ? `<div class="mine">${ich ? `<button class="y on fest" tabindex="-1">✓ Eingetragen</button><button class="n" data-dienst="aus" data-ev="${esc(e.id)}"${zu ? ' disabled' : ''}>Austragen</button>`
      : `<button class="y" data-dienst="ein" data-ev="${esc(e.id)}"${zu || bel >= pl.length ? ' disabled' : ''}>${bel >= pl.length ? 'Besetzt' : 'Eintragen'}</button>`}</div>` : ''}`;
}
// Monatskalender: nutzt dieselben Termine wie die Liste (im Team schon vollständig geladen, keine zusätzlichen Lesezugriffe).
// Tipp auf einen Tag zeigt darunter dessen Termine als Karten, Tipp auf eine Karte öffnet den Termin wie in der Liste.
S.ansicht = localStorage.getItem('wp-ansicht') === 'kalender' ? 'kalender' : 'liste';
S.kalTag = heute;
const KAL_GL = { y: '✓', m: '?', n: '✗', o: '!' };
function kalender() {
  const sel = S.kalTag, monat = sel.slice(0, 7), erster = pd(monat + '-01'), proTag = {};
  for (const e of alleTermine()) if (passtArt(e, S.art)) (proTag[e.datum] ||= []).push(e);
  const start = new Date(erster); start.setDate(1 - ((erster.getDay() + 6) % 7)); // Montag vor dem Monatsersten
  const mname = erster.toLocaleDateString(LOCALE(), { month: 'long', year: 'numeric' });
  const kl = e => e.typ === 'training' ? 'tr' : e.typ === 'extra' ? 'ex' : e.heimspiel ? 'sp' : 'aus';
  // eigener Stand: ✓ ? ✗, „!“ = noch offen (nur künftige, nicht ausgefallene Termine, bei denen ich dabei sein soll)
  const stat = e => { if (!S.me || !fuer(e, S.me)) return ''; if (istDienst(e)) return dienstPlaetze(e).some(a => a.mid === S.me) ? 'y' : ''; const st = ant(e.id, S.me)?.status; return st || (e.abgesagt || e.datum < heute ? '' : 'o'); };
  const kurz = e => e.typ === 'training' ? 'Training' : e.art === 'kg' ? 'Kampfgericht' : e.typ === 'spiel' ? (e.heimspiel ? e.gast : '@ ' + e.heim) : e.titel;
  let h = `<div class="kal"><div class="kal-kopf"><button class="kal-nav" data-kalmon="-1" aria-label="Voriger Monat">‹</button><b>${esc(mname)}</b><button class="kal-nav" data-kalmon="1" aria-label="Nächster Monat">›</button>${sel !== heute ? `<button class="btn alt small kal-heute" data-kalmon="0">Heute</button>` : ''}</div>
    <div class="kal-gitter">${[1, 2, 3, 4, 5, 6, 0].map(i => `<div class="kal-wt">${TAGE[i]}</div>`).join('')}`;
  for (let i = 0; i < 42; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i); const k = ds(d);
    if (i === 35 && k.slice(0, 7) !== monat) break; // 6. Reihe nur, wenn der Monat hineinreicht
    const evs = proTag[k] || [];
    const marken = evs.slice(0, 3).map(e => { const st = stat(e); return `<span class="km ${kl(e)}${e.abgesagt ? ' ab' : ''}${st ? ' s-' + st : ''}"><i>${KAL_GL[st] || ''}</i><span class="kt">${e.von ? esc(e.von) + ' ' : ''}${esc(kurz(e))}</span></span>`; }).join('');
    h += `<button class="kal-tag${k.slice(0, 7) !== monat ? ' fremd' : ''}${k === heute ? ' heute' : ''}${k === sel ? ' gew' : ''}${k < heute ? ' verg' : ''}" data-kaltag="${k}" aria-label="${fmtDay(k)}: ${evs.length}"><span class="kn">${d.getDate()}</span>${marken}${evs.length > 3 ? `<span class="kmehr">+${evs.length - 3}</span>` : ''}</button>`;
  }
  h += `</div><div class="kal-legende"><span><i class="lg sp"></i>Heimspiel</span><span><i class="lg aus"></i>Auswärts</span><span><i class="lg tr"></i>Training</span><span><i class="lg ex"></i>Extra</span>${S.me ? `<span><b class="kz s-y">✓</b>zugesagt</span><span><b class="kz s-m">?</b>vielleicht</span><span><b class="kz s-n">✗</b>abgesagt</span><span><b class="kz s-o">!</b>offen</span>` : ''}</div></div>`;
  const tag = proTag[sel] || [];
  h += `<h2 class="day${sel === heute ? ' today' : ''}">${fmtDay(sel)}${sel === heute ? ' · heute' : ''}</h2>`;
  return h + (tag.length ? tag.map(evKarte).join('') : `<div class="empty">Keine Termine an diesem Tag.</div>`);
}

// Kurzinfos zu Extras: Reihe, Personenkreis, Plätze, Frist
function extraMeta(e, c = S) {
  const fr = fristEnde(e) ? (fristVorbei(e) ? 'Frist abgelaufen' : `Frist ${fmtFrist(e)}`) : '';
  if (e.art !== 'eigen') return [e.alle === false ? `🔒 ${e.personen.length} Pers.` : '', fr];
  return [e.serie ? '↻ Reihe' : '', e.alle === false ? `🔒 ${e.personen.length} Pers.` : '',
    e.max != null ? `${zusagen(c, e)}/${e.max} Plätze${zusagen(c, e) >= e.max ? ' – voll' : ''}` : '',
    fr];
}

// Trainingsquote je Spieler für den Kader: letzte 4 Wochen, Trend gegen die 4 Wochen davor, Verlauf der letzten 8 Wochen.
// Nur aus den schon geladenen Zusagen berechnet (keine zusätzlichen Lesezugriffe), gezählt wie bei den Quoten: vergangene, nicht ausgefallene Trainings, Zusage = da.
function trainingsTrend(mid) {
  const tr = alleTermine().filter(e => e.typ === 'training' && !e.abgesagt && e.datum < heute && e.datum >= spaeter(plusTage(-56), saisonStart()) && fuer(e, mid));
  const pz = l => l.length ? Math.round(100 * l.filter(e => ant(e.id, mid)?.status === 'y').length / l.length) : null;
  const jetzt = tr.filter(e => e.datum >= plusTage(-28)), davor = tr.filter(e => e.datum < plusTage(-28));
  const wochen = [...Array(8)].map((_, i) => pz(tr.filter(e => e.datum >= plusTage(-7 * (8 - i)) && e.datum < plusTage(-7 * (7 - i)))));
  return { pct: pz(jetzt), davor: pz(davor), da: jetzt.filter(e => ant(e.id, mid)?.status === 'y').length, n: jetzt.length, wochen };
}
function trendZelle(t) {
  if (t.pct == null) return '<span class="hint">–</span>';
  const d = t.davor == null ? null : t.pct - t.davor;
  const pfeil = d == null ? '' : d >= 10 ? `<b class="plus" title="+${d} Prozentpunkte">▲</b>` : d <= -10 ? `<b class="minus" title="${d} Prozentpunkte">▼</b>` : '<span class="hint" title="etwa gleich">▶</span>';
  const tipp = `${t.da} von ${t.n} Trainings der letzten 4 Wochen zugesagt${t.davor != null ? `, davor ${t.davor} %` : ''}`;
  return `<span class="tq" title="${esc(tipp)}"><span class="spark">${t.wochen.map(w => `<i${w == null ? ' class="leer"' : ''} style="height:${w == null ? 2 : Math.max(2, Math.round(w / 100 * 16))}px"></i>`).join('')}</span><b>${t.pct} %</b>${pfeil}</span>`;
}
const kaderAbz = e => { const ok = e.abz.filter(a => a.ok); return ok.length ? `<br><span class="kabz">${ok.map(a => `<i title="${esc(a.name)}: ${esc(a.text)}">${esc(a.icon)}</i>`).join('')}</span>` : ''; };

// Erledigte Aufgaben der Saison je Person (wie Profil/Abzeichen: erledigt, Datum ab Saisonstart)
const erledigteAufg = () => { const ab = saisonStart(); return Object.values(S.aufg).filter(a => a.mid && a.erledigt && (!a.datum || a.datum >= ab)); };
function aufgZelle(mid) {
  const l = erledigteAufg().filter(a => a.mid === mid); if (!l.length) return '<span class="hint">–</span>';
  return `<span title="${esc(aufgabenJeArt(l).map(x => `${x.t}: ${x.n}`).join(', '))}">${l.length}</span>`;
}
function rKader() {
  const ms = alleMitglieder().sort((a, b) => !!a.inaktiv - !!b.inaktiv || ROLLEN.indexOf(a.rolle) - ROLLEN.indexOf(b.rolle) || nachName(a, b));
  return `<div class="bar"><b>${aktive().length} aktiv</b><span class="sp"></span>${S.admin ? '<button class="btn alt" data-act="einladen">Einladungslink</button> <button class="btn" data-act="neu">+ Mitglied</button>' : ''}</div>
  ${S.admin ? '<div class="note">Wer eine E-Mail-Adresse eingetragen hat, kann sich mit genau dieser Adresse anmelden (Google oder Passwort) und sieht dann dieses Team. Ohne E-Mail (z. B. Kinder) sagst du als Trainer für die Person zu oder ab.</div>' : ''}
  ${S.admin && ohneEinladung().length ? (() => { const l = ohneEinladung(), nm = l.map(z => alleMitglieder().find(m => m.id === z.mitglied)?.name || '(ohne Namen)'); return `<div class="note einl-alle"><b>Noch nicht per Mail eingeladen:</b> ${esc(nm.join(', '))}<br><span class="hint">Sie bekommen eine Mail mit Knopf zum Anmelden. Wer sich schon einmal bei WieselPlus angemeldet hat, bekommt keine.</span><br><button class="btn small" data-act="alle-einladen" style="margin-top:8px">${l.length === 1 ? 'Einladung schicken' : `${l.length} Einladungen schicken`}</button></div>`; })() : ''}
  ${ms.length ? `<table><tr><th>#</th><th>Name</th><th class="hide-s">Rolle</th><th class="tqh" title="Trainingsquote der letzten 4 Wochen, Pfeil = Trend gegen die 4 Wochen davor, Balken = letzte 8 Wochen">Training</th><th class="z" title="In dieser Saison erledigte Aufgaben, aufgeteilt unten unter „Erledigte Aufgaben“">Aufg.</th>${S.admin ? '<th>Zugang</th>' : ''}</tr>${ms.map(m => { const z = zugVon(m.id), sp = m.rolle === 'Spieler' && !m.inaktiv, er = sp ? erfolge(m.id) : null; return `<tr class="click" data-m="${esc(m.id)}"${m.inaktiv ? ' style="opacity:.5"' : ''}><td class="nr">${esc(m.nr)}</td><td class="mit">${pb(m.id, m.name)}${esc(m.name)}${er && !karriereAn() && er.serie >= 3 ? ` <span class="flamme" title="${er.serie} Trainings in Folge">🔥${er.serie}</span>` : ''}${m.rolle !== 'Spieler' ? ` <span class="hint nur-s">· ${esc(m.rolle)}</span>` : ''}${m.inaktiv ? ' (inaktiv)' : ''}${m.perLink && S.admin ? ' <span class="hint">· per Link</span>' : ''}${m.pos || m.geb ? `<br><span class="hint">${[m.pos ? POSITIONEN[m.pos] || esc(m.pos) : '', m.geb ? '🎂 ' + gebText(m.geb) : ''].filter(Boolean).join(' · ')}</span>` : ''}${er && !karriereAn() ? kaderAbz(er) : ''}${sp && karriereAn() && !m.ohneLevel ? `<br><span class="lvp" title="Level ${levelVon(m.id).n}: ${esc(levelVon(m.id).titel)}">Lv ${levelVon(m.id).n}</span>` : ''}</td><td class="hide-s">${esc(m.rolle)}</td><td class="tqz">${sp ? trendZelle(trainingsTrend(m.id)) : ''}</td><td class="z">${aufgZelle(m.id)}</td>${S.admin ? `<td class="hint">${z ? '<span title="Login-E-Mail hinterlegt – zu sehen unter Bearbeiten">E-Mail ✓</span>' + einlKurz(z.email) + (z.rolle === 'trainer' ? ' · <b>Trainer</b>' : '') : '–'}</td>` : ''}</tr>`; }).join('')}</table>` : '<div class="empty">Noch niemand im Kader.</div>'}
  ${ms.length ? aufgabenUebersicht(ms) : ''}`;
}
// Wer hat in dieser Saison welche Aufgabe wie oft erledigt (Zeilen = Personen, Spalten = Aufgabenarten nach Titel).
// Gezählt wie im Profil und bei den Abzeichen: erledigt, eingetragene Person, Datum ab Saisonstart.
function aufgabenUebersicht(ms) {
  const ab = saisonStart(), da = new Set(ms.map(m => m.id));
  const erl = erledigteAufg().filter(a => da.has(a.mid));
  const kopf = `<h2 class="day">Erledigte Aufgaben</h2><p class="hint">Saison ${esc(saisonName(ab))} (ab ${fmtDay(ab)}). Tipp auf einen Namen öffnet das Profil.</p>`;
  if (!erl.length) return kopf + '<div class="hint">In dieser Saison wurde noch keine Aufgabe als erledigt abgehakt.</div>';
  const arten = aufgabenJeArt(erl), je = new Map();
  for (const m of ms) { const l = erl.filter(a => a.mid === m.id); if (l.length) je.set(m.id, { m, n: l.length, z: Object.fromEntries(aufgabenJeArt(l).map(x => [x.t, x.n])) }); }
  const zeilen = [...je.values()].sort((a, b) => b.n - a.n || nachName(a.m, b.m));
  return kopf + `<table class="aufgerl"><tr><th>Name</th>${arten.map(x => `<th class="z">${esc(x.t)}</th>`).join('')}<th class="z">Gesamt</th></tr>
    ${zeilen.map(r => `<tr class="click" data-m="${esc(r.m.id)}"${r.m.inaktiv ? ' style="opacity:.5"' : ''}><td class="mit">${pb(r.m.id, r.m.name)}${esc(r.m.name)}</td>${arten.map(x => `<td class="z">${r.z[x.t] || '<span class="hint">–</span>'}</td>`).join('')}<td class="z"><b>${r.n}</b></td></tr>`).join('')}
    <tr class="summe"><td><b>Gesamt</b></td>${arten.map(x => `<td class="z"><b>${x.n}</b></td>`).join('')}<td class="z"><b>${erl.length}</b></td></tr></table>`;
}

// Statistik aus den Zu-/Absagen, filterbar nach Zeitraum (auch in die Zukunft), Termin-Art und Person.
// Gezählt werden alle nicht ausgefallenen Termine im Zeitraum; künftige mit ihren bisherigen Antworten.
// „ganze Saison (bis heute)“ zählt nur abgeschlossene Termine (Ende vorbei, ohne Endzeit: Beginn + 2 Std.), David 17.12.
const plusTage = n => ds(new Date(Date.now() + n * 864e5));
const STAT_PRESETS = { v28: 'letzte 4 Wochen', bisHeute: 'ganze Saison (bis heute)', saison: 'ganze Saison', 'v30': 'letzte 30 Tage', 'z30': 'nächste 30 Tage', 'vz30': '± 30 Tage', frei: 'frei wählen' };
function statZeitraum() {
  const f = S.stat, alle = alleTermine();
  if (f.preset === 'v28') return [plusTage(-28), plusTage(-1)];
  if (f.preset === 'v30') return [plusTage(-30), plusTage(-1)];
  if (f.preset === 'z30') return [heute, plusTage(30)];
  if (f.preset === 'vz30') return [plusTage(-30), plusTage(30)];
  if (f.preset === 'frei') return [f.von || heute, f.bis || f.von || heute];
  if (f.preset === 'bisHeute') return [saisonStart(), heute];
  return [saisonStart(), spaeter(alle.at(-1)?.datum ?? heute, saisonStart())];
}
// ---------- Anwesenheitsquoten ----------
// Regeln im Team-Dokument: quotenRegeln [{id, name, art ('training'|'alle'),
//   min, wochen (langfristig; 0 = ganze Saison), kMin, kWochen, kEinmal (kurzfristig, optional)}]. Beide Teile müssen erfüllt sein.
// Gezählt werden vergangene, nicht ausgefallene Termine im Zeitraum, für die die Person eingeladen war;
// „anwesend“ = Zusage (Trainer haken keine Anwesenheit ab). Vielleicht/keine Antwort zählen als nicht da.
const lang = r => ({ min: r.min, wochen: r.wochen ?? Math.round((r.tage || 0) / 7) });
const kurz = r => r.kWochen ? { min: r.kEinmal ? null : r.kMin, wochen: r.kWochen, einmal: !!r.kEinmal } : null;
const zeitText = w => !w ? 'ganze Saison' : w === 1 ? 'letzte Woche' : `letzte ${w} Wochen`;
const teilText = t => `${t.einmal ? 'mind. 1×' : `mind. ${t.min} %`} ${zeitText(t.wochen)}`;
function quoteTeil(t, art, mid) {
  const ab = t.wochen ? spaeter(plusTage(-7 * t.wochen), saisonStart()) : saisonStart();
  const ev = alleTermine().filter(e => !e.abgesagt && e.datum < heute && e.datum >= ab && (art === 'alle' || e.typ === 'training') && !istDienst(e) && fuer(e, mid));
  const da = ev.filter(e => ant(e.id, mid)?.status === 'y').length;
  const pct = ev.length ? Math.round(100 * da / ev.length) : null;
  const noetig = t.einmal ? Math.min(1, ev.length) : Math.ceil(t.min * ev.length / 100);
  return { da, n: ev.length, pct, noetig, ok: !ev.length ? null : da >= noetig };
}
function quote(r, mid) {
  const l = quoteTeil(lang(r), r.art, mid), k = kurz(r) && quoteTeil(kurz(r), r.art, mid);
  const ok = l.ok === false || k?.ok === false ? false : l.ok == null && (k?.ok ?? null) == null ? null : true;
  return { l, k, ok };
}
const okIcon = ok => ok == null ? '' : ok ? ' ✓' : ' ✗';
const quoteBadge = q => q.ok == null ? '<span class="hint">–</span>' : `<b class="${q.ok ? 'plus' : 'minus'}">${q.pct ?? '–'} %${okIcon(q.ok)}</b>`;
const quoteMeter = (q, min) => `<div class="meter qm"><i style="width:${q.pct ?? 0}%;${q.ok === false ? 'background:var(--red)' : ''}"></i>${min != null ? `<s style="left:${min}%"></s>` : ''}</div>`;
const einheit = r => r.art === 'alle' ? 'Terminen' : 'Trainings';
function quotenBlock() {
  const rs = S.doc.quotenRegeln || [];
  if (!rs.length && !S.admin) return '';
  let h = `<h2 class="day">Anwesenheitsquote${S.admin ? ' <button class="btn alt small" data-act="quoten">Regeln</button>' : ''}</h2>`;
  if (!rs.length) return h + '<div class="hint">Noch keine Regeln. Lege z. B. „Spielberechtigung: mind. 50 % der letzten 6 Wochen und mind. 1× in der letzten Woche“ an.</div>';
  const teilHtml = (titel, t, q, r) => `<div class="qteil"><div><span class="hint">${titel}:</span> ${teilText(t)}</div>${quoteMeter(q, t.einmal ? null : t.min)}
    <div>${t.einmal ? `<b class="${q.ok === false ? 'minus' : q.ok ? 'plus' : ''}">${q.da}×${okIcon(q.ok)}</b>` : quoteBadge(q)} <span class="hint">${q.da} von ${q.n} ${einheit(r)} zugesagt${q.n ? `, nötig ${q.noetig}` : ''}</span></div></div>`;
  if (S.me && (!S.admin || alleMitglieder().find(m => m.id === S.me)?.rolle === 'Spieler')) h += rs.map(r => {
    const q = quote(r, S.me);
    return `<div class="quote"><div><b>${esc(r.name)}</b>${q.ok == null ? '' : q.ok ? ' <b class="plus">erfüllt ✓</b>' : ' <b class="minus">nicht erfüllt ✗</b>'}</div>
      ${teilHtml(kurz(r) ? 'langfristig' : 'Quote', lang(r), q.l, r)}${kurz(r) ? teilHtml('kurzfristig', kurz(r), q.k, r) : ''}</div>`;
  }).join('');
  if (S.admin) {
    const ms = aktive().filter(m => m.rolle === 'Spieler');
    const zelle = (q, t) => `<span class="${q.ok === false ? 'minus' : q.ok ? 'plus' : 'hint'}">${t.einmal ? `${q.da}×` : `${q.pct ?? '–'} %`}</span> <span class="hint">${q.da}/${q.n}</span>`;
    h += `<div class="scroll"><table class="qt"><tr><th>Name</th>${rs.map(r => `<th class="r">${esc(r.name)}<br><span class="hint">${esc(teilText(lang(r)))}${kurz(r) ? `<br>+ ${esc(teilText(kurz(r)))}` : ''}</span></th>`).join('')}</tr>
      ${ms.map(m => `<tr${m.id === S.me ? ' class="ich"' : ''}><td>${esc(m.name)}</td>${rs.map(r => { const q = quote(r, m.id);
        return `<td class="r"><b class="${q.ok === false ? 'minus' : q.ok ? 'plus' : ''}">${okIcon(q.ok) || '–'}</b><br>${zelle(q.l, lang(r))}${kurz(r) ? `<br>${zelle(q.k, kurz(r))}` : ''}</td>`; }).join('')}</tr>`).join('')}</table></div>
      <p class="hint">Oben langfristig, darunter kurzfristig. Spieler sehen hier nur ihre eigene Quote.</p>`;
  }
  return h;
}
function dQuoten() {
  const rs = S.doc.quotenRegeln || [];
  zeige('Regeln für die Anwesenheitsquote', `${rs.map(r => `<div class="row"><span class="nm"><b>${esc(r.name)}</b> · ${esc(teilText(lang(r)))}${kurz(r) ? ` und ${esc(teilText(kurz(r)))}` : ''} · ${r.art === 'alle' ? 'alle Termine' : 'Trainings'}</span><button class="btn alt small" data-del-quote="${esc(r.id)}">✕</button></div>`).join('') || '<div class="hint">Noch keine Regeln.</div>'}
    <form id="qf" class="f" style="margin-top:12px">
      <label class="w">Name<input name="name" required maxlength="40" placeholder="z. B. Spielberechtigung, Startformation"></label>
      <label>zählt<select name="art"><option value="training">nur Trainings</option><option value="alle">alle Termine</option></select></label>
      <div class="w hint"><b>Langfristig</b></div>
      <label>mindestens (%)<input name="min" type="number" min="1" max="100" required value="50"></label>
      <label>in den letzten … Wochen (0 = Saison)<input name="wochen" type="number" min="0" max="52" required value="6"></label>
      <div class="w hint"><b>Kurzfristig</b> (optional, muss zusätzlich erfüllt sein)</div>
      <label>Bedingung<select name="kTyp"><option value="">keine</option><option value="pct" selected>mindestens … %</option><option value="einmal">mindestens einmal da</option></select></label>
      <label>mindestens (%)<input name="kMin" type="number" min="1" max="100" value="50"></label>
      <label>in den letzten … Wochen<input name="kWochen" type="number" min="1" max="52" value="1"></label>
      <div class="w"><button class="btn">Regel hinzufügen</button></div></form>
    <p class="hint">So vergleichst du lang- und kurzfristige Anwesenheit, z. B. mind. 50 % der letzten 6 Wochen und mind. 1× in der letzten Woche. Gezählt wird, wer zugesagt hat, bei vergangenen, nicht ausgefallenen Terminen. Jeder Spieler sieht seine eigene Quote unter „Statistik“, du siehst alle.</p>`);
}

function rStatistik() {
  const f = S.stat, [von, bis] = statZeitraum();
  const ev = alleTermine().filter(e => !e.abgesagt && e.datum >= von && e.datum <= bis && passtArt(e, f.art) && !istDienst(e)
    && (f.preset !== 'bisHeute' || mvpFenster(e)[0] <= Date.now()));
  const personen = f.person ? aktive().filter(m => m.id === f.person) : aktive();
  // „ganze Saison“: übernommene Anwesenheit (Verwalten → Import & Export) ersetzt die Spiele/Trainings bis zu ihrem Stand;
  // da = Zusage, Rest = Absage. Nur bei Spielen/Trainings, nicht bei Extras.
  const mitAlt = ['saison', 'bisHeute'].includes(f.preset) && ['alle', 'training', 'spiel'].includes(f.art);
  let altBis = '';
  const rows = personen.map(m => {
    const r = { m, y: 0, m_: 0, n: 0, o: 0, total: 0 }, al = mitAlt ? altVon(S.doc, m.id, von, heute) : { bis: '' };
    if (al.bis) { const [d, n] = f.art === 'training' ? [al.t, al.tn] : f.art === 'spiel' ? [al.s, al.sn] : [al.t + al.s, al.tn + al.sn];
      r.y += d; r.n += Math.max(0, n - d); r.total += Math.max(n, d); if (al.bis > altBis) altBis = al.bis; }
    for (const e of ev) { if (!fuer(e, m.id) || altGedeckt(al, e)) continue; r.total++; const st = ant(e.id, m.id)?.status; if (st === 'y') r.y++; else if (st === 'm') r.m_++; else if (st === 'n') r.n++; else r.o++; }
    return r;
  });
  const pct = (a, b) => b ? Math.round(100 * a / b) : null;
  const bar = v => v == null ? '<span class="hint">–</span>' : `<div style="display:flex;gap:6px;align-items:center"><div class="meter" style="flex:1"><i style="width:${v}%"></i></div><span class="pz">${v}&nbsp;%</span></div>`;
  // Trainer und Betreuer stehen getrennt unter den Spielern und zählen nicht in den Kennzahlen oben (außer man filtert auf sie)
  const sp = rows.filter(r => !istStab(r.m)), stab = rows.filter(r => istStab(r.m)), basis = sp.length ? sp : stab;
  const sum = k => basis.reduce((s, r) => s + r[k], 0), gesamt = sum('total');
  const zukunft = ev.filter(e => e.datum >= heute).length;
  for (const l of [sp, stab]) l.sort((a, b) => b.y - a.y || a.n - b.n || nachName(a.m, b.m));
  const sel = (id, opts, v) => `<select id="${id}">${Object.entries(opts).map(([k, t]) => `<option value="${esc(k)}"${k === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  let h = quotenBlock() + `${(S.doc.quotenRegeln || []).length || S.admin ? '<h2 class="day">Zu- und Absagen</h2>' : ''}<div class="filters statf">
    ${sel('st-preset', STAT_PRESETS, f.preset)}
    ${f.preset === 'frei' ? `<input type="date" id="st-von" value="${esc(von)}"><input type="date" id="st-bis" value="${esc(bis)}">` : ''}
    ${sel('st-art', { alle: 'alle Termine', spiel: 'nur Spiele', training: 'nur Trainings', extra: 'nur Extras' }, f.art)}
    ${sel('st-person', { '': 'alle Personen', ...Object.fromEntries(aktive().map(m => [m.id, m.name])) }, f.person)}
  </div>
  <div class="count">${fmtDay(von)} bis ${fmtDay(bis)} · ${ev.length} Termine${f.preset === 'bisHeute' ? ' (nur abgeschlossene)' : ''}${zukunft ? `, davon ${zukunft} in der Zukunft (zählen mit den bisherigen Antworten)` : ''}</div>
  <div class="kpis">
    <div class="kpi"><b>${ev.length ? (sum('y') / ev.length).toFixed(1) : '–'}</b><span>Ø Zusagen pro Termin${sp.length && stab.length ? ' (Spieler)' : ''}</span></div>
    <div class="kpi"><b>${pct(sum('y'), gesamt) ?? '–'}${gesamt ? ' %' : ''}</b><span>Zusagequote</span></div>
    <div class="kpi"><b>${pct(gesamt - sum('o'), gesamt) ?? '–'}${gesamt ? ' %' : ''}</b><span>beantwortet</span></div>
    <div class="kpi"><b>${sum('n')}</b><span>Absagen</span></div>
  </div>
  <table class="stat"><tr><th>Name</th><th>Zusagen</th><th class="r">✓</th><th class="r hide-s">?</th><th class="r">✗</th><th class="r">offen</th></tr>
  ${[...sp, ...(stab.length ? [null] : []), ...stab].map(r => !r ? `<tr class="trenn"><th colspan="6">Trainer und Betreuer</th></tr>` : `<tr${r.m.id === S.me ? ' class="ich"' : ''}><td class="mit">${pb(r.m.id, r.m.name)}${esc(r.m.name)}${r.m.id === S.me ? ' <span class="du">du</span>' : ''}</td><td>${bar(pct(r.y, r.total))}</td><td class="r">${r.y}</td><td class="r hide-s">${r.m_}</td><td class="r">${r.n}</td><td class="r">${r.o ? `<b style="color:var(--red)">${r.o}</b>` : '0'}</td></tr>`).join('')}</table>`;
  if (altBis) h += `<p class="hint">Enthält übernommene Anwesenheit bis ${fmtDay(altBis)} (Verwalten → Import &amp; Export).</p>`;
  if (stdAn() || (S.doc.stdZusage || []).some(z => z.ab <= bis && (!z.bis || z.bis >= von))) h += '<p class="hint">Standardzusage: Trainings ohne Antwort zählen als Zusage.</p>';
  h += mvpStatistik(personen, von, bis);
  if (f.person && ev.length) {
    const m = personen[0];
    h += `<h2 class="day">Antworten von ${esc(m?.name ?? '')}</h2>` + ev.filter(e => fuer(e, m.id)).map(e => {
      const a = ant(e.id, m.id) || {}, st = a.status || 'o';
      return `<div class="row click" data-ev="${e.id}"><span class="nm">${fmtDay(e.datum)} · ${e.typ === 'training' ? 'Training' : esc(e.titel)}${a.grund ? ` <span class="hint">– ${esc(a.grund)}</span>` : ''}</span><span class="cnt"><span class="${st}">${st === 'o' ? 'offen' : ST[st]}</span></span></div>`;
    }).join('');
  }
  return h;
}

// MVP-Titel im gewählten Zeitraum (Spiele und Trainings getrennt)
function mvpStatistik(personen, von, bis) {
  const m = S.doc.mvp || {};
  const rows = personen.map(p => ({ p, s: mvpZahl(p.id, 'spiel', von, bis), t: mvpZahl(p.id, 'training', von, bis) })).filter(r => r.s || r.t)
    .sort((a, b) => b.s - a.s || b.t - a.t || nachName(a.p, b.p));
  if (!m.spiel && !m.training && !rows.length) return '';
  const sp = m.spiel || rows.some(r => r.s), tr = m.training || rows.some(r => r.t);
  return `<h2 class="day">MVP-Titel</h2>${rows.length ? `<table class="mvpt"><tr><th>Name</th>${sp ? '<th class="r">🏅 Spiele</th>' : ''}${tr ? '<th class="r">⭐ Trainings</th>' : ''}</tr>
    ${rows.map(r => `<tr${r.p.id === S.me ? ' class="ich"' : ''}><td class="mit">${pb(r.p.id, r.p.name)}${esc(r.p.name)}</td>${sp ? `<td class="r">${r.s || '–'}</td>` : ''}${tr ? `<td class="r">${r.t || '–'}</td>` : ''}</tr>`).join('')}</table>`
    : '<div class="hint">Im gewählten Zeitraum noch kein MVP.</div>'}`;
}

// ---------- Aufgaben / Dienste ----------
// Aufgaben-Arten stehen im Team-Dokument (aufgabenTypen: [{id, titel, fuer, anzahl}]); je passendem Termin gibt es
// anzahl Plätze. Belegte Plätze liegen in teams/{t}/aufgaben/{evId}__{typId}__{n} {evId, typ, titel, datum, mid, erledigt}.
// kg = Kampfgericht-Dienste aus dem Spielplan-Portal; extra = nur eigene Extras des Trainers
const AUFG_FUER = { spiel: 'alle Spiele', heim: 'Heimspiele', aus: 'Auswärtsspiele', training: 'Trainings', kg: 'Kampfgericht-Dienste', extra: 'Extras (für alle)', alle: 'alle Termine' };
const passtAufg = (ty, e) => !e.abgesagt && (e.alle !== false || e.art === 'kg') && (ty.fuer === 'alle' || (ty.fuer === e.typ && !(ty.fuer === 'extra' && e.art === 'kg'))
  || (ty.fuer === 'kg' && e.art === 'kg')
  || (ty.fuer === 'heim' && e.typ === 'spiel' && e.heimspiel) || (ty.fuer === 'aus' && e.typ === 'spiel' && !e.heimspiel));
// Kampfgericht-Dienste kommen automatisch aus dem Sync, also auch ihre Aufgabe: ohne Einrichtung „Kampfgericht“ mit
// immer 3 Plätzen (David). Aus mit kgAuto:false; eine eigene Aufgabe „bei Kampfgericht-Dienste“ ersetzt sie.
const kgAuto = () => S.doc.kgAuto === false || (S.doc.aufgabenTypen || []).some(t => t.fuer === 'kg') ? null
  : { id: 'kg', titel: 'Kampfgericht', fuer: 'kg', anzahl: 3, auto: true };
const aufgTypen = () => [...(S.doc.aufgabenTypen || []), ...(kgAuto() ? [kgAuto()] : [])];
// Kampfgericht-Dienste mit Aufgabe: kein Zu-/Absagen, Eintragen belegt direkt einen Platz (David, 15.12.).
// Ohne Kampfgericht-Aufgabe (kgAuto aus, keine eigene) bleibt es beim normalen Zu-/Absagen.
const istDienst = e => e.art === 'kg' && aufgTypen().some(ty => passtAufg(ty, e));
const dienstPlaetze = e => aufgabenVon(e).filter(a => a.typ !== 'einzel' && a.typ !== 'strafe');
function aufgabenVon(e) {
  const out = [], typen = aufgTypen();
  for (const ty of typen) if (passtAufg(ty, e)) for (let n = 0; n < (ty.anzahl || 1); n++) {
    const id = `${e.id}__${ty.id}__${n}`;
    out.push({ id, evId: e.id, typ: ty.id, titel: ty.titel, datum: e.datum, mid: null, erledigt: false, ...(S.aufg[id] || {}) });
  }
  // Zusagen von vor der Umstellung belegen noch leere Plätze (nur Anzeige; gespeichert wird beim nächsten Ändern)
  if (e.art === 'kg' && out.length) {
    const drin = new Set(out.map(a => a.mid).filter(Boolean)), leer = out.filter(a => !a.mid && !S.aufg[a.id]);
    for (const m of teilnehmer(e)) { if (!leer.length) break; if (!drin.has(m.id) && antRoh(S, e.id, m.id)?.status === 'y') Object.assign(leer.shift(), { mid: m.id, ausZusage: true }); }
  }
  // einzelne Aufgaben nur für diesen Termin
  for (const [id, a] of Object.entries(S.aufg)) if (a.evId === e.id && (a.typ === 'einzel' || a.typ === 'strafe')) out.push({ id, ...a });
  return out;
}
// Aufgaben ohne Termin (evId leer): {typ:'frei'|'strafe', titel, datum (angelegt), frist?, mid, erledigt, grund?}
const freieAufgaben = () => Object.entries(S.aufg).filter(([, a]) => !a.evId).map(([id, a]) => ({ id, ...a })).sort((a, b) => (a.frist || '9').localeCompare(b.frist || '9'));
// Strafe aus dem Katalog → Aufgabe: am nächsten passenden Termin oder ohne Termin mit Frist
const STRAF_WANN = { training: 'beim nächsten Training', spiel: 'beim nächsten Spiel', termin: 'beim nächsten Termin', frei: 'ohne Termin, mit Frist' };
async function strafAufgabe(x, mid) {
  const ab = heute;
  if (x.aufgabeWann && x.aufgabeWann !== 'frei') {
    const e = alleTermine().find(e => e.datum >= ab && !e.abgesagt && fuer(e, mid) && (x.aufgabeWann === 'termin' || e.typ === x.aufgabeWann)
      && (e.datum > heute || !e.von || e.von > new Date().toTimeString().slice(0, 5)));
    if (e) { const id = `${e.id}__s${uid()}__0`, d = { evId: e.id, typ: 'strafe', titel: x.aufgabe, datum: e.datum, mid, erledigt: false, grund: x.text };
      S.aufg[id] = d; await fb.fs.setDoc(fb.fs.doc(fb.db, 'teams', TEAM, 'aufgaben', id), d); return `${x.aufgabe} (${fmtDay(e.datum)})`; }
  }
  const frist = ds(new Date(Date.now() + (x.aufgabeTage || 7) * 864e5)), id = `f${uid()}`;
  const d = { evId: '', typ: 'strafe', titel: x.aufgabe, datum: heute, frist, mid, erledigt: false, grund: x.text };
  S.aufg[id] = d; await fb.fs.setDoc(fb.fs.doc(fb.db, 'teams', TEAM, 'aufgaben', id), d); return `${x.aufgabe} (bis ${fmtDay(frist)})`;
}
const nameVon = mid => alleMitglieder().find(m => m.id === mid)?.name || '?';
function aufgabenZeile(e) {
  const as = aufgabenVon(e); if (!as.length) return '';
  const g = {}; for (const a of as) (g[a.titel] ??= []).push(a);
  return `<div class="aufg">${Object.entries(g).map(([t, xs]) => { const bel = xs.filter(a => a.mid); const frei = xs.length - bel.length;
    return `<span${bel.some(a => a.mid === S.me) ? ' class="ich"' : ''}>${esc(t)}: ${bel.map(a => esc(nameVon(a.mid)) + (a.erledigt ? ' ✓' : '')).join(', ')}${frei ? `${bel.length ? ', ' : ''}<i>${frei} frei</i>` : ''}</span>`; }).join(' · ')}</div>`;
}
// Wer am Termin eine Aufgabe bekommen kann: nur der Personenkreis des Termins (David, 16.12.). Wer den Platz schon
// hat, bleibt in der Auswahl, damit eine ältere Zuteilung sichtbar bleibt.
const aufgLeute = (e, mid) => [...teilnehmer(e), ...(mid && !fuer(e, mid) ? alleMitglieder().filter(m => m.id === mid) : [])];
function aufgabenBlock(e) {
  const as = aufgabenVon(e);
  if (!as.length && !S.admin) return '';
  const opts = mid => `<option value="">frei</option>${aufgLeute(e, mid).map(m => `<option value="${esc(m.id)}"${m.id === mid ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}`;
  const zu = aufgZu(e), fh = e.aufgBis != null && as.length && e.datum >= heute ? `<p class="hint">${Date.now() > e.aufgBis ? `Eintragefrist abgelaufen (${esc(fmtFristZeit(new Date(e.aufgBis)))} Uhr) – freie Plätze teilt der Trainer ein.` : `Selbst eintragen oder abgeben bis ${esc(fmtFristZeit(new Date(e.aufgBis)))} Uhr.`}</p>` : '';
  return `<div class="grp"><h3>Aufgaben</h3>${fh}${as.map(a => `<div class="row"><span class="nm">${esc(a.titel)}${a.typ === 'strafe' ? ` <span class="hint">(Strafe${a.grund ? ': ' + esc(a.grund) : ''})</span>` : ''}${(a.typ === 'einzel' || a.typ === 'strafe') && S.admin ? ` <button class="btn alt small" data-aufg-weg="${esc(a.id)}">✕</button>` : ''}</span>
    ${S.admin ? `<select data-aufg-set="${esc(a.id)}">${opts(a.mid)}</select>`
      : a.mid ? `<span>${esc(nameVon(a.mid))}</span>` : S.me && !zu && fuer(e, S.me) && (e.art !== 'kg' || !begonnen(e)) && !as.some(x => (x.typ === a.typ || e.art === 'kg') && x.mid === S.me) ? `<button class="btn small" data-aufg="${esc(a.id)}" data-tun="nehmen">Übernehmen</button>` : '<span class="hint">frei</span>'}
    ${a.mid && (a.mid === S.me || S.admin) ? `<label class="chk"><input type="checkbox" data-aufg-ok="${esc(a.id)}"${a.erledigt ? ' checked' : ''}> erledigt</label>` : ''}
    ${a.mid === S.me && !S.admin && !zu && !(e.art === 'kg' && begonnen(e)) ? `<button class="btn alt small" data-aufg="${esc(a.id)}" data-tun="abgeben">${e.art === 'kg' ? 'Austragen' : 'Abgeben'}</button>` : ''}</div>`).join('') || '<div class="hint">Keine Aufgaben.</div>'}
    ${S.admin ? `<form id="af1" class="f" style="margin-top:6px"><label>Aufgabe nur für diesen Termin<input name="titel" maxlength="40" required placeholder="z. B. Ball-Netz mitbringen"></label><label>für<select name="wer">${opts('')}</select></label><input type="hidden" name="ev" value="${esc(e.id)}"><div class="w"><button class="btn alt small">Hinzufügen</button></div></form>` : ''}</div>`;
}
// Ein-/Austragen beim Kampfgericht-Dienst: erster freier Platz bzw. alle eigenen Plätze
async function dienstKlick(evId, ein) {
  const e = alleTermine().find(x => x.id === evId); if (!e || !S.me) return;
  if (aufgZu(e) || begonnen(e)) { alert('Die Eintragefrist ist abgelaufen – das geht jetzt nur noch über den Trainer.'); return; }
  const pl = dienstPlaetze(e);
  if (ein) {
    if (pl.some(a => a.mid === S.me)) return;
    const frei = pl.find(a => !a.mid); if (!frei) { alert('Alle Plätze sind schon vergeben.'); return; }
    return aufgabeSetzen(frei.id, { mid: S.me, erledigt: false });
  }
  for (const a of pl.filter(a => a.mid === S.me)) { await altZusageWeg(a.id); await aufgabeSetzen(a.id, { mid: null, erledigt: false }); }
}
// Platz, der nur aus einer alten Zusage belegt ist: die Zusage löschen, sonst rutscht die Person in den nächsten leeren Platz
async function altZusageWeg(id) {
  const [evId] = id.split('__'), e = alleTermine().find(x => x.id === evId);
  const a = e?.art === 'kg' && aufgabenVon(e).find(x => x.id === id);
  if (a?.ausZusage && a.mid) await saveAnt(evId, a.mid, { status: null });
}
async function aufgabeSetzen(id, patch) {
  if (S.aufg[id] && !S.aufg[id].evId) { S.aufg[id] = { ...S.aufg[id], ...patch }; return fb.fs.setDoc(fb.fs.doc(fb.db, 'teams', TEAM, 'aufgaben', id), patch, { merge: true }); }
  const [evId] = id.split('__'), e = alleTermine().find(x => x.id === evId), a = e && aufgabenVon(e).find(x => x.id === id);
  if (!a) return;
  const { id: _, ...basis } = a, neu = S.aufg[id] ? patch : { evId: a.evId, typ: a.typ, titel: a.titel, datum: a.datum, mid: a.mid, erledigt: a.erledigt, ...patch };
  S.aufg[id] = { ...basis, ...patch };
  await fb.fs.setDoc(fb.fs.doc(fb.db, 'teams', TEAM, 'aufgaben', id), neu, { merge: true });
}
function dAufgaben() {
  const ts = aufgTypen();
  const fr = freieAufgaben().filter(a => !a.erledigt || a.datum >= ds(new Date(Date.now() - 14 * 864e5)));
  const freiH = `<div class="grp"><h3>Aufgaben ohne Termin</h3>${fr.map(a => `<div class="row"><span class="nm"><b>${esc(a.titel)}</b> · ${a.mid ? esc(nameVon(a.mid)) : '<i>frei</i>'}${a.frist ? ` · bis ${fmtDay(a.frist)}` : ''}${a.typ === 'strafe' ? ` <span class="hint">(Strafe${a.grund ? ': ' + esc(a.grund) : ''})</span>` : ''}</span>
      <label class="chk"><input type="checkbox" data-aufg-frei-ok="${esc(a.id)}"${a.erledigt ? ' checked' : ''}> erledigt</label> <button class="btn alt small" data-aufg-frei-weg="${esc(a.id)}">✕</button></div>`).join('') || '<div class="hint">Keine. Neue legst du über + → Aufgabe an.</div>'}</div>`;
  zeige('Aufgaben & Dienste', `${freiH}<h3>Wiederkehrende Dienste</h3><p class="hint">Aufgaben, die bei bestimmten Terminen anfallen. Spieler sehen sie am Termin und können sich selbst eintragen; du kannst sie auch reihum verteilen.</p>
    ${ts.map(t => `<div class="row"><span class="nm"><b>${esc(t.titel)}</b> · ${AUFG_FUER[t.fuer]}${t.anzahl > 1 ? ` · ${t.anzahl} Personen` : ''}${t.auto ? `<br><span class="hint">automatisch bei jedem Kampfgericht-Dienst</span>` : ''}</span>
      <button class="btn alt small" data-reihum="${esc(t.id)}">Reihum verteilen</button> <button class="btn alt small" data-del-typ="${esc(t.id)}">✕</button></div>`).join('') || '<div class="hint">Noch keine.</div>'}
    <form id="atf" class="f" style="margin-top:12px">
      <label>Aufgabe<input name="titel" required maxlength="40" placeholder="z. B. Trikots waschen"></label>
      <label>bei<select name="fuer">${Object.entries(AUFG_FUER).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
      <label>Personen pro Termin<input name="anzahl" type="number" min="1" max="10" value="1"></label>
      <div class="w"><button class="btn">Hinzufügen</button></div></form>
    ${S.doc.kgAuto === false && !ts.some(t => t.fuer === 'kg') ? `<p class="hint">Kampfgericht-Dienste haben keine automatische Aufgabe. <button class="btn alt small" data-act="kg-auto-an">Wieder einschalten</button></p>` : ''}
    <p class="hint">„Reihum verteilen“ besetzt die freien Plätze der nächsten 10 Termine nacheinander mit allen aktiven Spielern und überspringt, wer für den Termin abgesagt hat oder nicht eingeladen ist.</p>`);
}
async function reihum(typId) {
  const ty = aufgTypen().find(t => t.id === typId); if (!ty) return 0;
  const leute = aktive().filter(m => m.rolle === 'Spieler'); if (!leute.length) return 0;
  // weiter nach der Person, die diese Aufgabe zuletzt hatte
  const letzte = Object.values(S.aufg).filter(a => a.typ === typId && a.mid).sort((a, b) => a.datum.localeCompare(b.datum)).at(-1);
  let i = letzte ? (leute.findIndex(m => m.id === letzte.mid) + 1) % leute.length : 0, n = 0;
  const { doc, writeBatch } = fb.fs, b = writeBatch(fb.db);
  for (const e of alleTermine().filter(e => e.datum >= heute && passtAufg(ty, e)).slice(0, 10)) {
    for (const a of aufgabenVon(e).filter(a => a.typ === typId && !a.mid)) {
      let tries = 0;
      while (tries < leute.length && (!fuer(e, leute[i].id) || ant(e.id, leute[i].id)?.status === 'n' || aufgabenVon(e).some(x => x.mid === leute[i].id && x.typ === typId))) { i = (i + 1) % leute.length; tries++; }
      if (tries >= leute.length) break;
      const d = { evId: a.evId, typ: a.typ, titel: a.titel, datum: a.datum, mid: leute[i].id, erledigt: false };
      S.aufg[a.id] = d; b.set(doc(fb.db, 'teams', TEAM, 'aufgaben', a.id), d); n++;
      i = (i + 1) % leute.length;
    }
  }
  await b.commit();
  return n;
}

// ---------- Profilbilder ----------
// teams/{t}/bilder/{mid}: {bild: data-URL (160 px JPEG)} oder {url: Google-Profilfoto}. Sonst Initialen.
const bildVon = mid => S.bilder[mid]?.bild || S.bilder[mid]?.url || '';
const pb = (mid, name, cls = '') => { const b = bildVon(mid); return b ? `<img class="pb ${cls}" src="${esc(b)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="pb ${cls}">${esc(initialen(name))}</span>`; };
function setzeKopfBild() {
  const el = $('#ava'); if (!el) return;
  const b = S.me && bildVon(S.me);
  el.innerHTML = b ? `<img src="${esc(b)}" alt="" referrerpolicy="no-referrer">` : esc(initialen(S.me ? $('#wer').textContent : fb.authObj.currentUser?.displayName || S.email));
}
let googleFotoVersucht = false;
function googleFotoUebernehmen() {
  const u = fb.authObj.currentUser?.photoURL;
  // erst nachdem ein Bild aus einem anderen eigenen Team übernommen werden konnte (profilUebernehmen)
  if (googleFotoVersucht || !S.me || S.bilder[S.me] || !localStorage.getItem(`wp-prof-${TEAM}-${S.me}`) || !u || !/^https:\/\/[a-z0-9-]+\.googleusercontent\.com\//.test(u)) return;
  googleFotoVersucht = true;
  fb.fs.setDoc(fb.fs.doc(fb.db, 'teams', TEAM, 'bilder', S.me), { url: u }).catch(e => console.warn('Google-Foto', e.code));
}
function dProfilbild() {
  const u = fb.authObj.currentUser?.photoURL;
  zeige('Profilbild', `<div class="pbgross">${pb(S.me, $('#wer').textContent, 'xl')}</div>
    <div class="menu">
      <label class="mp">${ICON.app}<span>Foto auswählen oder aufnehmen</span><input type="file" accept="image/*" id="pb-datei" hidden></label>
      ${u && /googleusercontent\.com/.test(u) ? menuPunkt('pb-google', 'link', 'Google-Profilfoto verwenden') : ''}
      ${S.bilder[S.me] ? menuPunkt('pb-weg', 'raus', 'Bild entfernen') : ''}
    </div><p class="hint">Das Bild gilt in allen deinen Teams und ist nur dort zu sehen. Es wird verkleinert gespeichert.</p>`);
}
async function bildVerkleinern(datei) {
  const img = await createImageBitmap(datei), g = 160, c = document.createElement('canvas');
  c.width = c.height = g;
  const k = Math.min(img.width, img.height);
  c.getContext('2d').drawImage(img, (img.width - k) / 2, (img.height - k) / 2, k, k, 0, 0, g, g);
  return c.toDataURL('image/jpeg', 0.82);
}
// Profilbild gilt in allen eigenen Teams (wie Name, Position, Geburtstag)
async function bildSpeichern(daten) {
  const { doc, writeBatch, getDocs, collection } = fb.fs, b = writeBatch(fb.db), ts = await getDocs(collection(fb.db, 'users', S.email, 'teams'));
  const ziele = ts.docs.filter(d => d.data().mitglied).map(d => [d.id, d.data().mitglied]);
  if (!ziele.some(([t]) => t === TEAM)) ziele.push([TEAM, S.me]);
  for (const [t, mid] of ziele) { const ref = doc(fb.db, 'teams', t, 'bilder', mid); daten ? b.set(ref, daten) : b.delete(ref); }
  if (daten) S.bilder[S.me] = daten; else delete S.bilder[S.me];
  await b.commit();
  render(); dProfilbild();
}
// Neues Team: eigenes Profil (Name, Position, Geburtstag, Bild) einmalig aus einem anderen eigenen Team übernehmen
let profilAbgeglichen = false;
async function profilUebernehmen() {
  const k = `wp-prof-${TEAM}-${S.me}`;
  if (profilAbgeglichen || !S.me || !S.email || localStorage.getItem(k) || !S.geladen.has('namen') || !S.geladen.has('bilder')) return;
  profilAbgeglichen = true;
  const fehltName = !S.namen[S.me], fehltBild = !S.bilder[S.me];
  if (fehltName || fehltBild) try {
    const { fs } = fb, ts = await fs.getDocs(fs.collection(fb.db, 'users', S.email, 'teams'));
    for (const d of ts.docs) {
      const mid = d.data().mitglied; if (d.id === TEAM || !mid) continue;
      const [n, bi] = await Promise.all([fehltName ? fs.getDoc(fs.doc(fb.db, 'teams', d.id, 'namen', mid)) : null, fehltBild ? fs.getDoc(fs.doc(fb.db, 'teams', d.id, 'bilder', mid)) : null].map(p => p?.catch(() => null)));
      const nd = n?.exists() ? n.data() : null, bd = bi?.exists() ? bi.data() : null;
      if (!nd && !bd) continue;
      const nr = alleMitglieder().find(m => m.id === S.me)?.nr ?? '';
      if (nd?.name) await fs.setDoc(fs.doc(fb.db, 'teams', TEAM, 'namen', S.me), { name: nd.name, nr, pos: nd.pos || '', geb: nd.geb || '' }, { merge: true });
      if (bd) await fs.setDoc(fs.doc(fb.db, 'teams', TEAM, 'bilder', S.me), bd);
      break;
    }
  } catch (e) { console.warn('Profil übernehmen', e.code || e); profilAbgeglichen = false; return; }
  localStorage.setItem(k, '1');
}

// ---------- Erfolge (Gamification) ----------
// Alles aus den Zusagen berechnet, nichts extra gespeichert.
// Abzeichen: im Team-Dokument abzeichen [{id, icon, name, art, wert, aus?}] – fehlt die Liste, gelten die Standard-Abzeichen.
const ABZ_ARTEN = {
  serie: ['Trainings in Folge zugesagt (Rekord)', 'Anzahl'], serieJetzt: ['Trainings in Folge zugesagt (aktuell)', 'Anzahl'],
  trainings: ['Trainings zugesagt in der Saison', 'Anzahl'], spiele: ['Spiele zugesagt in der Saison', 'Anzahl'], termine: ['Termine insgesamt zugesagt', 'Anzahl'],
  quote: ['Trainingsquote der letzten 4 Wochen', '%'], aufgaben: ['Aufgaben erledigt', 'Anzahl'], bereit: ['alle Termine der nächsten Tage beantwortet', 'Tage'],
  manuell: ['manuell vom Trainer vergeben (wie oft nötig)', 'Anzahl'],
  mvp: ['MVP eines Spiels (Abstimmung)', 'Anzahl'], mvpTraining: ['MVP eines Trainings (Abstimmung)', 'Anzahl'],
  trainer: ['öfter beim Training als Trainer (Saison)', 'Trainer'], trainerAlle: ['öfter beim Training als alle Trainer (Saison)', ''],
  teamQuote: ['TEAM: Trainingsquote aller Spieler, letzte 4 Wochen', '%'], siege: ['TEAM: Siege in Folge', 'Anzahl'], teamManuell: ['TEAM: manuell vom Trainer gezählt / abgehakt', 'Anzahl'],
};
// Berechnung von Abzeichen, Team-Erfolgen und Preisen: docs/erfolge.js (dieselbe Rechnung nutzt der Server für die Push „Neues Abzeichen“).
// Hier nur der Zugang mit den Daten der App; zwischengespeichert, bis sich Termine, Antworten, Stimmen, Aufgaben oder das Team ändern.
const manuell = (aid, wer) => (S.doc.abzManuell || {})[`${aid}__${wer}`] || 0;
let erfC = {};
function erfolgsRechner() {
  const k = Math.floor(Date.now() / 6e4), q = [S.doc, S.tant, S.ant, S.tv, S.aufg, S.extras, S.xant, S.spiele, S.offiziell, S.beitritte, S.namen];
  if (erfC.r && erfC.k === k && q.every((x, i) => x === erfC.q[i])) return erfC.r;
  erfC = { k, q, r: erfolgsRechnen({ doc: S.doc, termine: alleTermine().filter(e => !istDienst(e)), ant, tv: S.tv, aufg: S.aufg, mitglieder: aktive(), heute, jetzt: Date.now(), saisonStart: saisonStart() }) };
  return erfC.r;
}
const abzListe = () => erfolgsRechner().abzListe();
const mitText = a => ({ ...a, text: abzText(a) });
const erfolge = mid => { const e = erfolgsRechner().erfolge(mid); return { ...e, abz: e.abz.map(mitText) }; };
const teamErfolge = () => erfolgsRechner().teamErfolge().map(mitText);
const preisErreicht = (p, mid) => erfolgsRechner().preisErreicht(p, mid);
const abzText = a => { const [t, e] = ABZ_ARTEN[a.art] || ['', ''];
  if (a.art === 'manuell') return `${a.wert}× vom Trainer gezählt`;
  if (a.art === 'teamManuell') return `Team-Ziel: ${a.wert}× vom Trainer gezählt`;
  if (a.art === 'teamQuote') return `ganzes Team mind. ${a.wert} % Trainingsquote (4 Wochen)`;
  if (a.art === 'siege') return `${a.wert} Siege in Folge`;
  if (a.art === 'mvp' || a.art === 'mvpTraining') return `${a.wert === 1 ? 'einmal' : a.wert + '×'} MVP eines ${a.art === 'mvp' ? 'Spiels' : 'Trainings'} (Abstimmung)`;
  if (a.art === 'trainer') return `in der Saison öfter beim Training als ${a.wert === 1 ? 'ein Trainer' : `${a.wert} Trainer`}`;
  if (a.art === 'trainerAlle') return 'in der Saison öfter beim Training als alle Trainer';
  return a.art === 'bereit' ? `alle Termine der nächsten ${a.wert} Tage beantwortet` : a.art === 'quote' ? `mind. ${a.wert} % Trainingsquote (4 Wochen)` : `${a.wert} ${t.replace(/ \(.*\)/, '')}`; };
// Preise: legt der Trainer im Team-Dokument fest (preise: [{id, titel, art, wert, gutschrift}]); vergeben → preiseVergeben {preisId__mid: datum}
const PREIS_ARTEN = { serie: 'Trainings in Folge (mind.)', trainings: 'Trainings zugesagt in der Saison (mind.)', abzeichen: 'Abzeichen erreicht', spitze: 'die meisten Trainingszusagen der Saison', mvp: 'MVP-Titel bei Spielen (mind.)', mvpTraining: 'MVP-Titel bei Trainings (mind.)' };
const preisBedingung = p => p.art === 'abzeichen' ? `Abzeichen „${esc(abzListe().find(a => a.id === p.wert)?.name || p.wert)}“` : p.art === 'spitze' ? 'die meisten Trainingszusagen der Saison'
  : p.art === 'mvp' || p.art === 'mvpTraining' ? `${p.wert}× MVP ${p.art === 'mvp' ? 'eines Spiels' : 'eines Trainings'}` : `${p.wert} ${p.art === 'serie' ? 'Trainings in Folge' : 'Trainings zugesagt'}`;
function preiseBlock() {
  const ps = S.doc.preise || [], verg = S.doc.preiseVergeben || {}, cache = {};
  if (!ps.length && !S.admin) return '';
  let h = `<h2 class="day">Preise${S.admin ? ' <button class="btn alt small" data-act="preise">Festlegen</button>' : ''}</h2>`;
  if (!ps.length) return h + '<div class="hint">Noch keine Preise. Lege z. B. „Kiste Wasser für 10 Trainings in Folge“ oder „5 € Gutschrift für die meisten Trainings der Saison“ fest.</div>';
  h += '<div class="preise">' + ps.map(p => {
    const mein = S.me ? preisErreicht(p, S.me, cache) : null, bekommen = S.me && verg[`${p.id}__${S.me}`];
    let x = `<div class="preis"><div class="pt"><b>🎁 ${esc(p.titel)}</b>${p.gutschrift ? ` <span class="hint">· ${euro(p.gutschrift)} Gutschrift in die Kasse</span>` : ''}<br><span class="hint">für ${preisBedingung(p)}</span></div>`;
    if (mein && !S.admin) x += `<div class="pstat">${bekommen ? '<b class="plus">bekommen ✓</b>' : mein.ok ? '<b class="plus">erreicht! Der Trainer vergibt ihn.</b>' : `<span class="hint">${mein.fehlt > 0 ? `noch ${mein.fehlt}` : 'noch nicht erreicht'}</span>`}</div>`;
    if (S.admin) {
      const wer = aktive().filter(m => m.rolle === 'Spieler' && preisErreicht(p, m.id, cache).ok);
      x += `<div class="pwer">${wer.map(m => { const v = verg[`${p.id}__${m.id}`]; return `<div class="row"><span class="nm mit">${pb(m.id, m.name)}${esc(m.name)}</span>${v ? `<span class="hint">vergeben ${fmtDay(v)}</span>` : `<button class="btn small" data-preis="${esc(p.id)}" data-mid="${esc(m.id)}">Vergeben</button>`}</div>`; }).join('') || '<span class="hint">Noch hat niemand ihn erreicht.</span>'}</div>`;
    }
    return x + '</div>';
  }).join('') + '</div>';
  return h;
}
// Neue Abzeichen/Preise: einmaliger Hinweis beim Öffnen der App. Gemerkt wird je Gerät, Team und Person, was schon gezeigt wurde
// (localStorage, keine zusätzlichen Lesezugriffe). Beim allerersten Mal wird nur gemerkt, nicht gemeldet – sonst käme alles Alte auf einmal.
let abzTimer = null;
function abzMeldenBald() {
  if (!S.me || !S.geladen.has('termine') || !S.geladen.has('aufg')) return;
  clearTimeout(abzTimer); abzTimer = setTimeout(abzMelden, 3000); // warten, bis Extras und Antworten nachgeladen sind
}
function abzMelden() {
  if (!S.me || dlg.open || document.visibilityState !== 'visible') return;
  const key = `wp-abz-${TEAM}-${S.me}`, ART = { abzeichen: 'Abzeichen', team: 'Team-Erfolg', preisBekommen: 'Preis bekommen', preisErreicht: 'Preis erreicht' };
  // Meilensteine und Treue (nur mit Team-Option; hier aus dem geöffneten Team; Push vom Server über alle Teams)
  const kz = karriereAn() && !alleMitglieder().find(m => m.id === S.me)?.ohneLevel ? profilZeilen(S, S.me, aktive()) : [], ms = meilensteine(kz).erreicht.map(x => ({ k: `ms:${x.k}${x.s}`, t: `${x.icon} ${x.text}`, art: `Meilenstein · ${x.zahl}` })),
    tu = treue(kz).stufen.filter(t => t.ok).map(t => ({ k: 'tr:' + t.n, t: `${t.icon} ${t.name}`, art: `Treue · ${t.n} Saisons dabei` }));
  const jetzt = [...ms, ...tu, ...erfolgsRechner().erreicht(S.me).map(x => ({ ...x, art: ART[x.art] }))];
  let alt = null; try { alt = JSON.parse(localStorage.getItem(key) || 'null'); } catch { /* neu anfangen */ }
  // Meilensteine/Treue gerade erst eingeschaltet (Merker km:an2 fehlt): Altes nur merken, nicht alles auf einmal melden
  // (Merker statt „noch kein ms:-Schlüssel“, sonst würde auch der allererste echte Meilenstein still gemerkt)
  const kmErst = alt && !alt.includes('km:an2');
  const neu = alt ? jetzt.filter(x => !alt.includes(x.k) && !(kmErst && /^(ms|tr):/.test(x.k))) : [];
  localStorage.setItem(key, JSON.stringify([...new Set([...(alt || []), ...jetzt.map(x => x.k), ...(kz.length ? ['km:an2'] : [])])]));
  if (!neu.length) return;
  if (neu.some(x => /^(Meilenstein|Treue)/.test(x.art))) konfetti();
  zeige(neu.length === 1 ? 'Glückwunsch! 🎉' : `Glückwunsch! ${neu.length} neue Erfolge 🎉`, `<div class="neu-abz">${neu.map(x => `<div class="row"><span class="nm"><b>${esc(x.t)}</b><br><span class="hint">${x.art}${x.art === 'Preis erreicht' ? ' – der Trainer vergibt ihn' : ''}</span></span></div>`).join('')}</div>
    <div class="row" style="margin-top:12px"><a class="btn" href="#erfolge" data-act="zu-erfolge">Zu meinen Erfolgen</a></div>`);
}
// Konfetti bei Meilensteinen (wie die Meilenstein-Animation bei Duolingo); reines CSS, verschwindet nach 3 s
function konfetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const f = ['#d20a2e', '#fbbf24', '#16a34a', '#2563eb', '#ea580c'], box = document.createElement('div'); box.className = 'konfetti';
  box.innerHTML = Array.from({ length: 70 }, (_, i) => `<i style="left:${Math.random() * 100}%;background:${f[i % f.length]};animation-delay:${Math.random() * .6}s;animation-duration:${2 + Math.random() * 1.2}s;--dx:${Math.round(Math.random() * 160 - 80)}px;--r:${Math.round(Math.random() * 720)}deg"></i>`).join('');
  document.body.append(box); setTimeout(() => box.remove(), 4000);
}
function dAbzeichen() {
  const ls = abzListe();
  zeige('Abzeichen anpassen', `${ls.map(a => `<div class="row"><span class="nm"><b>${esc(a.icon)} ${esc(a.name)}</b> · ${esc(abzText(a))}${a.aus ? ' <span class="hint">(aus)</span>' : ''}</span>
      <button class="btn alt small" data-abz-edit="${esc(a.id)}">Ändern</button> <button class="btn alt small" data-abz-aus="${esc(a.id)}">${a.aus ? 'Einschalten' : 'Ausschalten'}</button> <button class="btn alt small" data-abz-del="${esc(a.id)}">✕</button></div>`).join('')}
    <form id="tbf" class="f" style="margin-top:12px"><label class="w">Team-Banner oben bei den Terminen (für alle ohne eigenen Banner)<select name="teamBanner"><option value="">keiner</option>${ls.filter(a => !a.aus).map(a => `<option value="${esc(a.id)}"${S.doc.teamBanner === a.id ? ' selected' : ''}>${esc(a.icon)} ${esc(a.name)}${istTeamAbz(a) ? ' (Team)' : ''}</option>`).join('')}</select></label></form>
    <h3 id="abz-form-titel">Neues Abzeichen</h3>${abzForm()}
    <p class="hint">Alles wird aus den Zusagen und erledigten Aufgaben berechnet. ${S.doc.abzeichen ? '<button class="btn alt small" data-act="abz-standard">Standard wiederherstellen</button>' : ''}</p>`);
}
const abzForm = (a = { id: '', icon: '⭐', name: '', art: 'trainings', wert: 10 }) => `<form id="abzf" class="f">
    <label>Symbol (Emoji)<input name="icon" required maxlength="4" value="${esc(a.icon)}"></label>
    <label>Name<input name="name" required maxlength="30" value="${esc(a.name)}" placeholder="z. B. Frühaufsteher"></label>
    <label class="w">Bedingung<select name="art"><optgroup label="Für jede Person">${Object.entries(ABZ_ARTEN).filter(([k]) => !istTeamAbz({ art: k })).map(([k, [t]]) => `<option value="${k}"${k === a.art ? ' selected' : ''}>${t}</option>`).join('')}</optgroup>
      <optgroup label="Für das ganze Team">${Object.entries(ABZ_ARTEN).filter(([k]) => istTeamAbz({ art: k })).map(([k, [t]]) => `<option value="${k}"${k === a.art ? ' selected' : ''}>${t.replace('TEAM: ', '')}</option>`).join('')}</optgroup></select></label>
    <label>Ziel: mindestens (Anzahl, % oder Tage; bei „manuell“: wie oft vergeben/gezählt)<input name="wert" type="number" min="1" max="1000" required value="${esc(a.wert)}"></label>
    <input type="hidden" name="aid" value="${esc(a.id)}"><div class="w"><button class="btn">${a.id ? 'Änderung speichern' : 'Abzeichen hinzufügen'}</button></div></form>`;
const abzSpeichern = async liste => { S.doc.abzeichen = liste; await saveDoc({ abzeichen: liste }); render(); dAbzeichen(); };

function dManuell(aid) {
  const a = abzListe().find(x => x.id === aid); if (!a) return;
  zeige(`${a.icon} ${a.name} vergeben`, `<p class="hint">${esc(abzText(a))}. Mit + und − zählst du, wie oft jemand es bekommen hat. Das Abzeichen ist erreicht bei ${a.wert}×; die Zahl änderst du unter „Abzeichen anpassen“.</p>
    ${aktive().filter(m => m.rolle === 'Spieler').map(m => { const n = manuell(aid, m.id); return `<div class="row"><span class="nm mit">${pb(m.id, m.name)}${esc(m.name)}${n >= a.wert ? ' ✓' : ''}</span>
      <button class="btn alt zb" data-man-minus="${esc(m.id)}" data-aid="${esc(aid)}"${n ? '' : ' disabled'}>−</button><b class="zaehler">${n} / ${a.wert}</b><button class="btn alt zb" data-man-plus="${esc(m.id)}" data-aid="${esc(aid)}">+</button></div>`; }).join('')}`);
}
async function manuellSetzen(aid, wer, n) {
  const k = `${aid}__${wer}`;
  S.doc.abzManuell = { ...(S.doc.abzManuell || {}), [k]: n };
  await saveDoc({ abzManuell: { [k]: n > 0 ? n : fb.fs.deleteField() } });
}

function dPreise() {
  const ps = S.doc.preise || [], abzNamen = abzListe().filter(a => !a.aus);
  zeige('Preise festlegen', `${ps.map(p => `<div class="row"><span class="nm"><b>${esc(p.titel)}</b> · ${preisBedingung(p)}${p.gutschrift ? ` · ${euro(p.gutschrift)}` : ''}</span><button class="btn alt small" data-del-preis="${esc(p.id)}">✕</button></div>`).join('') || '<div class="hint">Noch keine Preise.</div>'}
    <form id="prf" class="f" style="margin-top:12px">
      <label class="w">Preis<input name="titel" required maxlength="60" placeholder="z. B. Kiste Wasser, Trikot mit Wunschnummer"></label>
      <label>für<select name="art">${Object.entries(PREIS_ARTEN).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
      <label>Anzahl<input name="wert" type="number" min="1" max="200" value="10"></label>
      <label class="w">… bzw. Abzeichen<select name="abz">${abzNamen.map(a => `<option value="${esc(a.id)}">${esc(a.icon)} ${esc(a.name)}</option>`).join('')}</select></label>
      <label>Gutschrift in der Kasse (optional, €)<input name="gutschrift" inputmode="decimal" placeholder="z. B. 5,00"></label>
      <div class="w"><button class="btn">Preis hinzufügen</button></div></form>
    <p class="hint">Wer einen Preis erreicht, siehst du unter Statistik und vergibst ihn dort. Mit Gutschrift wird der Betrag beim Vergeben automatisch im Kassenkonto gutgeschrieben.</p>`);
}
function vereinLinks() {
  const tr = S.admin || S.istAdmin, l = (href, icon, text, sub) => `<a class="mp" href="${href}" target="_blank" rel="noopener">${ICON[icon]}<span>${text}${sub ? `<small>${sub}</small>` : ''}</span></a>`;
  return `<h2 class="day">Links</h2><div class="menu links">
    ${l(SPIELPLAN_SEITE, 'kal', 'Wiesel-Spielplan', 'alle Spiele des Vereins')}
    ${S.quelle ? l(S.quelle, 'link', 'Teamseite', 'weddinger-wiesel.de') : ''}
    ${l('https://weddinger-wiesel.de/', 'teams', 'Weddinger Wiesel', 'Vereinsseite')}
    ${tr ? l(SR_QUITTUNG, 'liste', 'SR-Quittung', 'für Heimspiele (Trainer)') : ''}
    ${tr ? l(ASSISTR, 'pfeife', 'Assistr', 'Coaching-Tool (Trainer)') : ''}
  </div>`;
}
// Kasse auf der Verein-Seite: eine Zeile mit dem eigenen Stand (Kassenwart: was im Team offen ist), Tipp öffnet den Dialog
function vereinKasse() {
  let unter;
  if (S.kw) { const o = aktive().filter(m => saldo(m.id) > 0); unter = o.length ? `${euro(o.reduce((s, m) => s + saldo(m.id), 0))} offen · ${o.length} Pers.` : 'alles ausgeglichen'; }
  else if (S.me) unter = `dein Stand: ${saldoHtml(saldo(S.me))}`;
  else unter = 'Strafenkatalog und Beitrag';
  if ((S.kw || S.me) && !S.kasseGeladen) unter = '…';
  return `<div class="menu kasse-zeile"><button class="mp" data-act="kasse">${ICON.kasse}<span>Mannschaftskasse<small>${unter}</small></span><span class="pfeil">›</span></button></div>`;
}
function rErfolge() {
  const spieler = aktive().filter(m => m.rolle === 'Spieler');
  let h = vereinKasse() + vereinLinks();
  const te = teamErfolge();
  if (te.length) h += `<h2 class="day">Team-Erfolge</h2><div class="abz team">${te.map(a => `<div class="ab${a.ok ? ' ok' : ''}"><i>${esc(a.icon)}</i><b>${esc(a.name)}</b><span>${esc(a.text)}</span>
    ${`<div class="meter qm"><i style="width:${Math.min(100, Math.round(100 * a.ist / a.wert))}%"></i></div><span>${a.ist}${a.art === 'teamQuote' ? ' %' : ''} von ${a.wert}${a.art === 'teamQuote' ? ' %' : ''}</span>`}
    ${S.admin && a.art === 'teamManuell' ? (true ? `<div><button class="btn alt zb" data-team-minus="${esc(a.id)}"${a.ist ? '' : ' disabled'}>−</button> <button class="btn alt zb" data-team-plus="${esc(a.id)}">+</button></div>`
      : `<button class="btn alt small" data-team-abz="${esc(a.id)}">${a.ok ? 'zurücknehmen' : '✓ abhaken'}</button>`) : ''}</div>`).join('')}</div>`;
  const man = abzListe().filter(a => !a.aus && a.art === 'manuell');
  if (S.admin) h += `<h2 class="day">Manuelle Abzeichen vergeben</h2><div class="rang">${man.map(a => `<div class="rz"><span class="nm">${esc(a.icon)} ${esc(a.name)}</span><button class="btn alt small" data-man-abz="${esc(a.id)}">Vergeben</button></div>`).join('')
    || '<div class="rz"><span class="nm hint">Noch kein manuelles Abzeichen. Lege eins an (z. B. „MVP des Spiels“) und vergib es dann hier an einzelne Spieler.</span></div>'}
    <div class="rz"><span class="nm"></span><button class="btn alt small" data-act="abz-teamziel-neu">+ Team-Ziel</button> <button class="btn small" data-act="abz-manuell-neu">+ Manuelles Abzeichen</button></div></div>`;
  if (S.me) {
    const e = erfolge(S.me);
    h += `<h2 class="day">Deine Erfolge${S.admin ? ' <button class="btn alt small" data-act="abzeichen">Abzeichen anpassen</button>' : ''}</h2><div class="erfolg"><div class="serie"><b>${e.serie ? '🔥 ' : ''}${e.serie}</b><div><span>Trainings in Folge zugesagt${e.best > e.serie ? ` · Rekord ${e.best}` : ''}</span>${karriereAn() && S.doc.karriere.serienschutz !== false ? `<span class="hint">🛡️ Serienschutz: noch ${SCHUTZ_MAX - (e.schutz || 0)} von ${SCHUTZ_MAX} in dieser Saison – eine Absage mit Grund bis 24 Std. vorher bricht die Serie nicht</span>` : ''}</div></div>
      <div class="abz">${e.abz.map(a => `<div class="ab${a.ok ? ' ok' : ''}" title="${esc(a.text)}"><i>${esc(a.icon)}</i><b>${esc(a.name)}</b><span>${esc(a.text)}</span>${!a.ok && a.ist != null ? `<span class="hint">${a.ist} / ${a.wert}${a.art === 'quote' ? ' %' : ''}</span>` : ''}</div>`).join('')}</div></div>`;
  }
  if (!S.me && S.admin) h += `<div class="bar"><span class="sp"></span><button class="btn alt" data-act="abzeichen">Abzeichen anpassen</button></div>`;
  if (S.admin && spieler.length) {
    const alle = spieler.map(m => ({ m, e: erfolge(m.id) }));
    h += `<h2 class="day">Abzeichen im Team</h2><div class="rang">${alle.sort((a, b) => b.e.abz.filter(x => x.ok).length - a.e.abz.filter(x => x.ok).length).map(({ m, e }) => `<div class="rz"><span class="nm mit">${pb(m.id, m.name)}${esc(m.name)}</span><span class="abzmini">${e.abz.filter(x => x.ok).map(x => `<span title="${esc(x.name)}">${esc(x.icon)}</span>`).join('') || '<span class="hint">–</span>'}</span></div>`).join('')}</div>`;
  }
  const top = spieler.map(m => ({ m, ...erfolge(m.id) })).filter(x => x.serie > 0).sort((a, b) => b.serie - a.serie || nachName(a.m, b.m)).slice(0, 5);
  h += preiseBlock();
  if (karriereAn()) h += rekordeBlock();
  if (top.length) h += `<h2 class="day">Längste Serien gerade</h2><div class="rang">${top.map((x, i) => `<div class="rz${x.m.id === S.me ? ' ich' : ''}"><span class="pl">${i + 1}</span>${pb(x.m.id, x.m.name)}<span class="nm">${esc(x.m.name)}</span><b>🔥 ${x.serie}</b></div>`).join('')}</div>`;
  return h;
}

// ---------- Menüs ----------
const ICON = {
  uhr: '<svg viewBox="0 0 24 24" class="ic"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  liste: '<svg viewBox="0 0 24 24" class="ic"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>',
  kal: '<svg viewBox="0 0 24 24" class="ic"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  zahnrad: '<svg viewBox="0 0 24 24" class="ic"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/></svg>',
  teams: '<svg viewBox="0 0 24 24" class="ic"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>',
  app: '<svg viewBox="0 0 24 24" class="ic"><rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/></svg>',
  link: '<svg viewBox="0 0 24 24" class="ic"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  raus: '<svg viewBox="0 0 24 24" class="ic"><path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l5-5-5-5M15 12H3"/></svg>',
  glocke: '<svg viewBox="0 0 24 24" class="ic"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 8 2.5 8h-17S6 15 6 9M10 20a2 2 0 0 0 4 0"/></svg>',
  plus: '<svg viewBox="0 0 24 24" class="ic"><path d="M12 5v14M5 12h14"/></svg>',
  pfeife: '<svg viewBox="0 0 24 24" class="ic"><path d="M4 14a5 5 0 1 0 10 0V9h7V6H9a5 5 0 0 0-5 5z"/></svg>',
  liste: '<svg viewBox="0 0 24 24" class="ic"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/></svg>',
  sprache: '<svg viewBox="0 0 24 24" class="ic"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
  kasse: '<svg viewBox="0 0 24 24" class="ic"><rect x="2.5" y="6" width="19" height="13" rx="2"/><path d="M2.5 10h19M16 15h2"/></svg>',
  pokal: '<svg viewBox="0 0 24 24" class="ic"><path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8M9 17h6v3H9z"/></svg>',
  hilfe: '<svg viewBox="0 0 24 24" class="ic"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5h.01"/></svg>',
};
const menuPunkt = (act, icon, text, extra = '') => `<button class="mp" data-act="${act}"${extra}>${ICON[icon]}<span>${text}</span></button>`;
function dMenu() {
  const ich = S.me && alleMitglieder().find(m => m.id === S.me);
  const trainer = S.istAdmin || S.admin || Object.values(S.meine).some(x => x.rolle === 'trainer');
  const name = ich?.name || fb.authObj.currentUser?.displayName || '';
  const kalAbo = S.team && localStorage.getItem(kalKey()); // schon abonniert: rutscht klein in die Einstellungen
  // Kopf = Knopf zum eigenen Profil; darunter zwei Gruppen (Team, Einstellungen) als zusammenhängende Listen, unten Hilfe und Abmelden nebeneinander
  zeige('Menü', `<button class="wer ich-profil" data-act="profil">${ich ? pb(ich.id, ich.name, 'gross') : `<span class="ava">${esc(initialen(name || S.email))}</span>`}<span class="wer-txt"><b>${esc(name)}</b><span class="hint">${esc(S.email)}${S.istAdmin ? ' · Admin' : S.admin ? ' · Trainer' : ''}</span></span><span class="wer-link">Profil ›</span></button>
    <div class="menu gruppe">
      <a class="mp" href="./?wahl">${ICON.teams}<span>Meine Teams</span></a>
      ${S.team && !kalAbo ? menuPunkt('kalender', 'kal', 'Kalender abonnieren') : ''}
      ${S.istAdmin ? menuPunkt('admins', 'teams', 'Admins verwalten') : ''}
    </div>
    <div class="menu gruppe">
      ${menuPunkt('push', 'glocke', 'Benachrichtigungen')}
      <button class="mp" data-act="sprache">${ICON.sprache}<span>${SPRACHE() === 'en' ? 'Deutsch' : 'English'}</span></button>
      ${istApp ? '' : menuPunkt('installieren', 'app', 'Als App installieren')}
      ${S.team && kalAbo ? menuPunkt('kalender', 'kal', 'Kalender-Abo ✓') : ''}
    </div>
    <div class="menu-fuss">
      ${S.team ? menuPunkt('hilfe', 'hilfe', 'Hilfe') : `<a class="mp" href="${hilfeSeite(trainer)}">${ICON.hilfe}<span>Hilfe</span></a>`}
      ${menuPunkt('abmelden', 'raus', 'Abmelden')}
    </div>`);
}
// ---------- Plus-Menü (Trainer) ----------
function dPlus() {
  zeige('Neu', `<div class="menu">
    ${menuPunkt('extra-neu', 'plus', 'Extra-Termin')}
    ${menuPunkt('zusatztraining', 'pfeife', 'Zusätzliches Training')}
    ${menuPunkt('ausfall-wahl', 'kal', 'Training ausfallen lassen')}
    ${menuPunkt('aufgabe-neu', 'liste', 'Aufgabe')}
  </div>`);
}
function dZusatztraining() {
  const o = S.offiziell[0] || S.doc.trainings?.[0] || {};
  zeige('Zusätzliches Training', `<p class="hint">Einmaliges Training an einem bestimmten Tag. Zählt wie ein normales Training (auch in Statistik und Quoten). Wöchentliche Trainings legst du unter Verwalten → Trainingszeiten an.</p>
    <form id="ztf" class="f">
      <label>Datum<input name="datum" type="date" required min="${heute}" value="${heute}"></label>
      <label>Halle<input name="halle" required value="${esc(o.halle || '')}" placeholder="z. B. Wiesenstraße"></label>
      <label>von<input name="von" type="time" required value="${esc(o.von || '19:30')}"></label>
      <label>bis<input name="bis" type="time" required value="${esc(o.bis || '21:30')}"></label>
      <div class="w"><button class="btn">Training anlegen</button></div></form>`);
}
function dAusfallWahl() {
  const bis = ds(new Date(Date.now() + 42 * 864e5));
  const ts = trainingTermine().filter(e => e.datum >= heute && e.datum <= bis).sort((a, b) => (a.datum + a.von).localeCompare(b.datum + b.von));
  zeige('Training ausfallen lassen', `<p class="hint">Die nächsten 6 Wochen. Ein Tipp schaltet um, alle sehen den Termin dann als „fällt aus“.</p>
    ${ts.map(e => `<div class="row"><span class="nm">${fmtDay(e.datum)} · ${esc(e.von)} · ${esc(e.titel)}${e.abgesagt ? ' <b class="minus">fällt aus</b>' : ''}</span>
      <button class="btn ${e.abgesagt ? '' : 'alt '}small" data-ausf="${esc(e.id)}">${e.abgesagt ? 'Findet doch statt' : 'Fällt aus'}</button></div>`).join('') || '<div class="hint">Keine Trainings in den nächsten 6 Wochen.</div>'}`);
}
function dAufgabeNeu() {
  const ts = alleTermine().filter(e => e.datum >= heute && !e.abgesagt).sort((a, b) => (a.datum + (a.von || '')).localeCompare(b.datum + (b.von || ''))).slice(0, 30);
  zeige('Aufgabe anlegen', `<p class="hint">Eine Aufgabe für einen bestimmten Termin oder ohne Termin mit Frist, direkt einer Person zugeordnet (oder frei, dann kann sich jemand eintragen). Die Person sieht sie oben in den Terminen und am Termin.</p>
    <form id="af1" class="f">
      <label class="w">Termin<select name="ev"><option value="">– ohne Termin (mit Frist) –</option>${ts.map(e => `<option value="${esc(e.id)}">${fmtDay(e.datum)} · ${e.typ === 'training' ? 'Training' : esc(e.titel)}</option>`).join('')}</select></label>
      <label>Aufgabe<input name="titel" maxlength="40" required placeholder="z. B. Trikots waschen"></label>
      <label>für<select name="wer"><option value="">frei</option>${aktive().map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</select></label>
      <label>Frist (nur ohne Termin, optional)<input type="date" name="frist" min="${heute}"></label>
      <input type="hidden" name="ausplus" value="1">
      <div class="w"><button class="btn">Aufgabe anlegen</button></div></form>
    <p class="hint">Aufgaben, die regelmäßig anfallen (z. B. bei jedem Heimspiel), richtest du unter „Aufgaben &amp; Dienste“ ein, dort auch „Reihum verteilen“. <button class="btn alt small" data-act="aufgaben">Öffnen</button></p>`);
  // Termin nur für bestimmte Personen → nur diese stehen unter „für“ zur Wahl
  $('#af1 [name=ev]').addEventListener('change', ev => {
    const e = alleTermine().find(x => x.id === ev.target.value), w = $('#af1 [name=wer]'), alt = w.value;
    const ms = e ? teilnehmer(e) : aktive();
    w.innerHTML = `<option value="">frei</option>${ms.map(m => `<option value="${esc(m.id)}"${m.id === alt ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}`;
  });
}
function dVerwalten() {
  zeige('Verwalten', `<div class="menu">
    ${menuPunkt('extra-neu', 'plus', 'Extra-Termin anlegen')}
    ${menuPunkt('trainings', 'pfeife', 'Trainingszeiten')}
    ${menuPunkt('aufgaben', 'liste', 'Aufgaben & Dienste')}
    ${menuPunkt('fristen', 'uhr', 'Saisonstart, Zusagen &amp; Fristen')}
    ${menuPunkt('mvp-optionen', 'pokal', 'MVP-Abstimmung')}
    ${menuPunkt('karriere-optionen', 'pokal', 'Level & Meilensteine')}
    ${menuPunkt('push-team', 'glocke', 'Benachrichtigungen fürs Team')}
    ${menuPunkt('daten', 'liste', 'Import &amp; Export')}
  </div>`);
}
// Import & Export (docs/daten.js, erst bei Bedarf geladen)
const datenApi = () => ({ saisonStart, teamSeit, S, fb, TEAM, heute, ICON, zeige, esc, uid, fmtDay, render, alleTermine, alleMitglieder, aktive, ant, fuer, zugVon, buchungen });
const initialen = n => String(n || '?').split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');

// ---------- Mannschaftskasse ----------
// Buchungen in Cent: + = Forderung (Beitrag, Strafe, Sonstiges), − = Zahlung. Saldo > 0 = noch offen.
const euro = c => ((c || 0) / 100).toLocaleString(LOCALE(), { style: 'currency', currency: 'EUR' });
const cent = v => Math.round(Number(String(v).replace(/\s|€/g, '').replace(',', '.')) * 100);
const KARTEN = { beitrag: 'Beitrag', strafe: 'Strafe', sonstiges: 'Sonstiges', zahlung: 'Zahlung', gutschrift: 'Gutschrift' };
const buchungen = mid => Object.entries(S.kasse).filter(([, b]) => b.mid === mid).map(([id, b]) => ({ id, ...b })).sort((a, b) => (b.datum || '').localeCompare(a.datum || ''));
const saldo = mid => buchungen(mid).reduce((s, b) => s + (b.betrag || 0), 0);
const saldoHtml = c => `<b class="${c > 0 ? 'minus' : c < 0 ? 'plus' : ''}">${c > 0 ? euro(c) + ' offen' : c < 0 ? euro(-c) + ' Guthaben' : 'ausgeglichen'}</b>`;
function buchungsListe(mid, loeschbar) {
  const bs = buchungen(mid);
  return bs.length ? bs.map(b => `<div class="row"><span class="nm">${fmtDay(b.datum)} · ${KARTEN[b.art] || ''}${b.text ? ': ' + esc(b.text) : ''}</span>
    <span class="${b.betrag < 0 ? 'plus' : 'minus'}">${b.betrag < 0 ? '+' : '−'} ${euro(Math.abs(b.betrag))}</span>${loeschbar ? ` <button class="btn alt small" data-del-b="${esc(b.id)}" title="Buchung löschen">✕</button>` : ''}</div>`).join('') : '<div class="hint">Noch keine Buchungen.</div>';
}
const dKasse = () => { zeige('Mannschaftskasse', rKasse()); dlg.dataset.ansicht = 'kasse'; };
// Neue Daten: Seite neu zeichnen, aber keinen offenen Dialog stören – außer der Kasse, die zeigt sonst einen alten Stand
function neuZeichnen() {
  if (!dlg.open) return render();
  if (dlg.dataset.ansicht === 'kasse') { render(); const db = dlg.querySelector('.db'); if (db) db.innerHTML = rKasse(); }
  // Offener Termin zeigt neue Zu-/Absagen sofort (z. B. aus einer Push-Nachricht geöffnet, bevor alle Antworten geladen waren).
  // Nicht, solange jemand im Dialog tippt oder auswählt – sonst gingen Eingabe und Fokus verloren.
  if (dlg.dataset.ansicht === 'termin' && S.offenId && !dlg.classList.contains('geht')) {
    render();
    const f = document.activeElement;
    if (f && dlg.contains(f) && /^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName)) return;
    const db = dlg.querySelector('.db'), y = [dlg.scrollTop, db?.scrollTop || 0];
    dTermin(S.offenId);
    dlg.scrollTop = y[0]; const db2 = dlg.querySelector('.db'); if (db2) db2.scrollTop = y[1];
  }
}
const zurKasse = '<button class="btn alt small zurueck" data-act="kasse">‹ Kasse</button>';
function rKasse() {
  const k = S.kkonf, strafen = k.strafen || [];
  let h = '';
  if ((S.kw || S.me) && !S.kasseGeladen) return '<p class="hint">Wird geladen …</p>';
  if (S.kw) {
    const ms = aktive(), offen = ms.reduce((s, m) => s + Math.max(0, saldo(m.id)), 0);
    const ein = Object.values(S.kasse).filter(b => b.betrag < 0).reduce((s, b) => s - b.betrag, 0);
    h += `<button class="btn gross" data-act="buchen">＋ Buchen</button>
    <div class="aktionen"><button class="btn alt" data-act="beitrag">Beitrag für alle</button><button class="btn alt" data-act="katalog">Strafenkatalog</button></div>
    <div class="kpis drei"><div class="kpi"><b>${euro(ein)}</b><span>eingezahlt</span></div><div class="kpi"><b>${euro(offen)}</b><span>noch offen</span></div>
      <div class="kpi"><b>${ms.filter(m => saldo(m.id) > 0).length}</b><span>Personen mit offenem Betrag</span></div></div>
    <table><tr><th>Name</th><th class="r">Stand</th></tr>${ms.sort((a, b) => saldo(b.id) - saldo(a.id) || nachName(a, b)).map(m => `<tr class="click" data-konto="${esc(m.id)}"><td>${esc(m.name)} <span class="pfeil">›</span></td><td class="r">${saldoHtml(saldo(m.id))}</td></tr>`).join('')}</table>
    <p class="hint">Tippe auf einen Namen für Konto und Buchungen. Nur du (als Trainer oder Kassenwart) siehst alle Konten, alle anderen nur ihr eigenes.</p>`;
  } else if (S.me) {
    h += `<div class="kpis"><div class="kpi"><b>${saldoHtml(saldo(S.me))}</b><span>dein Kassenstand</span></div></div>
      ${k.zahlinfo ? `<div class="note">${esc(k.zahlinfo).replace(/\n/g, '<br>')}</div>` : ''}
      <h2 class="day">Deine Buchungen</h2>${buchungsListe(S.me, false)}`;
  } else h += `<div class="note">Deine E-Mail-Adresse ist noch keinem Spieler zugeordnet.</div>`;
  h += `<h2 class="day">Strafenkatalog</h2>${strafen.length ? strafen.map(x => `<div class="row"><span class="nm">${esc(x.text)}</span><span>${euro(x.betrag)}</span></div>`).join('') : '<div class="hint">Noch kein Strafenkatalog hinterlegt.</div>'}
    ${k.beitrag ? `<p class="hint">Beitrag: ${euro(k.beitrag)}${k.beitragText ? ' ' + esc(k.beitragText) : ''}</p>` : ''}`;
  return h;
}
function dKonto(mid) {
  const m = mid ? alleMitglieder().find(x => x.id === mid) : null; if (mid && !m) return;
  const strafen = S.kkonf.strafen || [];
  zeige(m ? `Kasse: ${m.name}` : 'Buchen', `${zurKasse}${m ? `<p>Stand: ${saldoHtml(saldo(mid))}</p>` : ''}
    <form id="bf" class="f">${m ? `<input type="hidden" name="mid" value="${esc(mid)}">` : `<label class="w">Person<select name="mid" required><option value="">– wählen –</option>${aktive().map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></label>`}
      <label>Art<select name="art">${Object.entries(KARTEN).map(([k, t]) => `<option value="${k}"${k === 'zahlung' ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
      ${strafen.length ? `<label>aus Katalog<select name="vorlage"><option value="">–</option>${strafen.map(x => `<option value="${esc(x.id)}">${esc(x.text)} (${[x.betrag ? euro(x.betrag) : '', x.aufgabe ? '+ Aufgabe' : ''].filter(Boolean).join(' ')})</option>`).join('')}</select></label>` : ''}
      <label>Betrag in €<input name="betrag" inputmode="decimal" placeholder="5,00"></label>
      <label>Datum<input type="date" name="datum" required value="${heute}"></label>
      <label class="w">Text<input name="text" maxlength="80" placeholder="z. B. bar bezahlt, zu spät zum Training"></label>
      <p class="w hint" id="bf-aufg" hidden></p>
      <div class="w"><button class="btn gross">Buchen</button></div></form>
    ${m ? `<h3>Buchungen</h3>${buchungsListe(mid, true)}` : ''}`);
}
function dBeitrag() {
  const k = S.kkonf, monat = new Date().toLocaleDateString(LOCALE(), { month: 'long', year: 'numeric' });
  zeige('Beitrag buchen', `${zurKasse}<form id="beif" class="f">
    <label>Betrag in €<input name="betrag" required inputmode="decimal" value="${k.beitrag ? (k.beitrag / 100).toFixed(2).replace('.', ',') : ''}"></label>
    <label>Datum<input type="date" name="datum" required value="${heute}"></label>
    <label class="w">Text<input name="text" maxlength="80" value="Beitrag ${esc(monat)}"></label>
    <fieldset class="w kreis"><legend>Für wen?</legend><div class="personen">${aktive().map(m => `<label class="chk"><input type="checkbox" name="p" value="${esc(m.id)}"${m.rolle === 'Spieler' ? ' checked' : ''}> ${esc(m.name)}</label>`).join('')}</div></fieldset>
    <div class="w"><button class="btn">Für alle Ausgewählten buchen</button></div></form>`);
}
function dKatalog() {
  const k = S.kkonf, strafen = k.strafen || [];
  zeige('Strafenkatalog & Beitrag', `${zurKasse}${strafen.map(x => `<div class="row"><span class="nm">${esc(x.text)}${x.aufgabe ? `<br><span class="hint">+ Aufgabe: ${esc(x.aufgabe)} (${x.aufgabeWann === 'frei' ? `Frist ${x.aufgabeTage || 7} Tage` : STRAF_WANN[x.aufgabeWann]})</span>` : ''}</span><span>${x.betrag ? euro(x.betrag) : ''}</span> <button class="btn alt small" data-del-strafe="${esc(x.id)}">✕</button></div>`).join('') || '<div class="hint">Noch keine Strafen.</div>'}
    <form id="sf" class="f" style="margin-top:10px"><label class="w">Strafe<input name="text" required maxlength="60" placeholder="z. B. zu spät zum Training"></label>
      <label>Betrag in € (0 = nur Aufgabe)<input name="betrag" inputmode="decimal" placeholder="2,00"></label>
      <label class="w">Folge-Aufgabe (optional)<input name="aufgabe" maxlength="40" placeholder="z. B. Bälle aufpumpen, Trikots waschen"></label>
      <label>Aufgabe fällig<select name="aufgabeWann">${Object.entries(STRAF_WANN).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
      <label>Frist in Tagen (bei „ohne Termin“)<input name="aufgabeTage" type="number" min="1" max="60" value="7"></label>
      <div class="w"><button class="btn alt">Hinzufügen</button></div></form>
    <form id="kf" class="f" style="margin-top:18px"><label>Beitrag in €<input name="beitrag" inputmode="decimal" value="${k.beitrag ? (k.beitrag / 100).toFixed(2).replace('.', ',') : ''}"></label>
      <label>Beitrag gilt<input name="beitragText" maxlength="40" value="${esc(k.beitragText || 'pro Monat')}"></label>
      <label class="w">Zahlungsinfo für alle (z. B. PayPal oder Kontoverbindung)<textarea name="zahlinfo" rows="2" maxlength="300">${esc(k.zahlinfo || '')}</textarea></label>
      <div class="w"><button class="btn">Speichern</button></div></form>`);
}
const saveKonf = patch => fb.fs.setDoc(fb.fs.doc(fb.db, 'teams', TEAM, 'kassenkonfig', 'main'), patch, { merge: true }).then(() => { S.kkonf = { ...S.kkonf, ...patch }; });
async function buche(liste) {
  const { doc, writeBatch, serverTimestamp } = fb.fs, b = writeBatch(fb.db);
  for (const x of liste.slice(0, 450)) { const id = uid() + Math.random().toString(36).slice(2, 5); b.set(doc(fb.db, 'teams', TEAM, 'kasse', id), { ...x, von: S.email, erstellt: serverTimestamp() }); S.kasse[id] = x; }
  await b.commit();
}

// ---------- Dialoge ----------
const dlg = $('#dlg');
// Scroll-Sperre für den Hintergrund, solange ein Dialog offen ist (auch iOS Safari)
let sperrY = null;
new MutationObserver(() => {
  const offen = !!document.querySelector('dialog[open]');
  if (offen && sperrY == null) { sperrY = scrollY; document.body.style.top = `-${sperrY}px`; document.body.classList.add('dlg-offen'); }
  else if (!offen && sperrY != null) { document.body.classList.remove('dlg-offen'); document.body.style.top = ''; scrollTo(0, sperrY); sperrY = null; }
}).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
// Schließen mit Animation (X, Tippen daneben, Zurück/Esc, Wischen): erst rausgleiten, dann close().
// Am Handy gleitet das Blatt nach unten, am Desktop blendet der Dialog aus. Programmgesteuertes dlg.close() bleibt sofort.
const handyDlg = () => matchMedia('(max-width:640px)').matches;
const ruhig = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let gehtTimer = null;
const gehtAus = d => { clearTimeout(gehtTimer); gehtTimer = null; d.classList.remove('geht'); d.style.transform = d.style.transition = ''; d.style.removeProperty('--zieh'); };
function zuAnimiert(d = dlg, ms = 200) {
  if (!d.open || d.classList.contains('geht')) return;
  if (ruhig()) return d.close();
  d.classList.add('geht');
  if (handyDlg()) {
    d.style.transition = `transform ${ms}ms cubic-bezier(.3,.6,.4,1)`;
    d.style.transform = 'translateY(100%)'; d.style.setProperty('--zieh', 1);
  }
  gehtTimer = setTimeout(() => { gehtAus(d); d.close(); }, ms);
}
// Tippen auf den abgedunkelten Rand schließt (nur wenn Drücken und Loslassen dort waren, damit Markieren mit der Maus nicht schließt)
{
  let draussen = false;
  const aussen = (d, e) => { const r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
  dlg.addEventListener('pointerdown', e => { draussen = e.target === dlg && aussen(dlg, e); });
  dlg.addEventListener('click', e => { if (draussen && e.target === dlg && aussen(dlg, e)) zuAnimiert(); draussen = false; });
  dlg.addEventListener('cancel', e => { e.preventDefault(); zuAnimiert(); }); // Esc bzw. Zurück-Geste
}
// Am Handy (Bottom-Sheet) schließt Wischen nach unten den Dialog: am Griff/Kopf immer, sonst nur, wenn der Inhalt ganz oben steht.
// Seitliches Wischen, Textfelder, Schieberegler und der X-Knopf bleiben unberührt (sonst verschluckt ein leichtes Verrutschen den Tipp aufs X).
{
  let w = null;
  document.addEventListener('touchstart', e => {
    const d = e.target.closest?.('dialog[open]');
    if (!d || d.classList.contains('geht') || !handyDlg() || e.touches.length > 1 || e.target.closest('textarea, select, input[type=range], .x')) { w = null; return; }
    const kopf = !!e.target.closest('.dh'), y = e.touches[0].clientY;
    w = { d, y, x: e.touches[0].clientX, kopf, oben: d.scrollTop <= 0, dy: 0, an: null, spur: [[Date.now(), y]] };
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (!w) return;
    const y = e.touches[0].clientY, dy = y - w.y, dx = e.touches[0].clientX - w.x;
    if (w.an === null) {
      if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
      w.an = dy > 0 && Math.abs(dy) > Math.abs(dx) && (w.kopf || (w.oben && w.d.scrollTop <= 0));
      if (!w.an) { w = null; return; }
      w.y = y; w.d.style.transition = 'none'; w.d.style.willChange = 'transform'; // ab hier folgt das Blatt dem Finger ohne Sprung
    }
    e.preventDefault();
    w.dy = Math.max(0, y - w.y); w.spur.push([Date.now(), y]); if (w.spur.length > 5) w.spur.shift();
    w.d.style.transform = `translateY(${w.dy}px)`; w.d.style.setProperty('--zieh', Math.min(1, w.dy / w.d.offsetHeight).toFixed(3));
  }, { passive: false });
  const ende = () => {
    if (!w?.an) { w = null; return; }
    const { d, dy, spur } = w; w = null; d.style.willChange = '';
    const [t0, y0] = spur[0], [t1, y1] = spur[spur.length - 1], v = (y1 - y0) / Math.max(1, t1 - t0); // px/ms der letzten Bewegung
    const zu = (v > .35 && dy > 30) || (dy > Math.min(120, d.offsetHeight * .22) && v > -.2);
    if (zu) return zuAnimiert(d, Math.round(Math.max(120, Math.min(220, (d.offsetHeight - dy) / Math.max(v, 1.2)))));
    d.style.transition = 'transform .24s cubic-bezier(.2,.9,.3,1.15)'; d.style.transform = ''; d.style.setProperty('--zieh', 0);
    setTimeout(() => { if (!d.classList.contains('geht')) { d.style.transition = ''; d.style.removeProperty('--zieh'); } }, 260);
  };
  document.addEventListener('touchend', ende); document.addEventListener('touchcancel', ende);
}
const zeige = (titel, body) => { if (dlg.classList.contains('geht')) gehtAus(dlg); delete dlg.dataset.ansicht; dlg.innerHTML = `<div class="dh"><h2>${esc(titel)}</h2><button class="x" data-act="zu">✕</button></div><div class="db">${body}</div>`; dlg.querySelectorAll('fieldset.kreis .kreiszahl').forEach(z => kreisZahl(z.closest('fieldset'))); if (!dlg.open) dlg.showModal(); };

function dTermin(id) {
  const e = alleTermine().find(x => x.id === id); if (!e) return;
  S.offenId = id;
  const verg = e.datum < heute, std = stdTraining(S, id);
  const zeile = (m, mitStatus) => {
    const a = ant(id, m.id) || {}, roh = antRoh(S, id, m.id)?.status || '', st = a.status || 'o';
    return `<div class="row"><span class="nm mit">${pb(m.id, m.name)}${esc(m.name)}${mitStatus ? ` <span class="hint">· ${esc(m.rolle)}</span>` : ''}${a.auto ? ' <span class="hint">· automatisch</span>' : ''}${a.grund ? ` <span class="hint">– ${esc(a.grund)}</span>` : ''}</span>
      ${mitStatus && !S.admin ? `<span class="cnt"><span class="${st}">${st === 'o' ? 'offen' : ST[st]}</span></span>` : ''}${S.admin ? `<select data-set="${esc(m.id)}">${['', 'y', 'm', 'n'].map(v => `<option value="${v}"${roh === v ? ' selected' : ''}>${v ? ST[v] : a.regel ? 'Dauerhaft (Absage)' : std ? 'Standard (Zusage)' : 'keine Antwort'}</option>`).join('')}</select>` : ''}
</div>`; };
  const spieler = teilnehmer(e).filter(m => !istStab(m)), stab = teilnehmer(e).filter(istStab);
  const grp = (s, t) => { const ms = spieler.filter(m => (ant(id, m.id)?.status || 'o') === s); return ms.length ? `<div class="grp"><h3>${t} (${ms.length})</h3>${ms.map(m => zeile(m)).join('')}</div>` : ''; };
  const stabGrp = stab.length ? `<div class="grp stab"><h3>Trainer und Betreuer (${stab.length})</h3>${stab.sort((a, b) => ROLLEN.indexOf(a.rolle) - ROLLEN.indexOf(b.rolle) || nachName(a, b)).map(m => zeile(m, true)).join('')}</div>` : '';
  const ohneGast = XRE.test(id) || istDienst(e), gs = ohneGast ? [] : gaeste(id), gastOk = S.admin && !ohneGast && !e.abgesagt && !verg;
  const gastGrp = gs.length || gastOk ? `<div class="grp gast"><h3>Gastspieler${gs.length ? ` (${gs.length})` : ''}</h3>${gs.map(g => `<div class="row"><span class="nm mit"><span class="gav">G</span>${esc(g.name)}${g.notiz ? ` <span class="hint">– ${esc(g.notiz)}</span>` : ''}</span>${S.admin ? `<button class="btn alt small" data-gast-weg="${esc(g.gid)}" title="Gast entfernen">Entfernen</button>` : ''}</div>`).join('')}
    ${gastOk ? `<form id="gf" class="f gastf"><input name="name" required maxlength="60" placeholder="Name des Gasts"><input name="notiz" maxlength="80" placeholder="Notiz, z. B. Probetraining"><button class="btn small">＋ Hinzufügen</button></form>` : ''}
    <div class="hint">Nur für diesen Termin. Gäste zählen nicht in Zusagen, Statistik, Quote und Abzeichen.</div></div>` : '';
  const my = S.me && fuer(e, S.me) ? ant(id, S.me) || {} : null;
  const zu = fristVorbei(e), vl = S.me && voll(S, e, S.me);
  const c = zaehle(e), mp = maps(e.ort, e.adresse), dienst = istDienst(e), pl = dienst ? dienstPlaetze(e) : [];
  const info = [
    ['Wann', `${fmtDay(e.datum)}, ${e.von ? `${esc(e.von)}${e.bis ? '–' + esc(e.bis) : ''} Uhr` : 'Zeit offen'}`],
    ['Wo', offen(e.ort) ? 'Halle noch offen' : `${mp ? `<a href="${mp}" target="_blank" rel="noopener">${esc(e.ort)}</a>` : esc(e.ort)}${e.adresse ? `<br><span class="hint">${esc(e.adresse)}</span>` : ''}`],
    ...(e.typ === 'spiel' && e.kg && S.admin ? [['Kampfgericht', e.kg === 'offen' ? 'noch offen' : `${esc(e.kg)}${kgCoach(e.kg) ? `<br><span class="hint">Coach: ${esc(kgCoach(e.kg))}</span>` : ''}`]] : []),
    ...(e.art === 'kg' && e.coach ? [['Coach', esc(e.coach)]] : []),
    ...(e.art === 'kg' ? [['Dienst', `Kampfgericht beim Heimspiel von <b>${esc(e.spielVon)}</b> (${esc(e.liga ?? '')})`]] : []),
    ...(e.art === 'eigen' && e.info ? [['Info', esc(e.info).replace(/\n/g, '<br>')]] : []),
    ...(e.serie ? [['Reihe', esc(WIEDERHOLUNG[S.extras[e.xid]?.wiederholung] || '') + (S.extras[e.xid]?.serieBis ? ` bis ${fmtDay(S.extras[e.xid].serieBis)}` : '')]] : []),
    ...(e.alle === false ? [['Für', `${esc(teilnehmer(e).map(m => m.name).join(', ')) || '–'}<br><span class="hint">Nur diese Personen (und Trainer) sehen den Termin.</span>`]] : []),
    ...(e.max != null ? [['Plätze', `${zusagen(S, e)} von ${e.max} belegt${zusagen(S, e) >= e.max ? ' – <b>voll</b>' : ''}`]] : []),
    ...(fristEnde(e) ? [['Zusagefrist', `${fmtFrist(e)} Uhr${zu ? ' – <b>abgelaufen</b>' : ''}`]] : !e.abgesagt && begonnen(e) && e.datum >= heute ? [['Zusagefrist', 'bis Beginn – <b>abgelaufen</b>']] : []),
    ...(e.typ === 'spiel' ? [['Spiel', `${e.heimspiel ? 'Heimspiel' : 'Auswärtsspiel'}${e.ergebnis ? ` · Ergebnis <b>${esc(e.ergebnis)}</b>` : ''}`], ['Liga', `${esc(e.liga ?? '')}${e.spieltag ? ` · ${esc(e.spieltag)}. Spieltag` : ''}${e.spielNr ? ` · Nr. ${esc(e.spielNr)}` : ''}`]] : []),
    ...(dienst ? [['Besetzt', e.abgesagt ? '<b>fällt aus</b>' : `${pl.filter(a => a.mid).length} von ${pl.length}<br><span class="hint">Wer sich unten einträgt, ist dabei. Zu- und Absagen gibt es hier nicht.</span>`]] : [[c.t.ges && !e.abgesagt ? 'Spieler' : 'Status', e.abgesagt ? '<b>fällt aus</b>' : `<span class="cnt" style="display:inline-flex"><span class="y">${c.y} ${c.y === 1 ? 'Zusage' : 'Zusagen'}</span><span class="m">${c.m} vielleicht</span><span class="n">${c.n} ${c.n === 1 ? 'Absage' : 'Absagen'}</span><span class="o">${c.o} offen</span></span>`],
    ...(c.t.ges && !e.abgesagt ? [['Trainer', `<span class="cnt" style="display:inline-flex"><span class="y">${c.t.y} ${c.t.y === 1 ? 'Zusage' : 'Zusagen'}</span>${c.t.m ? `<span class="m">${c.t.m} vielleicht</span>` : ''}${c.t.n ? `<span class="n">${c.t.n} ${c.t.n === 1 ? 'Absage' : 'Absagen'}</span>` : ''}${c.t.o ? `<span class="o">${c.t.o} offen</span>` : ''}</span><br><span class="hint">Trainer und Betreuer, zählen oben nicht mit</span>`]] : [])]),
    ...(gs.length && !e.abgesagt ? [['Gäste', `${gs.length} Gastspieler <span class="hint">(zählen nicht mit)</span>`]] : []),
  ];
  zeige(e.typ === 'training' ? `Training ${e.ort || ''}` : e.titel, `${e.art === 'kg' ? '<div class="hint">Kampfgericht-Einteilung automatisch aus dem Spielplan-Portal.</div>' : ''}
    <table class="info">${info.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}</table>
    ${e.typ === 'spiel' ? '<div class="hint" style="margin-top:6px">Spieldaten automatisch von basketball-bund.net.</div>' : ''}
    ${S.admin && e.typ === 'spiel' && e.heimspiel ? `<p><a class="btn alt" href="${SR_QUITTUNG}" target="_blank" rel="noopener">${ICON.link} SR-Quittung</a></p>` : ''}
    ${e.typ === 'training' && e.spielAmTag ? '<div class="note" style="margin-top:8px">An diesem Tag ist auch ein Spiel.</div>' : ''}
    ${my && !dienst && !e.abgesagt && !verg ? `<div class="f" style="margin-top:12px"><label class="w">Meine Antwort<span class="mine" style="margin:0">${['y', 'm', 'n'].map(s => `<button class="${s}${my.status === s ? ' on' : ''}" data-rs="${s}" data-ev="${id}"${zu || (s === 'y' && vl) ? ' disabled' : ''}>${ST[s]}</button>`).join('')}</span>${my.regel ? `<span class="hint">Automatisch abgesagt (dauerhafte Absage ${WT_ADV[my.regel.tag]}). Für diesen Termin kannst du trotzdem zusagen.</span>` : my.auto ? '<span class="hint">Automatisch zugesagt (Standardzusage im Team). Sag ab, wenn du nicht kannst.</span>' : ''}${zu ? '<span class="hint">Die Zusagefrist ist abgelaufen – Änderungen nur noch über den Trainer.</span>' : vl ? '<span class="hint">Alle Plätze sind vergeben.</span>' : ''}</label>
      <label class="w">Kommentar zu meiner Antwort (optional)<textarea id="grund" rows="2" maxlength="200" placeholder="z. B. komme 15 Min. später, krank, bringe Bälle mit">${esc(my.grund)}</textarea><span class="saved" id="grund-ok"></span></label></div>` : ''}
    ${S.admin && e.typ === 'training' ? `<p><button class="btn alt small" data-act="ausfall">${e.abgesagt ? 'Training findet doch statt' : 'Training fällt aus'}</button></p>` : ''}
    ${S.admin && e.art !== 'eigen' ? `<p><button class="btn alt small" data-act="kreis" data-id="${esc(e.id)}">👥 Personenkreis${e.alle === false ? ` (${e.personen.length})` : ': alle'}</button></p>` : ''}
    ${S.admin && e.art === 'eigen' ? `<p><button class="btn alt small" data-act="extra-bearb" data-id="${esc(e.xid || e.id)}">${e.serie ? 'Reihe bearbeiten' : 'Bearbeiten'}</button> <button class="btn alt small" data-act="ausfall">${e.abgesagt ? 'Findet doch statt' : e.serie ? 'Dieser Termin fällt aus' : 'Fällt aus'}</button> <button class="btn alt small" data-act="extra-weg" data-id="${esc(e.xid || e.id)}">${e.serie ? 'Ganze Reihe löschen' : 'Löschen'}</button></p>` : ''}
    ${mvpBlock(e)}
    ${aufgabenBlock(e)}
    ${dienst ? '' : `${grp('y', 'Zusagen')}${gastGrp}${grp('m', 'Vielleicht')}${grp('n', 'Absagen')}${grp('o', 'Keine Antwort')}${stabGrp}`}`);
  dlg.dataset.ansicht = 'termin';
}

// Für einen Zeitraum zu- oder absagen (z. B. Urlaub): setzt die Antwort für alle Termine darin
function zeitraumTermine(f) {
  return alleTermine().filter(e => !e.abgesagt && e.datum >= heute && e.datum >= f.von && e.datum <= f.bis
    && passtArt(e, f.art) && (f.art !== 'training' || !f.tag || f.tag === 'alle' || pd(e.datum).getDay() === Number(f.tag)) && !istDienst(e) && fuer(e, f.mid) && (S.admin || !fristVorbei(e)) && !(f.status === 'y' && voll(S, e, f.mid)));
}
function dZeitraum() {
  const fuer = S.admin ? aktive() : aktive().filter(m => m.id === S.me);
  // Wochentage der aktuellen Trainingszeiten (Mo zuerst), je Tag alle Uhrzeiten
  const tage = new Map();
  for (const t of [...S.offiziell, ...(S.doc.trainings || [])].filter(t => !t.bis_datum || t.bis_datum >= heute)) (tage.get(Number(t.tag)) || tage.set(Number(t.tag), []).get(Number(t.tag))).push(`${t.von}–${t.bis}`);
  const tagOpt = [...tage].sort(([a], [b]) => (a + 6) % 7 - (b + 6) % 7).map(([tag, z]) => `<option value="${tag}">nur ${WOCHENTAGE[tag]} (${esc([...new Set(z)].join(', '))})</option>`).join('');
  zeige('Zeitraum zu-/absagen', `<div id="zf-wt"></div><form id="zf" class="f">
    ${S.admin ? `<label class="w">Für<select name="mid">${fuer.map(m => `<option value="${esc(m.id)}"${m.id === S.me ? ' selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>` : `<input type="hidden" name="mid" value="${esc(S.me)}">`}
    <label>von<input type="date" name="von" required value="${heute}" min="${heute}"></label>
    <label id="zf-bis">bis<input type="date" name="bis" required min="${heute}"></label>
    <label>Termine<select name="art"><option value="alle">alle</option><option value="spiel">nur Spiele</option><option value="training">nur Trainings</option><option value="extra">nur Extras</option></select></label>
    <label class="w" id="zf-tag" hidden>Wochentag<select name="tag"><option value="alle">alle Trainingstage</option>${tagOpt}</select></label>
    <label class="w chk" id="zf-dauer" hidden><input type="checkbox" name="dauer"> Dauerhaft absagen: auch alle künftigen Trainings an diesem Tag, bis du es aufhebst</label>
    <label id="zf-status">Antwort<select name="status"><option value="n">Absage</option><option value="y">Zusage</option><option value="m">Vielleicht</option></select></label>
    <label class="w">Kommentar (optional)<input name="grund" maxlength="200" placeholder="z. B. Urlaub"></label>
    <div class="w hint" id="zf-info">Zeitraum wählen.</div>
    <div class="w"><button class="btn">Übernehmen</button></div></form>
    <p class="hint">Gilt für alle Termine im Zeitraum, die schon im Plan stehen. Einzelne Termine kannst du danach wieder ändern.</p>`);
  const form = $('#zf');
  const neu = () => {
    const f = Object.fromEntries(new FormData(form)), tr = f.art === 'training', mitTag = tr && f.tag && f.tag !== 'alle', dauer = mitTag && !!f.dauer;
    $('#zf-wt').innerHTML = wtListe(f.mid);
    $('#zf-tag').hidden = !tr; $('#zf-dauer').hidden = !mitTag;
    $('#zf-bis').hidden = $('#zf-status').hidden = dauer; form.bis.required = !dauer;
    if (dauer) { $('#zf-info').textContent = `Alle Trainings ${WT_ADV[f.tag]} gelten ab ${fmtDay(f.von || heute)} als Absage, auch solche, die erst später in den Plan kommen. Einzelne kannst du trotzdem zusagen.`; return; }
    if (!f.bis) return $('#zf-info').textContent = 'Zeitraum wählen.';
    const n = zeitraumTermine(f).length; $('#zf-info').textContent = `${n} Termin${n === 1 ? '' : 'e'} betroffen.`;
  };
  form.addEventListener('input', neu); form.addEventListener('change', neu); neu();
}
// Liste der eingestellten dauerhaften Absagen einer Person (oben im Zeitraum-Dialog) mit „Aufheben“
function wtListe(mid) {
  const l = wtAktiv(mid); if (!l.length) return '';
  return `<div class="note wtl"><b>Dauerhaft abgesagt</b>${l.map(r => `<div class="row"><span class="nm">Trainings ${WT_ADV[r.tag]}${r.ab > heute ? ` <span class="hint">ab ${fmtDay(r.ab)}</span>` : ''}${r.grund ? ` <span class="hint">– ${esc(r.grund)}</span>` : ''}</span><button type="button" class="btn alt small" data-wt-weg="${esc(r.id)}">Aufheben</button></div>`).join('')}</div>`;
}
// Dauerhafte Absage speichern; gilt ab „von“ (frühestens heute). Ohne Trainer-Recht erst nach Trainings, deren Zusagefrist
// schon vorbei ist (wie bei einzelnen Antworten). Eine bestehende Regel für denselben Tag endet am Tag davor.
const tagVor = d => ds(new Date(pd(d).getTime() - 864e5)), tagNach = d => ds(new Date(pd(d).getTime() + 864e5));
function wtEnde(b, r, ab) {
  const ref = fb.fs.doc(fb.db, 'teams', TEAM, 'regeln', r.id);
  if (r.ab >= ab) b.delete(ref); else b.update(ref, { bis: tagVor(ab) });
}
async function speichereRegel(f) {
  const tag = Number(f.tag), b = fb.fs.writeBatch(fb.db);
  let ab = f.von > heute ? f.von : heute;
  if (!S.admin) for (const e of alleTermine()) if (e.typ === 'training' && e.datum >= ab && pd(e.datum).getDay() === tag && fristVorbei(e)) ab = tagNach(e.datum);
  for (const r of wtAktiv(f.mid).filter(r => r.tag === tag)) wtEnde(b, r, ab);
  b.set(fb.fs.doc(fb.fs.collection(fb.db, 'teams', TEAM, 'regeln')), { mid: f.mid, tag, ab, ...(f.grund.trim() ? { grund: f.grund.trim() } : {}) });
  await b.commit();
  return ab;
}
async function speichereZeitraum(f) {
  const liste = zeitraumTermine(f).slice(0, 450);
  if (!liste.length) return 0;
  const { writeBatch, serverTimestamp } = fb.fs, b = writeBatch(fb.db);
  for (const e of liste) {
    const d = { status: f.status, grund: f.grund.trim(), geaendert: serverTimestamp() };
    antMerken(S, e.id, f.mid, d);
    antSchreiben(S, TEAM, e.id, f.mid, d, b);
  }
  await b.commit();
  return liste.length;
}

// Kalender-Abo: öffentliche Teamtermine (Spiele, Trainings, Kampfgericht) als .ics, täglich aktualisiert von ical.mjs
// Ob wirklich abonniert wurde, weiß die App nicht; nach Tipp auf Abonnieren/Kopieren merkt sie es sich pro Gerät und Team
const kalKey = () => 'wp-kal-' + (S.team?.slug || '');
document.addEventListener('click', e => { if (S.team && e.target.closest?.('[data-kal-abo]')) localStorage.setItem(kalKey(), '1'); }, true);
// Auswahl Spiele/Training/Kampfgericht: ical.mjs legt für jede Kombination eine Datei an (<kürzel>-spiele-kg.ics …),
// alle drei = <kürzel>.ics (alte Abo-Adresse). Standard: Spiele + Kampfgericht; die Wahl merkt sich das Gerät.
const KAL_ARTEN = [['spiele', 'Spiele'], ['training', 'Training'], ['kg', 'Kampfgericht']];
const kalDatei = arten => `kalender/${S.team.slug}${arten.length === KAL_ARTEN.length ? '' : '-' + arten.join('-')}.ics`;
function dKalender() {
  const gemerkt = (localStorage.getItem('wp-kal-arten') || 'spiele,kg').split(',');
  zeige('Kalender abonnieren', `<p>Termine von <b>${esc(S.team.name)}</b> automatisch im Handy- oder Computer-Kalender. Was soll drinstehen?</p>
    <div class="f">${KAL_ARTEN.map(([k, t]) => `<label class="chk w"><input type="checkbox" data-kal-art="${k}"${gemerkt.includes(k) ? ' checked' : ''}> ${t}</label>`).join('')}</div>
    <div id="kal-link"></div>
    <p class="hint">Enthält nur die öffentlichen Termine des Teams, keine Zu-/Absagen und keine Extras. Ausgefallene Trainings siehst du nur hier in der App. Kalender-Apps holen Änderungen meist alle paar Stunden. Für eine andere Auswahl abonnierst du den Kalender neu und löschst das alte Abo.</p>`);
  kalLink();
}
function kalLink() {
  const box = $('#kal-link'); if (!box) return;
  const arten = KAL_ARTEN.map(([k]) => k).filter(k => dlg.querySelector(`[data-kal-art="${k}"]`)?.checked);
  if (!arten.length) { box.innerHTML = '<p class="note">Wähle mindestens eins aus.</p>'; return; }
  localStorage.setItem('wp-kal-arten', arten.join(','));
  const https = new URL(kalDatei(arten), location.href.split('#')[0].split('?')[0]).href, webcal = https.replace(/^https?:/, 'webcal:');
  box.innerHTML = `<p><a class="btn" href="${esc(webcal)}" data-kal-abo>Kalender abonnieren</a></p>
    <ul class="schritte"><li><b>iPhone/Mac:</b> Knopf oben antippen und „Abonnieren“ bestätigen.</li>
    <li><b>Google Kalender:</b> am Computer unter „Weitere Kalender → Per URL“ diese Adresse einfügen:</li></ul>
    <input class="linkfeld" readonly value="${esc(https)}" onclick="this.select()"><p><button class="btn alt small" data-act="link-kopieren" data-url="${esc(https)}" data-kal-abo>Adresse kopieren</button></p>`;
}
document.addEventListener('change', e => { if (e.target.matches?.('[data-kal-art]')) kalLink(); });

function dExtra(id) {
  const alt = (S.doc.extras || []).find(y => y.id === id);
  const x = S.extras[id] || alt || { titel: '', datum: heute, von: '', bis: '', ort: '', info: '', wiederholung: 'keine', alle: true, personen: [] };
  const alle = x.alle !== false, frist = x.fristStd ?? '';
  const FRISTEN = { '': 'keine', 1: '1 Std. vorher', 3: '3 Std. vorher', 12: '12 Std. vorher', 24: '1 Tag vorher', 48: '2 Tage vorher', 72: '3 Tage vorher', 168: '1 Woche vorher' };
  if (frist !== '' && !FRISTEN[frist]) FRISTEN[frist] = `${frist} Std. vorher`;
  zeige(id ? (x.wiederholung && x.wiederholung !== 'keine' ? 'Extra-Reihe bearbeiten' : 'Extra bearbeiten') : 'Neuer Extra-Termin', `<form id="xf" class="f">
    <label class="w">Titel<input name="titel" required maxlength="80" value="${esc(x.titel)}" placeholder="z. B. Teamabend, Turnier, Athletiktraining"></label>
    <label>${'Datum'}<input type="date" name="datum" required value="${esc(x.datum)}"></label>
    <label>Ort<input name="ort" maxlength="80" value="${esc(x.ort)}"></label>
    <label>von<input type="time" name="von" value="${esc(x.von)}"></label>
    <label>bis<input type="time" name="bis" value="${esc(x.bis)}"></label>
    <label>Wiederholung<select name="wiederholung">${Object.entries(WIEDERHOLUNG).map(([k, t]) => `<option value="${k}"${(x.wiederholung || 'keine') === k ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
    <label>Reihe endet am<input type="date" name="serieBis" value="${esc(x.serieBis || '')}"></label>
    <label>Zusagefrist<select name="frist">${Object.entries(FRISTEN).map(([k, t]) => `<option value="${k}"${String(frist) === k ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
    <label>Max. Teilnehmer<input type="number" name="max" min="1" max="999" value="${esc(x.max ?? '')}" placeholder="unbegrenzt"></label>
    <label class="w">Info (optional)<textarea name="info" rows="3" maxlength="500">${esc(x.info)}</textarea></label>
    ${kreisWahl('Wer ist eingeladen und sieht den Termin?', alle, x.personen)}
    <input type="hidden" name="xid" value="${esc(S.extras[id] ? id : '')}"><input type="hidden" name="altid" value="${esc(alt ? alt.id : '')}">
    <div class="w"><button class="btn">Speichern</button></div></form>
    <p class="hint">Bei einer Reihe gelten Änderungen für alle Termine; einzelne Termine sagst du direkt am Termin ab. Frist und Höchstzahl gelten für Spieler, Trainer können weiter für alle eintragen.</p>`);
}
async function speichereExtra(form, f) {
  const { doc, writeBatch, serverTimestamp } = fb.fs, fd = new FormData(form);
  const { alle, personen } = kreisAus(form), wied = f.wiederholung || 'keine';
  if (!alle && !personen.length) return alert('Bitte mindestens eine Person auswählen.'), false;
  if (wied !== 'keine' && (!f.serieBis || f.serieBis < f.datum)) return alert('Bitte angeben, bis wann die Reihe läuft (nach dem Startdatum).'), false;
  if (f.von && f.bis && f.bis < f.von) return alert('„bis“ liegt vor „von“.'), false;
  const xid = f.xid || uid();
  const x = { titel: f.titel.trim(), datum: f.datum, von: f.von, bis: f.bis, ort: f.ort.trim(), info: f.info.trim(), wiederholung: wied,
    serieBis: wied === 'keine' ? null : f.serieBis, fristStd: f.frist ? Number(f.frist) : null, max: f.max ? Number(f.max) : null, alle, personen };
  const b = writeBatch(fb.db);
  if (f.altid) {
    // altes Extra aus dem Team-Dokument übernehmen, inkl. Antworten und Ausfall
    if (S.doc.ausfall?.[f.altid]) x.ausfall = { [x.datum]: true };
    const alteA = { ...Object.fromEntries(Object.entries(S.ant).filter(([k]) => k.startsWith(f.altid + '__')).map(([k, v]) => [k.slice(f.altid.length + 2), v])), ...(S.tant[f.altid] || {}) };
    if (Object.keys(alteA).length) b.set(doc(fb.db, 'teams', TEAM, 'extras', xid, 'tage', x.datum), { a: Object.fromEntries(Object.entries(alteA).map(([mid, a]) => [mid, { status: a.status ?? null, grund: a.grund ?? '', geaendert: serverTimestamp() }])) });
    S.doc.extras = (S.doc.extras || []).filter(y => y.id !== f.altid);
    b.set(doc(fb.db, 'teams', TEAM), { extras: S.doc.extras }, { merge: true });
  }
  // extras-Dokument zuerst schreiben, damit die Regeln für die Antworten den Personenkreis kennen
  await fb.fs.setDoc(doc(fb.db, 'teams', TEAM, 'extras', xid), x, { merge: true });
  await b.commit();
  S.extras = { ...S.extras, [xid]: { ...(S.extras[xid] || {}), ...x } };
  return true;
}
async function loescheExtra(id) {
  const { doc, writeBatch } = fb.fs;
  if (!S.extras[id]) {
    for (const [aid, a] of Object.entries(S.aufg)) if (a.evId === id) { fb.fs.deleteDoc(doc(fb.db, 'teams', TEAM, 'aufgaben', aid)).catch(() => {}); delete S.aufg[aid]; }
    S.doc.extras = (S.doc.extras || []).filter(x => x.id !== id); return saveDoc({ extras: S.doc.extras });
  }
  const b = writeBatch(fb.db);
  for (const k of Object.keys(S.xant[id] || {}).slice(0, 240)) b.delete(doc(fb.db, 'teams', TEAM, 'extras', id, 'tage', k));
  for (const k of Object.keys(S.xantAlt?.[id] || {}).slice(0, 240)) b.delete(doc(fb.db, 'teams', TEAM, 'extras', id, 'antworten', k));
  b.delete(doc(fb.db, 'teams', TEAM, 'extras', id));
  // Aufgaben/Dienste an den Tagen des Extras gleich mit löschen, sonst zählen sie weiter in Kader und Profil
  for (const [aid, a] of Object.entries(S.aufg)) if ((a.evId || '').startsWith(`x${id}_`)) { b.delete(doc(fb.db, 'teams', TEAM, 'aufgaben', aid)); delete S.aufg[aid]; }
  await b.commit();
  const { [id]: _, ...rest } = S.extras; S.extras = rest;
}
// Aufgaben an Extras, die es nicht mehr gibt (Extra gelöscht oder Reihe gekürzt). Nur sicher für Trainer:
// alle anderen sehen nur die Extras, zu denen sie eingeladen sind.
function verwaisteAufg(c = S) {
  if (!c.xGeladen || !S.geladen.has('aufg')) return [];
  const tage = {};
  return Object.entries(S.aufg).filter(([, a]) => {
    const m = /^x(.+)_(\d{4}-\d{2}-\d{2})$/.exec(a.evId || ''); if (!m) return false;
    const x = c.extras[m[1]]; if (!x) return true;
    return !(tage[m[1]] ??= new Set(serienDaten(x))).has(m[2]);
  }).map(([id]) => id);
}
const aufgWegLaeuft = new Set();
async function aufgAufraeumen() {
  if (!S.xTrainer) return;
  const ids = verwaisteAufg().filter(id => !aufgWegLaeuft.has(id)).slice(0, 400); if (!ids.length) return;
  const { doc, writeBatch } = fb.fs, b = writeBatch(fb.db);
  for (const id of ids) { aufgWegLaeuft.add(id); b.delete(doc(fb.db, 'teams', TEAM, 'aufgaben', id)); }
  await b.commit().catch(e => console.warn('Aufgaben aufräumen', e.code));
}

// alte Extra-Antworten (extras/{x}/antworten/{datum__mid}) einmal je Browser und Extra in /tage überführen (nur Trainer)
async function altExtraUeberfuehren(team, xid) {
  const k = `wp-xmig-${team}-${xid}`; if (localStorage.getItem(k)) return;
  try {
    const { collection, getDocs, doc, writeBatch } = fb.fs, snap = await getDocs(collection(fb.db, 'teams', team, 'extras', xid, 'antworten'));
    if (!snap.empty) {
      const b = writeBatch(fb.db), tage = {};
      snap.forEach(d => { const [datum, mid] = [d.id.slice(0, 10), d.id.slice(12)]; (tage[datum] ??= {})[mid] = d.data(); b.delete(d.ref); });
      for (const [datum, a] of Object.entries(tage)) b.set(doc(fb.db, 'teams', team, 'extras', xid, 'tage', datum), { a }, { merge: true });
      await b.commit();
    }
    localStorage.setItem(k, '1');
  } catch (e) { console.warn('Extra-Überführung', xid, e.code); }
}
// Extras abonnieren: Trainer/Admin die ganze Sammlung, Mitglieder nur offene und die, in deren Personenkreis sie stehen
// (mehr lassen die Firestore-Regeln auch gar nicht zu). Dazu je Extra die Antworten.
function extrasAbo(c, team, istTrainer, mid, neu) {
  const { fs } = fb, unsubs = [], antAbo = {};
  const col = fs.collection(fb.db, 'teams', team, 'extras');
  const qs = istTrainer ? [col] : [fs.query(col, fs.where('alle', '==', true)), ...(mid ? [fs.query(col, fs.where('personen', 'array-contains', mid))] : [])];
  const teile = qs.map(() => null);
  c.extras = {}; c.xant = {}; c.xantAlt = {}; c.xGeladen = false;
  const setze = () => {
    c.extras = Object.assign({}, ...teile.map(t => t || {}));
    c.xGeladen = teile.every(Boolean);
    for (const xid of Object.keys(antAbo)) if (!c.extras[xid]) { antAbo[xid](); delete antAbo[xid]; delete c.xant[xid]; }
    for (const xid of Object.keys(c.extras)) if (!antAbo[xid]) antAbo[xid] = fs.onSnapshot(fs.collection(fb.db, 'teams', team, 'extras', xid, 'tage'),
      s => { c.xant[xid] = {}; s.forEach(d => { c.xant[xid][d.id] = d.data().a || {}; }); neu(); }, e => console.warn('Extra-Antworten', xid, e.code));
    if (istTrainer && c === S) for (const xid of Object.keys(c.extras)) altExtraUeberfuehren(team, xid);
    neu();
  };
  qs.forEach((q, i) => unsubs.push(fs.onSnapshot(q, s => { teile[i] = {}; s.forEach(d => { teile[i][d.id] = d.data(); }); setze(); },
    e => { console.warn('Extras', e.code); teile[i] = {}; setze(); })));
  return () => { unsubs.forEach(u => u()); Object.values(antAbo).forEach(u => u()); };
}

const zugVon = mId => Object.values(S.zug).find(z => z.mitglied === mId);
// ---------- Einladungsmails ----------
// Trainer beantragen sie (teams/{t}/einlademails/{email}), die Cloud Function functions/index.js verschickt sie sofort
// von noreply@wieselplus.de. Wer schon ein Konto hat, bekommt keine. Höchstens 1× pro Tag und 5× insgesamt je Adresse.
const msVon = ts => ts?.toMillis ? ts.toMillis() : ts?.seconds != null ? ts.seconds * 1000 : Date.now(); // noch nicht gespeichert = gerade eben
function darfEinladen(email) {
  if (!email || email === S.email) return false;
  const x = S.mails[email]; if (!x) return true;
  if ((x.anzahl || 0) >= 5) return false;
  return x.status === 'fehler' || x.status === 'entfallen' || Date.now() - msVon(x.angefordert) > 864e5;
}
// ohne Einladungsmail: im Kader mit E-Mail, nicht selbst, nicht per Link beigetreten (die haben schon ein Konto)
const ohneEinladung = () => aktive().map(m => zugVon(m.id)).filter(z => z?.email && !z.einladung && !z.uebernommen && z.email !== S.email && !S.mails[z.email]);
function einlStatus(email) {
  const x = S.mails[email]; if (!x) return '';
  const dat = d => new Date(msVon(d)).toLocaleDateString(LOCALE(), { day: '2-digit', month: '2-digit' });
  return x.status === 'offen' || x.status === 'versand' ? '✉️ Einladungsmail wird gerade verschickt.'
    : x.status === 'gesendet' ? `✉️ Einladungsmail gesendet am ${dat(x.gesendet)}`
    : x.status === 'konto' ? '✓ Hat schon ein Konto, darum keine Einladungsmail nötig.'
    : x.status === 'fehler' ? '⚠️ Einladungsmail konnte nicht verschickt werden. Bitte die Adresse prüfen.' : '';
}
const einlKurz = email => { const s = S.mails[email]?.status; if (!s && S.zug[email] && !S.zug[email].einladung && !S.zug[email].uebernommen && email !== S.email) return ' <span class="einl-offen">· noch nicht eingeladen</span>'; return s === 'gesendet' || s === 'offen' || s === 'versand' ? ' <span title="Einladungsmail geschickt">✉️</span>' : s === 'konto' || (!s && S.zug[email]?.uebernommen) ? ' <span title="hat ein Konto">✓</span>' : s === 'fehler' ? ' <span title="Einladungsmail fehlgeschlagen">⚠️</span>' : ''; };
const einlDoc = (email, mid) => [fb.fs.doc(fb.db, 'teams', TEAM, 'einlademails', email), { status: 'offen', angefordert: fb.fs.serverTimestamp(), von: S.email, mitglied: mid }, { merge: true }];
async function einladungSenden(emails) {
  const b = fb.fs.writeBatch(fb.db);
  for (const e of emails) { const z = S.zug[e]; if (z && darfEinladen(e)) b.set(...einlDoc(e, z.mitglied)); }
  await b.commit();
}
function dMitglied(id, vorlage = null) {
  const m = alleMitglieder().find(x => x.id === id) || { id: '', name: vorlage?.name || '', nr: '', rolle: vorlage?.rolle || 'Spieler' };
  const z = zugVon(m.id) || (vorlage ? { email: vorlage.email, rolle: vorlage.trainer ? 'trainer' : 'mitglied' } : null);
  zeige(m.id ? 'Mitglied bearbeiten' : 'Neues Mitglied', `<form id="mf" class="f">
    <label class="w">Name<input name="name" required value="${esc(m.name)}"></label>
    <label>Trikotnummer<input name="nr" inputmode="numeric" value="${esc(m.nr)}"></label>
    <label>Rolle<select name="rolle">${ROLLEN.map(r => `<option${r === m.rolle ? ' selected' : ''}>${r}</option>`).join('')}</select></label>
    <label class="w">E-Mail für den Login (optional)<input name="email" type="email" value="${esc(z?.email)}" placeholder="z. B. name@gmail.com"></label>
    ${z?.email && S.mails[z.email] ? `<p class="w hint einl">${esc(einlStatus(z.email))}${darfEinladen(z.email) && zugVon(m.id) ? ` <button type="button" class="btn alt small" data-act="einl-neu" data-email="${esc(z.email)}">Einladung erneut senden</button>` : ''}</p>` : ''}
    <label class="w chk" id="einl-chk"${!z?.email || S.mails[z.email] || z.einladung || z.uebernommen || z.email === S.email ? ' hidden' : ''}><input type="checkbox" name="einladen" checked> Einladungsmail an diese Adresse schicken (mit Link zum Anmelden)</label>
    <label class="w chk"><input type="checkbox" name="trainer"${z?.rolle === 'trainer' ? ' checked' : ''}> darf das Team bearbeiten (Trainer-Rechte)</label>
    <label class="w chk"><input type="checkbox" name="kasse"${z?.kasse ? ' checked' : ''}> verwaltet die Mannschaftskasse (Kassenwart, braucht E-Mail)</label>
    <label class="w">Persönlicher Banner (optional, sieht nur diese Person)<input name="banner" maxlength="80" value="${esc(m.banner || '')}" placeholder="z. B. Danke fürs Trikotwaschen!"></label>
    <label class="w">… oder ein Erfolgsbalken als Banner<select name="bannerAbz"><option value="">keiner</option>${abzListe().filter(a => !a.aus).map(a => `<option value="${esc(a.id)}"${m.bannerAbz === a.id ? ' selected' : ''}>${esc(a.icon)} ${esc(a.name)}</option>`).join('')}</select></label>
    ${m.id ? `<label class="w chk"><input type="checkbox" name="inaktiv"${m.inaktiv ? ' checked' : ''}> inaktiv (taucht nicht mehr in Listen auf, Statistik bleibt)</label>` : ''}
    <div class="w"><button class="btn">Speichern</button></div>
    <input type="hidden" name="mid" value="${esc(m.id)}"></form>
    <p class="hint">Die E-Mail-Adresse sehen nur Trainer. Inaktive behalten ihren Zugang, werden aber nicht mehr gezählt und nicht erinnert.</p>
    ${m.id ? `<p><button class="btn alt" data-act="m-weg" data-id="${esc(m.id)}">Aus dem Kader entfernen</button></p><p class="hint">Entfernen nimmt der Person sofort den Zugang zum Team. Ihre bisherigen Zu-/Absagen bleiben gespeichert, tauchen aber in Listen nicht mehr auf. Wer nur pausiert, besser „inaktiv“ setzen.</p>` : ''}`);
}

function dTrainings() {
  const ts = S.doc.trainings || [];
  const off = S.offiziell.map(t => `<div class="row"><span class="nm"><b>${TAGE[t.tag]}</b> ${esc(t.von)}–${esc(t.bis)} · ${esc(t.halle)}</span><span class="hint">Vereinsseite</span></div>`).join('');
  zeige('Trainingszeiten', `${off ? `<div class="grp"><h3>Von der Vereinsseite</h3>${off}<p class="hint">Wird täglich automatisch von <a href="${esc(S.quelle)}" target="_blank" rel="noopener">der Teamseite</a> übernommen. Ändern bitte dort.</p></div><div class="grp"><h3>Zusätzliche Trainings</h3></div>` : ''}<p class="hint">Wiederkehrende Trainings. Sie erscheinen automatisch jede Woche in den Terminen; einzelne Ausfälle markierst du direkt am Termin.</p>
    ${ts.filter(t => !t.einmalig || t.ab >= heute).map(t => `<div class="row"><span class="nm">${t.einmalig ? `<b>einmalig ${fmtDay(t.ab)}</b>` : `<b>${TAGE[t.tag]}</b>`} ${esc(t.von)}–${esc(t.bis)} · ${esc(t.halle)}${!t.einmalig && (t.ab || t.bis_datum) ? ` <span class="hint">(${t.ab ? 'ab ' + esc(t.ab) : ''} ${t.bis_datum ? 'bis ' + esc(t.bis_datum) : ''})</span>` : ''}</span><button class="btn alt small" data-del-tr="${esc(t.id)}">Löschen</button></div>`).join('') || '<div class="hint">Noch keine.</div>'}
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
  const { serverTimestamp } = fb.fs;
  // geaendert = Zeitpunkt der letzten Statusänderung: nur den Kommentar ändern zählt nicht (sonst Push an Trainer)
  const neuerStatus = 'status' in patch && patch.status !== (antRoh(S, evId, mId)?.status ?? null);
  antMerken(S, evId, mId, patch);
  await antSchreiben(S, TEAM, evId, mId, neuerStatus ? { ...patch, geaendert: serverTimestamp() } : patch);
}
const fehler = e => { console.error(e); toast('Nicht gespeichert', true); alert('Speichern fehlgeschlagen: ' + (e.code || e.message)); };

// ---------- Rückmeldung beim Speichern ----------
// Jeder Schreibzugriff auf Firestore wird gezählt. Hat eine Aktion (Klick, Auswahl, Formular) etwas gespeichert,
// erscheint kurz „Gespeichert ✓“ – auch wenn der Dialog offen bleibt. Dauert es länger, steht erst „Wird gespeichert …“ da.
let schreibZahl = 0;
function mitZaehler(fs) {
  const z = f => (...a) => { schreibZahl++; return f(...a); };
  return { ...fs, setDoc: z(fs.setDoc), updateDoc: z(fs.updateDoc), deleteDoc: z(fs.deleteDoc), addDoc: z(fs.addDoc),
    writeBatch: db => { const b = fs.writeBatch(db), c = b.commit.bind(b); b.commit = () => { schreibZahl++; return c(); }; return b; } };
}
let toastTimer = null;
function toast(text, fehlerArt = false, dauer = 2200) {
  document.querySelectorAll('.toast').forEach(x => x.remove()); clearTimeout(toastTimer);
  const el = document.createElement('div');
  el.className = 'toast' + (fehlerArt ? ' fehler' : ''); el.setAttribute('role', fehlerArt ? 'alert' : 'status'); el.textContent = text;
  // als Popover liegt der Hinweis über einem offenen Dialog (oberste Ebene); ältere Browser: in den Dialog hängen
  if (HTMLElement.prototype.showPopover) { el.popover = 'manual'; document.body.append(el); el.showPopover(); }
  else (dlg.open ? dlg : document.body).append(el);
  if (dauer) toastTimer = setTimeout(() => el.remove(), dauer);
}
async function mitRueckmeldung(fn) {
  const n = schreibZahl, warte = setTimeout(() => { if (schreibZahl > n) toast('Wird gespeichert …', false, 0); }, 800);
  try { await fn(); if (schreibZahl > n) toast('Gespeichert ✓'); }
  catch (e) { fehler(e); }
  finally { clearTimeout(warte); }
}

document.addEventListener('click', async ev => {
  const t = ev.target.closest('button,[data-ev],[data-m],[data-act],[data-konto]'); if (!t) return;
  if (t.classList.contains('row-link')) ev.preventDefault();
  await mitRueckmeldung(() => klick(ev, t));
});
async function klick(ev, t) {
  {
    if (t.dataset.mvpWahl) { ev.stopPropagation(); return mvpWaehlen(t.dataset.ev, t.dataset.mvpWahl); }
    if (t.dataset.mvp) { ev.stopPropagation(); return dMvp(t.dataset.mvp); }
    if (t.dataset.kom) { ev.stopPropagation(); dTermin(t.dataset.kom); setTimeout(() => $('#grund')?.focus(), 50); return; }
    if (t.dataset.rs) {
      ev.stopPropagation();
      // Kommentarfeld nur übernehmen, wenn im offenen Dialog genau dieses Termins geklickt wurde (der Dialog-Inhalt bleibt nach dem Schließen im DOM)
      const g = dlg.open && dlg.contains(t) && S.offenId === t.dataset.ev ? $('#grund')?.value : undefined;
      await saveAnt(t.dataset.ev, S.me, { status: t.dataset.rs, ...(g !== undefined ? { grund: g } : {}) });
      render(); if (dlg.open) dTermin(t.dataset.ev); return;
    }
    if (t.dataset.dienst) { ev.stopPropagation(); await dienstKlick(t.dataset.ev, t.dataset.dienst === 'ein'); render(); if (dlg.open) dTermin(t.dataset.ev); return; }
    const a = t.dataset.act;
    if (a === 'zu') return t.matches('.x') ? zuAnimiert() : dlg.close();
    // „Deine Erfolge“ im Tab Verein: Dialog zu, Tab wechseln, Abschnitt aufklappen und hinscrollen (lag sonst unter Kasse und Links)
    if (a === 'lvl-auf') { const d = t.nextElementSibling; if (d?.tagName === 'DETAILS') d.open = !d.open; return; }
    if (a === 'zu-erfolge') { ev.preventDefault(); dlg.close(); if (location.hash !== '#erfolge') history.pushState(null, '', '#erfolge'); render();
      setTimeout(() => { const d = document.querySelector('details.klapp[data-k=meinerf]'); if (d) { d.open = true; window.scrollTo(0, d.getBoundingClientRect().top + scrollY - 70); } }, 50); return; }
    if (a === 'trainings') return dTrainings();
    if (a === 'neu') return dMitglied('');
    if (a === 'selbst') return dMitglied('', { name: fb.authObj.currentUser?.displayName || '', email: S.email, trainer: true, rolle: S.istAdmin ? 'Trainer' : 'Spieler' });
    if (a === 'einladen') return dEinladung();
    if (a === 'einl-neu') { await einladungSenden([t.dataset.email]); const mid = S.zug[t.dataset.email]?.mitglied; return dMitglied(mid); }
    if (a === 'alle-einladen') {
      const l = ohneEinladung(); if (!l.length) return;
      
      await einladungSenden(l.map(z => z.email)); return render();
    }
    if (a === 'hilfe') return zeige('Hilfe & Anleitung', `<div class="menu links">
      ${menuPunkt('tour', 'hilfe', 'Tour durch die App<small>zeigt dir in einer Minute die wichtigsten Stellen</small>')}
      <a class="mp" href="${hilfeSeite(S.admin)}">${ICON.liste}<span>Anleitung lesen<small>alle Funktionen Schritt für Schritt, mit Suche</small></span></a></div>`);
    if (a === 'tour') { dlg.close(); location.hash = '#termine'; return setTimeout(tour, 300); }
    if (a === 'zeitraum') return dZeitraum();
    if (a === 'kalender') return dKalender();
    if (a === 'push') return dPush();
    if (a === 'sprache') { localStorage.setItem('wp-sprache', SPRACHE() === 'en' ? 'de' : 'en'); localStorage.removeItem('wp-push-tag'); return location.reload(); }
    if (a === 'push-team') return dPushTeam();
    if (a === 'fristen') return dFristen();
    if (a === 'mvp-optionen') return dMvpOptionen();
    if (a === 'karriere-optionen') return dKarriereOptionen();
    if (a === 'push-an') return pushAn();
    if (a === 'push-aus') return pushAus();
    if (a === 'katalog') return dKatalog();
    if (a === 'kasse') { S.kasseStart?.(); return dKasse(); }
    if (a === 'aufgaben') return dAufgaben();
    if (a === 'kg-auto-an') { S.doc.kgAuto = true; await saveDoc({ kgAuto: true }); render(); return dAufgaben(); }
    if (a === 'menu') return dMenu();
    if (a === 'profilbild') return dProfilbild();
    if (a === 'profil') return dProfil();
    if (a === 'karriere') return dKarriere();
    if (a === 'preise') return dPreise();
    if (a === 'abzeichen') return dAbzeichen();
    if (a === 'abz-manuell-neu' || a === 'abz-teamziel-neu') { const tz = a === 'abz-teamziel-neu'; dAbzeichen(); $('#abzf').outerHTML = abzForm({ id: '', icon: tz ? '🎉' : '🏅', name: '', art: tz ? 'teamManuell' : 'manuell', wert: 1 }); $('#abz-form-titel').textContent = tz ? 'Neues Team-Ziel (Trainer hakt ab)' : 'Neues manuelles Abzeichen'; setTimeout(() => { $('#abzf').scrollIntoView({ behavior: 'smooth' }); $('#abzf [name=name]').focus(); }, 50); return; }
    if (t.dataset.manAbz) return dManuell(t.dataset.manAbz);
    if (t.dataset.manPlus || t.dataset.manMinus) { const mid = t.dataset.manPlus || t.dataset.manMinus; await manuellSetzen(t.dataset.aid, mid, Math.max(0, manuell(t.dataset.aid, mid) + (t.dataset.manPlus ? 1 : -1))); render(); return dManuell(t.dataset.aid); }
    if (t.dataset.teamPlus || t.dataset.teamMinus) { const id = t.dataset.teamPlus || t.dataset.teamMinus; await manuellSetzen(id, 'team', Math.max(0, manuell(id, 'team') + (t.dataset.teamPlus ? 1 : -1))); return render(); }
    if (t.dataset.teamAbz) { await manuellSetzen(t.dataset.teamAbz, 'team', manuell(t.dataset.teamAbz, 'team') ? 0 : 1); return render(); }
    if (a === 'abz-standard') { S.doc.abzeichen = null; await saveDoc({ abzeichen: fb.fs.deleteField() }); render(); return dAbzeichen(); }
    if (t.dataset.abzEdit) { const x = abzListe().find(y => y.id === t.dataset.abzEdit); $('#abzf').outerHTML = abzForm(x); $('#abz-form-titel').textContent = `„${x.name}“ ändern`; $('#abzf').scrollIntoView({ behavior: 'smooth' }); return; }
    if (t.dataset.abzAus) return abzSpeichern(abzListe().map(y => y.id === t.dataset.abzAus ? { ...y, aus: !y.aus } : y));
    if (t.dataset.abzDel) { if (!confirm('Abzeichen löschen?')) return; return abzSpeichern(abzListe().filter(y => y.id !== t.dataset.abzDel)); }
    if (t.dataset.delPreis) { S.doc.preise = (S.doc.preise || []).filter(x => x.id !== t.dataset.delPreis); await saveDoc({ preise: S.doc.preise }); render(); return dPreise(); }
    if (t.dataset.preis) {
      const p = (S.doc.preise || []).find(x => x.id === t.dataset.preis), m = alleMitglieder().find(x => x.id === t.dataset.mid);
      if (!p || !m || !confirm(`„${p.titel}“ an ${m.name} vergeben?${p.gutschrift ? ` Dabei werden ${euro(p.gutschrift)} im Kassenkonto gutgeschrieben.` : ''}`)) return;
      if (p.gutschrift) await buche([{ mid: m.id, art: 'gutschrift', betrag: -p.gutschrift, text: `Preis: ${p.titel}`, datum: heute }]);
      S.doc.preiseVergeben = { ...(S.doc.preiseVergeben || {}), [`${p.id}__${m.id}`]: heute };
      await saveDoc({ preiseVergeben: { [`${p.id}__${m.id}`]: heute } }); return render();
    }
    if (a === 'pb-google') return bildSpeichern({ url: fb.authObj.currentUser.photoURL });
    if (a === 'pb-weg') return bildSpeichern(null);
    if (a === 'verwalten') return dVerwalten();
    if (a === 'daten') return (await import('./daten.js?v=3')).dDaten(datenApi());
    if (a === 'abmelden') { dlg.close(); return fb.auth.signOut(fb.authObj); }
    if (a === 'konto-weg') return kontoLoeschen();
    if (a === 'nf-weg') return notfallLoeschen();
    if (a === 'quoten') return dQuoten();
    if (t.dataset.delQuote) { S.doc.quotenRegeln = (S.doc.quotenRegeln || []).filter(x => x.id !== t.dataset.delQuote); await saveDoc({ quotenRegeln: S.doc.quotenRegeln }); render(); return dQuoten(); }
    if (t.dataset.aufg) { const e = alleTermine().find(x => x.id === t.dataset.aufg.split('__')[0]); if (e && aufgZu(e)) { alert('Die Eintragefrist ist abgelaufen – das geht jetzt nur noch über den Trainer.'); return dTermin(S.offenId); }
      await altZusageWeg(t.dataset.aufg); await aufgabeSetzen(t.dataset.aufg, { mid: t.dataset.tun === 'nehmen' ? S.me : null, erledigt: false }); render(); return dTermin(S.offenId); }
    if (t.dataset.aufgFertig) { await aufgabeSetzen(t.dataset.aufgFertig, { erledigt: true }); return render(); }
    if (t.dataset.aufgFreiWeg) { if (!confirm('Aufgabe löschen?')) return; await fb.fs.deleteDoc(fb.fs.doc(fb.db, 'teams', TEAM, 'aufgaben', t.dataset.aufgFreiWeg)); delete S.aufg[t.dataset.aufgFreiWeg]; render(); return dAufgaben(); }
    if (t.dataset.aufgWeg) { await fb.fs.deleteDoc(fb.fs.doc(fb.db, 'teams', TEAM, 'aufgaben', t.dataset.aufgWeg)); delete S.aufg[t.dataset.aufgWeg]; render(); return dTermin(S.offenId); }
    if (t.dataset.delTyp === 'kg' && kgAuto()) { if (!confirm('Automatische Kampfgericht-Aufgabe ausschalten? Bereits eingetragene Personen bleiben gespeichert, werden aber nicht mehr angezeigt.')) return; S.doc.kgAuto = false; await saveDoc({ kgAuto: false }); render(); return dAufgaben(); }
    if (t.dataset.delTyp) { if (!confirm('Aufgabe entfernen? Bereits eingetragene Personen bleiben gespeichert, werden aber nicht mehr angezeigt.')) return; S.doc.aufgabenTypen = (S.doc.aufgabenTypen || []).filter(x => x.id !== t.dataset.delTyp); await saveDoc({ aufgabenTypen: S.doc.aufgabenTypen }); render(); return dAufgaben(); }
    if (t.dataset.reihum) { const n = await reihum(t.dataset.reihum); render(); dAufgaben(); return alert(n ? `${n} Plätze verteilt.` : 'Keine freien Plätze in den nächsten Terminen.'); }
    if (a === 'beitrag') return dBeitrag();
    if (a === 'buchen') return dKonto('');
    if (t.dataset.konto) return dKonto(t.dataset.konto);
    if (t.dataset.delB) { const mid = S.kasse[t.dataset.delB]?.mid; if (!confirm('Buchung löschen?')) return; await fb.fs.deleteDoc(fb.fs.doc(fb.db, 'teams', TEAM, 'kasse', t.dataset.delB)); delete S.kasse[t.dataset.delB]; render(); return dKonto(mid); }
    if (t.dataset.delStrafe) { await saveKonf({ strafen: (S.kkonf.strafen || []).filter(x => x.id !== t.dataset.delStrafe) }); render(); return dKatalog(); }
    if (a === 'plus') return dPlus();
    if (a === 'zusatztraining') return dZusatztraining();
    if (a === 'ausfall-wahl') return dAusfallWahl();
    if (a === 'aufgabe-neu') return dAufgabeNeu();
    if (t.dataset.ausf) {
      const id = t.dataset.ausf, weg = !!S.doc.ausfall?.[id];
      S.doc.ausfall = { ...(S.doc.ausfall || {}) }; if (weg) delete S.doc.ausfall[id]; else S.doc.ausfall[id] = true;
      await saveDoc({ ausfall: { [id]: weg ? fb.fs.deleteField() : true } }); render(); return dAusfallWahl();
    }
    if (a === 'extra-neu') return dExtra('');
    if (a === 'extra-bearb') return dExtra(t.dataset.id);
    if (a === 'kreis') return dKreis(t.dataset.id);
    if (t.dataset.wtWeg) {
      const r = (S.regeln || []).find(x => x.id === t.dataset.wtWeg); if (!r) return;
      const b = fb.fs.writeBatch(fb.db); wtEnde(b, r, heute);
      try { await b.commit(); } catch (e) { console.warn('Regel', e.code); return alert('Aufheben hat nicht geklappt. Bitte später noch einmal versuchen.'); }
      if (r.ab >= heute) S.regeln = S.regeln.filter(x => x !== r); else r.bis = tagVor(heute);
      $('#zf-wt').innerHTML = wtListe(r.mid); render(); return toast(`Trainings ${WT_ADV[r.tag]}: dauerhafte Absage aufgehoben`);
    }
    if (t.dataset.gastWeg && S.admin) {
      const ev = S.offenId; delete S.tg[ev]?.[t.dataset.gastWeg];
      await fb.fs.setDoc(fb.fs.doc(fb.db, 'teams', TEAM, 'termine', ev), { g: { [t.dataset.gastWeg]: fb.fs.deleteField() } }, { merge: true });
      render(); return dTermin(ev);
    }
    if (a === 'extra-weg') {
      const reihe = S.extras[t.dataset.id]?.wiederholung && S.extras[t.dataset.id].wiederholung !== 'keine';
      if (!confirm(reihe ? 'Die ganze Reihe mit allen Terminen und Antworten löschen? (Einzelne Termine besser mit „fällt aus“ absagen.)' : 'Extra-Termin löschen?')) return;
      await loescheExtra(t.dataset.id); dlg.close(); return render();
    }
    if (t.dataset.art) { S.art = t.dataset.art; return render(); }
    if (t.dataset.ansicht) { S.ansicht = t.dataset.ansicht; localStorage.setItem('wp-ansicht', S.ansicht); return render(); }
    if (t.dataset.kaltag) { S.kalTag = t.dataset.kaltag; return render(); }
    if (t.dataset.kalmon) { const n = Number(t.dataset.kalmon); if (!n) S.kalTag = heute; else { const d = pd(S.kalTag.slice(0, 7) + '-01'); d.setMonth(d.getMonth() + n); const k = ds(d).slice(0, 7); S.kalTag = k === heute.slice(0, 7) ? heute : k + '-01'; } return render(); }
    if (a === 'link-neu') return neueEinladung(Number(t.dataset.tage), t.dataset.rolle || 'mitglied');
    if (a === 'm-weg') return mitgliedEntfernen(t.dataset.id);
    if (a === 'admins') return dAdmins();
    if (t.dataset.adminWeg) { if (!confirm(`${t.dataset.adminWeg} als Admin entfernen?`)) return; await fb.fs.deleteDoc(fb.fs.doc(fb.db, 'admins', t.dataset.adminWeg)); return dAdmins(); }
    if (a === 'link-aus') { await fb.fs.updateDoc(fb.fs.doc(fb.db, 'teams', TEAM, 'einladungen', t.dataset.code), { aktiv: false }); return; }
    if (a === 'link-kopieren') { await navigator.clipboard.writeText(t.dataset.url); t.textContent = 'Kopiert ✓'; return; }
    if (a === 'ausfall' && XRE.test(S.offenId)) {
      const [, xid, d] = XRE.exec(S.offenId), x = S.extras[xid], weg = !!x.ausfall?.[d];
      x.ausfall = { ...(x.ausfall || {}) }; if (weg) delete x.ausfall[d]; else x.ausfall[d] = true;
      await fb.fs.setDoc(fb.fs.doc(fb.db, 'teams', TEAM, 'extras', xid), { ausfall: { [d]: weg ? fb.fs.deleteField() : true } }, { merge: true });
      render(); return dTermin(S.offenId);
    }
    if (a === 'ausfall') {
      const weg = !!S.doc.ausfall?.[S.offenId];
      S.doc.ausfall = { ...(S.doc.ausfall || {}) }; if (weg) delete S.doc.ausfall[S.offenId]; else S.doc.ausfall[S.offenId] = true;
      await saveDoc({ ausfall: { [S.offenId]: weg ? fb.fs.deleteField() : true } }); render(); return dTermin(S.offenId);
    }
    if (t.dataset.delTr) { S.doc.trainings = S.doc.trainings.filter(x => x.id !== t.dataset.delTr); await saveDoc({ trainings: S.doc.trainings }); render(); return dTrainings(); }
    if (t.dataset.dm && S.admin) return dMitglied(t.dataset.dm);
    if (t.dataset.m) return dPerson(t.dataset.m);
    if (t.dataset.ev && (t.classList.contains('ev') || t.classList.contains('row') || t.classList.contains('row-link'))) return dTermin(t.dataset.ev);
  }
}
// Kommentar: beim Tippen (verzögert) speichern, damit nichts verloren geht, wenn der Dialog zugeht
let komTimer = null;
async function kommentarSpeichern() {
  clearTimeout(komTimer); komTimer = null;
  const el = $('#grund'); if (!el || !S.me || !S.offenId) return;
  const v = el.value.trim().slice(0, 200);
  if ((ant(S.offenId, S.me)?.grund || '') === v) return;
  try { await saveAnt(S.offenId, S.me, { grund: v }); const ok = $('#grund-ok'); if (ok) { ok.textContent = 'gespeichert'; setTimeout(() => { if (ok.textContent === 'gespeichert') ok.textContent = ''; }, 1500); } }
  catch (e) { fehler(e); }
}
document.addEventListener('input', ev => { if (ev.target.id === 'grund') { clearTimeout(komTimer); komTimer = setTimeout(kommentarSpeichern, 700); } });
dlg.addEventListener('close', () => { if (komTimer) kommentarSpeichern(); render(); });

document.addEventListener('change', ev => mitRueckmeldung(() => aenderung(ev)));
async function aenderung(ev) {
  const t = ev.target;
  {
    if (t.id === 'f-verg') { S.vergangen = t.checked; return render(); }
    if (t.matches('select[data-frist]')) { t.parentElement.querySelector('.fristtag').hidden = t.value !== 'tag'; return; }
    if (t.id === 'pb-datei' && t.files[0]) { const b = await bildVerkleinern(t.files[0]); return bildSpeichern({ bild: b }); }
    if (t.name === 'vorlage' && t.form?.id === 'bf') { const x = (S.kkonf.strafen || []).find(y => y.id === t.value); const hin = $('#bf-aufg'); if (x) { t.form.art.value = 'strafe'; t.form.betrag.value = x.betrag ? (x.betrag / 100).toFixed(2).replace('.', ',') : ''; t.form.text.value = x.text; }
      if (hin) { hin.hidden = !x?.aufgabe; hin.textContent = x?.aufgabe ? `Dazu wird die Aufgabe „${x.aufgabe}“ ${x.aufgabeWann === 'frei' ? `mit Frist ${x.aufgabeTage || 7} Tage` : STRAF_WANN[x.aufgabeWann]} zugeteilt.` : ''; } return; }
    if (t.id?.startsWith('st-')) {
      const k = t.id.slice(3);
      if (k === 'preset' && t.value === 'frei') { const [v, b] = statZeitraum(); S.stat.von = v; S.stat.bis = b; }
      S.stat[k] = t.value; return render();
    }
    if (t.id === 'grund' && S.me) return kommentarSpeichern();
    if (t.name === 'teamBanner') { S.doc.teamBanner = t.value || null; await saveDoc({ teamBanner: t.value || fb.fs.deleteField() }); return; }
    if (t.dataset.aufgSet) { await altZusageWeg(t.dataset.aufgSet); await aufgabeSetzen(t.dataset.aufgSet, { mid: t.value || null, erledigt: false }); render(); return dTermin(S.offenId); }
    if (t.dataset.aufgFreiOk) { await aufgabeSetzen(t.dataset.aufgFreiOk, { erledigt: t.checked }); render(); return dAufgaben(); }
    if (t.dataset.aufgOk) { await aufgabeSetzen(t.dataset.aufgOk, { erledigt: t.checked }); render(); return dTermin(S.offenId); }
    if (t.dataset.set) { await saveAnt(S.offenId, t.dataset.set, { status: t.value || null }); render(); return dTermin(S.offenId); }
  }
}
document.addEventListener('submit', ev => { ev.preventDefault(); return mitRueckmeldung(() => absenden(ev)); });
async function absenden(ev) {
  const f = Object.fromEntries(new FormData(ev.target));
  {
    if (ev.target.id === 'gf' && S.admin) {
      const id = S.offenId, gid = 'g' + uid(), g = { name: f.name.trim(), ...(f.notiz?.trim() ? { notiz: f.notiz.trim() } : {}) };
      if (!g.name) return;
      (S.tg[id] ??= {})[gid] = g;
      await fb.fs.setDoc(fb.fs.doc(fb.db, 'teams', TEAM, 'termine', id), { d: datumVon(S, id), g: { [gid]: g } }, { merge: true });
      render(); return dTermin(id);
    }
    if (ev.target.id === 'mf') {
      // Neue im Kader: „Im Team seit“ heute (David); bestehende behalten ihr Datum (ändern unter Import & Export → Alte Anwesenheit)
      const seit = f.mid ? alleMitglieder().find(x => x.id === f.mid)?.seit : heute;
      const m = { id: f.mid || uid(), name: f.name.trim(), nr: f.nr.trim(), rolle: f.rolle, ...(seit ? { seit } : {}), ...(f.inaktiv ? { inaktiv: true } : {}), ...(f.banner?.trim() ? { banner: f.banner.trim() } : {}), ...(f.bannerAbz ? { bannerAbz: f.bannerAbz } : {}) };
      S.doc.mitglieder = [...alleMitglieder().filter(x => x.id !== m.id).map(({ perLink, ...x }) => x), m];
      if (S.namen[m.id]) { fb.fs.setDoc(fb.fs.doc(fb.db, 'teams', TEAM, 'namen', m.id), { name: m.name, nr: m.nr }, { merge: true }).catch(() => {}); S.namen[m.id] = { ...S.namen[m.id], name: m.name, nr: m.nr }; }
      // Kader, Teamzugang und „Meine Teams“ der Person in einem Schritt speichern
      const { doc, writeBatch } = fb.fs, b = writeBatch(fb.db);
      // Inaktive behalten Zugang und E-Mail (David, 16.12.): inaktiv blendet nur aus Listen, Zählung und Erinnerungen aus
      const alt = zugVon(m.id), email = (f.email || '').trim().toLowerCase();
      const rolle = f.trainer ? 'trainer' : 'mitglied';
      b.set(doc(fb.db, 'teams', TEAM), { mitglieder: S.doc.mitglieder }, { merge: true });
      if (alt && alt.email !== email) {
        b.delete(doc(fb.db, 'teams', TEAM, 'zugang', alt.email));
        b.delete(doc(fb.db, 'users', alt.email, 'teams', TEAM));
      }
      if (email) {
        b.set(doc(fb.db, 'teams', TEAM, 'zugang', email), { email, rolle, mitglied: m.id, ...(f.kasse ? { kasse: true } : {}), ...(alt?.email === email && alt.uebernommen ? { uebernommen: true } : {}), ...(alt?.email === email && alt.einladung ? { einladung: alt.einladung } : {}) });
        b.set(doc(fb.db, 'users', email, 'teams', TEAM), { rolle, mitglied: m.id });
        // Einladungsmail: nur bei neuer/geänderter Adresse und wenn angehakt (wer schon ein Konto hat, bekommt keine)
        if (f.einladen && darfEinladen(email) && (!alt || alt.email !== email || !S.mails[email])) b.set(...einlDoc(email, m.id));
      }
      await b.commit();
      dlg.close(); render();
    }
    if (ev.target.id === 'zf' && f.dauer && f.art === 'training' && f.tag && f.tag !== 'alle') {
      try { await speichereRegel(f); } catch (e) { console.warn('Regel', e.code); return alert('Speichern hat nicht geklappt. Bitte später noch einmal versuchen.'); }
      dlg.close(); render(); return toast(`Trainings ${WT_ADV[f.tag]}: dauerhaft abgesagt ✓`);
    }
    if (ev.target.id === 'zf') {
      if (f.bis < f.von) return alert('„bis“ liegt vor „von“.');
      const n = await speichereZeitraum(f);
      dlg.close(); render();
      if (!n) alert('Im gewählten Zeitraum gibt es keine Termine.');
    }
    if (ev.target.id === 'xf') {
      if (await speichereExtra(ev.target, f)) { dlg.close(); render(); }
    }
    if (ev.target.id === 'abzf') {
      const x = { id: f.aid || uid(), icon: f.icon.trim(), name: f.name.trim(), art: f.art, wert: Math.max(1, Number(f.wert) || 1) };
      const alt = abzListe().find(y => y.id === x.id);
      return abzSpeichern(alt ? abzListe().map(y => y.id === x.id ? { ...x, ...(y.aus ? { aus: true } : {}) } : y) : [...abzListe(), x]);
    }
    if (ev.target.id === 'prf') {
      const g = f.gutschrift ? cent(f.gutschrift) : 0; if (f.gutschrift && !(g > 0)) return alert('Gutschrift bitte als Betrag, z. B. 5,00.');
      const p = { id: uid(), titel: f.titel.trim(), art: f.art, wert: f.art === 'abzeichen' ? f.abz : f.art === 'spitze' ? 1 : Math.max(1, Number(f.wert) || 1), ...(g ? { gutschrift: g } : {}) };
      S.doc.preise = [...(S.doc.preise || []), p]; await saveDoc({ preise: S.doc.preise }); render(); return dPreise();
    }
    if (ev.target.id === 'qf') {
      const zahl = (v, a, b) => Math.max(a, Math.min(b, Math.round(Number(v) || 0)));
      S.doc.quotenRegeln = [...(S.doc.quotenRegeln || []), { id: uid(), name: f.name.trim(), art: f.art, min: zahl(f.min, 1, 100), wochen: zahl(f.wochen, 0, 52),
        ...(f.kTyp ? { kWochen: zahl(f.kWochen, 1, 52), kMin: f.kTyp === 'pct' ? zahl(f.kMin, 1, 100) : null, kEinmal: f.kTyp === 'einmal' } : {}) }];
      await saveDoc({ quotenRegeln: S.doc.quotenRegeln }); render(); return dQuoten();
    }
    if (ev.target.id === 'atf') {
      S.doc.aufgabenTypen = [...(S.doc.aufgabenTypen || []), { id: uid(), titel: f.titel.trim(), fuer: f.fuer, anzahl: Math.max(1, Math.min(10, Number(f.anzahl) || 1)) }];
      await saveDoc({ aufgabenTypen: S.doc.aufgabenTypen }); render(); return dAufgaben();
    }
    if (ev.target.id === 'krf') {
      const fd = new FormData(ev.target), id = fd.get("ev"), w = kreisAus(ev.target);
      if (!w.alle && !w.personen.length) return alert('Bitte mindestens eine Person auswählen.');
      const kreis = { ...(S.doc.kreis || {}) };
      if (w.alle) delete kreis[id]; else kreis[id] = w.personen;
      // Vergangene Einträge aufräumen, damit das Team-Dokument klein bleibt
      for (const k of Object.keys(kreis)) { const d = (k.match(/\d{4}-\d{2}-\d{2}/) || [])[0] || alleTermine().find(x => x.id === k)?.datum; if (d && d < plusTage(-60)) delete kreis[k]; }
      // setDoc mit merge mischt Maps nur zusammen: entfernte Einträge ausdrücklich löschen, sonst bleiben sie stehen
      const patch = { ...kreis }; for (const k of Object.keys(S.doc.kreis || {})) if (!(k in kreis)) patch[k] = fb.fs.deleteField();
      S.doc.kreis = kreis; await saveDoc({ kreis: patch }); return dTermin(id);
    }
    if (ev.target.id === 'frf') {
      S.doc.fristen = { training: fristAus(f, 'training'), spiel: fristAus(f, 'spiel') };
      S.doc.aufgabenFrist = fristAus(f, 'aufg');
      // Standardzusage: neuer Zeitraum ab heute bzw. offenen Zeitraum gestern beenden (heute eingeschaltet und wieder aus = weg)
      let std = [...(S.doc.stdZusage || [])];
      if (!!f.std !== stdAn()) std = f.std ? [...std, { ab: heute }] : std.map(z => z.bis ? z : { ...z, bis: plusTage(-1) }).filter(z => z.bis >= z.ab);
      S.doc.stdZusage = std;
      const saison = /^\d{4}-\d{2}-\d{2}$/.test(f.saison || '') ? f.saison : saisonStart();
      // Standard (letzter 18.08.) nicht festschreiben, damit er nächstes Jahr von selbst weiterrückt
      // alter Start bleibt als Grenze abgeschlossener Saisons erhalten (saisonAlt), außer es war eine Korrektur derselben Saison
      const sPatch = saison === saisonStart() ? {} : { saisonStart: saison, saisonAlt: saisonAltNeu(S.doc, saison, saisonStart()) };
      Object.assign(S.doc, sPatch);
      await fb.fs.updateDoc(fb.fs.doc(fb.db, 'teams', TEAM), { fristen: S.doc.fristen, aufgabenFrist: S.doc.aufgabenFrist, stdZusage: std, ...sPatch }); dlg.close(); return render();
    }
    if (ev.target.id === 'karrf') {
      S.doc.karriere = { an: !!f.an, serienschutz: !!f.serienschutz };
      await fb.fs.updateDoc(fb.fs.doc(fb.db, 'teams', TEAM), { karriere: S.doc.karriere }); dlg.close(); return render();
    }
    if (ev.target.id === 'mvpf') {
      S.doc.mvp = { spiel: !!f.spiel, training: !!f.training, trainer: !!f.trainer };
      await fb.fs.updateDoc(fb.fs.doc(fb.db, 'teams', TEAM), { mvp: S.doc.mvp }); dlg.close(); return render();
    }
    if (ev.target.id === 'nff') return notfallSpeichern(f);
    if (ev.target.id === 'prof') {
      const name = f.name.trim().slice(0, 60); if (!name) return;
      const daten = { name, pos: POSITIONEN[f.pos] ? f.pos : '', geb: /^\d{4}-\d{2}-\d{2}$/.test(f.geb || '') ? f.geb.slice(5) : '', ...(karriereAn() || f.ohneLevel !== undefined ? { ohneLevel: !!f.ohneLevel } : {}) };
      const ts = await fb.fs.getDocs(fb.fs.collection(fb.db, 'users', S.email, 'teams')), b = fb.fs.writeBatch(fb.db);
      // Trikotnummer (und Banner) nur im geöffneten Team; in anderen Teams bleibt die dortige Nummer (Regeln verlangen das Feld nr)
      const hier = S.team && S.me ? { ...daten, nr: (f.nr || '').trim().slice(0, 3), ...(f.bannerAbz !== undefined ? { bannerAbz: f.bannerAbz } : {}) } : null;
      const nrVon = async (t, mid) => { if (t === TEAM && S.namen[mid]) return S.namen[mid].nr ?? ''; const n = await fb.fs.getDoc(fb.fs.doc(fb.db, 'teams', t, 'namen', mid)).catch(() => null);
        if (n?.exists()) return n.data().nr ?? ''; const td = await fb.fs.getDoc(fb.fs.doc(fb.db, 'teams', t)).catch(() => null); return td?.data()?.mitglieder?.find(m => m.id === mid)?.nr ?? ''; };
      for (const d of ts.docs) { const mid = d.data().mitglied; if (!mid) continue;
        b.set(fb.fs.doc(fb.db, 'teams', d.id, 'namen', mid), hier && d.id === TEAM ? hier : { ...daten, nr: await nrVon(d.id, mid) }, { merge: true }); }
      if (S.team && S.me && !ts.docs.some(d => d.id === TEAM)) b.set(fb.fs.doc(fb.db, 'teams', TEAM, 'namen', S.me), hier, { merge: true });
      if (!ts.size && !S.me) { alert('Du bist noch in keinem Team im Kader eingetragen.'); return; }
      await b.commit(); if (S.me) S.namen[S.me] = { ...(S.namen[S.me] || {}), ...hier }; dlg.close(); return S.team ? render() : showUebersicht();
    }
    if (ev.target.id === 'adf') {
      const em = f.email.trim().toLowerCase(); if (!em.includes('@')) return;
      await fb.fs.setDoc(fb.fs.doc(fb.db, 'admins', em), { name: f.name.trim(), von: S.email }); return dAdmins();
    }
    if (ev.target.id === 'ptf') {
      const fd = new FormData(ev.target), texte = {};
      for (const k of Object.keys(PUSH_TEAM_ARTEN)) { const t = (fd.get('t-' + k) || '').trim(), b = (fd.get('b-' + k) || '').trim(); if (t || b) texte[k] = { ...(t ? { title: t } : {}), ...(b ? { body: b } : {}) }; }
      const vorlauf = [...new Set([Number(f.v1), Number(f.v2)].filter(h => h > 0))].sort((a, b) => a - b);
      const mindest = {}, kurzStd = KURZ_H.includes(Number(f.kh)) ? Number(f.kh) : 24;
      for (const k of ['training', 'spiel']) { const n = Math.round(Number(f['mn-' + k])), h = Number(f['mh-' + k]); if (n > 0 && n <= 60 && MINDEST_H.includes(h)) mindest[k] = { n, h }; }
      // push.aus (früher: Arten fürs ganze Team abschalten) entfällt: das entscheidet jede Person selbst am Gerät
      S.doc.push = { vorlauf: vorlauf.length ? vorlauf : [24], texte, mindest, kurzStd };
      await fb.fs.updateDoc(fb.fs.doc(fb.db, 'teams', TEAM), { push: S.doc.push }); return dPushTeam();
    }
    if (ev.target.id === 'af1' && !f.ev) {
      const id = `f${uid()}`, d = { evId: '', typ: 'frei', titel: f.titel.trim(), datum: heute, ...(f.frist ? { frist: f.frist } : {}), mid: f.wer || null, erledigt: false };
      S.aufg[id] = d; await fb.fs.setDoc(fb.fs.doc(fb.db, 'teams', TEAM, 'aufgaben', id), d); render(); dlg.close();
      return alert(`Aufgabe „${d.titel}“ ${d.mid ? 'für ' + nameVon(d.mid) + ' ' : ''}angelegt${d.frist ? `, Frist ${fmtDay(d.frist)}` : ''}.`);
    }
    if (ev.target.id === 'af1') {
      const te = alleTermine().find(x => x.id === f.ev);
      if (f.wer && te && !fuer(te, f.wer)) return alert(`${nameVon(f.wer)} ist zu diesem Termin nicht eingeladen.`);
      const id = `${f.ev}__e${uid()}__0`, d = { evId: f.ev, typ: 'einzel', titel: f.titel.trim(), datum: alleTermine().find(x => x.id === f.ev)?.datum || heute, mid: f.wer || null, erledigt: false };
      S.aufg[id] = d; await fb.fs.setDoc(fb.fs.doc(fb.db, 'teams', TEAM, 'aufgaben', id), d); render();
      if (f.ausplus) { dlg.close(); return alert(`Aufgabe „${d.titel}“ ${d.mid ? 'für ' + nameVon(d.mid) + ' ' : ''}am ${fmtDay(d.datum)} angelegt.`); }
      return dTermin(f.ev);
    }
    if (ev.target.id === 'bf') {
      const x = f.vorlage ? (S.kkonf.strafen || []).find(y => y.id === f.vorlage) : null, c = f.betrag?.trim() ? cent(f.betrag) : 0;
      if (!(c > 0) && !x?.aufgabe) return alert('Bitte einen Betrag größer 0 eingeben.');
      if (c > 0) await buche([{ mid: f.mid, art: f.art, betrag: ['zahlung', 'gutschrift'].includes(f.art) ? -c : c, text: f.text.trim(), datum: f.datum }]);
      const auf = x?.aufgabe ? await strafAufgabe(x, f.mid) : '';
      render(); dKonto(f.mid); if (auf) alert(`Aufgabe zugeteilt: ${auf}`); return;
    }
    if (ev.target.id === 'beif') {
      const c = cent(f.betrag), ps = new FormData(ev.target).getAll('p');
      if (!(c > 0)) return alert('Bitte einen Betrag größer 0 eingeben.');
      if (!ps.length || !confirm(`${euro(c)} für ${ps.length} Personen buchen?`)) return;
      await buche(ps.map(mid => ({ mid, art: 'beitrag', betrag: c, text: f.text.trim(), datum: f.datum })));
      render(); return dKasse();
    }
    if (ev.target.id === 'sf') {
      const c = f.betrag?.trim() ? cent(f.betrag) : 0, auf = (f.aufgabe || '').trim();
      if (!(c >= 0) || (!c && !auf)) return alert('Bitte einen Betrag oder eine Folge-Aufgabe angeben.');
      await saveKonf({ strafen: [...(S.kkonf.strafen || []), { id: uid(), text: f.text.trim(), betrag: c, ...(auf ? { aufgabe: auf, aufgabeWann: f.aufgabeWann, aufgabeTage: Math.max(1, Math.min(60, Number(f.aufgabeTage) || 7)) } : {}) }] }); render(); return dKatalog();
    }
    if (ev.target.id === 'kf') {
      const c = f.beitrag ? cent(f.beitrag) : null; if (f.beitrag && !(c > 0)) return alert('Beitrag bitte als Betrag, z. B. 10,00.');
      await saveKonf({ beitrag: c, beitragText: f.beitragText.trim(), zahlinfo: f.zahlinfo.trim() }); render(); return dKasse();
    }
    if (ev.target.id === 'ztf') {
      if (f.datum < heute) return alert('Bitte ein Datum ab heute wählen.');
      const tr = { id: uid(), tag: pd(f.datum).getDay(), von: f.von, bis: f.bis, halle: f.halle.trim(), ab: f.datum, bis_datum: f.datum, einmalig: true };
      S.doc.trainings = [...(S.doc.trainings || []), tr];
      await saveDoc({ trainings: S.doc.trainings }); render(); dlg.close(); return;
    }
    if (ev.target.id === 'tf') {
      const tr = { id: uid(), tag: Number(f.tag), von: f.von, bis: f.bis, halle: f.halle.trim(), ...(f.ab ? { ab: f.ab } : {}), ...(f.bis_datum ? { bis_datum: f.bis_datum } : {}) };
      S.doc.trainings = [...(S.doc.trainings || []), tr].sort((a, b) => ((a.tag + 6) % 7) - ((b.tag + 6) % 7) || a.von.localeCompare(b.von));
      await saveDoc({ trainings: S.doc.trainings }); render(); dTrainings();
    }
  }
}
window.addEventListener('hashchange', render);
// Haken „Einladungsmail schicken“ nur zeigen, wenn eine neue Adresse eingetragen ist
document.addEventListener('input', ev => {
  if (ev.target.name !== 'email' || ev.target.form?.id !== 'mf') return;
  const e = ev.target.value.trim().toLowerCase(), alt = zugVon(ev.target.form.mid.value);
  $('#einl-chk').hidden = !e.includes('@') || e === S.email || (alt?.email === e && (!!S.mails[e] || !!alt.einladung)) || !darfEinladen(e);
});

// ---------- Login ----------
// Link-Ziel nach Bestätigen/Zurücksetzen: zurück in die App (Domain steht in Firebase unter Autorisierte Domains)
// Einladung (team/einladung/als) bleibt im Link, damit der Beitritt nach dem Bestätigen weitergeht – auch in einem anderen Browser
const ZURUECK = () => { const q = new URLSearchParams(); for (const k of ['team', 'einladung', 'als']) if (QS.get(k)) q.set(k, QS.get(k));
  return { url: location.origin + location.pathname + (q.size ? '?' + q : '') }; };
// Bestätigungsmail im WieselPlus-Design (Cloud Function); ohne Function die normale Firebase-Mail
const bestaetigen = async user => { if (!(await kontoMail(fb.app, { art: 'bestaetigen', ziel: ZURUECK().url }))) await fb.auth.sendEmailVerification(user, ZURUECK()); };
const authFehler = c => /invalid-credential|wrong-password|user-not-found|invalid-login/.test(c) ? 'E-Mail oder Passwort falsch.'
  : /email-already-in-use/.test(c) ? 'Für diese E-Mail gibt es schon ein Konto – bitte anmelden (oder „Passwort vergessen“).'
  : /weak-password/.test(c) ? 'Passwort zu kurz (mind. 6 Zeichen).'
  : /invalid-email/.test(c) ? 'Ungültige E-Mail-Adresse.'
  : /too-many/.test(c) ? 'Zu viele Versuche – bitte kurz warten.'
  : /unauthorized-domain/.test(c) ? 'Diese Adresse ist in Firebase noch nicht freigegeben (Authentication → Einstellungen → Autorisierte Domains).'
  : /account-exists-with-different-credential/.test(c) ? 'Für diese Adresse gibt es schon ein WieselPlus-Konto. Nimm den Knopf „Passwort festlegen“ aus der Einladungsmail oder „Passwort vergessen“.'
  : /popup-blocked/.test(c) ? 'Der Browser hat das Google-Fenster blockiert – bitte Pop-ups für diese Seite erlauben.'
  : /operation-not-allowed/.test(c) ? 'Diese Anmeldeart ist in Firebase noch nicht aktiviert.'
  : /popup-closed|cancelled-popup/.test(c) ? '' : `Fehler (${c}).`;

function zeigeBereich(was) {
  $('#login').hidden = was !== 'login'; $('#app').hidden = was !== 'app'; $('#nav').hidden = was !== 'app';
}
// Umzug von wieselbasketball.github.io/wieselplus auf app.wieselplus.de: Login und App-Symbol gelten je Adresse,
// darum ein paar Wochen lang ein Hinweis auf der Anmeldeseite (nur für Geräte, die hier noch nie angemeldet waren).
function showLogin(msg = '', ok = '') {
  zeigeBereich('login');
  const einl = QS.get('einladung') && S.team ? `<p class="note">Du wurdest zu <b>${esc(S.team.name)}</b> eingeladen. Melde dich an oder erstelle ein Konto – dann funktioniert es auf all deinen Geräten.</p>`
    // aus der Einladungsmail: Trainer hat die Adresse schon im Kader eingetragen
    : QS.has('eingeladen') && S.team ? `<p class="note">Willkommen bei <b>${esc(S.team.name)}</b>! Melde dich mit Google an oder erstelle ein Konto – mit der Adresse, an die die Einladung ging.</p>` : '';
  $('#login').innerHTML = `<h2>Anmelden</h2>${einl}
    <button class="google" data-login="google">Mit Google anmelden</button>
    <div class="oder">oder mit E-Mail</div>
    <form id="lf"><input type="email" id="em" placeholder="E-Mail" autocomplete="email" required>
    <input type="password" id="pw" placeholder="Passwort" autocomplete="current-password">
    <div class="err">${esc(msg)}</div><div class="ok">${esc(ok)}</div>
    <button>Anmelden</button></form>
    <p class="links"><a href="#" data-login="neu">Konto erstellen</a> · <a href="#" data-login="reset">Passwort vergessen</a></p>
    ${einl ? '' : '<p class="hint">Nimm die E-Mail-Adresse, die dein Trainer im Kader eingetragen hat.</p>'}
    <p class="links"><a href="${hilfeSeite()}">Hilfe &amp; Anleitung</a></p>`;
  $('#lf').addEventListener('submit', async e => {
    e.preventDefault(); e.stopPropagation();
    try { await fb.auth.signInWithEmailAndPassword(fb.authObj, $('#em').value.trim(), $('#pw').value); }
    catch (err) { showLogin(authFehler(err.code || err.message)); }
  }, true);
}
// Nach dem Klick auf den Bestätigungslink (anderer Tab/Browser) selbst weitermachen: alle 4 Sek. und beim Zurückkehren prüfen
let verifyTimer = null;
async function verifyPruefen() {
  const u = fb?.authObj?.currentUser; if (!u || !$('[data-login=bestaetigt]')) { clearInterval(verifyTimer); verifyTimer = null; return; }
  try { await u.reload(); } catch { return; }
  if (!u.emailVerified) return;
  clearInterval(verifyTimer); verifyTimer = null;
  await u.getIdToken(true).catch(() => {}); angemeldet(u);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && verifyTimer) verifyPruefen(); });
function showVerify(user, msg = '') {
  zeigeBereich('login');
  if (!verifyTimer) verifyTimer = setInterval(verifyPruefen, 4000);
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
        { const c = await A.createUserWithEmailAndPassword(a, em(), pw()); await bestaetigen(c.user); showVerify(c.user); } break;
      case 'reset':
        if (!em()) return showLogin('Erst oben die E-Mail eingeben, dann „Passwort vergessen“.');
        if (!(await kontoMail(fb.app, { art: 'passwort', email: em(), ziel: ZURUECK().url }))) await A.sendPasswordResetEmail(a, em(), ZURUECK());
        showLogin('', 'Link zum Zurücksetzen ist unterwegs.'); break;
      case 'bestaetigt':
        await a.currentUser.reload();
        if (!a.currentUser.emailVerified) return showVerify(a.currentUser, 'Noch nicht bestätigt – bitte den Link in der E-Mail anklicken.');
        await a.currentUser.getIdToken(true); angemeldet(a.currentUser); break;
      case 'nochmal': await bestaetigen(a.currentUser); showVerify(a.currentUser, 'Neuer Link verschickt.'); break;
      case 'aus': await A.signOut(a); break;
    }
  } catch (err) { const m = authFehler(err.code || err.message); if (m) showLogin(m); }
}, true);

// ---------- Übersicht: meine Teams + gemeinsame Terminliste ----------
const teamVon = id => S.teams.find(t => String(t.teamId) === String(id));
function uebersichtAbo() {
  const { fs } = fb;
  fb.unsubs.push(fs.onSnapshot(fs.collection(fb.db, 'users', S.email, 'teams'), snap => {
    S.meine = {}; snap.forEach(d => { S.meine[d.id] = d.data(); });
    // Abos der eigenen Teams anpassen (Teamdaten + Antworten, nur Teams mit Zugang)
    for (const id of Object.keys(S.uebersicht)) if (!S.meine[id]) { S.uebersicht[id].unsubs.forEach(u => u()); delete S.uebersicht[id]; }
    for (const id of Object.keys(S.meine)) {
      if (S.uebersicht[id] || !teamVon(id)) continue;
      const t = teamVon(id), o = S.uebersicht[id] = { t, doc: { mitglieder: [], trainings: [], ausfall: {} }, ant: {}, tant: {}, unsubs: [],
        spiele: S.alleSpiele.filter(s => String(s.teamId) === id), offiziell: offizielleTrainings(t), teamName: t.name };
      o.unsubs.push(fs.onSnapshot(fs.doc(fb.db, 'teams', id), d2 => { o.doc = { ...o.doc, ...(d2.data() || {}) }; showUebersicht(); }, e => console.warn(id, e.code)));
      ueTermineAbo(o, id);
      // alte Einzel-Antworten mitlesen, solange noch kein Trainer das Team geöffnet (und überführt) hat
      fs.getDocs(fs.query(fs.collection(fb.db, 'teams', id, 'antworten'), fs.limit(1))).then(s => {
        if (s.empty || !S.uebersicht[id]) return;
        o.unsubs.push(fs.onSnapshot(fs.collection(fb.db, 'teams', id, 'antworten'), snap => { o.ant = {}; snap.forEach(x => { o.ant[x.id] = x.data(); }); showUebersicht(); }, () => {}));
      }, () => {});
      o.unsubs.push(extrasAbo(o, id, S.istAdmin || S.meine[id].rolle === 'trainer', S.meine[id].mitglied, showUebersicht));
    }
    fb.unsubs.push(() => Object.values(S.uebersicht).forEach(o => o.unsubs.forEach(u => u())));
    // genau ein Team und kein Admin: direkt hinein
    const ids = Object.keys(S.meine).filter(teamVon);
    if (ids.length === 1 && !S.istAdmin && !QS.has('wahl')) { location.replace(`?team=${teamVon(ids[0]).slug}`); return; }
    showUebersicht();
  }, e => { console.error(e); showUebersicht(); }));
}
// Antworten der Übersicht: nur das angezeigte Zeitfenster laden („Weitere Termine“ vergrößert es)
// Im Kalender reicht das Fenster bis zum Ende des angezeigten Monats; es wächst nur (zurückblättern lädt nichts neu).
function ueBis() {
  const liste = ds(new Date(Date.now() + (S.ueTage + 1) * 864e5));
  if (S.ueAnsicht !== 'kalender') return liste;
  const d = pd(S.ueTag.slice(0, 7) + '-01'); d.setMonth(d.getMonth() + 1); d.setDate(6); // inkl. der ersten Tage des Folgemonats im Gitter
  return ds(d) > liste ? ds(d) : liste;
}
function ueBisAnpassen() {
  const b = ueBis(); if (b <= (S.ueBisGeladen || '')) return;
  for (const [id, o] of Object.entries(S.uebersicht)) ueTermineAbo(o, id);
}
function ueTermineAbo(o, id) {
  const { fs } = fb;
  o.tAbo?.();
  const bis = S.ueBisGeladen = ueBis() > (S.ueBisGeladen || '') ? ueBis() : S.ueBisGeladen;
  o.tAbo = fs.onSnapshot(fs.query(fs.collection(fb.db, 'teams', id, 'termine'), fs.where('d', '>=', heute), fs.where('d', '<=', bis)),
    snap => { o.tant = {}; snap.forEach(x => { o.tant[x.id] = x.data().a || {}; }); showUebersicht(); }, e => console.warn(id, e.code));
  if (!o.unsubs.includes(o.tAboEnde)) o.unsubs.push(o.tAboEnde = () => o.tAbo?.());
}
S.ueTage = 21;
S.ueAnsicht = localStorage.getItem('wp-ue-ansicht') === 'kalender' ? 'kalender' : 'liste'; S.ueTag = heute;
// Team-Kürzel: Herren 2 → H2, Damen 1 → D1, mU14-1 → mU14 (Zusatz „-1“ nur, wenn man in mehreren mU14-Teams ist)
const kurzTeam = t => {
  const nm = x => x.name.replace(/^Herren /, 'H').replace(/^Damen /, 'D').replace(/\s+/g, '');
  const andere = Object.keys(S.meine || {}).map(teamVon).filter(x => x && x !== t).map(nm);
  let k = nm(t);
  if (!andere.some(a => a.replace(/-\d+$/, '') === k.replace(/-\d+$/, ''))) k = k.replace(/-\d+$/, '');  // mU14-1 → mU14
  const basis = x => x.replace(/-\d+$/, '').replace(/^[mw](?=U)/, '');
  if (/^[mw]U/.test(k) && !andere.some(a => basis(a) === basis(k))) k = k.slice(1);                     // mU14 → U14, wenn kein wU14 dabei
  return k;
};
function ueKarte(e) {
  const kl = e.typ === 'training' ? 'tr' : e.typ === 'extra' ? 'ex' : e.heimspiel ? '' : 'aus';
  return `<div class="ev ${kl}${e.abgesagt ? ' abgesagt' : ''}" data-geh="${esc(e.team.slug)}" data-eid="${esc(e.id)}">
        <div class="time">${esc(e.von || 'offen')}</div>
        <div class="match"><span class="badge ${kl}">${esc(e.team.name)}</span>${e.typ === 'training' ? 'Training · ' : ''}${esc(e.titel)}${e.abgesagt ? ' (fällt aus)' : ''}</div>
        <div class="meta">${e.typ === 'training' ? `bis ${esc(e.bis)}` : e.typ === 'extra' ? [esc(e.ort ?? ''), e.meta].filter(Boolean).join(' · ') : esc(e.liga ?? '') + (e.ort ? ' · ' + esc(offen(e.ort) ? 'Halle offen' : e.ort) : '')}</div>
        ${e.mid && !e.abgesagt && e.datum >= heute && fuer(e, e.mid) ? `<div class="mine">${['y', 'm', 'n'].map(x => `<button class="${x}${e.my === x ? ' on' : ''}" data-urs="${x}" data-team="${e.teamId}" data-ev="${e.id}" data-mid="${esc(e.mid)}"${e.zu || (x === 'y' && e.vl) ? ' disabled' : ''}>${ST[x]}</button>`).join('')}</div>` : ''}
      </div>`;
}
// Monatskalender über alle eigenen Teams (wie im Team-Kalender). Am Handy steht in jeder Marke das Team-Kürzel;
// ist eines der eigenen Kürzel länger als 3 Zeichen, steht im ganzen Kalender das Status-Zeichen darüber (zweizeilig).
function ueKalender(alle) {
  const sel = S.ueTag, monat = sel.slice(0, 7), erster = pd(monat + '-01'), proTag = {};
  for (const e of alle) (proTag[e.datum] ||= []).push(e);
  for (const l of Object.values(proTag)) l.sort((a, b) => (a.von || '').localeCompare(b.von || ''));
  const start = new Date(erster); start.setDate(1 - ((erster.getDay() + 6) % 7));
  const mname = erster.toLocaleDateString(LOCALE(), { month: 'long', year: 'numeric' });
  const kl = e => e.typ === 'training' ? 'tr' : e.typ === 'extra' ? 'ex' : e.heimspiel ? 'sp' : 'aus';
  const stat = e => { if (!e.mid || !fuer(e, e.mid)) return ''; return e.my || (e.abgesagt || e.datum < heute ? '' : 'o'); };
  // ein Kürzel länger als 3 Zeichen → ganzer Kalender mit Symbol über dem Kürzel, sonst flach daneben
  const lang = Object.keys(S.meine).map(teamVon).filter(Boolean).some(t => kurzTeam(t).length > 3);
  const kurz = e => e.typ === 'training' ? 'Training' : e.art === 'kg' ? 'Kampfgericht' : e.typ === 'spiel' ? (e.heimspiel ? e.gast : '@ ' + e.heim) : e.titel;
  let h = `<div class="kal"><div class="kal-kopf"><button class="kal-nav" data-uekalmon="-1" aria-label="Voriger Monat">‹</button><b>${esc(mname)}</b><button class="kal-nav" data-uekalmon="1" aria-label="Nächster Monat">›</button>${sel !== heute ? `<button class="btn alt small kal-heute" data-uekalmon="0">Heute</button>` : ''}</div>
    <div class="kal-gitter">${[1, 2, 3, 4, 5, 6, 0].map(i => `<div class="kal-wt">${TAGE[i]}</div>`).join('')}`;
  for (let i = 0; i < 42; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i); const k = ds(d);
    if (i === 35 && k.slice(0, 7) !== monat) break;
    const evs = proTag[k] || [];
    const marken = evs.slice(0, 3).map(e => { const st = stat(e); return `<span class="km ${kl(e)}${lang ? ' tk tk2' : ' tk'}${e.abgesagt ? ' ab' : ''}${st ? ' s-' + st : ''}"><i>${KAL_GL[st] || ''}</i><b class="kk">${esc(kurzTeam(e.team))}</b><span class="kt">${e.von ? esc(e.von) + ' ' : ''}<b>${esc(kurzTeam(e.team))}</b> <span>${esc(kurz(e))}</span></span></span>`; }).join('');
    h += `<button class="kal-tag${k.slice(0, 7) !== monat ? ' fremd' : ''}${k === heute ? ' heute' : ''}${k === sel ? ' gew' : ''}${k < heute ? ' verg' : ''}" data-uekaltag="${k}"><span class="kn">${d.getDate()}</span>${marken}${evs.length > 3 ? `<span class="kmehr">+${evs.length - 3}</span>` : ''}</button>`;
  }
  h += `</div><div class="kal-legende"><span><i class="lg sp"></i>Heimspiel</span><span><i class="lg aus"></i>Auswärts</span><span><i class="lg tr"></i>Training</span><span><i class="lg ex"></i>Extra</span><span><b class="kz s-y">✓</b>zugesagt</span><span><b class="kz s-m">?</b>vielleicht</span><span><b class="kz s-n">✗</b>abgesagt</span><span><b class="kz s-o">!</b>offen</span></div></div>`;
  const tag = proTag[sel] || [];
  h += `<h3 class="hall">${fmtDay(sel)}${sel === heute ? ' · heute' : ''}</h3>`;
  return h + (tag.length ? tag.map(ueKarte).join('') : `<div class="empty">Keine Termine an diesem Tag.</div>`);
}
function showUebersicht() {
  zeigeBereich('app'); $('#nav').hidden = true;
  $('#teamName').textContent = '';
  $('#wer').textContent = S.istAdmin ? 'Admin' : '';
  $('#ava').textContent = initialen(fb.authObj.currentUser?.displayName || S.email);
  if ($('#assistr')) $('#assistr').hidden = !(S.istAdmin || Object.values(S.meine).some(x => x.rolle === 'trainer'));
  const ids = Object.keys(S.meine).filter(teamVon);
  let h = '<h2 class="day">Meine Teams</h2><div class="picker">';
  h += ids.map(id => { const t = teamVon(id); return `<a href="?team=${encodeURIComponent(t.slug)}">${esc(t.name)}<small>${S.meine[id].rolle === 'trainer' ? 'Trainer · ' : ''}${esc(t.ligen?.[0] ?? t.liga ?? t.kategorie ?? '')}</small></a>`; }).join('')
    || (S.diagnose ? `<div class="note"><b>Firestore-Regeln fehlen oder sind veraltet</b> (${esc(S.diagnose)}).<br>Bitte den Inhalt von <a href="https://github.com/wieselbasketball/wieselplus/blob/main/firestore.rules" target="_blank" rel="noopener">firestore.rules</a> in Firebase unter Firestore → Regeln einfügen und veröffentlichen, dann neu laden.</div>`
      : S.istAdmin ? '<div class="hint">Du bist selbst in keinem Team eingetragen – als Admin siehst du unten alle Teams.</div>'
      : `<div class="note">Du bist mit <b>${esc(S.email)}</b> angemeldet, aber noch in keinem Team eingetragen. Bitte deinen Trainer, genau diese Adresse bei dir im Kader einzutragen.</div>`);
  h += '</div>';
  // gemeinsame Terminliste: die nächsten 3 Wochen aller eigenen Teams
  const bis = ds(new Date(Date.now() + S.ueTage * 864e5));
  const liste = [];
  for (const id of ids) {
    const o = S.uebersicht[id]; if (!o) continue;
    const mid = S.meine[id].mitglied;
    for (const e of alleTermine(o)) if (e.datum >= heute && e.datum <= bis) liste.push({ ...e, team: o.t, teamId: id, my: mid ? antVon(o, e.id, mid)?.status : null, mid, zu: fristVorbei(e), vl: mid && voll(o, e, mid), meta: extraMeta(e, o).filter(Boolean).join(' · ') });
  }
  liste.sort((a, b) => (a.datum + a.von).localeCompare(b.datum + b.von));
  if (ids.length) {
    const kal = S.ueAnsicht === 'kalender';
    h += `<h2 class="day">Nächste Termine</h2><div class="ansicht" role="group" aria-label="Ansicht"><button class="${kal ? '' : 'on'}" data-ueansicht="liste">${ICON.liste} Liste</button><button class="${kal ? 'on' : ''}" data-ueansicht="kalender">${ICON.kal} Kalender</button></div>`;
    if (kal) {
      // alle Termine aller eigenen Teams im gewählten Monat
      const alle = [];
      for (const id of ids) { const o = S.uebersicht[id]; if (!o) continue; const mid = S.meine[id].mitglied;
        for (const e of alleTermine(o)) alle.push({ ...e, team: o.t, teamId: id, my: mid ? antVon(o, e.id, mid)?.status : null, mid, zu: fristVorbei(e), vl: mid && voll(o, e, mid), meta: extraMeta(e, o).filter(Boolean).join(' · ') }); }
      h += ueKalender(alle);
    } else {
    let tag = '';
    for (const e of liste) {
      if (e.datum !== tag) { h += `<h3 class="hall">${fmtDay(e.datum)}${e.datum === heute ? ' · heute' : ''}</h3>`; tag = e.datum; }
      h += ueKarte(e);
    }
    if (!liste.length) h += `<div class="empty">Keine Termine in den nächsten ${S.ueTage / 7} Wochen.</div>`;
    h += `<p class="mehr"><button class="btn alt" data-uemehr>Weitere Termine laden (bis ${fmtDay(ds(new Date(Date.now() + (S.ueTage + 28) * 864e5)))})</button></p>`;
    }
  }
  if (S.istAdmin) {
    h += '<h2 class="day">Alle Teams (Admin)</h2><div class="picker">' + S.teams.map(t => `<a href="?team=${encodeURIComponent(t.slug)}">${esc(t.name)}<small>${esc(t.ligen?.[0] ?? t.liga ?? t.kategorie ?? '')}</small></a>`).join('') + '</div>';
  }
  $('#app').innerHTML = h;
}
document.addEventListener('click', async ev => {
  const ua = ev.target.closest('[data-ueansicht]'); if (ua) { S.ueAnsicht = ua.dataset.ueansicht; localStorage.setItem('wp-ue-ansicht', S.ueAnsicht); ueBisAnpassen(); showUebersicht(); return; }
  const ut = ev.target.closest('[data-uekaltag]'); if (ut) { S.ueTag = ut.dataset.uekaltag; showUebersicht(); return; }
  const um = ev.target.closest('[data-uekalmon]'); if (um) { const n = +um.dataset.uekalmon; if (!n) S.ueTag = heute; else { const d = pd(S.ueTag.slice(0, 7) + '-01'); d.setMonth(d.getMonth() + n); const k = ds(d).slice(0, 7); S.ueTag = k === heute.slice(0, 7) ? heute : k + '-01'; } ueBisAnpassen(); showUebersicht(); return; }
  if (ev.target.closest('[data-uemehr]')) { S.ueTage += 28; ueBisAnpassen(); showUebersicht(); return; }
  const t = ev.target.closest('[data-urs],[data-geh]'); if (!t) return;
  ev.stopImmediatePropagation();
  if (t.dataset.geh && !ev.target.closest('button')) { location.href = `?team=${encodeURIComponent(t.dataset.geh)}#termin=${encodeURIComponent(t.dataset.eid)}`; return; }
  if (!t.dataset.urs) return;
  const { setDoc, serverTimestamp } = fb.fs, o = S.uebersicht[t.dataset.team];
  antMerken(o, t.dataset.ev, t.dataset.mid, { status: t.dataset.urs });
  showUebersicht();
  await mitRueckmeldung(() => antSchreiben(o, t.dataset.team, t.dataset.ev, t.dataset.mid, { status: t.dataset.urs, geaendert: serverTimestamp() }));
}, true);

// ---------- Einladungslinks ----------
// Der Trainer erzeugt teams/{team}/einladungen/{code} (zufälliger, langer Code, Ablaufdatum, aktiv).
// Wer den Link öffnet und sich anmeldet, trägt sich selbst als Spieler ein – die Regeln prüfen den Code,
// das Ablaufdatum, dass es nur dieses Team betrifft und dass niemals Trainerrechte entstehen.
const linkVon = (code, rolle) => `${location.origin}${location.pathname}?${rolle === 'trainer' ? 't' : 'e'}=${encodeURIComponent(S.team.slug)}.${code}`;
// Mitglied ganz entfernen: aus Kader bzw. Beitritten, Zugang und „Meine Teams“ der Person löschen
async function mitgliedEntfernen(id) {
  const m = alleMitglieder().find(x => x.id === id); if (!m) return;
  if (!confirm(`${m.name} aus dem Kader entfernen? Die Person verliert sofort den Zugang zu ${S.team.name}.`)) return;
  const { doc, writeBatch } = fb.fs, b = writeBatch(fb.db), z = zugVon(id);
  S.doc.mitglieder = S.doc.mitglieder.filter(x => x.id !== id);
  b.set(doc(fb.db, 'teams', TEAM), { mitglieder: S.doc.mitglieder }, { merge: true });
  if (S.beitritte[id]) b.delete(doc(fb.db, 'teams', TEAM, 'beitritte', id));
  b.delete(doc(fb.db, 'teams', TEAM, 'notfall', id));
  if (z?.email) { b.delete(doc(fb.db, 'teams', TEAM, 'zugang', z.email)); b.delete(doc(fb.db, 'users', z.email, 'teams', TEAM)); }
  try { await b.commit(); delete S.beitritte[id]; dlg.close(); render(); } catch (e) { fehler(e); }
}
// Eigenes Profil (global): Name, Position, Geburtstag und Profilbild gelten in allen eigenen Teams, die Trikotnummer pro Team
function dProfil() {
  const ich = (S.team && S.me && alleMitglieder().find(m => m.id === S.me)) || { id: '', name: fb.authObj.currentUser?.displayName || '', nr: '' };
  zeige('Mein Profil', `${ich.id ? `<div class="wer">${pb(ich.id, ich.name, 'gross')}<div><button class="btn alt small" data-act="profilbild">Profilbild ändern</button></div></div>` : '<p class="hint">Das Profilbild stellst du in einem deiner Teams ein (Menü → Mein Profil), es gilt dann überall.</p>'}
    <form id="prof" class="f"><label class="w">Name<input name="name" required maxlength="60" value="${esc(ich.name)}" autocomplete="name"></label>
      ${S.team && S.me ? `<label>Trikotnummer<input name="nr" maxlength="3" inputmode="numeric" value="${esc(ich.nr || '')}"></label>` : ''}
      <label>Position<select name="pos"><option value="">–</option>${Object.entries(POSITIONEN).map(([k, t]) => `<option value="${k}"${ich.pos === k ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
      <label>Geburtstag<input name="geb" type="date" value="${ich.geb ? '2000-' + esc(ich.geb) : ''}"></label>
      ${ich.id && S.team ? `<label class="w">Dein Banner oben bei den Terminen<select name="bannerAbz"><option value="">${S.doc.teamBanner ? 'wie das Team' : 'keiner'}</option>${abzListe().filter(a => !a.aus).map(a => `<option value="${esc(a.id)}"${ich.bannerAbz === a.id ? ' selected' : ''}>${esc(a.icon)} ${esc(a.name)}</option>`).join('')}</select></label>` : ''}
      ${karriereAn() ? `<label class="chk w"><input type="checkbox" name="ohneLevel"${ich.ohneLevel ? ' checked' : ''}> Mein Level und meine Meilensteine ausblenden (für mich und für andere)</label>` : ''}
      <div class="w"><button class="btn">Speichern</button></div></form>
    <p class="hint">Name, Position, Geburtstag, Profilbild und Level-Einstellung gelten in allen deinen Teams${S.team && S.me ? `, Trikotnummer und Banner nur in ${esc(S.team.name)}` : ''}. Vom Geburtstag speichern wir nur Tag und Monat.</p>
    ${ich.id || !S.team ? NF_KLAPP : ''}
    ${ich.id && S.team && ich.rolle === 'Spieler' ? (() => { const e = erfolge(ich.id), ok = e.abz.filter(a => a.ok); return `<h3 class="sub">Deine Erfolge</h3><a class="profErf" href="#erfolge" data-act="zu-erfolge">${ok.length ? `<span class="abzmini">${ok.map(a => `<span title="${esc(a.name)}">${esc(a.icon)}</span>`).join('')}</span>` : '<span>noch keine Abzeichen</span>'}<span class="hint">${ok.length} von ${e.abz.length}${e.serie ? ` · 🔥 ${e.serie} in Folge` : ''} ›</span></a>`; })() : ''}
    ${ich.id && S.team && karriereAn() && !ich.ohneLevel ? (() => { const l = levelVon(ich.id), pct = l.sperre ? 100 : Math.round(100 * (l.xp - l.ab) / (l.naechst - l.ab)), n = meilensteine(profilZeilen(S, ich.id, aktive())).naechste[0];
      return `<h3 class="sub">Dein Fortschritt</h3><button class="lvl lvl-knopf" data-act="karriere"><div class="lvl-n"><span>Level</span><b>${l.n}</b></div><div class="lvl-r"><b>${esc(l.titel)}</b><div class="meter lvm${l.sperre ? ' zu' : ''}"><i style="width:${pct}%"></i></div>
        <span class="hint">${n ? `Nächster Meilenstein: ${esc(n.text)} · noch ${n.fehlt}` : `${tsd(l.xp)} XP`}</span></div><span class="lvl-pf">›</span></button>`; })() : ''}
    <div class="menu gruppe" style="margin-top:10px"><button class="mp" data-act="karriere">${ICON.pokal}<span>${karriereAn() && !ich.ohneLevel ? 'Level, Meilensteine &amp; Statistik' : 'Alle Teams &amp; Saisons'}<small>${karriereAn() && !ich.ohneLevel ? 'dein Fortschritt über alle Teams und Saisons: Level, Meilensteine, Treue, Sammlung und alle Zahlen' : 'deine Trainings, Spiele, MVPs und Abzeichen in allen Teams und Saisons'}</small></span></button></div>
    <h3 class="sub">Konto</h3>
    <div class="menu gruppe">
      <button class="mp gefahr" data-act="konto-weg">${ICON.raus}<span>Konto löschen</span></button>
    </div>
    <p class="hint">Angemeldet als ${esc(S.email || '')}</p>
    <p class="hint">Benachrichtigungen, Kalender-Abo, Sprache und Abmelden findest du im Menü.</p>`);
  nfEigen = null; notfallLaden();
}
// ---------- Notfallkontakte ----------
// teams/{t}/notfall/{mid} { k: [{ name, bez, tel }] (höchstens 2), hinweis, stand }. Lesen dürfen laut Regeln nur die Person selbst
// und wer im Team Trainer-Rechte hat (oder Admin), nie die Mitspieler. Die Person trägt sie in „Mein Profil“ ein, sie gelten in allen ihren Teams.
const telLink = t => 'tel:' + String(t).replace(/[^0-9+]/g, '');
const TEL_OK = /^[0-9+ /()-]{3,30}$/;
let nfEigen = null; // { teams: [{ t, mid }], d }
const NF_KLAPP = '<details class="pmehr nfk" id="nfk"><summary><span>🚑 Notfallkontakte <span class="hint" id="nf-st"></span></span><span class="kp">▾</span></summary><div id="nf-in"><p class="hint">Wird geladen …</p></div></details>';
function nfNachZeichnen(auf) { const d = $('#nfk'); if (!d) return; if (auf) d.open = true; if (nfEigen) notfallForm(); else notfallLaden(); }
async function nfTeams() {
  const ts = await fb.fs.getDocs(fb.fs.collection(fb.db, 'users', S.email, 'teams'));
  const l = ts.docs.filter(d => d.data().mitglied).map(d => ({ t: d.id, mid: d.data().mitglied }));
  if (S.team && S.me && !l.some(x => x.t === TEAM)) l.unshift({ t: TEAM, mid: S.me });
  return l.sort((a, b) => (b.t === TEAM) - (a.t === TEAM));
}
async function notfallLaden() {
  const box = $('#nf-in'); if (!box) return;
  try {
    const teams = await nfTeams();
    if (!teams.length) { box.innerHTML = '<p class="hint">Du bist noch in keinem Team im Kader eingetragen.</p>'; return; }
    const d = await fb.fs.getDoc(fb.fs.doc(fb.db, 'teams', teams[0].t, 'notfall', teams[0].mid));
    nfEigen = { teams, d: d.exists() ? d.data() : null };
    if ($('#nf-in')) notfallForm();
  } catch (e) { console.error(e); if ($('#nf-in')) $('#nf-in').innerHTML = `<div class="note">Konnte nicht geladen werden (${esc(e.code || e.message || e)}).</div>`; }
}
function notfallForm() {
  const d = nfEigen?.d, k = d?.k || [], st = $('#nf-st');
  if (st) st.textContent = k.length ? `· ${k.length} eingetragen` : '· noch keine';
  $('#nf-in').innerHTML = `<form id="nff" class="f">
    ${[0, 1].map(i => `<label>Name${i ? ' (2. Kontakt, optional)' : ''}<input name="n${i}" maxlength="60" value="${esc(k[i]?.name || '')}" autocomplete="off"></label>
      <label>Beziehung<input name="b${i}" maxlength="40" value="${esc(k[i]?.bez || '')}" placeholder="${i ? 'z. B. Partnerin' : 'z. B. Mutter'}" autocomplete="off"></label>
      <label class="w">Telefon<input name="t${i}" type="tel" maxlength="30" value="${esc(k[i]?.tel || '')}" autocomplete="off"></label>`).join('')}
    <label class="w">Wichtig im Notfall (optional)<textarea name="hinweis" maxlength="300" rows="2" placeholder="z. B. Allergien, Asthma, Medikamente">${esc(d?.hinweis || '')}</textarea></label>
    <p class="w hint">🔒 Sehen nur du und die Trainer deiner Teams (mit Trainer-Rechten), nicht deine Mitspieler. Freiwillig, gilt in allen deinen Teams.</p>
    <div class="w row"><button class="btn">Notfallkontakte speichern</button>${d ? '<button type="button" class="btn alt" data-act="nf-weg">Löschen</button>' : ''}</div></form>`;
}
async function notfallSpeichern(f) {
  const k = [];
  for (const i of [0, 1]) {
    const name = (f['n' + i] || '').trim().slice(0, 60), bez = (f['b' + i] || '').trim().slice(0, 40), tel = (f['t' + i] || '').trim();
    if (!name && !tel && !bez) continue;
    if (!name || !tel) return alert('Bitte zu jedem Notfallkontakt Name und Telefonnummer eintragen.');
    if (!TEL_OK.test(tel) || !/\d/.test(tel)) return alert(`Die Telefonnummer „${tel}“ ist ungültig (nur Ziffern, Leerzeichen und + / ( ) -).`);
    k.push({ name, bez, tel });
  }
  const hinweis = (f.hinweis || '').trim().slice(0, 300);
  if (!k.length && hinweis) return alert('Bitte mindestens einen Notfallkontakt mit Telefonnummer eintragen.');
  if (!k.length) return notfallLoeschen(false);
  const teams = nfEigen?.teams || await nfTeams(), b = fb.fs.writeBatch(fb.db);
  for (const x of teams) b.set(fb.fs.doc(fb.db, 'teams', x.t, 'notfall', x.mid), { k, hinweis, stand: fb.fs.serverTimestamp() });
  try { await b.commit(); nfEigen = { teams, d: { k, hinweis } }; notfallForm(); } catch (e) { fehler(e); }
}
async function notfallLoeschen(fragen = true) {
  if (fragen && !confirm('Deine Notfallkontakte in allen Teams löschen?')) return;
  const teams = nfEigen?.teams || await nfTeams(), b = fb.fs.writeBatch(fb.db);
  for (const x of teams) b.delete(fb.fs.doc(fb.db, 'teams', x.t, 'notfall', x.mid));
  try { await b.commit(); nfEigen = { teams, d: null }; if ($('#nf-in')) notfallForm(); } catch (e) { fehler(e); }
}
// Block im Spielerprofil, nur für Trainer-Rechte (die Regeln lassen sonst niemanden lesen)
async function notfallAnzeigen(mid, name, lauf) {
  let d = null;
  try { const x = await fb.fs.getDoc(fb.fs.doc(fb.db, 'teams', TEAM, 'notfall', mid)); d = x.exists() ? x.data() : null; } catch (e) { console.warn('notfall', e.code || e); return; }
  const box = $('#nfp'); if (!profilOffen(lauf) || !box) return;
  const vorname = esc(String(name).split(' ')[0]);
  const n = d?.k?.length || 0;
  box.innerHTML = `<details class="pmehr nfk nfp"><summary><span>🚑 Notfallkontakte <span class="hint">${n ? `· ${n} eingetragen${d.hinweis ? ' · ⚠️ Hinweis' : ''}` : '· keine'}</span></span><span class="kp">▾</span></summary>
    ${n ? `<div class="nf">${d.k.map(k => `<div class="k"><div><b>${esc(k.name)}</b><br><span class="hint">${[esc(k.bez), esc(k.tel)].filter(Boolean).join(' · ')}</span></div><a class="tel" href="${esc(telLink(k.tel))}">📞 Anrufen</a></div>`).join('')}
    ${d.hinweis ? `<div class="hw"><b>Wichtig im Notfall:</b> ${esc(d.hinweis)}</div>` : ''}
    <p class="hint nfh">Sehen nur ${vorname} und die Trainer.${d.stand?.toDate ? ` Zuletzt geändert ${fmtDay(d.stand.toDate().toLocaleDateString('sv-SE'))}.` : ''}</p></div>`
    : `<p class="hint nfh">${vorname} hat keinen Notfallkontakt eingetragen. Das kann nur die Person selbst (in ihrem Profil).</p>`}</details>`;
}
// ---------- Profile über Saisons und Teams ----------
// Jede Person im Kader hat ein Profil (Tipp auf den Namen im Kader): Name, Bild, Nummer, Position, Geburtstag und Zahlen je Saison.
// Rechnung in docs/profil.js. Das geöffnete Team rechnet die App selbst (immer aktuell); andere Teams der Person kommen aus
// teams/{t}/profile/{mid}, das die Cloud Function profilZeitplan jede Nacht schreibt (Mitspieler dürfen fremde Teams nicht lesen).
// Das eigene Profil rechnet die App komplett selbst (alle eigenen Teams, auch aus der Übersicht ohne Team).
// Zeilen je Saison für ein Team aus einem Kontext wie S (doc, tant, tdat, tv, aufg, …)
// Erster Tag mit irgendeiner Antwort im Team (vorher wurde WieselPlus nicht genutzt: zählt nicht in die Quote); Standardzusage zählt ab ihrem Beginn
const teamSeit = o => [...Object.values(o.tdat || {}), ...(o.doc?.stdZusage || []).map(z => z.ab)].filter(Boolean).sort()[0] || heute;
function profilZeilen(o, mid, mitglieder) {
  const ss = saisonStart(o), saisons = saisonsVon(o.doc, [erstesDatum(o.tdat || {}, o.tant, mid) || ss, altFrueh(o.doc, mid) || ss, ss].sort()[0], heute);
  const termine = mitAltTerminen(alleTermine({ ...o, trainingAb: saisons[0].ab }), o.tdat || {});
  return saisonZeilen({ doc: o.doc, termine, ant: (e, x) => antVon(o, e, x), tv: o.tv, aufg: o.aufg, mitglieder, mid, saisons, heute, jetzt: Date.now(), seit: teamSeit(o) });
}
async function karriereTeam(id, z) {
  const { fs } = fb, t = teamVon(id), mid = z.mitglied;
  const [d, tm, af, alt, rg] = await Promise.all([
    fs.getDoc(fs.doc(fb.db, 'teams', id)), fs.getDocs(fs.collection(fb.db, 'teams', id, 'termine')),
    fs.getDocs(fs.collection(fb.db, 'teams', id, 'aufgaben')).catch(() => null),
    fs.getDocs(fs.query(fs.collection(fb.db, 'teams', id, 'antworten'), fs.limit(1))).catch(() => null),
    fs.getDocs(fs.collection(fb.db, 'teams', id, 'regeln')).catch(() => null)]);
  const o = { t, doc: { mitglieder: [], trainings: [], ausfall: {}, ...(d.data() || {}) }, tant: {}, tdat: {}, tv: {}, ant: {}, aufg: {}, extras: {}, xant: {},
    spiele: (S.alleSpiele || []).filter(s => String(s.teamId) === id), offiziell: t ? offizielleTrainings(t) : [], teamName: t?.name || id };
  tm.forEach(x => { const v = x.data(); o.tant[x.id] = v.a || {}; if (v.v) o.tv[x.id] = v.v; if (v.d) o.tdat[x.id] = v.d; });
  af?.forEach(x => { o.aufg[x.id] = x.data(); });
  o.regeln = rg ? rg.docs.map(x => ({ id: x.id, ...x.data() })) : [];
  if (alt && !alt.empty) (await fs.getDocs(fs.collection(fb.db, 'teams', id, 'antworten'))).forEach(x => { o.ant[x.id] = x.data(); });
  let m = o.doc.mitglieder.find(x => x.id === mid);
  if (!m) { const b = await fs.getDoc(fs.doc(fb.db, 'teams', id, 'beitritte', mid)).catch(() => null); m = { id: mid, name: b?.data()?.name || '', rolle: b?.data()?.rolle || 'Spieler' }; o.doc.mitglieder = [...o.doc.mitglieder, m]; }
  return { id, name: o.teamName, rolle: m.rolle || 'Spieler', saisons: profilZeilen(o, mid, o.doc.mitglieder) };
}
// teams = [{id, name, rolle, saisons: [{ab, laeuft, trainings, trSoll, spiele, mvp, aufgaben, serie, abz}]}]
// aufgAlle: Aufgaben-Tabelle mit allen Saisons (eigenes Profil, Trainer); Mitspieler sehen nur die laufende Saison (David)
function saisonHtml(teams, wer, aufgAlle = true, ohneLevel = false, zu = false) {
  const alle = teams.flatMap(t => t.saisons.map(z => ({ ...z, team: t })));
  if (!alle.length) return '<div class="empty">Noch keine Zahlen.</div>';
  // übernommene Anwesenheit (altT/altTn/altS) zählt in der Anzeige mit, ohne eigenen Hinweis (David: Variante A)
  const sum = k => alle.reduce((n, z) => n + (z[k] || 0) + ({ trainings: z.altT, trSoll: z.altTn, spiele: z.altS }[k] || 0), 0), soll = sum('trSoll');
  const zahl = (n, t) => `<div><b>${n}</b><span>${t}</span></div>`;
  const jahre = [...new Set(alle.map(z => z.ab.slice(0, 4)))].sort().reverse(), nt = new Set(alle.map(z => z.team.id)).size;
  const ka = karriereAn() && !ohneLevel;
  let h = `<div class="kzahlen">${zahl(sum('trainings'), 'Trainings')}${zahl(soll ? Math.round(100 * sum('trainings') / soll) + ' %' : '–', 'Quote')}${zahl(sum('spiele'), 'Spiele')}${zahl(sum('mvp'), 'MVP')}${zahl(sum('aufgaben'), 'Aufgaben')}</div>
    ${ka ? karriereUnten(alle) : abzAlleHtml(alle)}
    ${aufgabenSpalten(aufgAlle ? alle : alle.filter(z => z.laeuft))}
    <p class="hint">Gesamt über ${nt === 1 ? (wer ? '1 Team' : 'dein Team') : `${wer ? '' : 'deine '}${nt} Teams`} und ${jahre.length === 1 ? 'eine Saison' : jahre.length + ' Saisons'}.</p>`;
  for (const j of jahre) {
    const zs = alle.filter(z => z.ab.startsWith(j));
    h += `<h3 class="sub">Saison ${esc(saisonName(zs[0].ab))}${zs.some(z => z.laeuft) ? ' · läuft' : ''}</h3>`;
    for (const z0 of zs) { const z = { ...z0, trainings: z0.trainings + (z0.altT || 0), trSoll: z0.trSoll + (z0.altTn || 0), spiele: z0.spiele + (z0.altS || 0) };
      h += `<div class="kteam"><div class="kt"><b>${esc(z.team.name)}</b>${z.team.rolle !== 'Spieler' ? ` <span class="hint">· ${esc(z.team.rolle)}</span>` : ''}<span class="hint">ab ${fmtDay(z.ab)}</span></div>
      <div class="kw">${[`🏀 ${z.trainings}${z.trSoll ? ` von ${z.trSoll} Trainings (${Math.round(100 * z.trainings / z.trSoll)} %)` : ' Trainings'}`, `🏆 ${z.spiele} Spiele`, z.mvp ? `🏅 ${z.mvp}× MVP` : '', z.aufgaben ? `🤝 ${z.aufgaben} Aufgaben` : '', z.serie >= 3 ? `🔥 ${z.serie} in Folge (Rekord)` : ''].filter(Boolean).join(' · ')}</div>
      ${z.abz?.length ? `<div class="abzmini">${z.abz.map(a => `<span title="${esc(a.name)}">${esc(a.icon)}</span>`).join('')}</div>` : ''}</div>`; }
  }
  if (!ka) return h;
  return karriereHtml(alle, zu) + (zu ? `<details class="pmehr"><summary><span>Zahlen, Meilensteine &amp; Saisons</span><span class="kp">▾</span></summary>${h}</details>` : h);
}
// Gamification über Saisons (docs/karriere.js): Level oben, darunter Meilensteine, Treue und Sammlung
const tsd = n => n.toLocaleString('de-DE');
function karriereHtml(alle, kurz = false) {
  const l = level(alle), pct = l.sperre ? 100 : Math.round(100 * (l.xp - l.ab) / (l.naechst - l.ab));
  const unten = l.sperre ? `🔒 Level ${l.n + 1} erst mit ${esc(l.sperre.text)} · noch ${l.sperre.fehlt}`
    : `${tsd(l.xp)} XP · noch ${tsd(l.naechst - l.xp)} bis Level ${l.n + 1}${l.aufgabe ? ` · dafür auch nötig: ${esc(l.aufgabe.text)}${l.aufgabe.ist >= l.aufgabe.n ? ' ✓' : ` (${l.aufgabe.ist}/${l.aufgabe.n})`}` : ''}`;
  return `<div class="lvl${kurz ? ' lvl-auf' : ''}"${kurz ? ' data-act="lvl-auf" role="button" tabindex="0"' : ''}><div class="lvl-n"><span>Level</span><b>${l.n}</b></div><div class="lvl-r"><b>${esc(l.titel)}</b><div class="meter lvm${l.sperre ? ' zu' : ''}"><i style="width:${pct}%"></i></div>
    ${kurz ? '' : `<span class="hint">${unten}</span>`}</div></div>`;
}
function karriereUnten(alle) {
  const ms = meilensteine(alle), tr = treue(alle), sa = sammlung(alle);
  let h = `<h3 class="sub">Nächste Meilensteine</h3><div class="msn">${ms.naechste.slice(0, 3).map(x => `<div class="ms"><span class="msi">${x.icon}</span><div><b>${esc(x.text)}</b> <span class="hint">· ${esc(x.zahl)}</span><div class="meter"><i style="width:${Math.round(100 * (x.ist - x.vor) / (x.ziel - x.vor))}%"></i></div><span class="hint">noch ${x.fehlt}</span></div></div>`).join('')}</div>`;
  if (ms.erreicht.length) h += `<div class="mse">${ms.erreicht.slice(0, 4).map(x => `<span class="chip">${x.icon} ${esc(x.text)} <span class="hint">${esc(x.zahl)} · ${esc(x.saison)}</span></span>`).join('')}${ms.erreicht.length > 4 ? `<span class="chip hint">+ ${ms.erreicht.length - 4} weitere</span>` : ''}</div>`;
  h += `<h3 class="sub">Treue · ${tr.saisons} ${tr.saisons === 1 ? 'Saison' : 'Saisons'} dabei${tr.seit ? ` seit ${esc(tr.seit)}` : ''}</h3><div class="abz treue">${tr.stufen.map(t => `<div class="ab${t.ok ? ' ok' : ''}"><i>${t.icon}</i><b>${esc(t.name)}</b><span>${t.n} Saisons</span>${t.ok ? `<span class="hint">erreicht ${esc(t.saison)}</span>` : `<span class="hint">${tr.saisons} / ${t.n}</span>`}</div>`).join('')}</div>`;
  if (sa.length) h += `<h3 class="sub">Abzeichen-Sammlung · ${sa.length} verschiedene</h3><div class="abz samml">${sa.map(a => `<div class="ab ok"><i>${esc(a.icon)}</i>${a.n > 1 ? `<em>${a.n}×</em>` : ''}<b>${esc(a.name)}</b><span class="hint">${a.saisons.length > 2 ? `${esc(a.saisons[0])} – ${esc(a.saisons.at(-1))}` : a.saisons.map(esc).join(', ')}</span></div>`).join('')}</div>`;
  return h;
}
// ohne Team-Option: wie bisher eine Zeile mit allen je erreichten Abzeichen
const abzAlleHtml = alle => { const m = new Map(); for (const z of alle) for (const a of z.abz || []) if (!m.has(a.name)) m.set(a.name, a); return m.size ? `<p class="abzmini kabz">${[...m.values()].map(a => `<span title="${esc(a.name)}">${esc(a.icon)}</span>`).join('')}</p>` : ''; };
// Team-Rekorde aller Zeiten (Tab Verein): alle Spieler dieses Teams, alle Saisons (nur dieses Team)
// Level je Person aus diesem Team (Abzeichen im Kader); Zwischenspeicher bis sich Daten ändern
const lvCache = { k: '', v: {} };
function levelVon(mid) {
  const k = `${heute}|${S.geladen.size}|${Object.keys(S.tant || {}).length}|${Object.keys(S.aufg || {}).length}`;
  if (lvCache.k !== k) lvCache.v = {}, lvCache.k = k;
  return lvCache.v[mid] ??= level(profilZeilen(S, mid, aktive()));
}
const hlCache = { k: '', v: null };
function legende() {
  const k = `${heute}|${S.geladen.size}|${Object.keys(S.tant || {}).length}|${aktive().filter(m => m.ohneLevel).map(m => m.id).join()}`;
  if (hlCache.k !== k) { const sp = aktive().filter(m => m.rolle === 'Spieler' && !m.ohneLevel); hlCache.v = hallenLegende(alleTermine().filter(e => e.typ === 'training' && !e.abgesagt), sp, (ev, mid) => ant(ev, mid)?.status === 'y', heute); hlCache.k = k; }
  return hlCache.v;
}
function rekordeBlock() {
  const ps = alleMitglieder().filter(m => (m.rolle || 'Spieler') === 'Spieler' && !m.ohneLevel).map(m => ({ m, zeilen: profilZeilen(S, m.id, aktive().some(x => x.id === m.id) ? aktive() : [...aktive(), m]) }));
  const r = teamRekorde(ps), hl = legende(); if (!r.length && !hl.max) return '';
  const hlH = hl.max ? `<div class="hlk"><span class="hlc">👑</span><div><span class="hint">Hallen-Legende · meiste Trainings der letzten 90 Tage</span><br><b>${hl.wer.map(m => esc(m.name)).join(' & ')}</b> <span class="hint">· ${hl.max} von ${hl.von}</span>
    ${hl.zweiter ? `<br><span class="hint">Verfolger: ${esc(hl.zweiter.m.name)} mit ${hl.zweiter.n} – der Titel wandert weiter</span>` : ''}</div></div>` : '';
  return `<h2 class="day">Rekorde aller Zeiten</h2>${hlH}<div class="rang rek">${r.map(x => `<div class="rz${x.m.id === S.me ? ' ich' : ''}"><span class="rki">${x.icon}</span><span class="nm"><span class="hint">${esc(x.titel)}</span><br><span class="mit">${pb(x.m.id, x.m.name)}${esc(x.m.name)}</span></span><span class="rkw"><b>${esc(x.wert)}</b>${x.saison ? `<span class="hint">${esc(x.saison)}</span>` : ''}</span></div>`).join('')}</div>`;
}
// Erledigte Aufgaben im Profil: Zeilen = Aufgabenarten, je Saison eine Spalte (Teams einer Saison zusammengezählt), dazu Gesamt
function aufgabenSpalten(alle) {
  const sp = [...new Set(alle.map(z => saisonName(z.ab)))].sort().reverse(), w = {}, ges = {};
  for (const z of alle) for (const x of z.aufgabenArt || []) { const s = saisonName(z.ab); (w[x.t] ||= {})[s] = (w[x.t][s] || 0) + x.n; ges[x.t] = (ges[x.t] || 0) + x.n; }
  const arten = Object.keys(ges).sort((a, b) => ges[b] - ges[a] || a.localeCompare(b, 'de'));
  if (!arten.length) return '';
  const mitGes = sp.length > 1, spalten = sp.filter(s => arten.some(t => w[t][s]));
  return `<h3 class="sub">Erledigte Aufgaben</h3><div class="scroll"><table class="aufgerl prof"><tr><th>Aufgabe</th>${spalten.map(s => `<th class="z">${esc(s)}</th>`).join('')}${mitGes ? '<th class="z">Gesamt</th>' : ''}</tr>
    ${arten.map(t => `<tr><td>${esc(t)}</td>${spalten.map(s => `<td class="z">${w[t][s] || '<span class="hint">–</span>'}</td>`).join('')}${mitGes ? `<td class="z"><b>${ges[t]}</b></td>` : ''}</tr>`).join('')}</table></div>`;
}
// Eigenes Profil über alle eigenen Teams (auch aus der Übersicht)
// Dialog noch derselbe? (Titel wird bei Englisch übersetzt, deshalb eine eigene Kennung)
let profilLauf = 0;
const profilOffen = n => n === profilLauf && dlg.open && dlg.dataset.profil === String(n);
const zeigeProfil = (titel, body, n) => { zeige(titel, body); dlg.dataset.profil = String(n); };
async function dKarriere(titel = 'Alle Teams & Saisons', kopf = '') {
  const lauf = ++profilLauf;
  // Notfallkontakte im eigenen Profil (ausklappbar): beim Neuzeichnen offen lassen und Formular wieder einsetzen
  const zp = (b, l) => { const auf = $('#nfk')?.open; zeigeProfil(titel, b, l); nfNachZeichnen(auf); };
  zp(kopf + '<p class="hint">Wird geladen …</p>', lauf);
  try {
    const ts = await fb.fs.getDocs(fb.fs.collection(fb.db, 'users', S.email, 'teams'));
    const teams = (await Promise.all(ts.docs.filter(d => d.data().mitglied && teamVon(d.id)).map(d =>
      (d.id === TEAM && S.me === d.data().mitglied ? Promise.resolve({ id: TEAM, name: S.team.name, rolle: alleMitglieder().find(m => m.id === S.me)?.rolle || 'Spieler', saisons: profilZeilen(S, S.me, aktive()) }) : karriereTeam(d.id, d.data()))
        .catch(e => { console.warn(d.id, e.code || e); return null; })))).filter(Boolean);
    if (!profilOffen(lauf)) return;
    if (!teams.length) return zp(kopf + '<div class="empty">Du bist noch in keinem Team im Kader eingetragen.</div>', lauf);
    zp(kopf + saisonHtml(teams, false, true, !!alleMitglieder().find(m => m.id === S.me)?.ohneLevel, !!kopf) + '<p class="hint">Andere sehen in deinem Profil dieselben Zahlen (Stand der letzten Nacht für Teams außerhalb ihres eigenen), die erledigten Aufgaben nur aus der laufenden Saison.</p>');
  } catch (e) { console.error(e); if (profilOffen(lauf)) zp(kopf + `<div class="note">Konnte nicht geladen werden (${esc(e.code || e.message || e)}).</div>`, lauf); }
}
// Profil einer Person im Kader (für alle im Team)
async function dPerson(mid) {
  const m = alleMitglieder().find(x => x.id === mid); if (!m) return;
  let kopf = `<div class="wer">${pb(mid, m.name, 'gross')}<div><b>${esc(m.name)}</b>${m.nr ? ` <span class="hint">#${esc(m.nr)}</span>` : ''}<br><span class="hint">${[esc(m.rolle || 'Spieler'), m.pos ? POSITIONEN[m.pos] || esc(m.pos) : '', m.geb ? '🎂 ' + gebText(m.geb) : '', m.inaktiv ? 'inaktiv' : ''].filter(Boolean).join(' · ')}</span></div></div>
    ${S.admin || mid === S.me ? `<div class="row" style="margin:8px 0">${mid === S.me ? '<button class="btn alt small" data-act="profil">Mein Profil bearbeiten</button>' : ''}${S.admin ? `<button class="btn alt small" data-dm="${esc(mid)}">Im Kader bearbeiten</button>` : ''}</div>` : ''}`;
  if (karriereAn() && (m.rolle || 'Spieler') === 'Spieler' && !m.inaktiv) { const e = erfolge(mid), ok = e.abz.filter(a => a.ok), ich = mid === S.me; kopf += `<h3 class="sub">Abzeichen diese Saison</h3><${ich ? 'a href="#erfolge" data-act="zu-erfolge"' : 'div'} class="profErf">${ok.length ? `<span class="abzmini">${ok.map(a => `<span title="${esc(a.name)}">${esc(a.icon)}</span>`).join('')}</span>` : '<span>noch keine Abzeichen</span>'}<span class="hint">${ok.length} von ${e.abz.length}${e.serie ? ` · 🔥 ${e.serie} in Folge` : ''}${ich ? ' ›' : ''}</span></${ich ? 'a' : 'div'}>`; }
  if (mid === S.me) { nfEigen = null; return dKarriere('Profil', kopf + NF_KLAPP); }
  const hier = { id: TEAM, name: S.team.name, rolle: m.rolle || 'Spieler', saisons: profilZeilen(S, mid, aktive().some(x => x.id === mid) ? aktive() : [...aktive(), m]) };
  const lauf = ++profilLauf;
  zeigeProfil('Profil', kopf + (S.admin ? '<div id="nfp"></div>' : '') + '<div id="pstat">' + saisonHtml([hier], true, S.admin, !!m.ohneLevel, true) + '</div>', lauf);
  if (S.admin) notfallAnzeigen(mid, m.name, lauf);
  // andere Teams derselben Person: vom Server (nachts gerechnet)
  const d = await fb.fs.getDoc(fb.fs.doc(fb.db, 'teams', TEAM, 'profile', mid)).catch(() => null);
  const andere = (d?.data()?.teams || []).filter(t => String(t.id) !== TEAM && t.saisons?.length);
  if (andere.length && profilOffen(lauf) && $('#pstat')) { const auf = $('#pstat .pmehr')?.open; $('#pstat').innerHTML = saisonHtml([hier, ...andere], true, S.admin, !!m.ohneLevel, true); if (auf && $('#pstat .pmehr')) $('#pstat .pmehr').open = true; }
}
// Konto löschen: eigene Profildaten, Teamzugänge, Push auf diesem Gerät und das Login. Der Kadereintrag bleibt beim Team (Trainer kann ihn entfernen).
async function kontoLoeschen() {
  if (!confirm('Konto wirklich löschen? Du verlässt damit alle deine Teams und kannst dich mit diesem Login nicht mehr anmelden. Deine bisherigen Zu- und Absagen bleiben in der Team-Statistik.')) return;
  const { doc, getDocs, collection, deleteDoc } = fb.fs, ts = await getDocs(collection(fb.db, 'users', S.email, 'teams'));
  try { await pushAus?.(); } catch (e) {}
  for (const d of ts.docs) {
    const mid = d.data().mitglied;
    if (mid) for (const c of ['namen', 'bilder', 'notfall']) await deleteDoc(doc(fb.db, 'teams', d.id, c, mid)).catch(() => {});
    await deleteDoc(doc(fb.db, 'teams', d.id, 'zugang', S.email)).catch(() => {});
    await deleteDoc(d.ref).catch(() => {});
  }
  try { await fb.auth.deleteUser(fb.authObj.currentUser); }
  catch (e) { alert(e.code === 'auth/requires-recent-login' ? 'Deine Team-Daten sind gelöscht. Zum Löschen des Logins melde dich bitte einmal neu an und tippe dann nochmal auf „Konto löschen“.' : 'Das Login konnte nicht gelöscht werden: ' + (e.code || e.message)); return fb.auth.signOut(fb.authObj); }
  dlg.close(); alert('Dein Konto ist gelöscht.'); location.href = './';
}
// Admins (alle Teams) verwalten – nur für Admins; sich selbst kann man nicht entfernen
async function dAdmins() {
  let liste = [];
  try { liste = (await fb.fs.getDocs(fb.fs.collection(fb.db, 'admins'))).docs.map(d => ({ id: d.id, ...d.data() })); }
  catch (e) { return zeige('Admins', '<div class="note">Die Admin-Liste kann erst gelesen werden, wenn die neuen Firestore-Regeln in Firebase eingefügt sind.</div>'); }
  zeige('Admins verwalten', `<p class="hint">Admins sehen und bearbeiten alle Teams. Für ein einzelnes Team reicht es, die Person dort im Kader mit Trainer-Rechten einzutragen (oder per Trainer-Link).</p>
    ${liste.map(x => `<div class="row"><span class="nm"><b>${esc(x.name || x.id)}</b>${x.name ? `<br><span class="hint">${esc(x.id)}</span>` : ''}</span>${x.id === S.email ? '<span class="hint">du</span>' : `<button class="btn alt small" data-admin-weg="${esc(x.id)}">Entfernen</button>`}</div>`).join('')}
    <form id="adf" class="f" style="margin-top:12px"><label class="w">Login-E-Mail<input name="email" type="email" required placeholder="name@gmail.com"></label>
      <label class="w">Name (optional)<input name="name" maxlength="60"></label><div class="w"><button class="btn">Als Admin hinzufügen</button></div></form>`);
}
const gueltig = e => e.aktiv && e.ablauf?.toMillis?.() > Date.now();
function dEinladung() {
  const alle = S.einladungen.filter(gueltig).sort((a, b) => b.ablauf.toMillis() - a.ablauf.toMillis());
  const akt = alle.filter(e => (e.rolle || 'mitglied') === 'mitglied'), tr = alle.filter(e => e.rolle === 'trainer');
  const fmt = e => e.ablauf.toDate().toLocaleDateString(LOCALE());
  zeige('Einladungslink', `<div id="einl">
    <p class="hint">Wer den Link öffnet, meldet sich an (Google oder E-Mail), gibt seinen Namen ein und steht dann als Spieler im Kader von <b>${esc(S.team.name)}</b>.
    Der Link gibt keine Trainerrechte und gilt nur für dieses Team.</p>
    ${akt.map(e => `<div class="grp"><h3>Gültig bis ${fmt(e)}</h3>
      <input class="linkfeld" readonly value="${esc(linkVon(e.code))}" onclick="this.select()">
      <p class="mine" style="margin:6px 0 0">
        <button data-act="link-kopieren" data-url="${esc(linkVon(e.code))}">Link kopieren</button>
        <a class="btn alt small" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`Melde dich bei WieselPlus für ${S.team.name} an: ${linkVon(e.code)}`)}">Per WhatsApp teilen</a>
        <button data-act="link-aus" data-code="${esc(e.code)}">Deaktivieren</button></p></div>`).join('') || '<p>Gerade gibt es keinen gültigen Link.</p>'}
    <div class="grp"><h3>Neuen Link erzeugen</h3>
      <p class="mine" style="margin:0"><button data-act="link-neu" data-tage="7">7 Tage gültig</button><button data-act="link-neu" data-tage="30">30 Tage gültig</button></p>
      <p class="hint">Ein neuer Link ersetzt die alten. Wer schon beigetreten ist, bleibt im Team.</p></div>
    <h3>Trainer einladen</h3>
    <p class="hint">Gibt Trainer-Rechte für ${esc(S.team.name)}. Gilt 48 Stunden und nur für eine Person: Nach dem ersten Beitritt ist der Link verbraucht.</p>
    ${tr.map(e => `<div class="grp"><h3>Trainer-Link, gültig bis ${fmt(e)}</h3>
      <input class="linkfeld" readonly value="${esc(linkVon(e.code, 'trainer'))}" onclick="this.select()">
      <p class="mine" style="margin:6px 0 0"><button data-act="link-kopieren" data-url="${esc(linkVon(e.code, 'trainer'))}">Link kopieren</button>
        <a class="btn alt small" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(`Du bist als Trainer bei WieselPlus für ${S.team.name} eingeladen: ${linkVon(e.code, 'trainer')}`)}">Per WhatsApp teilen</a>
        <button data-act="link-aus" data-code="${esc(e.code)}">Deaktivieren</button></p></div>`).join('')}
    <p class="mine" style="margin:0"><button data-act="link-neu" data-tage="2" data-rolle="trainer">Trainer-Link erzeugen</button></p></div>`);
}
async function neueEinladung(tage, rolle = 'mitglied') {
  const { doc, writeBatch, Timestamp, serverTimestamp } = fb.fs, b = writeBatch(fb.db);
  // 12 Zeichen aus 62 (A–Z, a–z, 0–9) ≈ 71 Bit Zufall, ohne Modulo-Verzerrung (Bytes ≥ 248 werden verworfen)
  const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'; let code = '';
  while (code.length < 12) for (const x of crypto.getRandomValues(new Uint8Array(16))) if (x < 248 && code.length < 12) code += ABC[x % 62];
  for (const e of S.einladungen.filter(gueltig).filter(e => (e.rolle || 'mitglied') === rolle)) b.update(doc(fb.db, 'teams', TEAM, 'einladungen', e.code), { aktiv: false });
  b.set(doc(fb.db, 'teams', TEAM, 'einladungen', code), { aktiv: true, ablauf: Timestamp.fromMillis(Date.now() + tage * 864e5), erstellt: serverTimestamp(), von: S.email, ...(rolle === 'trainer' ? { rolle } : {}) });
  await b.commit();
}
function showBeitritt(user, msg = '') {
  zeigeBereich('app'); $('#nav').hidden = true;
  const alsTrainer = QS.get('als') === 'trainer';
  $('#app').innerHTML = `<div class="login"><h2>${esc(S.team.name)} beitreten${alsTrainer ? ' (Trainer)' : ''}</h2>
    <p>Du wurdest ${alsTrainer ? 'als <b>Trainer</b> ' : ''}zu <b>${esc(S.team.name)}</b> eingeladen. Angemeldet als <b>${esc(S.email)}</b>.</p>
    <form id="bf" class="f"><label class="w">Dein Name<input name="name" required value="${esc(user.displayName || '')}" autocomplete="name"></label>
    <label class="w">Trikotnummer (optional)<input name="nr" inputmode="numeric"></label>
    <div class="w err">${esc(msg)}</div>
    <div class="w"><button>Beitreten</button></div></form></div>`;
  $('#bf').addEventListener('submit', async e => {
    e.preventDefault(); e.stopPropagation();
    const f = Object.fromEntries(new FormData(e.target)), name = f.name.trim().slice(0, 60), nr = f.nr.trim().slice(0, 3);
    const { doc, writeBatch } = fb.fs, b = writeBatch(fb.db), mid = 'link-' + user.uid, code = QS.get('einladung');
    const rolle = alsTrainer ? 'trainer' : 'mitglied';
    b.set(doc(fb.db, 'teams', TEAM, 'zugang', S.email), { email: S.email, rolle, mitglied: mid, einladung: code });
    const beitritt = { name, nr, ...(alsTrainer ? { rolle: 'Trainer' } : {}) };
    b.set(doc(fb.db, 'teams', TEAM, 'beitritte', mid), { ...beitritt, seit: heute });
    b.set(doc(fb.db, 'users', S.email, 'teams', TEAM), { rolle, mitglied: mid });
    if (alsTrainer) b.update(doc(fb.db, 'teams', TEAM, 'einladungen', code), { aktiv: false, genutzt: S.email });
    try {
      // „Im Team seit“ heute; mit älteren Firestore-Regeln (ohne Feld seit) ohne Datum noch einmal
      await b.commit().catch(async err => {
        if (err.code !== 'permission-denied') throw err;
        const c = writeBatch(fb.db);
        c.set(doc(fb.db, 'teams', TEAM, 'zugang', S.email), { email: S.email, rolle, mitglied: mid, einladung: code });
        c.set(doc(fb.db, 'teams', TEAM, 'beitritte', mid), beitritt);
        c.set(doc(fb.db, 'users', S.email, 'teams', TEAM), { rolle, mitglied: mid });
        if (alsTrainer) c.update(doc(fb.db, 'teams', TEAM, 'einladungen', code), { aktiv: false, genutzt: S.email });
        await c.commit();
      });
      localStorage.removeItem('wp-einladung');
      QS.delete('einladung'); QS.delete('als'); history.replaceState(null, '', '?' + QS.toString());
      angemeldet(user);
    } catch (err) {
      console.error(err);
      showBeitritt(user, err.code === 'permission-denied' ? 'Dieser Einladungslink ist abgelaufen oder wurde deaktiviert. Bitte den Trainer um einen neuen.' : `Fehler (${err.code || err.message}).`);
    }
  }, true);
}

// ---------- Daten ----------
async function angemeldet(user) {
  if (!QS.get('einladung')) {
    try {
      const o = JSON.parse(localStorage.getItem('wp-einladung') || 'null'); localStorage.removeItem('wp-einladung');
      if (o?.bis > Date.now() && /^[a-z0-9-]+$/.test(o.team) && /^[A-Za-z0-9]{8,64}$/.test(o.einladung)) {
        const q = new URLSearchParams({ team: o.team, einladung: o.einladung }); if (o.als === 'trainer') q.set('als', 'trainer');
        return location.replace('./?' + q);
      }
    } catch { /* nichts gemerkt */ }
  }
  fb.unsubs.forEach(u => u()); fb.unsubs = [];
  S.email = (user.email || '').toLowerCase();
  setTimeout(() => pushAuffrischen(), 4000);
  $('#stand').innerHTML = `<button class="ich-knopf" data-act="menu" aria-label="Menü"><span class="ava" id="ava"></span><span id="wer"></span></button>`;
  const { fs } = fb;
  // Admin-Prüfung mit Diagnose: Fehler = Firestore-Regeln fehlen/alt, „nicht vorhanden“ = kein admins-Dokument für genau diese Adresse
  S.diagnose = '';
  const adminCheck = fs.getDoc(fs.doc(fb.db, 'admins', S.email)).then(d => { S.istAdmin = d.exists(); S.adminGeprueft = true; })
    .catch(e => { console.error('Admin-Prüfung', e); S.diagnose = e.code || e.message; });
  if (!S.team) return adminCheck.then(uebersichtAbo);
  // Einladungslink: wer noch nicht im Team ist, sieht zuerst „Beitreten“
  if (QS.get('einladung')) {
    const z = await fs.getDoc(fs.doc(fb.db, 'teams', TEAM, 'zugang', S.email)).catch(() => null);
    if (!z?.exists()) return showBeitritt(user);
    localStorage.removeItem('wp-einladung');
    QS.delete('einladung'); history.replaceState(null, '', '?' + QS.toString() + location.hash);
  }
  adminCheck.then(() => { if (!$('#nav').hidden) render(); });
  zeigeBereich('app');
  const keinZugang = e => {
    console.error(e);
    $('#nav').hidden = true;
    $('#app').innerHTML = e.code === 'permission-denied'
      ? `<div class="empty">Du bist mit <b>${esc(S.email)}</b> angemeldet, hast aber noch keinen Zugang zu ${esc(S.team.name)}.<br>Bitte deinen Trainer, genau diese Adresse bei dir im Kader einzutragen.<br><br><a href="./?wahl">Meine Teams</a></div>`
      : `<div class="empty">Daten konnten nicht geladen werden (${esc(e.code || e.message)}).</div>`;
  };
  fb.unsubs.push(fs.onSnapshot(fs.doc(fb.db, 'teams', TEAM), d => {
    S.doc = { mitglieder: [], trainings: [], ausfall: {}, ...(d.data() || {}), geladen: true };
    neuZeichnen();
  }, keinZugang));
  // Eigener Zugang (darf jeder lesen); die ganze Liste mit E-Mail-Adressen nur Trainer/Admin
  // Extras je nach Rolle abonnieren; neu starten, wenn sich Rolle oder Mitglieds-ID ändert
  let xKey = null, xStop = null;
  const extrasStart = () => {
    const z = S.zug[S.email], tr = S.istAdmin || z?.rolle === 'trainer', k = `${tr}|${z?.mitglied || ''}`;
    if (k === xKey || (!z && !S.istAdmin)) return;
    xKey = k; xStop?.();
    S.xTrainer = tr;
    xStop = extrasAbo(S, TEAM, tr, z?.mitglied, () => { neuZeichnen(); aufgAufraeumen(); });
  };
  fb.unsubs.push(() => { xStop?.(); xKey = null; });
  adminCheck.then(extrasStart);
  // Kasse: Trainer/Kassenwart alle Buchungen, alle anderen nur die eigenen (mehr erlauben die Regeln nicht)
  let kKey = null, kStop = null; S.kasseWunsch = false; S.kasseGeladen = false; S.kasse = {};
  // erst laden, wenn jemand den Tab Verein (oder die Kasse) öffnet: spart beim Öffnen des Teams alle Buchungen
  const kasseStart = () => {
    if (!S.kasseWunsch) return;
    const z = S.zug[S.email], kw = S.istAdmin || z?.rolle === 'trainer' || z?.kasse === true, k = `${kw}|${z?.mitglied || ''}`;
    if (k === kKey || (!z && !S.istAdmin)) return;
    kKey = k; kStop?.();
    const col = fs.collection(fb.db, 'teams', TEAM, 'kasse');
    if (!kw && !z?.mitglied) { S.kasse = {}; kStop = null; return; }
    kStop = fs.onSnapshot(kw ? col : fs.query(col, fs.where('mid', '==', z.mitglied)), snap => {
      S.kasse = {}; snap.forEach(d => { S.kasse[d.id] = d.data(); }); S.kasseGeladen = true;
      neuZeichnen();
    }, e => console.warn('Kasse', e.code));
  };
  fb.unsubs.push(() => { kStop?.(); kKey = null; });
  S.kasseStart = () => { if (!S.kasseWunsch) { S.kasseWunsch = true; adminCheck.then(kasseStart); } };
  adminCheck.then(kasseStart);
  fb.unsubs.push(fs.onSnapshot(fs.collection(fb.db, 'teams', TEAM, 'aufgaben'), snap => {
    S.aufg = {}; snap.forEach(d => { S.aufg[d.id] = d.data(); }); S.geladen.add('aufg');
    neuZeichnen(); aufgAufraeumen();
  }, e => console.warn('Aufgaben', e.code)));
  fb.unsubs.push(fs.onSnapshot(fs.collection(fb.db, 'teams', TEAM, 'bilder'), snap => {
    S.bilder = {}; snap.forEach(d => { S.bilder[d.id] = d.data(); }); S.geladen.add('bilder');
    profilUebernehmen().then(googleFotoUebernehmen);
    neuZeichnen();
  }, e => console.warn('Bilder', e.code)));
  fb.unsubs.push(fs.onSnapshot(fs.doc(fb.db, 'teams', TEAM, 'kassenkonfig', 'main'), d => { S.kkonf = d.data() || {}; neuZeichnen(); }, e => console.warn('Kassenkonfig', e.code)));
  let zugFertig; const zugGeladen = new Promise(r => { zugFertig = r; });
  fb.unsubs.push(fs.onSnapshot(fs.doc(fb.db, 'teams', TEAM, 'zugang', S.email), d => {
    if (d.exists()) S.zug[S.email] = d.data(); else delete S.zug[S.email];
    zugFertig();
    extrasStart(); kasseStart();
    neuZeichnen();
  }, keinZugang));
  fb.unsubs.push(fs.onSnapshot(fs.collection(fb.db, 'teams', TEAM, 'zugang'), snap => {
    const eigen = S.zug[S.email];
    S.zug = {}; snap.forEach(d => { S.zug[d.id] = d.data(); });
    if (eigen && !S.zug[S.email]) S.zug[S.email] = eigen;
    neuZeichnen();
  }, () => { /* kein Trainer: Liste nicht lesbar, ist so gewollt */ }));
  // Einladungsmails (nur Trainer lesbar)
  fb.unsubs.push(fs.onSnapshot(fs.collection(fb.db, 'teams', TEAM, 'einlademails'), snap => {
    S.mails = {}; snap.forEach(d => { S.mails[d.id] = d.data(); });
    neuZeichnen();
  }, () => { S.mails = {}; }));
  fb.unsubs.push(fs.onSnapshot(fs.collection(fb.db, 'teams', TEAM, 'termine'), snap => {
    S.tant = {}; S.tv = {}; S.tdat = {}; S.tg = {}; snap.forEach(d => { S.tant[d.id] = d.data().a || {}; if (d.data().v) S.tv[d.id] = d.data().v; if (d.data().d) S.tdat[d.id] = d.data().d; if (d.data().g) S.tg[d.id] = d.data().g; }); S.geladen.add('termine');
    neuZeichnen();
  }, keinZugang));
  fb.unsubs.push(fs.onSnapshot(fs.collection(fb.db, 'teams', TEAM, 'regeln'), snap => {
    S.regeln = snap.docs.map(d => ({ id: d.id, ...d.data() })); neuZeichnen();
  }, e => console.warn('Regeln', e.code)));
  // alte Einzel-Antworten: 1 Lesezugriff zur Prüfung; Trainer überführen sie, alle anderen lesen sie bis dahin mit
  fs.getDocs(fs.query(fs.collection(fb.db, 'teams', TEAM, 'antworten'), fs.limit(1))).then(async snap => {
    if (snap.empty) return;
    await Promise.all([adminCheck, zugGeladen]);
    const z = S.zug[S.email];
    if (S.istAdmin || z?.rolle === 'trainer') return altUeberfuehren();
    fb.unsubs.push(fs.onSnapshot(fs.collection(fb.db, 'teams', TEAM, 'antworten'), s2 => { S.ant = {}; s2.forEach(d => { S.ant[d.id] = d.data(); }); neuZeichnen(); }, () => {}));
  }).catch(e => console.warn('Altdaten', e.code));
  fb.unsubs.push(fs.onSnapshot(fs.collection(fb.db, 'teams', TEAM, 'namen'), snap => {
    S.namen = {}; snap.forEach(d => { S.namen[d.id] = d.data(); }); S.geladen.add('namen'); neuZeichnen();
    profilUebernehmen().then(googleFotoUebernehmen);
  }, () => {}));
  fb.unsubs.push(fs.onSnapshot(fs.collection(fb.db, 'teams', TEAM, 'beitritte'), snap => {
    S.beitritte = {}; snap.forEach(d => { S.beitritte[d.id] = d.data(); });
    neuZeichnen();
  }, keinZugang));
  fb.unsubs.push(fs.onSnapshot(fs.collection(fb.db, 'teams', TEAM, 'einladungen'), snap => {
    S.einladungen = []; snap.forEach(d => S.einladungen.push({ code: d.id, ...d.data() }));
    if (dlg.open && $('#einl')) dEinladung();
  }, () => { /* nur Trainer */ }));
}

async function altUeberfuehren() {
  const { collection, getDocs, doc, writeBatch } = fb.fs, snap = await getDocs(collection(fb.db, 'teams', TEAM, 'antworten'));
  const je = {}; snap.forEach(d => { const i = d.id.lastIndexOf('__'); (je[d.id.slice(0, i)] ??= {})[d.id.slice(i + 2)] = { ...d.data() }; });
  for (const a of Object.values(je)) for (const v of Object.values(a)) delete v.anwesend;
  const refs = snap.docs.map(d => d.ref), evs = Object.entries(je);
  // in Paketen: je Termin 1 Schreibvorgang, je altes Dokument 1 Löschung (max. 500 pro Paket)
  while (evs.length || refs.length) {
    const b = writeBatch(fb.db); let n = 0;
    while (evs.length && n < 200) { const [evId, a] = evs.shift(); const neu = S.tant[evId] || {}; b.set(doc(fb.db, 'teams', TEAM, 'termine', evId), { d: datumVon(S, evId), a: { ...a, ...neu } }, { merge: true }); n++; }
    while (refs.length && n < 450) { b.delete(refs.shift()); n++; }
    await b.commit();
  }
  S.ant = {};
  console.info(`WieselPlus: ${snap.size} alte Antworten in ${Object.keys(je).length} Termin-Dokumente überführt.`);
}

const offizielleTrainings = team => (team.trainings || []).map(t => ({ ...t, id: `o${t.tag}-${t.von.replace(':', '')}-${t.halle.toLowerCase().replace(/[^a-z0-9]+/g, '')}` }));

async function start() {
  const [sp, tj] = await Promise.all([
    fetch(SPIELPLAN + 'spiele.json?t=' + Date.now()).then(r => { if (!r.ok) throw new Error('Spielplan: HTTP ' + r.status); return r.json(); }),
    fetch('data/teams.json?t=' + Date.now()).then(r => { if (!r.ok) throw new Error('Teams: HTTP ' + r.status); return r.json(); }),
  ]);
  S.teams = tj.teams;
  const wahl = (QS.get('team') || '').toLowerCase();
  S.team = S.teams.find(t => t.slug === wahl || String(t.teamId) === wahl) || null;
  S.alleSpiele = sp.spiele;
  // Kampfgericht-Einteilung (optional, vom täglichen Abruf aus dem Spielplan-Portal)
  S.kg = await fetch('data/kg.json?t=' + Date.now()).then(r => r.ok ? r.json() : {}).then(d => d.kg || {}).catch(() => ({}));
  if (S.team) {
    TEAM = String(S.team.teamId);
    S.spiele = sp.spiele.filter(s => String(s.teamId) === TEAM);
    S.quelle = S.team.quelle || '';
    S.offiziell = offizielleTrainings(S.team);
    $('#teamName').textContent = S.team.name;
    document.title = `WieselPlus ${S.team.name}`;
  }
  S.stand = `Spiele Stand ${new Date(sp.stand).toLocaleDateString(LOCALE())}`;

  if (!firebaseConfig) {
    zeigeBereich('app'); $('#nav').hidden = true;
    $('#app').innerHTML = `<div class="note">Firebase ist noch nicht eingerichtet: Konfiguration in <code>docs/firebase-config.js</code> eintragen (siehe README).</div>`;
    return;
  }
  const [{ initializeApp }, auth, fs] = await Promise.all([import(FB + 'firebase-app.js'), import(FB + 'firebase-auth.js'), import(FB + 'firebase-firestore.js')]);
  const app = initializeApp(firebaseConfig);
  // Offline-Speicher: Daten bleiben im Browser, die App startet schneller und Firestore muss weniger neu lesen
  let db;
  try { db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) }); }
  catch (e) { console.warn('Offline-Speicher nicht verfügbar', e); db = fs.getFirestore(app); }
  fb = { app, auth, fs: mitZaehler(fs), authObj: auth.getAuth(app), db, unsubs: [] };
  // Konto-E-Mails (Bestätigen, Passwort) in der App-Sprache; Firebase nimmt dann die deutsche bzw. englische Vorlage
  fb.authObj.languageCode = SPRACHE();
  auth.onAuthStateChanged(fb.authObj, async user => {
    fb.unsubs.forEach(u => u()); fb.unsubs = [];
    if (!user) { $('#stand').textContent = ''; return showLogin(); }
    localStorage.setItem('wp-angemeldet', '1');
    // Link evtl. auf einem anderen Tab/Gerät bestätigt: einmal frisch nachfragen, bevor der Bestätigen-Hinweis kommt
    if (!user.emailVerified) { try { await user.reload(); } catch { /* offline */ } }
    if (!user.emailVerified) return showVerify(user);
    // Firebase lädt beim Start das Konto neu (emailVerified = true), das gespeicherte Anmelde-Token sagt aber evtl. noch
    // „nicht bestätigt“ (bis zu 1 Std.). Die Firestore-Regeln prüfen das Token, also dann einmal frisch holen.
    try { if ((await user.getIdTokenResult()).claims.email_verified !== true) await user.getIdToken(true); } catch { /* offline */ }
    angemeldet(user);
  });
}
// ---------- Push-Benachrichtigungen ----------
// Firebase Cloud Messaging: das Gerät bekommt ein Token, das unter push/{id} {email, token, ziele:["team:mitglied"], erinnerung, ausfall, aufgaben}
// gespeichert wird (nur die Person selbst darf es lesen/schreiben). push.mjs (Cloud Function, sofort bei Änderungen und alle 20 Minuten) verschickt:
// Erinnerung ~24 h vor Terminen ohne Antwort, Ausfall-Meldungen und neu zugeteilte Aufgaben.
const VAPID = 'BJWLOVrwe4xmbTrobKfTqQ3vm_eScS2Q50tzVGctZlQujpjDQ-Awp_JNEfBc_s72CNRryHciDG3xQuY4tfhAP8c';
const PUSH_ARTEN = { erinnerung: 'Erinnerung, wenn du vor einem Termin noch nicht geantwortet oder „Vielleicht“ gesagt hast', ausfall: 'Termin fällt aus', aufgaben: 'Dir wurde eine Aufgabe zugeteilt', mvp: 'MVP-Abstimmung startet und MVP steht fest (wenn du zugesagt hattest)', abzeichen: 'Neues Abzeichen oder Preis erreicht (einmal am Tag, abends)' };
// Für welche Terminarten Erinnerungen, Ausfälle und MVP-Meldungen kommen (Aufgaben kommen immer)
const PUSH_TERMINE = { spiele: 'Spiele', training: 'Training', kg: 'Kampfgericht' };
// Nur für Trainer: Nachrichten über die Antworten im eigenen Team. „Jede Zu-/Absage“ ist standardmäßig aus, die anderen an.
const PUSH_TRAINER = { kurzAbsage: 'Kurzfristige Absage (Zeitraum legt der Trainer im Team fest)', voll: 'Extra-Termin ist voll (Höchstzahl erreicht)',
  wenige: 'Zu wenige Zusagen vor Spiel oder Training', antworten: 'Jede Zu- und Absage (nur wenn sich der Status ändert)', aufgabenFrei: 'Dienste nach der Eintragefrist noch frei' };
const pushStd = k => k !== 'antworten';
const pushArtAn = (g, k) => pushStd(k) ? g?.[k] !== false : g?.[k] === true;
const pushWahl = g => Object.fromEntries([...Object.keys(PUSH_ARTEN), ...Object.keys(PUSH_TERMINE), ...Object.keys(PUSH_TRAINER)].map(k => [k, pushArtAn(g, k)]));
const binTrainer = () => S.istAdmin || S.admin || Object.values(S.meine || {}).some(t => t.rolle === 'trainer');
const pushId = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
const istIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
async function pushGeraet() {
  const id = localStorage.getItem('wp-push-id'); if (!id) return null;
  try { const d = await fb.fs.getDoc(fb.fs.doc(fb.db, 'push', id)); return d.exists() ? { id, ...d.data() } : null; } catch { return null; }
}
async function dPush() {
  const geht = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (!geht) return zeige('Benachrichtigungen', istIOS && !istApp
    ? '<p>Auf dem iPhone gehen Benachrichtigungen nur in der installierten App: im Safari auf <b>Teilen</b> → <b>Zum Home-Bildschirm</b>, dann WieselPlus vom Home-Bildschirm öffnen und hier aktivieren.</p>'
    : '<p>Dieser Browser kann keine Benachrichtigungen empfangen.</p>');
  const g = Notification.permission === 'granted' ? await pushGeraet() : null;
  zeige('Benachrichtigungen', `${Notification.permission === 'denied' ? '<div class="note">Benachrichtigungen sind für WieselPlus im Browser blockiert. Bitte in den Browser- bzw. Handy-Einstellungen erlauben.</div>' : ''}
    <p class="hint">${g ? 'Auf diesem Gerät aktiv.' : 'Auf diesem Gerät noch aus.'} Gilt für alle deine Teams.</p>
    <form id="pushf" class="f">${Object.entries(PUSH_ARTEN).map(([k, t]) => `<label class="chk w"><input type="checkbox" name="${k}"${!g || g[k] !== false ? ' checked' : ''}> ${t}</label>`).join('')}
      <p class="w"><b>Für diese Termine</b> <span class="hint">(Erinnerung, Ausfall, MVP; Aufgaben kommen immer)</span></p>
      ${Object.entries(PUSH_TERMINE).map(([k, t]) => `<label class="chk w"><input type="checkbox" name="${k}"${!g || g[k] !== false ? ' checked' : ''}> ${t}</label>`).join('')}
      ${binTrainer() ? `<p class="w"><b>Als Trainer</b> <span class="hint">(Antworten in deinen Teams)</span></p>
      ${Object.entries(PUSH_TRAINER).map(([k, t]) => `<label class="chk w"><input type="checkbox" name="${k}"${pushArtAn(g, k) ? ' checked' : ''}> ${t}</label>`).join('')}` : ''}
      <div class="w"><button class="btn" data-act="push-an" type="button">${g ? 'Speichern' : 'Benachrichtigungen aktivieren'}</button>${g ? ' <button class="btn alt" data-act="push-aus" type="button">Auf diesem Gerät ausschalten</button>' : ''}</div></form>
    ${istIOS && !istApp ? '<p class="hint">iPhone: nur in der installierten App (Teilen → Zum Home-Bildschirm).</p>' : ''}`);
}
async function pushAn() {
  try {
    const gewaehlt = Object.fromEntries([...Object.keys(PUSH_ARTEN), ...Object.keys(PUSH_TERMINE), ...Object.keys(PUSH_TRAINER)].map(k => [k, $(`#pushf [name=${k}]`)?.checked]));
    const knopf = $('[data-act=push-an]'); if (knopf) { knopf.disabled = true; knopf.textContent = 'Wird gespeichert …'; }
    if (await Notification.requestPermission() !== 'granted') return dPush();
    // Trainer-Schalter, die nicht angezeigt werden, behalten ihren Wert
    const vorher = await pushGeraet();
    const wahl = Object.fromEntries(Object.entries(gewaehlt).map(([k, v]) => [k, v ?? pushArtAn(vorher, k)]));
    const m = await import(FB + 'firebase-messaging.js');
    const reg = await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
    const token = await m.getToken(m.getMessaging(fb.app), { vapidKey: VAPID, serviceWorkerRegistration: reg });
    if (!token) throw new Error('Kein Token erhalten');
    const id = await pushId(token);
    // Ziele: alle eigenen Teams mit Mitglieds-ID (die Action prüft sie zusätzlich gegen den Zugang)
    const ts = await fb.fs.getDocs(fb.fs.collection(fb.db, 'users', S.email, 'teams'));
    const ziele = []; ts.forEach(d => { if (d.data().mitglied) ziele.push(`${d.id}:${d.data().mitglied}`); });
    const daten = { email: S.email, token, ziele: ziele.slice(0, 30), ...wahl, sprache: SPRACHE(),
      geraet: (navigator.userAgentData?.platform || navigator.platform || '').slice(0, 40), geaendert: fb.fs.serverTimestamp() };
    // Sind die Firestore-Regeln noch ohne das Feld „abzeichen“ eingespielt, ohne dieses Feld speichern (Push kommt dann wie Standard: an)
    await fb.fs.setDoc(fb.fs.doc(fb.db, 'push', id), daten).catch(e => { if (e.code !== 'permission-denied') throw e; const { abzeichen, ...ohne } = daten; return fb.fs.setDoc(fb.fs.doc(fb.db, 'push', id), ohne); });
    const alt = localStorage.getItem('wp-push-id');
    if (alt && alt !== id) fb.fs.deleteDoc(fb.fs.doc(fb.db, 'push', alt)).catch(() => {});
    localStorage.setItem('wp-push-id', id); localStorage.setItem('wp-push-tag', heute);
    await dPush();
    $('#dlg .hint')?.insertAdjacentHTML('beforebegin', '<div class="note ok">✓ Gespeichert. Zur Probe kommt gleich eine Test-Benachrichtigung.</div>');
    reg.showNotification('WieselPlus', { body: 'Benachrichtigungen sind auf diesem Gerät aktiv ✓', icon: 'icons/ball-192.png', tag: 'wp-test' }).catch(() => {});
    if (!ziele.length) alert('Aktiviert. Du bist aber noch in keinem Team als Mitglied eingetragen, deshalb kommen noch keine Nachrichten.');
  } catch (e) {
    console.error(e);
    const k = String(e.code || e.message || e);
    alert('Benachrichtigungen konnten nicht aktiviert werden: ' + (/permission/i.test(k) ? 'keine Berechtigung in der Datenbank – die neuen Firestore-Regeln sind vermutlich noch nicht in Firebase eingefügt.' : k));
    dPush();
  }
}
async function pushAus() {
  const id = localStorage.getItem('wp-push-id');
  try { const m = await import(FB + 'firebase-messaging.js'); await m.deleteToken(m.getMessaging(fb.app)); } catch (e) { console.warn(e); }
  if (id) await fb.fs.deleteDoc(fb.fs.doc(fb.db, 'push', id)).catch(() => {});
  localStorage.removeItem('wp-push-id'); dPush();
}
// Personenkreis wählen (Extras und Spiele/Trainings/KG): „Alle im Team“ = alle angehakt, man nimmt einzelne raus;
// „Bestimmte Personen“ = keiner angehakt, man wählt einzeln. Sind am Ende alle angehakt, gilt der Termin für alle.
function kreisWahl(legende, alle, personen = []) {
  const ls = aktive(), auswahl = !alle && personen?.length, alleMinus = auswahl && personen.length * 2 > ls.length;
  const art = !auswahl || alleMinus ? 'alle' : 'auswahl', an = m => !auswahl || personen.includes(m.id);
  return `<fieldset class="w kreis"><legend>${legende}</legend>
      <div class="kreisart"><label class="chk"><input type="radio" name="kreis" value="alle"${art === 'alle' ? ' checked' : ''}> Alle im Team</label>
      <label class="chk"><input type="radio" name="kreis" value="auswahl"${art === 'auswahl' ? ' checked' : ''}> Bestimmte Personen</label></div>
      <p class="hint kreiszahl"></p>
      <div class="personen">${ls.map(m => `<label class="chk"><input type="checkbox" name="p" value="${esc(m.id)}"${an(m) ? ' checked' : ''}> ${esc(m.name)}</label>`).join('')}</div></fieldset>`;
}
function kreisZahl(fs) {
  const cb = [...fs.querySelectorAll('[name=p]')], n = cb.filter(c => c.checked).length, art = fs.querySelector('[name=kreis]:checked')?.value;
  fs.querySelector('.kreiszahl').textContent = art === 'alle' ? (n === cb.length ? `Alle ${n} eingeladen – zum Ausnehmen Haken entfernen` : `${n} von ${cb.length} eingeladen (${cb.length - n} ausgenommen)`)
    : n ? `${n} von ${cb.length} ausgewählt` : 'Noch niemand ausgewählt – Personen antippen';
}
document.addEventListener('change', ev => {
  const fs = ev.target.closest?.('fieldset.kreis'); if (!fs || !fs.querySelector('.kreiszahl')) return;
  if (ev.target.name === 'kreis') fs.querySelectorAll('[name=p]').forEach(c => c.checked = ev.target.value === 'alle');
  kreisZahl(fs);
});
const kreisAus = form => { const cb = [...form.querySelectorAll('[name=p]')], ps = cb.filter(c => c.checked).map(c => c.value);
  return ps.length === cb.length ? { alle: true, personen: [] } : { alle: false, personen: ps }; };
function dKreis(id) {
  const e = alleTermine().find(x => x.id === id); if (!e) return;
  const wahl = S.doc.kreis?.[id];
  zeige('Personenkreis', `<p class="hint">${esc(e.titel)} · ${fmtDay(e.datum)}. Wer ist eingeladen? Nur diese Personen können zu- oder absagen, werden in der Statistik gezählt und bekommen Erinnerungen.</p>
    <form id="krf" class="f"><input type="hidden" name="ev" value="${esc(id)}">
      ${kreisWahl('Wer ist eingeladen?', !wahl, wahl)}
      <div class="w"><button class="btn">Speichern</button></div></form>`);
}
// Fristen fürs Team (Regeln siehe docs/frist.js): bis wann Spieler selbst zu-/absagen bzw. sich in Aufgaben eintragen (Trainer immer)
const FRIST_OPT = [1, 2, 3, 6, 12, 24, 48, 72, 120, 168];
const WOCHENTAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
function fristFeld(k, r, training = true) {
  const art = r == null ? '' : typeof r === 'number' ? 'h' + r : r.training ? 'tr' + r.training : 'tag';
  const hs = typeof r === 'number' && !FRIST_OPT.includes(r) ? [...FRIST_OPT, r].sort((a, b) => a - b) : FRIST_OPT;
  const o = (v, t) => `<option value="${v}"${art === v ? ' selected' : ''}>${t}</option>`;
  return `<select name="${k}" data-frist>${o('', 'keine Frist')}${hs.map(h => o('h' + h, fristLabel(h))).join('')}${o('tag', 'an einem Wochentag davor …')}${training ? ['letzten', 'vorletzten', 'drittletzten'].map((w, i) => o('tr' + (i + 1), `bis zum Beginn des ${w} Trainings davor`)).join('') : ''}</select>
    <span class="fristtag"${art === 'tag' ? '' : ' hidden'}><select name="${k}-tag">${[1, 2, 3, 4, 5, 6, 0].map(d => `<option value="${d}"${r?.tag === d ? ' selected' : ''}>${WOCHENTAGE[d]}</option>`).join('')}</select><input type="time" name="${k}-zeit" value="${esc(r?.zeit || '22:00')}"></span>`;
}
const fristAus = (f, k) => { const v = f[k]; if (!v) return null; if (/^tr[1-3]$/.test(v)) return { training: Number(v.slice(2)) };
  const r = v === 'tag' ? { tag: Number(f[k + '-tag']), zeit: /^\d{2}:\d{2}$/.test(f[k + '-zeit'] || '') ? f[k + '-zeit'] : '22:00' } : Number(v.slice(1));
  return regelOk(r) ? r : null; };
const fristLabel = h => h == null ? 'keine Frist' : h < 24 ? `${h} Std. vorher` : h === 168 ? '1 Woche vorher' : `${h / 24} Tag${h === 24 ? '' : 'e'} vorher`;
function dFristen() {
  const fr = S.doc.fristen || {};
  zeige('Saisonstart, Zusagen & Fristen', `<form id="frf" class="f">
      <label>Saisonstart<input name="saison" type="date" required value="${esc(saisonStart())}"></label>
      <p class="w hint">Ab diesem Tag zählen Anwesenheitsquote, Statistik „ganze Saison“, Abzeichen, Serien, Preise und der Trend im Kader. Jedes Jahr am selben Tag beginnt automatisch die nächste Saison. Ohne eigene Einstellung gilt der 18.08. Eine Änderung gilt für die laufende und alle folgenden Saisons, abgeschlossene Saisons im Profil bleiben, wie sie waren.</p>
      <label class="chk w"><input type="checkbox" name="std"${stdAn() ? ' checked' : ''}> <b>Standardzusage fürs Training:</b> Trainings gelten als zugesagt, bis jemand absagt</label>
      <p class="w hint">Gilt ab dem Tag, an dem du sie einschaltest. Dann kommt keine Erinnerung mehr für Trainings, und Quote, Abzeichen, Serien und Preise zählen jedes Training ohne Absage als „da“ – sie sind also nur so genau, wie zuverlässig abgesagt wird. Vergangene Trainings bleiben, wie sie waren, auch wenn du sie wieder ausschaltest.</p>
      <p class="w hint" style="margin-top:8px"><b>Zusagefristen:</b> bis wann Spieler selbst zu- oder absagen können. Danach geht es nur noch über einen Trainer. Für Extra-Termine stellst du die Frist direkt am Extra ein.</p>
      <label>Trainings${fristFeld('training', fr.training ?? null, false)}</label><label>Spiele${fristFeld('spiel', fr.spiel ?? null)}</label>
      <p class="w hint">„An einem Wochentag davor“: z. B. Dienstag 22:00 – dann gilt für ein Spiel am Samstag der Dienstag derselben Woche. „Letztes / vorletztes Training davor“ richtet sich nach euren Trainingszeiten, wie sie von der Vereinsseite kommen, plus Zusatztrainings. Ausgefallene Trainings zählen nicht. Gibt es in den 4 Wochen davor nicht genug Trainings, gilt keine Frist.</p>
      <p class="w hint" style="margin-top:8px"><b>Aufgaben &amp; Dienste</b> (auch Kampfgericht): bis wann sich Spieler selbst eintragen oder austragen können. Sind danach noch Plätze frei, bekommen die Trainer eine Push-Nachricht und teilen selbst ein.</p>
      <label class="w">Eintragen bis${fristFeld('aufg', S.doc.aufgabenFrist ?? null)}</label>
      <div class="w"><button class="btn">Speichern</button></div></form>`);
}
// Trainer: Push-Einstellungen fürs Team (teams/{t}.push = {vorlauf:[h,h], mindest, texte:{art:{title,body}}}).
// Ein- und Ausschalten der Arten nur noch je Person am Gerät (push/{id}), nicht mehr für das ganze Team.
const PUSH_TEAM_ARTEN = { erinnerung: 'Erinnerung an offene Antworten und „Vielleicht“', ausfall: 'Termin fällt aus', aufgaben: 'Aufgabe zugeteilt', strafe: 'Aufgabe aus Strafe (Text)', mvp: 'MVP-Abstimmung startet', mvpErgebnis: 'MVP steht fest', aufgabenFrei: 'Dienste nach der Eintragefrist noch frei (an Trainer)',
  kurzAbsage: 'Kurzfristige Absage (an Trainer)', voll: 'Extra-Termin ist voll (an Trainer)', wenige: 'Zu wenige Zusagen (an Trainer)', antworten: 'Jede Zu-/Absage (an Trainer, die es einschalten)', abzeichen: 'Neues Abzeichen oder Preis (täglich ab 18 Uhr)' };
// teams/{t}.push.mindest {spiel|training: {n, h}}: Trainer bekommen h Std. vorher eine Nachricht, wenn weniger als n Spieler zugesagt haben
const MINDEST_H = [2, 3, 6, 12, 24, 48];
// teams/{t}.push.kurzStd: eine Absage gilt als kurzfristig, wenn sie weniger als so viele Stunden vor Beginn kommt (Standard 24)
const KURZ_H = [1, 2, 3, 4, 6, 8, 12, 24];
const mindestFeld = (k, t, r) => `<label>${t}: mindestens … Zusagen<input name="mn-${k}" type="number" min="0" max="60" value="${r?.n || 0}"></label>
  <label>${t}: prüfen<select name="mh-${k}">${MINDEST_H.map(h => `<option value="${h}"${(r?.h || 24) === h ? ' selected' : ''}>${h} Std. vorher</option>`).join('')}</select></label>`;
async function dPushTeam() {
  const P = await import('./pushtexte.js?v=7'), pe = S.doc.push || {}, vl = pe.vorlauf?.length ? pe.vorlauf : [24];
  const lang = SPRACHE(), bsp = { team: S.team.name, termin: lang === 'en' ? 'Game: Wiesel – Dragons' : 'Spiel: Wiesel – Dragons', wann: P.wann(plusTage(1), '18:00', lang), aufgabe: lang === 'en' ? 'Wash jerseys' : 'Trikots waschen', grund: lang === 'en' ? 'late' : 'zu spät', mvp: 'Jonas Becker', erfolg: lang === 'en' ? 'New badge: 🔥 On fire' : 'Neues Abzeichen: 🔥 Heiß gelaufen' };
  const bspArt = lang === 'en'
    ? { kurzAbsage: { wer: 'Jonas Becker (sick)' }, voll: { anzahl: '12' }, wenige: { anzahl: '4', mindest: '6' }, antworten: P.antwortTexte([{ name: 'Jonas Becker', status: 'n', grund: 'work' }], 'en') }
    : { kurzAbsage: { wer: 'Jonas Becker (krank)' }, voll: { anzahl: '12' }, wenige: { anzahl: '4', mindest: '6' }, antworten: P.antwortTexte([{ name: 'Jonas Becker', status: 'n', grund: 'Arbeit' }], 'de') };
  const opt = (h, sel) => [0, 1, 2, 3, 6, 12, 24, 48].map(x => `<option value="${x}"${x === sel ? ' selected' : ''}>${x ? x + ' Std. vorher' : 'keine'}</option>`).join('');
  zeige('Benachrichtigungen fürs Team', `<p class="hint">Welche Nachrichten jemand bekommt, entscheidet jede Person selbst unter „Benachrichtigungen“ im Profil-Menü. Hier legst du für ${esc(S.team.name)} nur Zeitpunkte, die Grenzen für kurzfristige Absagen und zu wenige Zusagen und eigene Texte fest.</p>
    <form id="ptf" class="f">
      <label>Erinnerung<select name="v1">${opt(0, Number(vl[vl.length - 1]))}</select></label>
      <label>zweite Erinnerung<select name="v2">${opt(0, vl.length > 1 ? Number(vl[0]) : 0)}</select></label>
      <p class="w hint" style="margin-top:8px"><b>Zu wenige Zusagen:</b> Die Trainer bekommen eine Nachricht, wenn zum gewählten Zeitpunkt weniger Spieler zugesagt haben. Trainer und Betreuer im Kader zählen nicht mit. 0 = aus.</p>
      ${mindestFeld('training', 'Training', pe.mindest?.training)}${mindestFeld('spiel', 'Spiel', pe.mindest?.spiel)}
      <p class="w hint" style="margin-top:8px"><b>Kurzfristige Absage:</b> Die Trainer bekommen eine Nachricht, wenn jemand weniger als so viele Stunden vor Beginn absagt.</p>
      <label>Kurzfristig ist eine Absage weniger als …<select name="kh">${KURZ_H.map(h => `<option value="${h}"${Number(pe.kurzStd || 24) === h ? ' selected' : ''}>${h} Std. vorher</option>`).join('')}</select></label>
      <p class="w hint">Eigene Texte (leer = Standard). Platzhalter: {team} {termin} {wann} {aufgabe} {grund} {mvp}, bei Trainer-Nachrichten auch {wer} {anzahl} {mindest}. MVP-Nachrichten gehen nur an die, die zugesagt hatten.</p>
      ${Object.entries(PUSH_TEAM_ARTEN).map(([k, t]) => { const std = P.VORLAGEN[lang][k], e = pe.texte?.[k] || {}, n = P.nachricht(k, { ...bsp, ...bspArt[k] }, lang, pe.texte || {});
        return `<fieldset class="w kreis"><legend>${t}</legend>
          <label class="w">Titel<input name="t-${k}" maxlength="80" value="${esc(e.title || '')}" placeholder="${esc(std.title)}"></label>
          <label class="w">Text<input name="b-${k}" maxlength="160" value="${esc(e.body || '')}" placeholder="${esc(std.body)}"></label>
          <div class="pushvorschau"><b>${esc(n.title)}</b><span>${esc(n.body)}</span></div></fieldset>`; }).join('')}
      <div class="w"><button class="btn">Speichern</button></div></form>`);
}
// einmal am Tag die Team-Liste des Geräts auffrischen (neue Teams, neues Token)
async function pushAuffrischen() {
  if (!localStorage.getItem('wp-push-id') || localStorage.getItem('wp-push-tag') === heute || Notification?.permission !== 'granted') return;
  const g = await pushGeraet(); if (!g) { localStorage.removeItem('wp-push-id'); return; }
  try {
    const m = await import(FB + 'firebase-messaging.js'), reg = await navigator.serviceWorker.ready;
    const token = await m.getToken(m.getMessaging(fb.app), { vapidKey: VAPID, serviceWorkerRegistration: reg });
    const ts = await fb.fs.getDocs(fb.fs.collection(fb.db, 'users', S.email, 'teams'));
    const ziele = []; ts.forEach(d => { if (d.data().mitglied) ziele.push(`${d.id}:${d.data().mitglied}`); });
    const id = await pushId(token);
    if (id !== g.id || token !== g.token || ziele.join() !== (g.ziele || []).join() || g.sprache !== SPRACHE()) {
      await fb.fs.setDoc(fb.fs.doc(fb.db, 'push', id), { email: S.email, token, ziele: ziele.slice(0, 30), sprache: SPRACHE(), ...pushWahl(g), geraet: g.geraet || '', geaendert: fb.fs.serverTimestamp() });
      if (id !== g.id) await fb.fs.deleteDoc(fb.fs.doc(fb.db, 'push', g.id)).catch(() => {});
      localStorage.setItem('wp-push-id', id);
    }
    localStorage.setItem('wp-push-tag', heute);
  } catch (e) { console.warn('Push auffrischen', e); }
}

// ---------- App-Installation (PWA) ----------
const istApp = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let installPrompt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.warn('Service Worker', e));
async function installieren() {
  if (installPrompt) { installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; return; }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  zeige('WieselPlus als App', ios
    ? `<ol class="schritte"><li>Diese Seite in <b>Safari</b> öffnen.</li><li>Unten auf das <b>Teilen-Symbol</b> (Quadrat mit Pfeil nach oben) tippen.</li><li><b>„Zum Home-Bildschirm“</b> wählen und „Hinzufügen“.</li></ol><p class="hint">Danach startet WieselPlus wie eine App vom Startbildschirm, ohne Browserleiste.</p>`
    : `<ol class="schritte"><li>Im Browser-Menü (⋮ oben rechts in Chrome) <b>„App installieren“</b> oder <b>„Zum Startbildschirm hinzufügen“</b> wählen.</li><li>Bestätigen.</li></ol><p class="hint">Am Computer geht das in Chrome oder Edge über das Installations-Symbol in der Adressleiste.</p>`);
}
document.addEventListener('click', e => { if (e.target.closest('[data-act=installieren]')) { e.preventDefault(); e.stopImmediatePropagation(); installieren(); } }, true);

// Neue Version: Eine offene App (v. a. als Symbol am Handy) lädt sonst bis zum Neustart den alten Code.
// Beim Zurückholen (und alle 30 Min.) wird index.html geprüft; steht dort eine andere team.js-Version, lädt die App neu –
// aber nie mitten in einem offenen Fenster, dann erst nach dem Schließen.
{
  const meineV = new URL(import.meta.url).searchParams.get('v');
  let neu = false, zuletzt = 0;
  const neuLaden = () => { if (neu && !document.querySelector('dialog[open]')) location.reload(); };
  const pruefen = async () => {
    if (!meineV || neu || Date.now() - zuletzt < 60e3) return neuLaden();
    zuletzt = Date.now();
    try {
      const h = await (await fetch(location.pathname + '?v-pruefen=' + Date.now(), { cache: 'no-store' })).text();
      const v = /team\.js\?v=(\d+)/.exec(h)?.[1];
      if (v && v !== meineV) { neu = true; neuLaden(); }
    } catch { /* offline: später nochmal */ }
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pruefen(); });
  setInterval(pruefen, 30 * 60e3);
  document.addEventListener('close', () => setTimeout(neuLaden, 2000), true); // Zeit für das Speichern beim Schließen
}

start().catch(e => { zeigeBereich('app'); $('#app').innerHTML = `<div class="empty">Konnte nicht laden (${esc(e.message)}).</div>`; });
