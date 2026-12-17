// Alte Anwesenheit beim Umzug (teams/{t}.altwerte): Liste lesen, Speichern je Saison, Profil-Zeilen, Abzeichen, Level: node tests/altwerte.test.mjs
import { altListeLesen, altwerteNeu } from '../docs/daten.js';
import { altVon, altFrueh, rechner } from '../docs/erfolge.js';
import { saisonZeilen } from '../docs/profil.js';
import { level } from '../docs/karriere.js';
const t = (n, a, b) => { const g = JSON.stringify(a) === JSON.stringify(b); if (!g) process.exitCode = 1; console.log(g ? '✓' : '✗', n, JSON.stringify(a)); };

const mit = [{ id: 'm1', name: 'Jonas Becker', rolle: 'Spieler' }, { id: 'm2', name: 'Tom Schulz', rolle: 'Spieler' }, { id: 'm3', name: 'Ali Yılmaz', rolle: 'Spieler' }];
const l = altListeLesen('Jonas Becker 25/32 8/12\nTom Schulz;8 / 32\nali yilmaz: 30 von 32\nUnbekannt 1/2\nnur Text', mit);
t('Liste lesen', l.werte, { m1: { t: 25, tn: 32, s: 8, sn: 12 }, m2: { t: 8, tn: 32, s: 0, sn: 0 }, m3: { t: 30, tn: 32, s: 0, sn: 0 } });
t('nicht erkannt', l.unbekannt, ['Unbekannt 1/2', 'nur Text']);
t('Nachname allein', Object.keys(altListeLesen('Becker 1/2', mit).werte), ['m1']);

const alt = { '2025-12-01': { m1: { t: 5, tn: 10 } }, '2026-11-24': { m9: {} } };
t('Saison ersetzen', altwerteNeu(alt, '2026-08-18', '2027-08-18', '2026-11-30', { m1: { t: 1, tn: 2, s: 0, sn: 0 } }), { '2025-12-01': { m1: { t: 5, tn: 10 } }, '2026-11-30': { m1: { t: 1, tn: 2, s: 0, sn: 0 } } });
t('leer = löschen', altwerteNeu(alt, '2026-08-18', '2027-08-18', '2026-11-30', {}), { '2025-12-01': { m1: { t: 5, tn: 10 } } });

const doc = { saisonStart: '2026-08-18', altwerte: { '2026-11-24': { m1: { t: 25, tn: 32, s: 8, sn: 12 } }, '2025-12-01': { m1: { t: 5, tn: 10, s: 0, sn: 0 } } } };
t('altVon Saison', altVon(doc, 'm1', '2026-08-18', '2027-08-18'), { t: 25, tn: 32, s: 8, sn: 12, bis: '2026-11-24' });
t('altVon andere Person', altVon(doc, 'm2', '2026-08-18', '').bis, '');
t('altFrueh', altFrueh(doc, 'm1'), '2025-12-01');

// Termine: Training vor dem Stand (zugesagt, Standardzusage o. ä.) zählt nicht doppelt; danach 3 Trainings, 2 zugesagt, 1 Spiel zugesagt
const termine = [
  { id: 't_a', typ: 'training', datum: '2026-11-20' }, { id: 't_b', typ: 'training', datum: '2026-11-26' }, { id: 't_c', typ: 'training', datum: '2026-12-03' },
  { id: 't_d', typ: 'training', datum: '2026-12-10' }, { id: 'g_1', typ: 'spiel', datum: '2026-12-05' }];
const ja = new Set(['t_a', 't_b', 't_c', 'g_1']);
const c = { doc, termine, ant: (e, mid) => mid === 'm1' && ja.has(e) ? { status: 'y' } : null, tv: {}, aufg: {}, mitglieder: mit, mid: 'm1',
  saisons: [{ ab: '2026-08-18', bis: '2027-08-18' }], heute: '2026-12-17', jetzt: Date.parse('2026-12-17T12:00:00'), seit: '2026-11-20' };
