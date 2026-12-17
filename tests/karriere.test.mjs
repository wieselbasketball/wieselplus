// Level, Meilensteine, Treue, Sammlung, Rekorde, Hallen-Legende (docs/karriere.js) und Serienschutz (docs/erfolge.js): node tests/karriere.test.mjs
import { levelAb, level, levelTitel, meilensteine, treue, sammlung, teamRekorde, hallenLegende } from '../docs/karriere.js';
import { rechner } from '../docs/erfolge.js';
const t = (n, a, b) => { const g = JSON.stringify(a) === JSON.stringify(b); if (!g) process.exitCode = 1; console.log(g ? '✓' : '✗', n, JSON.stringify(a)); };
const z = (ab, o = {}) => ({ ab, laeuft: false, trainings: 0, trSoll: 0, spiele: 0, mvp: 0, aufgaben: 0, serie: 0, abz: [], ...o });

// Kurve: +20 % je Level, auf 10 gerundet
t('Kurve', [1, 2, 3, 5, 10, 20].map(levelAb), [0, 100, 220, 540, 2080, 15470]);
t('Titel', [levelTitel(1), levelTitel(20), levelTitel(22)], ['Ballholer', 'Wiesel-Legende', 'Wiesel-Legende +2']);
// 50 Trainings (500) + 16 Spiele (240) + 2 Dienste (40) = 780 → Level 6 (ab 740)
const s1 = [z('2025-08-18', { trainings: 50, spiele: 16, aufgaben: 2 })];
t('Level aus Punkten', (({ n, xp }) => ({ n, xp }))(level(s1)), { n: 6, xp: 780 });
// Viele Punkte, aber nur 2 Dienste: bei Level 14 gesperrt (Level 15 braucht 10 Dienste)
const viel = [z('2020-08-18', { trainings: 900, spiele: 50, aufgaben: 2 })];
const lv = level(viel);
t('Level-Aufgabe sperrt', [lv.n, lv.sperre?.k, lv.sperre?.fehlt], [14, 'aufgaben', 8]);
t('mit Diensten frei', level([z('2020-08-18', { trainings: 900, spiele: 50, aufgaben: 10, mvp: 3 })]).n >= 15, true);

// Meilensteine über Saisons: 100. Training in der zweiten Saison
const ms = meilensteine([z('2024-08-18', { trainings: 60 }), z('2025-08-18', { trainings: 45, aufgaben: 5 })]);
t('erreicht mit Saison', ms.erreicht.filter(x => x.k === 'trainings').map(x => [x.s, x.saison]), [[100, '2025/26'], [75, '2025/26'], [50, '2024/25'], [25, '2024/25'], [10, '2024/25'], [5, '2024/25'], [1, '2024/25']]);
t('lustiger Name + Zahl', [ms.erreicht.find(x => x.s === 100).text, ms.erreicht.find(x => x.s === 100).zahl], ['Kennt den Hausmeister beim Vornamen', '100. Training']);
t('nächster', ms.naechste.find(x => x.zahl === '150. Training')?.fehlt, 45);

// Treue: Saisons mit Aktivität, Teams derselben Saison einmal
const tr = treue([z('2022-08-18', { trainings: 1 }), z('2023-08-18', { spiele: 1 }), z('2023-08-18', { trainings: 3 }), z('2024-08-18'), z('2025-08-18', { aufgaben: 1 })]);
t('Treue', [tr.saisons, tr.seit, tr.stufen.map(s => s.ok)], [3, '2022/23', [true, false, false]]);

// Sammlung zählt je Saison
const sa = sammlung([z('2024-08-18', { abz: [{ icon: '🔥', name: 'Heiß gelaufen' }] }), z('2025-08-18', { abz: [{ icon: '🔥', name: 'Heiß gelaufen' }, { icon: '🏅', name: 'MVP' }] })]);
t('Sammlung', sa.map(a => [a.name, a.n, a.saisons]), [['Heiß gelaufen', 2, ['2024/25', '2025/26']], ['MVP', 1, ['2025/26']]]);

