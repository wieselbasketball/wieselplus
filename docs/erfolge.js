// Abzeichen, Team-Erfolge und Preise – eine Berechnung für App (team.js) und Server (push.mjs, Push „Neues Abzeichen“).
// Alles wird aus Zusagen, MVP-Stimmen und erledigten Aufgaben berechnet, nichts extra gespeichert.
// Abzeichen: im Team-Dokument abzeichen [{id, icon, name, art, wert, aus?}] – fehlt die Liste, gelten die Standard-Abzeichen.
// Manuelle Stände: abzManuell {abzId__mid: Anzahl, abzId__team: 1}. Preise: preise [{id, titel, art, wert}], vergeben: preiseVergeben {preisId__mid: datum}.
export const ABZ_STANDARD = [
  { id: 's5', icon: '🔥', name: 'Heiß gelaufen', art: 'serie', wert: 5 }, { id: 's10', icon: '⚡', name: 'Nicht zu stoppen', art: 'serie', wert: 10 },
  { id: 't10', icon: '🏀', name: 'Trainingsfleißig', art: 'trainings', wert: 10 }, { id: 't25', icon: '💪', name: 'Hallen-Inventar', art: 'trainings', wert: 25 },
  { id: 'g5', icon: '🏆', name: 'Matchday', art: 'spiele', wert: 5 }, { id: 'q90', icon: '🎯', name: 'Dauerbrenner', art: 'quote', wert: 90 },
  { id: 'a1', icon: '🤝', name: 'Teamplayer', art: 'aufgaben', wert: 1 }, { id: 'a5', icon: '🧺', name: 'Mannschaftsdienst', art: 'aufgaben', wert: 5 },
  { id: 'b14', icon: '📅', name: 'Immer bereit', art: 'bereit', wert: 14 },
];
// Bei eingeschalteter MVP-Abstimmung gibt es automatisch ein MVP-Abzeichen (wenn das Team noch keins dieser Art hat);
// ändert der Trainer es unter „Abzeichen anpassen“, wird es Teil der eigenen Liste.
export const MVP_ABZ = [{ id: 'mvp1', icon: '🏅', name: 'MVP', art: 'mvp', wert: 1 }, { id: 'mvpt1', icon: '⭐', name: 'Trainings-MVP', art: 'mvpTraining', wert: 1 }];
// Ebenso automatisch: „öfter beim Training als der Trainer“, sobald Trainer/Co-Trainer im Kader stehen (ab 2 auch „als alle Trainer“).
export const TRAINER_ABZ = [{ id: 'trn1', icon: '🛋️', name: 'Coach im Homeoffice', art: 'trainer', wert: 1 }, { id: 'trnalle', icon: '📋', name: 'Interimstrainer', art: 'trainerAlle', wert: 1 }];
export const SCHUTZ_MAX = 2;
export const istTeamAbz = a => ['teamQuote', 'siege', 'teamManuell'].includes(a.art);
export const istCoach = m => m.rolle === 'Trainer' || m.rolle === 'Co-Trainer';
const ds = d => d.toLocaleDateString('sv-SE');
const fuerAlle = (e, mid) => !e.personen || e.alle !== false || e.personen.includes(mid);
const spaeter = (a, b) => a > b ? a : b;
// Übernommene Anwesenheit (einmalig beim Umzug, z. B. aus SpielerPlus): teams/{t}.altwerte {'JJJJ-MM-TT' (Stand bis): {mid: {t, tn, s, sn}}}
// t/tn = Trainings da/von, s/sn = Spiele da/von. Summe aller Einträge mit ab <= Stand < bis; bis = spätester Stand ('' = keiner).
export function altVon(doc, mid, ab, bis) {
  const r = { t: 0, tn: 0, s: 0, sn: 0, bis: '' };
  for (const [k, p] of Object.entries(doc?.altwerte || {})) {
    const x = p?.[mid]; if (!x || k < ab || (bis && k >= bis)) continue;
    for (const f of ['t', 'tn', 's', 'sn']) r[f] += Math.max(0, Number(x[f]) || 0);
    if (k > r.bis) r.bis = k;
  }
  return r;
}
// frühester Stand mit übernommenen Werten einer Person ('' = keiner)
export const altFrueh = (doc, mid) => Object.entries(doc?.altwerte || {}).filter(([, p]) => p?.[mid]).map(([k]) => k).sort()[0] || '';
// Trainings/Spiele bis einschließlich Stand stecken in den übernommenen Werten und zählen nicht noch einmal
export const altGedeckt = (al, e) => !!al.bis && e.datum <= al.bis && (e.typ === 'training' || e.typ === 'spiel');
// MVP: Abstimmung ab Ende des Termins 24 Std.; Gewinner = meiste Stimmen (bei Gleichstand alle)
export function mvpFenster(e) {
  const beginn = new Date(`${e.datum}T${e.von || '18:00'}:00`);
  const ende = e.bis && e.bis > (e.von || '') ? new Date(`${e.datum}T${e.bis}:00`) : new Date(beginn.getTime() + 2 * 36e5);
  return [ende, new Date(ende.getTime() + 24 * 36e5)];
}

