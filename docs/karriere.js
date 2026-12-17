// Saisonübergreifende Gamification: Level, Meilensteine, Treue, Abzeichen-Sammlung, Team-Rekorde.
// Team-Option teams/{t}.karriere {an, serienschutz} (Standard aus); jede Person kann es in Mein Profil für sich ausblenden (namen/{mid}.ohneLevel).
// Alles wird aus den Saison-Zeilen des Profils gerechnet (docs/profil.js: saisonZeilen), nichts extra gespeichert, nie zurückgesetzt.
// zeilen = [{ab, laeuft, trainings, spiele, mvp, aufgaben, serie, abz: [{icon, name}], team?}] über alle Teams und Saisons einer Person.
import { saisonName } from './profil.js?v=4';

// Erfahrungspunkte je Sache
export const XP = { training: 10, spiel: 15, aufgabe: 20, mvp: 30, abzeichen: 25 };
// Punkte für Level n (Level 1 ab 0), exponentiell: jedes Level braucht 20 % mehr als das vorige (100, 120, 144, …), auf 10 gerundet
export const levelAb = n => Math.round(100 * (1.2 ** (n - 1) - 1) / 0.2 / 10) * 10;
export const TITEL = ['Ballholer', 'Bankwärmer', 'Hütchenaufsteller', 'Airball-Spezialist', 'Korbleger-Lehrling', 'Brettschuss-Experte', 'Rebound-Staubsauger',
  'Dreierwerfer mit Gottvertrauen', 'Sechster Mann', 'Pick-and-Roll-Profi', 'Kabinen-DJ', 'Hat einen Hallenschlüssel', 'Stammspieler', 'Crunchtime-Kandidat',
  'Kapitän der Herzen', 'Wieselflink', 'Teil der Hallenausstattung', 'Ehrenmitglied der Umkleide', 'Lebende Vereinschronik', 'Wiesel-Legende'];