// Rekorde
const a = { id: 'a', name: 'A' }, b = { id: 'b', name: 'B' };
const rk = teamRekorde([{ m: a, zeilen: [z('2024-08-18', { serie: 12, trainings: 70, trSoll: 80 }), z('2025-08-18', { trainings: 20, trSoll: 80 })] }, { m: b, zeilen: [z('2025-08-18', { serie: 15, trainings: 60, trSoll: 70, aufgaben: 3 })] }]);
t('Rekorde', rk.map(x => [x.titel, x.m.id, x.wert, x.saison]), [['Längste Trainingsserie', 'b', '15 in Folge', '2025/26'], ['Meiste Trainings in einer Saison', 'a', '70', '2024/25'], ['Beste Trainingsquote einer Saison', 'a', '88 %', '2024/25'], ['Meiste Trainings aller Zeiten', 'a', '90', ''], ['Meiste Dienste aller Zeiten', 'b', '3', '']]);

// Hallen-Legende: nur letzte 90 Tage, Gleichstand alle
const trs = [{ id: 't1', datum: '2026-08-01' }, { id: 't2', datum: '2026-11-01' }, { id: 't3', datum: '2026-12-01' }, { id: 't4', datum: '2026-12-20' }];
const ja = { a: ['t1', 't2'], b: ['t2', 't3', 't4'], c: ['t2', 't3'] };
const hl = hallenLegende(trs, [a, b, { id: 'c', name: 'C' }], (ev, mid) => ja[mid].includes(ev), '2026-12-16');
t('Hallen-Legende', [hl.max, hl.von, hl.wer.map(m => m.id)], [2, 2, ['b', 'c']]);

// Serienschutz: Absage mit Grund ≥ 24 Std. vorher bricht die Serie nicht (höchstens 2×), nur mit Team-Option
const tage = ['2026-11-02', '2026-11-04', '2026-11-09', '2026-11-11', '2026-11-16', '2026-11-18', '2026-11-23'];
const termine = tage.map(d => ({ id: 't_' + d, typ: 'training', datum: d, von: '20:00' }));
const frueh = d => new Date(d + 'T20:00:00').getTime() - 2 * 864e5, spaet = d => new Date(d + 'T20:00:00').getTime() - 36e5;
const A = { '2026-11-04': { status: 'n', grund: 'krank', geaendert: frueh('2026-11-04') }, '2026-11-11': { status: 'n', grund: 'Arbeit', geaendert: { toMillis: () => frueh('2026-11-11') } },
  '2026-11-23': { status: 'n', grund: 'Urlaub', geaendert: frueh('2026-11-23') } };
const ant = (ev, mid) => A[ev.slice(2)] || { status: 'y' };
const r = doc => rechner({ doc, termine, ant, tv: {}, aufg: {}, mitglieder: [{ id: 'm', rolle: 'Spieler' }], heute: '2026-11-30', jetzt: Date.parse('2026-11-30T12:00:00'), saisonStart: '2026-08-18' }).werte('m');
t('ohne Option: Serie bricht', [r({}).serieJetzt, r({}).serie, r({}).schutz], [0, 2, 0]);
t('mit Option: 2× geschützt, dritte bricht', (w => [w.serieJetzt, w.serie, w.schutz])(r({ karriere: { an: true } })), [0, 4, 2]);
t('Serienschutz aus', r({ karriere: { an: true, serienschutz: false } }).serie, 2);
A['2026-11-11'] = { status: 'n', grund: 'Arbeit', geaendert: spaet('2026-11-11') };
A['2026-11-04'] = { status: 'n', geaendert: frueh('2026-11-04') };
t('ohne Grund / zu spät: kein Schutz', r({ karriere: { an: true } }).schutz, 1);
// Meilenstein-Art Abzeichen: zählt geholte Abzeichen über alle Saisons
{ const m = meilensteine([{ ab: '2024-08-18', abz: [{}, {}, {}] }, { ab: '2025-08-18', abz: [{}, {}] }]).erreicht.filter(x => x.k === 'abzeichen').map(x => [x.s, x.saison]);
  t('Abzeichen-Meilensteine', m, [[5, '2025/26'], [1, '2024/25']]); }
