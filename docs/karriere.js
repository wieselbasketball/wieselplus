// ENTWURF – saisonübergreifende Gamification: Level, Meilensteine, Treue, Abzeichen-Sammlung, Team-Rekorde.
// Alles wird aus den Saison-Zeilen des Profils gerechnet (docs/profil.js: saisonZeilen), nichts extra gespeichert, nie zurückgesetzt.
// zeilen = [{ab, laeuft, trainings, spiele, mvp, aufgaben, serie, abz: [{icon, name}], team?}] über alle Teams und Saisons einer Person.
import { saisonName } from './profil.js?v=3';

// Erfahrungspunkte je Sache
export const XP = { training: 10, spiel: 15, aufgabe: 20, mvp: 30, abzeichen: 25 };
// Punkte für Level n (Level 1 ab 0), exponentiell: jedes Level braucht 20 % mehr als das vorige (100, 120, 144, …), auf 10 gerundet
export const levelAb = n => Math.round(100 * (1.2 ** (n - 1) - 1) / 0.2 / 10) * 10;
const TITEL = [[1, 'Rookie'], [4, 'Rotationsspieler'], [8, 'Stammspieler'], [12, 'Leistungsträger'], [16, 'Kapitän'], [20, 'Legende']];
export const levelTitel = n => TITEL.filter(([ab]) => n >= ab).at(-1)[1];
export function xpVon(zeilen) {
  const s = k => zeilen.reduce((n, z) => n + (z[k] || 0), 0);
  return s('trainings') * XP.training + s('spiele') * XP.spiel + s('aufgaben') * XP.aufgabe + s('mvp') * XP.mvp + zeilen.reduce((n, z) => n + (z.abz?.length || 0), 0) * XP.abzeichen;
}
export function level(xp) {
  let n = 1; while (xp >= levelAb(n + 1)) n++;
  return { n, titel: levelTitel(n), xp, ab: levelAb(n), naechst: levelAb(n + 1) };
}
// Meilensteine fürs Leben: Stufen je Zahl, „erreicht in Saison …“ = Saison, in der die Summe die Stufe überschritten hat
export const MEILEN = [
  { k: 'trainings', icon: '🏀', text: n => `${n}. Training`, stufen: [25, 50, 100, 150, 200, 300, 400, 500, 750, 1000] },
  { k: 'spiele', icon: '🏆', text: n => `${n}. Spiel`, stufen: [10, 25, 50, 100, 150, 200, 300] },
  { k: 'aufgaben', icon: '🤝', text: n => `${n}. Dienst`, stufen: [5, 10, 25, 50, 100] },
  { k: 'mvp', icon: '🏅', text: n => n === 1 ? 'erster MVP-Titel' : `${n}. MVP-Titel`, stufen: [1, 5, 10, 25] },
];
export function meilensteine(zeilen) {
  const chrono = [...zeilen].sort((a, b) => a.ab.localeCompare(b.ab)), erreicht = [], naechste = [];
  for (const m of MEILEN) {
    let sum = 0; const wann = {};
    for (const z of chrono) { const vor = sum; sum += z[m.k] || 0; for (const s of m.stufen) if (vor < s && sum >= s) wann[s] = saisonName(z.ab); }
    for (const s of m.stufen) if (wann[s]) erreicht.push({ icon: m.icon, text: m.text(s), saison: wann[s], k: m.k, s });
    const n = m.stufen.find(s => sum < s); if (n) naechste.push({ icon: m.icon, text: m.text(n), ist: sum, ziel: n, fehlt: n - sum, vor: [0, ...m.stufen].filter(s => s < n).at(-1) });
  }
  return { erreicht: erreicht.sort((a, b) => b.saison.localeCompare(a.saison) || b.s - a.s), naechste: naechste.sort((a, b) => a.fehlt / a.ziel - b.fehlt / b.ziel) };
}
// Treue: Saisons mit mindestens einem Training, Spiel oder Dienst (Teams derselben Saison zählen einmal)
export const TREUE = [{ n: 3, icon: '🥉', name: 'Treue Seele' }, { n: 5, icon: '🥈', name: 'Urgestein' }, { n: 10, icon: '🥇', name: 'Vereinslegende' }];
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
