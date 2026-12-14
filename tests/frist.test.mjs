// Prüft die Frist-Regeln aus docs/frist.js (Zeitzone Europe/Berlin):  TZ=Europe/Berlin node tests/frist.test.mjs
import assert from 'node:assert/strict';
import { fristZeit, regelOk, beginnVon } from '../docs/frist.js';
process.env.TZ ||= 'Europe/Berlin';
const t = s => new Date(s).getTime();
const f = (r, beginn, tr) => fristZeit(r, new Date(beginn), tr)?.toString().slice(0, 21) ?? null;
const d = s => new Date(s).toString().slice(0, 21);
// Spiel Samstag 19.12.2026 18:00
const spiel = '2026-12-19T18:00:00';
assert.equal(f(null, spiel), null);
assert.equal(f(24, spiel), d('2026-12-18T18:00:00'));
assert.equal(f({ tag: 2, zeit: '22:00' }, spiel), d('2026-12-15T22:00:00'), 'Dienstag derselben Woche');
assert.equal(f({ tag: 6, zeit: '20:00' }, spiel), d('2026-12-12T20:00:00'), 'gleicher Wochentag, aber nach Beginn → Woche davor');
assert.equal(f({ tag: 6, zeit: '10:00' }, spiel), d('2026-12-19T10:00:00'), 'gleicher Tag vor Beginn');
// Herren 2: Mo 20:00 und Mi 20:30; Mi 16.12. fällt aus (also nicht in der Liste)
const tr = ['2026-12-07T20:00', '2026-12-09T20:30', '2026-12-14T20:00', '2026-12-21T20:00', '2026-12-19T18:00'].map(t);
assert.equal(f({ training: 1 }, spiel, tr), d('2026-12-14T20:00:00'), 'letztes Training, ausgefallenes zählt nicht, Termin selbst nicht');
assert.equal(f({ training: 2 }, spiel, tr), d('2026-12-09T20:30:00'), 'vorletztes');
assert.equal(f({ training: 3 }, spiel, tr), d('2026-12-07T20:00:00'), 'drittletztes');
assert.equal(f({ training: 1 }, spiel, []), null, 'ohne Trainings keine Frist');
assert.equal(f({ training: 1 }, spiel, [t('2026-11-01T20:00')]), null, 'älter als 4 Wochen zählt nicht');
assert.equal(f({ training: 2 }, spiel, [...tr, tr[2]]), d('2026-12-09T20:30:00'), 'doppelte Trainingszeit zählt einmal');
assert.equal(beginnVon({ datum: '2026-12-19', von: '' }).toString().slice(0, 21), d('2026-12-19T00:00:00'));
for (const r of [null, 1, 168, { tag: 0, zeit: '00:00' }, { training: 3 }]) assert.ok(regelOk(r), JSON.stringify(r));
for (const r of [0, -5, 'x', { tag: 7, zeit: '22:00' }, { tag: 2, zeit: '25:00' }, { training: true }, { training: 4 }, { tag: 2, zeit: '22:00', x: 1 }]) assert.ok(!regelOk(r), JSON.stringify(r));
assert.equal(f({ training: 9 }, spiel, tr), null, 'ungültige Regel = keine Frist');
console.log('frist: alle Tests ok');