export const levelTitel = n => n <= TITEL.length ? TITEL[n - 1] : `${TITEL.at(-1)} +${n - TITEL.length}`;
// Level-Aufgaben (wie Pokémon GO ab Level 40): ab diesen Leveln reichen Punkte allein nicht
export const LEVEL_AUFGABEN = [
  { ab: 15, k: 'aufgaben', n: 10, text: n => `${n} Dienste`, mit: n => `${n} Diensten` },
  { ab: 17, k: 'mvp', n: 3, text: n => `${n} MVP-Titel`, mit: n => `${n} MVP-Titeln` },
  { ab: 19, k: 'saisons', n: 5, text: n => `${n} Saisons dabei`, mit: n => `${n} Saisons im Verein` },
];
const summe = (zeilen, k) => k === 'saisons' ? new Set(zeilen.filter(z => z.trainings || z.spiele || z.aufgaben).map(z => saisonName(z.ab))).size : zeilen.reduce((n, z) => n + (z[k] || 0), 0);
export function xpVon(zeilen) {
  return summe(zeilen, 'trainings') * XP.training + summe(zeilen, 'spiele') * XP.spiel + summe(zeilen, 'aufgaben') * XP.aufgabe + summe(zeilen, 'mvp') * XP.mvp
    + zeilen.reduce((n, z) => n + (z.abz?.length || 0), 0) * XP.abzeichen;
}
// Level aus Punkten, gedeckelt durch offene Level-Aufgaben; sperre = Aufgabe, die das nächste Level blockiert
export function level(zeilen) {
  const xp = xpVon(zeilen); let n = 1, sperre = null;
  while (xp >= levelAb(n + 1)) {
    const auf = LEVEL_AUFGABEN.find(a => a.ab === n + 1), ist = auf && summe(zeilen, auf.k);
    if (auf && ist < auf.n) { sperre = { ...auf, ist, fehlt: auf.n - ist, text: auf.mit(auf.n) }; break; }
    n++;
  }
  const naechstAuf = !sperre && LEVEL_AUFGABEN.find(a => a.ab === n + 1);
  return { n, titel: levelTitel(n), xp, ab: levelAb(n), naechst: levelAb(n + 1), sperre,
    aufgabe: naechstAuf ? { ...naechstAuf, ist: summe(zeilen, naechstAuf.k), text: naechstAuf.text(naechstAuf.n) } : null };
}
// Meilensteine fürs Leben: Stufen je Zahl, „erreicht in Saison …“ = Saison, in der die Summe die Stufe überschritten hat
export const MEILEN = [
  { k: 'trainings', icon: '🏀', was: 'Training', namen: { 1: 'Erste Schritte in der Halle', 5: 'Weiß, wo die Bälle sind', 10: 'Schon zweistellig', 25: 'Muskelkater überlebt', 50: 'Hallenluft-Junkie', 75: 'Hat einen Stammspind', 100: 'Kennt den Hausmeister beim Vornamen', 150: 'Fester Platz in der Kabine',
    200: 'Schuhe durchgelaufen', 300: 'Der Hallenboden kennt deinen Abdruck', 400: 'Käme auch bei Stromausfall', 500: 'Die Halle sollte nach dir heißen', 750: 'Wohnt quasi in der Halle', 1000: 'Gehört zum Inventar' } },
  { k: 'spiele', icon: '🏆', was: 'Spiel', namen: { 1: 'Debüt!', 5: 'Bankwärmer a. D.', 10: 'Matchday-Gefühl', 25: 'Das Trikot riecht nach Arbeit', 50: 'Auswärtsfahrt-Veteran', 75: 'Kennt alle Gegner', 100: 'Der Schiri grüßt dich schon',
    150: 'Mehr Spiele als der Hallenwart', 200: 'Lebende Statistik', 300: 'Hat jede Halle Berlins gesehen' } },
  { k: 'aufgaben', icon: '🤝', was: 'Dienst', namen: { 1: 'Erster Dienst', 3: 'Hilfsbereit', 5: 'Kampfgericht-Azubi', 10: 'Uhr-Drücker', 15: 'Anschreibe-Profi', 25: 'Shotclock-Flüsterer', 50: 'Trikotwasch-Held', 75: 'Vereinsheld im Hintergrund', 100: 'Ehrenamt in Person' } },
  { k: 'mvp', icon: '🏅', was: 'MVP-Titel', namen: { 1: 'Einmal Held', 3: 'Kein Zufall mehr', 5: 'Abo auf die Krone', 10: 'Das Team ruft nach dir', 15: 'Hat eine eigene Vitrine', 25: 'MVP in Serie' } },
  { k: 'abzeichen', icon: '🎖️', was: 'Abzeichen', wert: z => z.abz?.length || 0, namen: { 1: 'Erstes Blech', 5: 'Sammler-Instinkt', 10: 'Die Brust wird schwer', 25: 'Braucht eine Vitrine', 50: 'Lebendes Abzeichen-Album', 100: 'Der Trophäenschrank platzt' } },
].map(m => ({ ...m, stufen: Object.keys(m.namen).map(Number), text: n => m.namen[n], zahl: n => m.k === 'mvp' && n === 1 ? '1. MVP-Titel' : `${n}. ${m.was}` }));
export function meilensteine(zeilen) {
  const chrono = [...zeilen].sort((a, b) => a.ab.localeCompare(b.ab)), erreicht = [], naechste = [];
  for (const m of MEILEN) {
    let sum = 0; const wann = {};
    for (const z of chrono) { const vor = sum; sum += m.wert ? m.wert(z) : z[m.k] || 0; for (const s of m.stufen) if (vor < s && sum >= s) wann[s] = saisonName(z.ab); }
    for (const s of m.stufen) if (wann[s]) erreicht.push({ icon: m.icon, text: m.text(s), zahl: m.zahl(s), saison: wann[s], k: m.k, s });
    const n = m.stufen.find(s => sum < s); if (n) naechste.push({ icon: m.icon, text: m.text(n), zahl: m.zahl(n), ist: sum, ziel: n, fehlt: n - sum, vor: [0, ...m.stufen].filter(s => s < n).at(-1) });
  }
  return { erreicht: erreicht.sort((a, b) => b.saison.localeCompare(a.saison) || b.s - a.s), naechste: naechste.sort((a, b) => a.fehlt / a.ziel - b.fehlt / b.ziel) };
}
// Treue: Saisons mit mindestens einem Training, Spiel oder Dienst (Teams derselben Saison zählen einmal)
export const TREUE = [{ n: 3, icon: '🥉', name: 'Hat den Trainer überlebt' }, { n: 5, icon: '🥈', name: 'Kennt noch die alte Halle' }, { n: 10, icon: '🥇', name: 'Gehört ins Vereinswappen' }];
export function treue(zeilen) {
  const s = [...new Set(zeilen.filter(z => z.trainings || z.spiele || z.aufgaben).map(z => saisonName(z.ab)))].sort();
  return { saisons: s.length, seit: s[0] || '', stufen: TREUE.map(t => ({ ...t, ok: s.length >= t.n, saison: s[t.n - 1] || '' })) };
}
// Sammlung: jedes je erreichte Abzeichen einmal, mit Zähler und den Saisons, in denen es geholt wurde
export function sammlung(zeilen) {
  const m = new Map();
  for (const z of [...zeilen].sort((a, b) => a.ab.localeCompare(b.ab))) for (const a of z.abz || []) {
    const x = m.get(a.name) || { ...a, n: 0, saisons: [] }; x.n++; const s = saisonName(z.ab); if (!x.saisons.includes(s)) x.saisons.push(s); m.set(a.name, x);
  }
  return [...m.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, 'de'));
}
// Team-Rekorde aller Zeiten: personen = [{m, zeilen}] (nur Zeilen dieses Teams)
export function teamRekorde(personen) {
  const best = (titel, icon, wert, fmt = n => String(n)) => {
    let top = null;
    for (const p of personen) for (const [n, saison] of wert(p)) if (n > 0 && (!top || n > top.n)) top = { n, saison, m: p.m };
    return top && { titel, icon, ...top, wert: fmt(top.n) };
  };
  const proSaison = k => p => p.zeilen.map(z => [z[k] || 0, saisonName(z.ab)]);
  const gesamt = k => p => [[p.zeilen.reduce((n, z) => n + (z[k] || 0), 0), '']];
  return [
    best('Längste Trainingsserie', '🔥', proSaison('serie'), n => `${n} in Folge`),
    best('Meiste Trainings in einer Saison', '🏀', proSaison('trainings')),
    best('Beste Trainingsquote einer Saison', '🎯', p => p.zeilen.filter(z => !z.laeuft && z.trSoll >= 20).map(z => [Math.round(100 * z.trainings / z.trSoll), saisonName(z.ab)]), n => n + ' %'),
    best('Meiste Trainings aller Zeiten', '💪', gesamt('trainings')),
    best('Meiste Spiele aller Zeiten', '🏆', gesamt('spiele')),
    best('Meiste MVP-Titel', '🏅', gesamt('mvp'), n => n + '×'),
    best('Meiste Dienste aller Zeiten', '🤝', gesamt('aufgaben')),
  ].filter(Boolean);
}
// Hallen-Legende (wie Local Legend bei Strava): meiste zugesagte, stattgefundene Trainings der letzten 90 Tage im Team.
// Wandert weiter, auch Neue können sie holen. trainings = [{id, datum}], ja(evId, mid). Gleichstand: alle.
export function hallenLegende(trainings, mitglieder, ja, heute) {
  const ab = new Date(new Date(heute + 'T12:00:00').getTime() - 90 * 864e5).toLocaleDateString('sv-SE');
  const tr = trainings.filter(e => e.datum >= ab && e.datum < heute);
  const z = mitglieder.map(m => ({ m, n: tr.filter(e => ja(e.id, m.id)).length })).sort((a, b) => b.n - a.n);
  const max = z[0]?.n || 0;
  return { max, von: tr.length, wer: max ? z.filter(x => x.n === max).map(x => x.m) : [], zweiter: z.find(x => x.n < max) || null, liste: z };
}
