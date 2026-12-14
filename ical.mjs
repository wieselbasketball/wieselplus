// Erzeugt docs/kalender/<kürzel>.ics: abonnierbarer Kalender je Team mit Spielen (DBB),
// Trainingszeiten (Vereinsseite) und Kampfgericht-Diensten (Spielplan-Portal).
// Dazu je Team eine Datei für jede andere Auswahl: <kürzel>-spiele.ics, -training, -kg, -spiele-training,
// -spiele-kg, -training-kg. <kürzel>.ics bleibt „alles“, damit bestehende Abos weiterlaufen.
// Enthält nur Daten, die ohnehin öffentlich sind – keine Zusagen, keine Extras, keine Namen.
// Läuft nach sync.mjs und kg.mjs in der GitHub Action.
import { readFile, writeFile, mkdir, readdir, unlink } from 'node:fs/promises';

const DIR = 'docs/kalender';
const cfg = JSON.parse(await readFile('config.json', 'utf8'));
const { teams } = JSON.parse(await readFile('docs/data/teams.json', 'utf8'));
const kg = JSON.parse(await readFile('docs/data/kg.json', 'utf8').catch(() => '{}')).kg ?? {};
const r = await fetch(cfg.spielplan + 'spiele.json', { headers: { 'User-Agent': 'wieselplus' } });
if (!r.ok) throw new Error('spiele.json: HTTP ' + r.status);
const spiele = (await r.json()).spiele ?? [];

