// Profil über Saisons und Teams – eine Rechnung für App (team.js) und Server (profil.mjs, Cloud Function profilZeitplan).
// Saison = vom Saisonstart des Teams (Tag/Monat, z. B. 07.07.) bis zum Tag vor demselben Datum im nächsten Jahr.
// Je Saison: zugesagte Trainings (von stattgefundenen), Spiele, MVP-Titel, erledigte Aufgaben, längste Serie, Abzeichen (nur Spieler).
// Gezählt wird nur, was vergangen ist; Abzeichen/Werte kommen aus docs/erfolge.js (dieselbe Rechnung wie im Tab Erfolge).
import { rechner, altVon, altGedeckt } from './erfolge.js?v=3';
export { altVon, altFrueh } from './erfolge.js?v=3';

const ds = d => d.toLocaleDateString('sv-SE');
const pd = s => new Date(s + 'T12:00:00');
const fuer = (e, mid) => !e.personen || e.alle !== false || e.personen.includes(mid);

export const saisonName = ab => { const j = Number(ab.slice(0, 4)); return ab.slice(5) === '01-01' ? String(j) : `${j}/${String(j + 1).slice(2)}`; };
// Saisonstarts eines Teams: teams/{t}.saisonStart (aktuell eingestellter Start, 'JJJJ-MM-TT') und saisonAlt [frühere Starts].
// Ab jedem eingetragenen Start rückt die Saison jährlich am selben Tag weiter, bis zum nächsten eingetragenen Start; vor dem
// ersten eingetragenen Start jährlich zurück. Ohne Eintrag: jährlich am 18.08. So behalten abgeschlossene Saisons ihre Grenzen,
// wenn der Trainer den Start später ändert (die App merkt sich dann den alten Start in saisonAlt).
const STD_MD = '08-18';
const gueltig = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
const tagPlus = (d, n) => new Date(new Date(d + 'T12:00:00').getTime() + n * 864e5).toLocaleDateString('sv-SE');
const plusJahr = (d, n) => { const j = Number(d.slice(0, 4)) + n, md = d.slice(5); return `${j}-${md === '02-29' ? '02-28' : md}`; };
export function saisonAnker(doc) {
  const a = [...new Set([...(doc?.saisonAlt || []), doc?.saisonStart].filter(gueltig))].sort();
  return a.length ? a : [`2000-${STD_MD}`];
}
// alle Saisons, die `von` bis `heute` berühren: [{ab, bis}] (bis = Start der nächsten Saison)
export function saisonsVon(doc, von, heute) {
  const a = saisonAnker(doc), starts = [];
  let d = a[0]; while (d > von) d = plusJahr(d, -1);
  for (;;) {
    if (d > heute) break;
    starts.push(d);
    // nächster Start: ein Jahr später – oder der nächste eingetragene Start, wenn er davor oder weniger als ein halbes Jahr danach liegt
    const naechst = plusJahr(d, 1), x = a.find(y => y > d);
    d = x && x < tagPlus(naechst, 180) ? x : naechst;
  }
  const out = starts.map((ab, k) => ({ ab, bis: starts[k + 1] || '' }));
  if (out.length) { const l = out.at(-1), n = plusJahr(l.ab, 1), x = a.find(y => y > l.ab); l.bis = x && x < tagPlus(n, 180) ? x : n; }
  return out.filter(s => s.bis > von);
}
// Start der laufenden Saison
export const aktuellerSaisonStart = (doc, heute) => saisonsVon(doc, heute, heute).at(-1)?.ab || heute;
// Beim Ändern des Saisonstarts: alter Start bleibt als Grenze erhalten, wenn er mindestens ein halbes Jahr vor dem neuen liegt
// (sonst war es eine Korrektur derselben Saison)
export function saisonAltNeu(doc, neu, bisher = '') {
  const grenze = tagPlus(neu, -180);
  return [...new Set([...(doc?.saisonAlt || []), doc?.saisonStart, bisher].filter(gueltig))].filter(d => d <= grenze).sort();
}
// Erster Tag mit eigener Antwort (datum: {evId: 'JJJJ-MM-TT'} aus termine-Dokumenten, tant: {evId: {mid: …}})
export const erstesDatum = (datum, tant, mid) => Object.entries(datum).filter(([ev]) => tant[ev]?.[mid]).map(([, d]) => d).sort()[0] || '';
// Spiele/Trainings, die es nur noch als Antwort gibt (Spielplan der Vorsaison, geänderte Trainingszeiten), mit aufnehmen
export function mitAltTerminen(termine, datum) {
  const ids = new Set(termine.map(e => e.id)), out = [...termine];
  for (const [id, d] of Object.entries(datum)) if (!ids.has(id) && /^[gt]/.test(id) && d) out.push({ id, typ: id[0] === 'g' ? 'spiel' : 'training', datum: d, von: '', titel: '' });
  return out.sort((a, b) => (a.datum + (a.von || '')).localeCompare(b.datum + (b.von || '')));
}
// Erledigte Aufgaben nach Art (Titel) zählen: [{t: 'Kampfgericht', n: 3}, …], häufigste zuerst (Objekte statt verschachtelter Listen: Firestore)
export function aufgabenJeArt(liste) {
  const z = new Map();
  for (const a of liste) { const t = String(a.titel || '').trim() || 'Aufgabe'; z.set(t, (z.get(t) || 0) + 1); }
  return [...z].map(([t, n]) => ({ t, n })).sort((a, b) => b.n - a.n || a.t.localeCompare(b.t, 'de'));
}
// c = { doc, termine (inkl. alter, sortiert), ant(evId, mid) inkl. Standardzusage, tv, aufg, mitglieder, mid, saisons, heute, jetzt,
//       seit: erster Tag mit einer Antwort im Team – Trainings davor (bevor WieselPlus genutzt wurde) zählen nicht als „stattgefunden“ }
export function saisonZeilen(c) {
  const m = c.mitglieder.find(x => x.id === c.mid), spieler = (m?.rolle || 'Spieler') === 'Spieler';
  const mitglieder = c.mitglieder.filter(x => !x.inaktiv || x.id === c.mid);
  return c.saisons.map(s => {
    const laeuft = c.heute < s.bis, bis = laeuft ? c.heute : s.bis;
    const r = rechner({ doc: c.doc, termine: c.termine.filter(e => e.datum < s.bis), ant: c.ant, tv: c.tv,
      aufg: Object.fromEntries(Object.entries(c.aufg || {}).filter(([, a]) => a.datum ? a.datum < s.bis : laeuft)), mitglieder, heute: bis,
      jetzt: laeuft ? c.jetzt : pd(s.bis).getTime(), saisonStart: s.ab });
    // übernommene Werte (altwerte) getrennt halten: angezeigt werden sie mitgezählt, Level, Meilensteine, Treue und Rekorde nehmen nur trainings/spiele (David)
    const w = r.werte(c.mid), al = w.alt, soll = c.termine.filter(e => e.typ === 'training' && !e.abgesagt && e.datum >= s.ab && e.datum >= (c.seit || '') && e.datum >= (m?.seit || '') && e.datum < bis && fuer(e, c.mid) && !altGedeckt(al, e)).length;
    const abz = spieler ? r.erfolge(c.mid).abz.filter(a => a.ok && (laeuft || a.art !== 'bereit')).map(a => ({ icon: a.icon, name: a.name })) : [];
    return { ab: s.ab, bis: s.bis, laeuft, trainings: w.trainings - al.t, trSoll: soll, spiele: w.spiele - al.s, altT: al.t, altTn: al.tn, altS: al.s, altSn: al.sn, mvp: w.mvp + w.mvpTraining, aufgaben: w.aufgaben, serie: w.serie, abz,
      aufgabenArt: aufgabenJeArt(Object.values(c.aufg || {}).filter(a => a.mid === c.mid && a.erledigt && (a.datum ? a.datum >= s.ab && a.datum < s.bis : laeuft))) };
  }).filter(x => x.laeuft || x.trainings || x.spiele || x.mvp || x.aufgaben || x.altTn || x.altSn);
}
// Trainings und Spiele eines Teams wie in der App (team.js: spielTermine/trainingTermine), für den Server
export function profilTermine(offiziell, doc, spiele, ab, bis) {
  const out = [];
  for (const s of spiele) out.push({ id: 'g' + s.id, typ: 'spiel', datum: s.datum, von: (!s.zeit || s.zeit === '23:59') ? '' : s.zeit, heimspiel: !!s.heimspiel,
    ergebnis: s.ergebnis && s.ergebnis !== '0:0' ? s.ergebnis : '', abgesagt: !!(s.abgesagt || s.verzicht) });
  for (const t of [...offiziell, ...(doc.trainings || [])]) {
    for (let d = pd(ab); ds(d) <= bis; d.setDate(d.getDate() + 1)) {
      const k = ds(d);
      if (d.getDay() !== Number(t.tag) || (t.ab && k < t.ab) || (t.bis_datum && k > t.bis_datum)) continue;
      const id = `t${t.id}_${k}`;
      out.push({ id, typ: 'training', datum: k, von: t.von, bis: t.bis, abgesagt: !!doc.ausfall?.[id] });
    }
  }
  return out.map(e => doc.kreis?.[e.id] ? { ...e, alle: false, personen: doc.kreis[e.id] } : e);
}
// Dauerhafte Absage nach Wochentag (teams/{t}/regeln/{id} {mid, tag, ab, bis?, grund}, Zeitraum-Dialog „Dauerhaft absagen“):
// Trainings an diesem Wochentag zwischen ab und bis gelten ohne eigene Antwort als Absage. App, push.mjs und profil.mjs rechnen gleich.
export const wtRegel = (regeln, mid, datum) => { const tag = new Date(datum + 'T12:00:00').getDay(); return (regeln || []).find(r => r.mid === mid && r.tag === tag && datum >= r.ab && (!r.bis || datum <= r.bis)); };