const [z] = saisonZeilen(c);
t('Profil-Zeile getrennt', [z.trainings, z.trSoll, z.spiele, z.altT, z.altTn, z.altS, z.altSn], [2, 3, 1, 25, 32, 8, 12]);
t('Anzeige (Variante A)', [z.trainings + z.altT, z.trSoll + z.altTn, z.spiele + z.altS], [27, 35, 9]);
// Level: nur Trainings/Spiele aus WieselPlus; die 3 Abzeichen (auch durch Altwerte erreicht) zählen wie jedes Abzeichen
t('Level ohne Altwerte', level([z]).xp, 2 * 10 + 1 * 15 + z.abz.length * 25);
const r = rechner({ doc, termine, ant: c.ant, tv: {}, aufg: {}, mitglieder: mit, heute: '2026-12-17', jetzt: c.jetzt, saisonStart: '2026-08-18' });
const abz = Object.fromEntries(r.erfolge('m1').abz.map(a => [a.id, a.ok]));
t('Abzeichen nach Anzahl mit Altwerten', [abz.t10, abz.t25, abz.g5, r.werte('m1').trainings], [true, true, true, 27]);
t('Preise/Serie ohne Altwerte', r.erfolge('m1').trJa, 3);
// Vorsaison nur mit Altwerten: Zeile erscheint (Anzeige), zählt aber nicht für Level
const c2 = { ...c, saisons: [{ ab: '2025-08-18', bis: '2026-08-18' }, { ab: '2026-08-18', bis: '2027-08-18' }] };
const zs = saisonZeilen(c2);
t('Vorsaison aus Altwerten', zs.map(x => [x.ab, x.trainings, x.altT, x.altTn]), [['2025-08-18', 0, 5, 10], ['2026-08-18', 2, 25, 32]]);
// „Im Team seit“: Trainings davor zählen für die Person nicht (Soll im Profil, Quote/Serie im Rechner)
const mitSeit = mit.map(m => m.id === 'm1' ? { ...m, seit: '2026-12-01' } : m);
const [zs1] = saisonZeilen({ ...c, doc: { saisonStart: '2026-08-18' }, mitglieder: mitSeit });
t('Soll ab Im Team seit', [zs1.trainings, zs1.trSoll], [1, 2]);
const r2 = rechner({ doc: {}, termine, ant: c.ant, tv: {}, aufg: {}, mitglieder: mitSeit, heute: '2026-12-17', jetzt: c.jetzt, saisonStart: '2026-08-18' });
t('Rechner ab Im Team seit', [r2.werte('m1').trainings, r2.werte('m1').spiele], [1, 1]);
// Excel/CSV: mit Kopfzeile (freie Namen, andere Reihenfolge) und ohne
import { altTabelleLesen, datumParsen, csvLesen } from '../docs/daten.js';
const k = altTabelleLesen([['Spieler', 'Im Team seit', 'Trainings gesamt', 'Trainings dabei', 'Spiele dabei', 'Spiele gesamt'], ['Jonas Becker', '01.12.2026', '32', '25', '8', '12'], ['Tom Schulz', '', 32, 8, '', ''], ['Wer anders', '', 1, 1]], mit);
t('Tabelle mit Kopf', [k.werte, k.seit, k.unbekannt], [{ m1: { t: 25, tn: 32, s: 8, sn: 12 }, m2: { t: 8, tn: 32, s: 0, sn: 0 } }, { m1: '2026-12-01' }, ['Wer anders']]);
const o = altTabelleLesen(csvLesen('Jonas Becker;25;32;8;12;2026-11-30\nAli Yilmaz;30;32'), mit);
t('Tabelle ohne Kopf', [o.werte, o.seit], [{ m1: { t: 25, tn: 32, s: 8, sn: 12 }, m3: { t: 30, tn: 32, s: 0, sn: 0 } }, { m1: '2026-11-30' }]);
t('Datum aus Excel-Zahl und kurz', [datumParsen(46357), datumParsen('1.12.26'), datumParsen('x')], ['2026-12-01', '2026-12-01', '']);