const normName = n => String(n).toLowerCase().replace(/[\s\-]/g, '');
const esc = s => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const fold = l => { const out = []; let b = Buffer.from(l); while (b.length > 74) { let n = 74; while ((b[n] & 0xc0) === 0x80) n--; out.push(b.subarray(0, n).toString()); b = Buffer.concat([Buffer.from(' '), b.subarray(n)]); } out.push(b.toString()); return out.join('\r\n'); };
const d8 = d => d.replace(/-/g, '');
const t6 = t => t.replace(':', '') + '00';
const plus = (datum, zeit, min) => { const [h, m] = zeit.split(':').map(Number), x = new Date(Date.UTC(...datum.split('-').map((v, i) => i === 1 ? v - 1 : +v), h, m + min)); return [x.toISOString().slice(0, 10), x.toISOString().slice(11, 16)]; };
const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
const ohneZeit = z => !z || z === '23:59';
const VTZ = ['BEGIN:VTIMEZONE', 'TZID:Europe/Berlin',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD', 'END:VTIMEZONE'];
const TAG = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

function ev({ uid, datum, von, dauer, titel, ort, info, abgesagt, rrule }) {
  const l = ['BEGIN:VEVENT', `UID:${uid}@wieselplus`, `DTSTAMP:${stamp}`];
  if (ohneZeit(von)) { const [n] = plus(datum, '12:00', 24 * 60); l.push(`DTSTART;VALUE=DATE:${d8(datum)}`, `DTEND;VALUE=DATE:${d8(n)}`); }
  else { const [bd, bz] = plus(datum, von, dauer); l.push(`DTSTART;TZID=Europe/Berlin:${d8(datum)}T${t6(von)}`, `DTEND;TZID=Europe/Berlin:${d8(bd)}T${t6(bz)}`); }
  if (rrule) l.push(rrule);
  l.push(`SUMMARY:${esc((abgesagt ? 'ABGESAGT: ' : '') + titel)}`);
  if (ort) l.push(`LOCATION:${esc(ort)}`);
  if (info) l.push(`DESCRIPTION:${esc(info)}`);
  if (abgesagt) l.push('STATUS:CANCELLED');
  l.push('END:VEVENT');
  return l;
}
const min = (a, b) => { const [h1, m1] = a.split(':').map(Number), [h2, m2] = b.split(':').map(Number); const d = h2 * 60 + m2 - h1 * 60 - m1; return d > 0 ? d : 90; };

await mkdir(DIR, { recursive: true });
const heute = new Date().toISOString().slice(0, 10);
const jahrAlt = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10);
const geschrieben = new Set();
const ARTEN = ['spiele', 'training', 'kg'];
const NAMEN = { spiele: 'Spiele', training: 'Training', kg: 'Kampfgericht' };
// alle nicht leeren Teilmengen in fester Reihenfolge, z. B. ['spiele','kg']
const AUSWAHL = [1, 2, 3, 4, 5, 6, 7].map(m => ARTEN.filter((_, i) => m & (1 << i)));
for (const t of teams) {
  const E = { spiele: [], training: [], kg: [] };
  let L = E.spiele;
  for (const s of spiele) {
    if (String(s.teamId) !== String(t.teamId) || s.datum < jahrAlt) continue;
    const erg = s.ergebnis && s.ergebnis !== '0:0' ? ` (${s.ergebnis})` : '';
    L.push(...ev({ uid: 'g' + s.id, datum: s.datum, von: s.zeit, dauer: 120, titel: `🏀 ${s.heim} – ${s.gast}${erg}`,
      ort: [s.halle, s.adresse].filter(Boolean).join(', '), info: [s.liga, s.spieltag ? `${s.spieltag}. Spieltag` : '', s.heimspiel ? 'Heimspiel' : 'Auswärtsspiel'].filter(Boolean).join(' · '),
      abgesagt: s.abgesagt || s.verzicht }));
  }
  L = E.kg;
  for (const s of spiele) {
    if (!s.heimspiel || !kg[s.id] || normName(kg[s.id]) !== normName(t.name) || s.datum < jahrAlt) continue;
    L.push(...ev({ uid: 'k' + s.id, datum: s.datum, von: s.zeit, dauer: 120, titel: `Kampfgericht: ${s.heim} – ${s.gast}`,
      ort: [s.halle, s.adresse].filter(Boolean).join(', '), info: `Kampfgericht-Dienst beim Heimspiel (${s.liga ?? ''})`, abgesagt: s.abgesagt || s.verzicht }));
  }
  L = E.training;
  for (const tr of t.trainings || []) {
    // erster passender Wochentag ab heute (vergangene Trainings braucht im Kalender niemand)
    const d = new Date(heute + 'T12:00:00Z'); while (d.getUTCDay() !== Number(tr.tag)) d.setUTCDate(d.getUTCDate() + 1);
    L.push(...ev({ uid: `o${t.slug}-${tr.tag}-${tr.von}-${tr.halle}`.replace(/[^a-zA-Z0-9-]/g, ''), datum: d.toISOString().slice(0, 10), von: tr.von, dauer: min(tr.von, tr.bis),
      titel: `Training ${t.name}`, ort: tr.halle, info: 'Trainingszeit laut Vereinsseite. Einzelne Ausfälle stehen nur in WieselPlus.', rrule: `RRULE:FREQ=WEEKLY;BYDAY=${TAG[tr.tag]}` }));
  }
  for (const arten of AUSWAHL) {
    const alles = arten.length === ARTEN.length, datei = alles ? `${t.slug}.ics` : `${t.slug}-${arten.join('-')}.ics`;
    const name = 'Wiesel ' + t.name + (alles ? '' : ' – ' + arten.map(a => NAMEN[a]).join(', '));
    const K = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Weddinger Wiesel//WieselPlus//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
      `X-WR-CALNAME:${esc(name)}`, 'X-WR-TIMEZONE:Europe/Berlin', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H', ...VTZ,
      ...['spiele', 'kg', 'training'].filter(a => arten.includes(a)).flatMap(a => E[a]), 'END:VCALENDAR'];
    // nur schreiben, wenn sich mehr als der Zeitstempel geändert hat (sonst gäbe es bei jedem Lauf einen Commit)
    const neu = K.map(fold).join('\r\n') + '\r\n', ohne = x => x.replace(/^DTSTAMP:.*$/gm, '');
    const alt = await readFile(`${DIR}/${datei}`, 'utf8').catch(() => '');
    if (ohne(alt) !== ohne(neu)) await writeFile(`${DIR}/${datei}`, neu);
    geschrieben.add(datei);
  }
}
for (const f of await readdir(DIR)) if (f.endsWith('.ics') && !geschrieben.has(f)) await unlink(`${DIR}/${f}`);
console.log(`${geschrieben.size} Kalender geschrieben.`);