// c = { doc, termine (alle Termine wie alleTermine(), mit Personenkreis), ant(evId, mid) (inkl. Standardzusage), tv {evId: {z, w}},
//       aufg {id: aufgabe}, mitglieder (aktive, mit rolle), heute 'JJJJ-MM-TT', jetzt (ms), saisonStart 'JJJJ-MM-TT' }
export function rechner(c) {
  const heute = c.heute, sz = c.saisonStart, doc = c.doc || {};
  // „Im Team seit“ (mitglieder[].seit): Termine davor zählen für die Person nicht
  const seitM = new Map(c.mitglieder.map(m => [m.id, m.seit || ''])), fuer = (e, mid) => fuerAlle(e, mid) && !(e.datum < (seitM.get(mid) || ''));
  const plusTage = n => ds(new Date(c.jetzt + n * 864e5));
  const ja = (e, mid) => c.ant(e.id, mid)?.status === 'y';
  const manuell = (aid, wer) => (doc.abzManuell || {})[`${aid}__${wer}`] || 0;
  const abzListe = () => { const l = doc.abzeichen || ABZ_STANDARD, m = doc.mvp || {}, nc = c.mitglieder.filter(istCoach).length;
    return [...l, ...MVP_ABZ.filter(a => (a.art === 'mvp' ? m.spiel : m.training) && !l.some(x => x.art === a.art)),
      ...TRAINER_ABZ.filter(a => nc >= (a.art === 'trainer' ? 1 : 2) && !l.some(x => x.art === a.art))]; };
  let mvpL = null;
  const mvpListe = () => mvpL ??= c.termine.filter(e => (e.typ === 'spiel' || e.typ === 'training') && !e.abgesagt && c.tv[e.id]?.z).map(e => {
    const z = c.tv[e.id].z, [, bis] = mvpFenster(e), max = Math.max(0, ...Object.values(z));
    return { e, sieger: c.jetzt >= bis && max > 0 ? Object.keys(z).filter(k => z[k] === max) : [] };
  }).filter(x => x.sieger.length);
  const mvpZahl = (mid, typ, von, bis) => mvpListe().filter(x => x.e.typ === typ && x.sieger.includes(mid) && (!von || x.e.datum >= von) && (!bis || x.e.datum <= bis)).length;
  // Trainings der Saison (vergangen, nicht ausgefallen), zu denen jeder Trainer/Co-Trainer zugesagt hat. Nur wer mind. 1 hat.
  let coachL = null;
  const coachTrainings = () => coachL ??= (() => { const tr = c.termine.filter(e => e.typ === 'training' && !e.abgesagt && e.datum < heute && e.datum >= sz);
    return c.mitglieder.filter(istCoach).map(m => ({ id: m.id, n: tr.filter(e => fuer(e, m.id) && ja(e, m.id)).length })).filter(x => x.n > 0); })();
  function werte(mid) {
    const verg = c.termine.filter(e => !e.abgesagt && e.datum < heute && e.datum >= sz && fuer(e, mid));
    const tr = verg.filter(e => e.typ === 'training'), j = e => ja(e, mid);
    // Serienschutz (wie Streak Freeze bei Duolingo): Absage mit Grund, mind. 24 Std. vor Beginn, bricht die Serie nicht
    // (zählt aber nicht mit). Höchstens SCHUTZ_MAX-mal je Saison. Zeit der Antwort: geaendert (Firestore-Timestamp oder ms).
    let schutzRest = doc.karriere?.an && doc.karriere.serienschutz !== false ? SCHUTZ_MAX : 0; const geschuetzt = new Set();
    for (const e of tr) { const a = c.ant(e.id, mid), g = a?.geaendert, ms = g?.toMillis ? g.toMillis() : typeof g === 'number' ? g : null;
      if (schutzRest > 0 && a?.status === 'n' && !a.auto && String(a.grund || '').trim() && ms != null && ms <= new Date(`${e.datum}T${e.von || '18:00'}:00`).getTime() - 864e5) { geschuetzt.add(e.id); schutzRest--; } }
    let serieJetzt = 0; for (let i = tr.length - 1; i >= 0 && (j(tr[i]) || geschuetzt.has(tr[i].id)); i--) if (j(tr[i])) serieJetzt++;
    let serie = 0, cur = 0; for (const e of tr) { if (geschuetzt.has(e.id)) continue; cur = j(e) ? cur + 1 : 0; serie = Math.max(serie, cur); }
    const tr4 = tr.filter(e => e.datum >= plusTage(-28));
    // übernommene Werte zählen bei Abzeichen nach Anzahl mit (trainings, spiele), nicht bei Serien, Quote und Preisen
    const al = altVon(doc, mid, sz, heute), nach = e => !altGedeckt(al, e);
    const trJa = tr.filter(j).length, coaches = coachTrainings().filter(x => x.id !== mid), geschlagen = trJa ? coaches.filter(x => x.n < trJa).length : 0;
    return { serieJetzt, serie, schutz: (doc.karriere?.an && doc.karriere.serienschutz !== false ? SCHUTZ_MAX : 0) - schutzRest, trJa, trainer: geschlagen, trainerAlle: geschlagen, coaches: coaches.length,
      trainings: tr.filter(e => nach(e) && j(e)).length + al.t, spiele: verg.filter(e => e.typ === 'spiel' && nach(e) && j(e)).length + al.s, alt: al, termine: verg.filter(j).length,
      quote: tr4.length ? Math.round(100 * tr4.filter(j).length / tr4.length) : 0, mvp: mvpZahl(mid, 'spiel', sz), mvpTraining: mvpZahl(mid, 'training', sz),
      aufgaben: Object.values(c.aufg).filter(a => a.mid === mid && a.erledigt && (!a.datum || a.datum >= sz)).length,
      bereitBis: tage => { const b = c.termine.filter(e => !e.abgesagt && e.datum >= heute && e.datum <= plusTage(tage) && fuer(e, mid)); return b.length > 0 && b.every(e => c.ant(e.id, mid)?.status); } };
  }
  const erfolgeC = {};
  function erfolge(mid) {
    if (erfolgeC[mid]) return erfolgeC[mid];
    const w = werte(mid);
    const abz = abzListe().filter(a => !a.aus && !istTeamAbz(a)).map(a => {
      const ist = a.art === 'bereit' ? null : a.art === 'manuell' ? manuell(a.id, mid) : w[a.art] ?? 0;
      if (a.art === 'trainerAlle') return { ...a, wert: Math.max(1, w.coaches), ok: w.coaches > 0 && ist >= w.coaches, ist };
      return { ...a, ok: a.art === 'bereit' ? w.bereitBis(a.wert) : ist >= a.wert, ist };
    });
    return erfolgeC[mid] = { schutz: w.schutz, serie: w.serieJetzt, best: w.serie, trJa: w.trJa, mvp: w.mvp, mvpTraining: w.mvpTraining, abz };
  }
  function teamWerte() {
    const sp = c.mitglieder.filter(m => m.rolle === 'Spieler').map(m => m.id);
    const tr = c.termine.filter(e => e.typ === 'training' && !e.abgesagt && e.datum < heute && e.datum >= spaeter(plusTage(-28), sz));
    let soll = 0, ist = 0; for (const e of tr) for (const mid of sp) if (fuer(e, mid)) { soll++; if (ja(e, mid)) ist++; }
    // Siege in Folge: letzte gespielte Spiele mit Ergebnis, eigener Punktestand je nach Heim/Auswärts
    const gesp = c.termine.filter(e => e.typ === 'spiel' && e.ergebnis && e.datum <= heute).sort((a, b) => a.datum.localeCompare(b.datum));
    let siege = 0; for (let i = gesp.length - 1; i >= 0; i--) { const [h, g] = gesp[i].ergebnis.split(':').map(Number); if ((gesp[i].heimspiel ? h > g : g > h)) siege++; else break; }
    return { teamQuote: soll ? Math.round(100 * ist / soll) : 0, siege };
  }
  const teamErfolge = () => { const w = teamWerte();
    return abzListe().filter(a => !a.aus && istTeamAbz(a)).map(a => { const ist = a.art === 'teamManuell' ? manuell(a.id, 'team') : w[a.art]; return { ...a, ist, ok: ist >= (a.wert || 1) }; }); };
  function preisErreicht(p, mid) {
    const e = erfolge(mid);
    if (p.art === 'serie') return { ok: e.serie >= p.wert, fehlt: p.wert - e.serie };
    if (p.art === 'trainings') return { ok: e.trJa >= p.wert, fehlt: p.wert - e.trJa };
    if (p.art === 'mvp' || p.art === 'mvpTraining') return { ok: e[p.art] >= p.wert, fehlt: p.wert - e[p.art] };
    if (p.art === 'abzeichen') return { ok: !!e.abz.find(a => a.id === p.wert || a.name === p.wert)?.ok };
    if (p.art === 'spitze') { const max = Math.max(0, ...c.mitglieder.filter(m => m.rolle === 'Spieler').map(m => erfolge(m.id).trJa)); return { ok: max > 0 && e.trJa === max }; }
    return { ok: false };
  }
  // Alles, was eine Person gerade erreicht hat, als Schlüssel (für Hinweis in der App und Push): a: Abzeichen, t: Team, pv: Preis bekommen, p: Preis erreicht
  function erreicht(mid) {
    const verg = doc.preiseVergeben || {};
    return [
      ...erfolge(mid).abz.filter(a => a.ok).map(a => ({ k: 'a:' + a.id, t: `${a.icon} ${a.name}`, art: 'abzeichen' })),
      ...teamErfolge().filter(a => a.ok).map(a => ({ k: 't:' + a.id, t: `${a.icon} ${a.name}`, art: 'team' })),
      ...(doc.preise || []).filter(p => verg[`${p.id}__${mid}`]).map(p => ({ k: 'pv:' + p.id, t: `🎁 ${p.titel}`, art: 'preisBekommen' })),
      ...(doc.preise || []).filter(p => !verg[`${p.id}__${mid}`] && preisErreicht(p, mid).ok).map(p => ({ k: 'p:' + p.id, t: `🎁 ${p.titel}`, art: 'preisErreicht' })),
    ];
  }
  return { abzListe, werte, erfolge, teamWerte, teamErfolge, preisErreicht, erreicht, mvpZahl, coachTrainings, manuell };
}
