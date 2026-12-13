// Prüft die Import-/Export-Parser aus docs/daten.js (ohne Browser, ohne Firebase):  node tests/daten.test.mjs [datei.xlsx]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { csvLesen, csvSchreiben, spaltenRaten, personenAus, gebParsen, icsLesen, icsZeit, xlsxSchreiben, xlsxLesen, textDekodieren } from '../docs/daten.js';

let n = 0; const ok = (name, f) => Promise.resolve(f()).then(() => { n++; }, e => { console.error('✗', name); throw e; });

await ok('CSV mit ; und Anführungszeichen', () => {
  const z = csvLesen('﻿Name;Nr;E-Mail\r\n"Müller; Max";7;max@x.de\r\n"Er ""Eri"" ka";12;\r\n\r\n');
  assert.deepEqual(z, [['Name', 'Nr', 'E-Mail'], ['Müller; Max', '7', 'max@x.de'], ['Er "Eri" ka', '12', '']]);
});
await ok('CSV mit Komma und Tab, Liste ohne Trenner', () => {
  assert.deepEqual(csvLesen('a,b\n1,2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(csvLesen('a\tb,c\n1\t2'), [['a', 'b,c'], ['1', '2']]);
  assert.deepEqual(csvLesen('Max Müller\nErika Muster\n'), [['Max Müller'], ['Erika Muster']]);
});
await ok('CSV schreiben (BOM, ;, Dezimalkomma) und wieder lesen', () => {
  const t = csvSchreiben([['Name', 'Betrag'], ['A; B', 2.5], ['C"D', -1]]);
  assert.ok(t.startsWith('﻿Name;Betrag\r\n"A; B";2,5\r\n"C""D";-1'));
  assert.deepEqual(csvLesen(t), [['Name', 'Betrag'], ['A; B', '2,5'], ['C"D', '-1']]);
});
await ok('Windows-1252 erkennen', () => {
  assert.equal(textDekodieren(new Uint8Array([0x4d, 0xfc, 0x6c, 0x6c, 0x65, 0x72])), 'Müller');
  assert.equal(textDekodieren(new TextEncoder().encode('Müller')), 'Müller');
});
await ok('Spalten raten mit Überschrift', () => {
  const z = [['Vorname', 'Nachname', 'Trikotnummer', 'E-Mail', 'Funktion', 'Geburtsdatum'], ['Max', 'Müller', '7', 'MAX@x.de', 'Co-Trainer', '24.12.1999'], ['Tom', 'T', '', '', 'Spieler', '']];
  const { map, hatKopf } = spaltenRaten(z);
  assert.equal(hatKopf, true);
  assert.deepEqual(map, ['vorname', 'nachname', 'nr', 'email', 'rolle', 'geb']);
  assert.deepEqual(personenAus(z, map, hatKopf), [
    { name: 'Max Müller', nr: '7', email: 'max@x.de', rolle: 'Co-Trainer', geb: '12-24', pos: '' },
    { name: 'Tom T', nr: '', email: '', rolle: 'Spieler', geb: '', pos: '' }]);
});
await ok('Spalten raten ohne Überschrift', () => {
  const z = [['Max Müller', '7', 'max@x.de'], ['Erika Muster', '12', 'e@x.de']];
  const { map, hatKopf } = spaltenRaten(z);
  assert.equal(hatKopf, false);
  assert.deepEqual(map, ['name', 'nr', 'email']);
  assert.equal(personenAus(z, map, hatKopf).length, 2);
});
await ok('Geburtstage', () => {
  assert.equal(gebParsen('24.12.1999'), '12-24');
  assert.equal(gebParsen('1999-03-05'), '03-05');
  assert.equal(gebParsen('5.3.'), '03-05');
  assert.equal(gebParsen(36518), '12-24'); // Excel-Datumszahl für 24.12.1999
  assert.equal(gebParsen('irgendwas'), '');
});
await ok('iCal: Zeitzonen, ganztägig, Reihen, Absagen', () => {
  assert.deepEqual(icsZeit('20261215T183000Z'), { datum: '2026-12-15', zeit: '19:30' });
  assert.deepEqual(icsZeit('20260715T183000Z'), { datum: '2026-07-15', zeit: '20:30' });
  assert.deepEqual(icsZeit('20261215T193000', 'TZID=Europe/Berlin'), { datum: '2026-12-15', zeit: '19:30' });
  assert.deepEqual(icsZeit('20261215', 'VALUE=DATE'), { datum: '2026-12-15', zeit: '' });
  const ics = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:1', 'SUMMARY:Weihnachtsfeier\\, Team', 'DTSTART;TZID=Europe/Berlin:20261219T190000', 'DTEND;TZID=Europe/Berlin:20261219T230000',
    'LOCATION:Kneipe\\, Wedding', 'DESCRIPTION:Bitte Wichtel\\nmitbringen und das ist eine sehr lange Zeile die umgebrochen', ' wird', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:2', 'SUMMARY:Training', 'DTSTART:20260105T180000Z', 'DTEND:20260105T200000Z', 'RRULE:FREQ=WEEKLY;UNTIL=20260330T180000Z', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:3', 'SUMMARY:Weddinger Wiesel 2 - BG Zehlendorf', 'DTSTART:20261212T150000Z', 'STATUS:CANCELLED', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:4', 'SUMMARY:Athletik', 'DTSTART:20261201T170000Z', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE', 'END:VEVENT',
    'BEGIN:VEVENT', 'UID:5', 'SUMMARY:Teamabend', 'DTSTART;VALUE=DATE:20270110', 'RRULE:FREQ=MONTHLY;COUNT=3', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const e = icsLesen(ics);
  assert.equal(e.length, 5);
  const [training, athletik, spiel, feier, abend] = e;
  assert.equal(training.art, 'training'); assert.equal(training.wiederholung, 'w1'); assert.equal(training.serieBis, '2026-03-30'); assert.equal(training.von, '19:00'); assert.equal(training.bis, '21:00');
  assert.equal(athletik.reiheUnklar, true); assert.equal(athletik.wiederholung, 'keine');
  assert.equal(spiel.art, 'spiel'); assert.equal(spiel.abgesagt, true);
  assert.equal(feier.titel, 'Weihnachtsfeier, Team'); assert.equal(feier.ort, 'Kneipe, Wedding'); assert.equal(feier.info, 'Bitte Wichtel\nmitbringen und das ist eine sehr lange Zeile die umgebrochenwird');
  assert.equal(feier.art, 'extra'); assert.equal(feier.von, '19:00'); assert.equal(feier.bis, '23:00');
  assert.equal(abend.wiederholung, 'm1'); assert.equal(abend.serieBis, '2027-03-10'); assert.equal(abend.von, '');
});
await ok('Excel schreiben und wieder lesen', async () => {
  const blob = xlsxSchreiben([{ name: 'Kader', zeilen: [['Nr', 'Name', 'Notiz'], [7, 'Müller & <Söhne>', 'a "b"'], ['', 'Leer', '']] }, { name: 'Zwei/Drei', zeilen: [['x']] }]);
  const z = await xlsxLesen(await blob.arrayBuffer());
  assert.deepEqual(z, [['Nr', 'Name', 'Notiz'], [7, 'Müller & <Söhne>', 'a "b"'], ['', 'Leer']]);
});
const datei = process.argv[2];
if (datei) await ok('fremde Excel-Datei lesen', async () => { const z = await xlsxLesen(readFileSync(datei)); console.log(z); assert.ok(z.length); });
console.log(`✓ ${n} Prüfungen bestanden`);
