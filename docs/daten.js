// WieselPlus – Import und Export für Trainer (Verwalten → „Import & Export“). Wird erst beim Öffnen nachgeladen.
// Import:  Mitglieder aus CSV/Excel (.xlsx) oder eingefügtem Text, Termine aus einer iCal-Datei (.ics, z. B. Kalender-Sync von SpielerPlus).
// Export:  Kader, Termine mit Zusagen, Statistik und Kasse als Excel (.xlsx) oder CSV; komplettes Backup des Teams als JSON.
// Alte Anwesenheit: einmalig beim Umzug je Person Trainings/Spiele „da / von“ eintragen (teams/{t}.altwerte, Rechnung in erfolge.js: altVon).
// Excel wird ohne fremde Bibliothek gelesen und geschrieben (xlsx = ZIP mit XML). Die Parser oben sind reine Funktionen (tests/daten.test.mjs).

// ---------- ZIP ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
// ZIP ohne Kompression (für unsere kleinen Excel-Dateien völlig ausreichend)
export function zipSchreiben(dateien) {
  const enc = new TextEncoder(), teile = [], zentral = [];
  let pos = 0;
  for (const [name, inhalt] of dateien) {
    const n = enc.encode(name), d = typeof inhalt === 'string' ? enc.encode(inhalt) : inhalt, crc = crc32(d);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true); lh.setUint32(14, crc, true); lh.setUint32(18, d.length, true); lh.setUint32(22, d.length, true);
    lh.setUint16(26, n.length, true); lh.setUint16(28, 0, true);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true); ch.setUint32(16, crc, true); ch.setUint32(20, d.length, true); ch.setUint32(24, d.length, true);
    ch.setUint16(28, n.length, true); ch.setUint32(42, pos, true);
    teile.push(new Uint8Array(lh.buffer), n, d); zentral.push(new Uint8Array(ch.buffer), n);
    pos += 30 + n.length + d.length;
  }
  const zl = zentral.reduce((s, x) => s + x.length, 0), ende = new DataView(new ArrayBuffer(22));
  ende.setUint32(0, 0x06054b50, true); ende.setUint16(8, dateien.length, true); ende.setUint16(10, dateien.length, true);
  ende.setUint32(12, zl, true); ende.setUint32(16, pos, true);
  return new Blob([...teile, ...zentral, new Uint8Array(ende.buffer)]);
}
async function entpacken(daten, methode) {
  if (methode === 0) return daten;
  if (methode !== 8) throw new Error('Unbekannte Kompression in der Datei');
  if (typeof DecompressionStream === 'undefined') throw new Error('Dieser Browser kann keine Excel-Dateien lesen. Bitte als CSV speichern.');
  return new Uint8Array(await new Response(new Blob([daten]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
}
export async function zipLesen(buf) {
  const u = new Uint8Array(buf), v = new DataView(u.buffer, u.byteOffset, u.byteLength), dec = new TextDecoder();
  let e = u.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Keine gültige Excel-Datei (.xlsx)');
  const anzahl = v.getUint16(e + 10, true), out = {};
  let p = v.getUint32(e + 16, true);
  for (let i = 0; i < anzahl; i++) {
    const methode = v.getUint16(p + 10, true), gross = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), kl = v.getUint16(p + 32, true), lh = v.getUint32(p + 42, true);
    const name = dec.decode(u.subarray(p + 46, p + 46 + nl));
    const start = lh + 30 + v.getUint16(lh + 26, true) + v.getUint16(lh + 28, true);
    out[name] = { methode, daten: u.subarray(start, start + gross) };
    p += 46 + nl + xl + kl;
  }
  return { namen: Object.keys(out), text: async n => out[n] ? dec.decode(await entpacken(out[n].daten, out[n].methode)) : null };
}

// ---------- Excel (.xlsx) ----------
const xmlEsc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const xmlText = s => s.replace(/&(lt|gt|quot|apos|amp|#x?[0-9a-f]+);/gi, (_, x) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[x.toLowerCase()]
  ?? String.fromCodePoint(x[1].toLowerCase() === 'x' ? parseInt(x.slice(2), 16) : parseInt(x.slice(1), 10))));
const spalte = i => { let s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
// blaetter: [{name, zeilen: [[zelle …] …]}]; erste Zeile fett und fixiert. Zahlen bleiben Zahlen.
export function xlsxSchreiben(blaetter) {
  const ws = blaetter.map(b => {
    const breiten = [];
    for (const z of b.zeilen) z.forEach((c, i) => { breiten[i] = Math.min(60, Math.max(breiten[i] || 6, String(c ?? '').length + 2)); });
    const rows = b.zeilen.map((z, r) => `<row r="${r + 1}">${z.map((c, i) => {
      if (c == null || c === '') return '';
      const ref = spalte(i) + (r + 1), st = r === 0 ? ' s="1"' : '';
      return typeof c === 'number' && isFinite(c) ? `<c r="${ref}"${st}><v>${c}</v></c>` : `<c r="${ref}"${st} t="inlineStr"><is><t xml:space="preserve">${xmlEsc(c)}</t></is></c>`;
    }).join('')}</row>`).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${breiten.length ? `<cols>${breiten.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : ''}<sheetData>${rows}</sheetData></worksheet>`;
  });
  const namen = blaetter.map(b => b.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
  return zipSchreiben([
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${ws.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${namen.map((n, i) => `<sheet name="${xmlEsc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${ws.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${ws.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ...ws.map((x, i) => [`xl/worksheets/sheet${i + 1}.xml`, x]),
  ]);
}
// Erstes Tabellenblatt einer .xlsx als Zeilen mit Texten. Zahlen kommen als Zahl (Datumsfelder sind in Excel Zahlen).
export async function xlsxLesen(buf) {
  const z = await zipLesen(buf), tag = n => `(?:[\\w.-]+:)?${n}`;
  const wb = await z.text('xl/workbook.xml'); if (!wb) throw new Error('Keine gültige Excel-Datei (.xlsx)');
  const rid = new RegExp(`<${tag('sheet')}\\b[^>]*?\\br:id="([^"]+)"`).exec(wb)?.[1] || new RegExp(`<${tag('sheet')}\\b[^>]*?:id="([^"]+)"`).exec(wb)?.[1];
  const rels = await z.text('xl/_rels/workbook.xml.rels') || '';
  let ziel = [...rels.matchAll(/<(?:\w+:)?Relationship\b[^>]*>/g)].map(m => m[0]).find(r => r.includes(`Id="${rid}"`))?.match(/Target="([^"]+)"/)?.[1] || 'worksheets/sheet1.xml';
  ziel = ziel.startsWith('/') ? ziel.slice(1) : 'xl/' + ziel.replace(/^\.\//, '');
  const sst = await z.text('xl/sharedStrings.xml'), strings = [];
  if (sst) for (const m of sst.matchAll(new RegExp(`<${tag('si')}>([\\s\\S]*?)</${tag('si')}>`, 'g')))
    strings.push([...m[1].matchAll(new RegExp(`<${tag('t')}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag('t')}>`, 'g'))].map(t => xmlText(t[1])).join(''));
  const blatt = await z.text(ziel); if (!blatt) throw new Error('Tabellenblatt nicht gefunden');
  const zeilen = [];
  for (const r of blatt.matchAll(new RegExp(`<${tag('row')}\\b[^>]*?(?:/>|>([\\s\\S]*?)</${tag('row')}>)`, 'g'))) {
    const nr = Number(/\br="(\d+)"/.exec(r[0].slice(0, r[0].indexOf('>')))?.[1]) || zeilen.length + 1, z2 = [];
    let i = 0;
    for (const c of (r[1] || '').matchAll(new RegExp(`<${tag('c')}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag('c')}>)`, 'g'))) {
      const ref = /\br="([A-Z]+)\d*"/.exec(c[1])?.[1];
      if (ref) i = [...ref].reduce((s, ch) => s * 26 + ch.charCodeAt(0) - 64, 0) - 1;
      const t = /\bt="(\w+)"/.exec(c[1])?.[1], inhalt = c[2] || '';
      const v = new RegExp(`<${tag('v')}>([\\s\\S]*?)</${tag('v')}>`).exec(inhalt)?.[1];
      let w = '';
      if (t === 's') w = strings[Number(v)] ?? '';
      else if (t === 'inlineStr') w = [...inhalt.matchAll(new RegExp(`<${tag('t')}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag('t')}>`, 'g'))].map(x => xmlText(x[1])).join('');
      else if (t === 'str' || t === 'e') w = v != null ? xmlText(v) : '';
      else if (t === 'b') w = v === '1' ? 'ja' : 'nein';
      else if (v != null) w = Number(v);
      z2[i++] = w;
    }
    zeilen[nr - 1] = Array.from(z2, x => x ?? '');
  }
  return Array.from(zeilen, z3 => z3 || []);
}

// ---------- CSV ----------
// Erkennt Trennzeichen (; , Tab) und Anführungszeichen. Excel in Deutschland speichert mit „;“.
export function csvLesen(text) {
  text = text.replace(/^﻿/, '');
  const erste = text.split(/\r?\n/).find(l => l.trim()) || '';
  const zaehl = ch => erste.split(ch).length - 1;
  const trenner = ['\t', ';', ','].map(ch => [ch, zaehl(ch)]).sort((a, b) => b[1] - a[1])[0];
  const sep = trenner[1] ? trenner[0] : '\u0000';
  const zeilen = []; let z = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"' && f === '') q = true;
    else if (c === sep) { z.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; z.push(f); zeilen.push(z); z = []; f = ''; }
    else f += c;
  }
  if (f !== '' || z.length) { z.push(f); zeilen.push(z); }
  return zeilen.map(r => r.map(x => x.trim())).filter(r => r.some(x => x !== ''));
}
const csvFeld = v => { const s = v == null ? '' : typeof v === 'number' ? String(v).replace('.', ',') : String(v); return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const csvSchreiben = zeilen => '﻿' + zeilen.map(z => z.map(csvFeld).join(';')).join('\r\n') + '\r\n';
// Text aus einer Datei: erst UTF-8, sonst Windows-1252 (ältere Excel-CSV)
export function textDekodieren(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { return new TextDecoder('windows-1252').decode(buf); }
}

// ---------- Mitglieder erkennen ----------
export const FELDER = { '': '– ignorieren –', name: 'Name (ganz)', vorname: 'Vorname', nachname: 'Nachname', nr: 'Trikotnummer', email: 'E-Mail', rolle: 'Rolle', geb: 'Geburtstag', pos: 'Position' };
const KOPF = [
  ['email', /e-?mail|mail/i], ['vorname', /vorname|first\s*name|rufname/i], ['nachname', /nachname|familienname|last\s*name|surname|zuname/i],
  ['nr', /^(nr\.?|nummer|trikot.*|r[üu]cken.*|number|no\.?|#)$/i], ['geb', /geburt|birth|geb\.?\s*dat|^geb\.?$/i],
  ['pos', /^pos(ition)?$/i], ['rolle', /rolle|funktion|role|typ$|^art$/i], ['name', /name|spieler|mitglied|person|teilnehmer/i],
];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Zuordnung Spalte → Feld; erkennt, ob die erste Zeile Überschriften enthält
export function spaltenRaten(zeilen) {
  const kopf = zeilen[0] || [], n = Math.max(0, ...zeilen.slice(0, 50).map(z => z.length));
  const ausKopf = kopf.map(h => typeof h === 'string' ? KOPF.find(([, re]) => re.test(h.trim()))?.[0] || '' : '');
  const hatKopf = ausKopf.some(Boolean) && !kopf.some(h => EMAIL.test(String(h).trim()));
  const map = Array.from({ length: n }, (_, i) => hatKopf ? ausKopf[i] || '' : '');
  // doppelte Zuordnungen auflösen (die erste gewinnt)
  map.forEach((f, i) => { if (f && map.indexOf(f) < i) map[i] = ''; });
  const daten = zeilen.slice(hatKopf ? 1 : 0, 30);
  const anteil = (i, re) => { const w = daten.map(z => String(z[i] ?? '').trim()).filter(Boolean); return w.length ? w.filter(x => re.test(x)).length / w.length : 0; };
  if (!map.includes('email')) { const i = map.findIndex((f, j) => !f && anteil(j, EMAIL) > 0.6); if (i >= 0) map[i] = 'email'; }
  if (!map.includes('name') && !map.includes('vorname') && !map.includes('nachname')) {
    const i = map.findIndex((f, j) => !f && anteil(j, /[a-zäöüß]{2,}/i) > 0.6 && anteil(j, EMAIL) < 0.2); if (i >= 0) map[i] = 'name';
  }
  if (!map.includes('nr')) { const i = map.findIndex((f, j) => !f && anteil(j, /^\d{1,3}$/) > 0.8); if (i >= 0) map[i] = 'nr'; }
  return { map, hatKopf };
}
// Geburtstag → "MM-TT" (so speichert „Mein Profil“ ihn); versteht 24.12.1999, 1999-12-24, 24.12. und Excel-Datumszahlen
export function gebParsen(v) {
  if (v === '' || v == null) return '';
  if (typeof v === 'number' || /^\d{5}(\.\d+)?$/.test(String(v))) { const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(v)) * 864e5); return `${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`; }
  const s = String(v).trim(); let m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) return `${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  if ((m = /^(\d{1,2})[./](\d{1,2})[./]?(\d{2,4})?$/.exec(s))) return Number(m[2]) <= 12 && Number(m[1]) <= 31 ? `${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
  return '';
}
const ROLLE = v => { const s = String(v || '').toLowerCase(); return /co[\s-]*trainer|assist/.test(s) ? 'Co-Trainer' : /trainer|coach/.test(s) ? 'Trainer' : /betreu|manager|teamleit|kassen|eltern/.test(s) ? 'Betreuer' : 'Spieler'; };
const POS = v => { const s = String(v || '').toUpperCase().replace(/[^A-Z]/g, ''); return ({ PG: 'PG', SG: 'SG', SF: 'SF', PF: 'PF', C: 'C', POINTGUARD: 'PG', SHOOTINGGUARD: 'SG', SMALLFORWARD: 'SF', POWERFORWARD: 'PF', CENTER: 'C', AUFBAU: 'PG', FLUEGEL: 'SF', FLGEL: 'SF' })[s] || ''; };
// Zeilen → Personen {name, nr, email, rolle, geb, pos}
export function personenAus(zeilen, map, hatKopf) {
  const get = (z, f) => { const i = map.indexOf(f); return i < 0 ? '' : z[i] ?? ''; };
  return zeilen.slice(hatKopf ? 1 : 0).map(z => {
    const name = [String(get(z, 'name')).trim() || [get(z, 'vorname'), get(z, 'nachname')].map(x => String(x).trim()).filter(Boolean).join(' ')][0].replace(/\s+/g, ' ');
    let nr = String(get(z, 'nr')).trim().replace(/^#/, ''); if (!/^\d{1,3}$/.test(nr)) nr = '';
    return { name: name.slice(0, 60), nr, email: String(get(z, 'email')).trim().toLowerCase(), rolle: ROLLE(get(z, 'rolle')), geb: gebParsen(get(z, 'geb')), pos: POS(get(z, 'pos')) };
  }).filter(p => p.name);
}

// ---------- iCal (.ics) ----------
const icsText = s => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
// Zeitpunkt aus DTSTART/DTEND → {datum: 'JJJJ-MM-TT', zeit: 'HH:MM' | ''}; UTC-Zeiten (…Z) in deutsche Zeit
export function icsZeit(wert, params = '') {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(wert.trim()); if (!m) return null;
  if (!m[4] || /VALUE=DATE(?!-)/i.test(params)) return { datum: `${m[1]}-${m[2]}-${m[3]}`, zeit: '' };
  if (m[7]) {
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
    const t = Object.fromEntries(new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(p => [p.type, p.value]));
    return { datum: `${t.year}-${t.month}-${t.day}`, zeit: `${t.hour}:${t.minute}` };
  }
  return { datum: `${m[1]}-${m[2]}-${m[3]}`, zeit: `${m[4]}:${m[5]}` };
}
const ART_RATEN = titel => /training|übungs|athletik|practice/i.test(titel) ? 'training'
  : /\b(spiel|match|game|heim|auswärts|vs\.?|gegen|pokal|liga)\b|\s[-–:]\s.+|@/i.test(titel) && !/abend|feier|party|essen|turnier|versammlung|ausflug|fahrt/i.test(titel) ? 'spiel' : 'extra';
export function icsLesen(text) {
  const zeilen = text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
  const out = []; let e = null;
  for (const z of zeilen) {
    if (z === 'BEGIN:VEVENT') { e = {}; continue; }
    if (z === 'END:VEVENT') { if (e) out.push(e); e = null; continue; }
    if (!e) continue;
    const i = z.indexOf(':'); if (i < 0) continue;
    const [name, ...params] = z.slice(0, i).split(';');
    e[name.toUpperCase()] = { wert: z.slice(i + 1), params: params.join(';') };
  }
  return out.map(x => {
    const s = x.DTSTART && icsZeit(x.DTSTART.wert, x.DTSTART.params); if (!s) return null;
    const en = x.DTEND && icsZeit(x.DTEND.wert, x.DTEND.params);
    const titel = icsText(x.SUMMARY?.wert || 'Termin').trim().slice(0, 80);
    const r = Object.fromEntries((x.RRULE?.wert || '').split(';').filter(Boolean).map(p => p.split('=')));
    let wiederholung = 'keine', serieBis = null, reiheUnklar = false;
    if (x.RRULE) {
      const iv = Number(r.INTERVAL || 1);
      wiederholung = r.FREQ === 'WEEKLY' && iv === 1 ? 'w1' : r.FREQ === 'WEEKLY' && iv === 2 ? 'w2' : r.FREQ === 'MONTHLY' && iv === 1 ? 'm1' : r.FREQ === 'DAILY' && iv === 7 ? 'w1' : r.FREQ === 'DAILY' && iv === 14 ? 'w2' : 'keine';
      if (wiederholung === 'keine' || (r.BYDAY && r.BYDAY.split(',').length > 1)) { wiederholung = 'keine'; reiheUnklar = true; }
      else if (r.UNTIL) serieBis = icsZeit(r.UNTIL.slice(0, 15).replace(/Z?$/, r.UNTIL.endsWith('Z') ? 'Z' : ''))?.datum || null;
      else if (r.COUNT) { const d = new Date(s.datum + 'T12:00:00'), n = Number(r.COUNT) - 1;
        if (wiederholung === 'm1') d.setMonth(d.getMonth() + n); else d.setDate(d.getDate() + n * (wiederholung === 'w2' ? 14 : 7));
        serieBis = d.toLocaleDateString('sv-SE'); }
      else serieBis = null; // endlos → die App braucht ein Ende; wird beim Import auf ein Jahr gesetzt
    }
    return { uid: x.UID?.wert || '', titel, datum: s.datum, von: s.zeit, bis: en && en.datum === s.datum ? en.zeit : '',
      ort: icsText(x.LOCATION?.wert || '').trim().slice(0, 80), info: icsText(x.DESCRIPTION?.wert || '').trim().slice(0, 500),
      abgesagt: /CANCELLED/i.test(x.STATUS?.wert || ''), wiederholung, serieBis, reiheUnklar, art: ART_RATEN(titel) };
  }).filter(Boolean).sort((a, b) => (a.datum + a.von).localeCompare(b.datum + b.von));
}

// ---------- Oberfläche ----------
import { saisonsVon, saisonName } from './profil.js?v=5';

// ---------- Alte Anwesenheit (reine Funktionen, getestet in tests/daten.test.mjs) ----------
// Eingefügte Liste lesen: je Zeile Name, dann „da/von“ für Trainings und optional für Spiele, z. B. „Jonas Becker 25/32 8/12“
// (auch „25 von 32“, Tab/;/, als Trenner). Ergebnis: { werte: {mid: {t, tn, s, sn}}, unbekannt: [Zeilen ohne passenden Namen] }
const normName = n => String(n || '').toLowerCase().replace(/ı/g, 'i').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9ß]+/g, ' ').trim();
export function altListeLesen(text, mitglieder) {
  const werte = {}, unbekannt = [], nach = new Map(mitglieder.map(m => [normName(m.name), m.id]));
  for (const roh of String(text || '').split(/\r?\n/)) {
    const z = roh.trim(); if (!z) continue;
    const paare = [...z.matchAll(/(\d+)\s*(?:\/|von|of)\s*(\d+)/gi)], name = normName(z.slice(0, paare[0]?.index ?? z.length).replace(/[;,\t:]+$/, ''));
    const mid = nach.get(name) || [...nach].find(([n]) => name && (n.startsWith(name + ' ') || n.endsWith(' ' + name)))?.[1];
    if (!mid || !paare.length) { unbekannt.push(z); continue; }
    const [t, s] = paare; werte[mid] = { t: +t[1], tn: +t[2], s: s ? +s[1] : 0, sn: s ? +s[2] : 0 };
  }
  return { werte, unbekannt };
}
// Tabelle (Excel/CSV/aus Excel kopiert) lesen: Spalten Name, Trainings da, Trainings von, Spiele da, Spiele von, Im Team seit.
// Mit Kopfzeile (Namen frei, z. B. „Trainings dabei“, „Trainings gesamt“) oder ohne in genau dieser Reihenfolge.
// Ergebnis: { werte: {mid: {t, tn, s, sn}}, seit: {mid: 'JJJJ-MM-TT'}, unbekannt: [Namen] }
export const ALT_KOPF = ['Name', 'Trainings da', 'Trainings von', 'Spiele da', 'Spiele von', 'Im Team seit'];
export function datumParsen(v) {
  if (v === '' || v == null) return '';
  if (typeof v === 'number' || /^\d{5}(\.\d+)?$/.test(String(v))) return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(v)) * 864e5).toISOString().slice(0, 10);
  const s = String(v).trim(); let m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  if ((m = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/.exec(s)) && +m[2] <= 12 && +m[1] <= 31) return `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return '';
}
export function altTabelleLesen(zeilen, mitglieder) {
  const z = zeilen.filter(r => r.some(c => String(c ?? '').trim()));
  const kopf = z.length && !z[0].slice(1).some(c => /^\d+$/.test(String(c ?? '').trim())) ? z[0].map(c => String(c ?? '').toLowerCase()) : null;
  const spalte = (re, std) => { if (!kopf) return std; const i = kopf.findIndex(re); return i; };
  const tr = c => /train|übung|practice/.test(c), sp = c => /spiel(?!er)|game|match/.test(c), von = c => /von|gesamt|soll|total|of|max|alle/.test(c);
  const S = { name: spalte(c => /name|spieler|person/.test(c), 0), t: spalte(c => tr(c) && !von(c), 1), tn: spalte(c => tr(c) && von(c), 2),
    s: spalte(c => sp(c) && !von(c), 3), sn: spalte(c => sp(c) && von(c), 4), seit: spalte(c => /seit|beitritt|eintritt|since|join|start/.test(c), 5) };
  if (kopf && S.name < 0) S.name = 0;
  const nach = new Map(mitglieder.map(m => [normName(m.name), m.id])), werte = {}, seit = {}, unbekannt = [];
  const zahl = v => { const s = String(v ?? '').trim(); return /^\d+$/.test(s) ? Number(s) : null; };
  for (const r of kopf ? z.slice(1) : z) {
    const name = normName(r[S.name]); if (!name) continue;
    const mid = nach.get(name) || [...nach].find(([n]) => n.startsWith(name + ' ') || n.endsWith(' ' + name))?.[1];
    if (!mid) { unbekannt.push(String(r[S.name]).trim()); continue; }
    const [t, tn, s, sn] = ['t', 'tn', 's', 'sn'].map(k => S[k] >= 0 ? zahl(r[S[k]]) : null);
    if (t != null || s != null) werte[mid] = { t: t ?? 0, tn: t == null ? 0 : tn ?? t, s: s ?? 0, sn: s == null ? 0 : sn ?? s };
    const d = S.seit >= 0 ? datumParsen(r[S.seit]) : ''; if (d) seit[mid] = d;
  }
  return { werte, seit, unbekannt };
}
// altwerte des Teams für eine Saison [ab, bis) ersetzen: Einträge dieser Saison weg, neuer Eintrag unter dem Stand (leer = nur löschen)
export function altwerteNeu(alt, ab, bis, stand, p) {
  const neu = Object.fromEntries(Object.entries(alt || {}).filter(([k]) => k < ab || (bis && k >= bis)));
  if (Object.keys(p).length) neu[stand] = p;
  return neu;
}

let A = null; // Schnittstelle zu team.js: { S, fb, TEAM, zeige, esc, … }
const $ = s => document.querySelector(s);
function herunterladen(inhalt, name, typ) {
  const blob = inhalt instanceof Blob ? inhalt : new Blob([inhalt], { type: typ });
  const url = URL.createObjectURL(blob), a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
}
const dateiName = endung => `wieselplus-${A.S.team?.slug || A.TEAM}-${A.heute}.${endung}`;
const knopf = (dx, text, alt = true) => `<button type="button" class="btn ${alt ? 'alt ' : ''}small" data-dx="${dx}">${text}</button>`;

export function dDaten(api) {
  A = api;
  const { zeige, S } = A;
  zeige('Import & Export', `<div class="menu links">
    <button class="mp" data-dx="imp-mitglieder">${A.ICON.teams}<span>Mitglieder importieren<small>aus Excel, CSV oder einer kopierten Liste</small></span></button>
    <button class="mp" data-dx="imp-termine">${A.ICON.kal}<span>Termine importieren<small>aus einer Kalenderdatei (.ics), z. B. von SpielerPlus</small></span></button>
    <button class="mp" data-dx="alt">${A.ICON.teams}<span>Alte Anwesenheit übernehmen<small>einmalig beim Umzug: Trainings und Spiele „da / von“ je Person</small></span></button>
    <button class="mp" data-dx="export">${A.ICON.liste}<span>Daten exportieren<small>Kader, Zusagen, Statistik${S.kw ? ', Kasse' : ''} als Excel oder CSV</small></span></button>
    <button class="mp" data-dx="backup">${A.ICON.app}<span>Komplettes Backup<small>alle Daten des Teams als JSON-Datei</small></span></button>
  </div>
  <p class="hint">Umzug von SpielerPlus: SpielerPlus bietet keinen Export von Mitgliedern, Zusagen oder Kasse. Termine holst du dir über den Kalender-Sync (Team → Einstellungen → Kalender-Sync), Mitglieder per Liste. Anleitung unter Hilfe → „Daten aus SpielerPlus übernehmen“.</p>`);
  binden();
}
// Merker als Variable, nicht als data-dx am Dialog: sonst passt closest('[data-dx]') auf den Dialog selbst und schluckt jeden Klick (auch ✕).
let gebunden = false;
function binden() {
  const dlg = $('#dlg');
  if (gebunden) return; gebunden = true;
  dlg.addEventListener('click', async ev => {
    const t = ev.target.closest('button[data-dx]'); if (!t || !A) return;
    ev.preventDefault(); ev.stopPropagation();
    try { await aktion(t.dataset.dx, t); } catch (e) { console.error(e); alert('Fehler: ' + (e.message || e.code || e)); }
  }, true);
}
async function aktion(a, t) {
  if (a === 'start') return dDaten(A);
  if (a === 'imp-mitglieder') return dMitgliederImport();
  if (a === 'imp-termine') return dTermineImport();
  if (a === 'export') return dExport();
  if (a === 'alt') return dAltwerte();
  if (a === 'alt-liste') return altListe();
  if (a === 'alt-vorlage') return altVorlage();
  if (a === 'alt-speichern') return altSpeichern(t);
  if (a === 'backup') return backup(t);
  if (a === 'm-lesen') return mitgliederLesen();
  if (a === 'm-speichern') return mitgliederSpeichern(t);
  if (a === 't-speichern') return termineSpeichern(t);
  if (a.startsWith('x-')) return exportieren(a.slice(2));
}

// ----- Alte Anwesenheit -----
const tagMinus = (d, n = 1) => new Date(new Date(d + 'T12:00:00').getTime() - n * 864e5).toLocaleDateString('sv-SE');
function altSaisons() {
  const { S, heute } = A;
  return saisonsVon(S.doc, tagMinus(heute, 3 * 366), heute).reverse();
}
function altStandard(s) {
  const { S, heute } = A, da = Object.keys(S.doc.altwerte || {}).find(k => k >= s.ab && k < s.bis);
  if (da) return da;
  if (s.bis <= heute) return tagMinus(s.bis);
  const seit = A.teamSeit(S); return seit > s.ab && seit <= heute ? tagMinus(seit) : tagMinus(heute);
}
function dAltwerte(ab) {
  const { S, esc, heute } = A, ss = altSaisons(), s = ss.find(x => x.ab === ab) || ss[0], stand = altStandard(s);
  const p = (S.doc.altwerte || {})[Object.keys(S.doc.altwerte || {}).find(k => k >= s.ab && k < s.bis)] || {};
  const haeufig = f => { const z = {}; for (const x of Object.values(p)) if (x[f]) z[x[f]] = (z[x[f]] || 0) + 1; return Object.entries(z).sort((a, b) => b[1] - a[1])[0]?.[0] || ''; };
  const tn = haeufig('tn'), sn = haeufig('sn');
  const ms = [...A.aktive()].sort((a, b) => ((a.rolle || 'Spieler') !== 'Spieler') - ((b.rolle || 'Spieler') !== 'Spieler') || a.name.localeCompare(b.name, 'de'));
  const feld = (mid, f, v, auto) => `<input data-alt="${esc(mid)}" data-f="${f}" inputmode="numeric" value="${v === '' || v == null ? '' : esc(String(v))}"${auto ? ' data-auto="1"' : ''}${!auto && f.endsWith('n') ? ' class="geaend"' : ''} aria-label="${f}">`;
  const zeile = m => { const x = p[m.id], hat = !!x;
    return `<tr class="awn"><td>${esc(m.name)}${(m.rolle || 'Spieler') !== 'Spieler' ? ` <span class="hint">· ${esc(m.rolle)}</span>` : ''}</td>
      <td class="awz">${feld(m.id, 't', hat ? x.t : '')} / ${feld(m.id, 'tn', hat ? x.tn : tn, !hat || !x.tn || String(x.tn) === tn)}</td>
      <td class="awz">${feld(m.id, 's', hat && x.sn ? x.s : '')} / ${feld(m.id, 'sn', hat && x.sn ? x.sn : sn, !hat || !x.sn || String(x.sn) === sn)}</td></tr>
      <tr class="aws"><td colspan="3"><label class="awseit hint">im Team seit <input type="date" data-seit="${esc(m.id)}" value="${esc(m.seit || '')}" max="${heute}"></label></td></tr>`; };
  A.zeige('Alte Anwesenheit übernehmen', `<p class="hint">Einmalig für den Umzug, z. B. aus SpielerPlus: wie oft jede Person bis zum Start mit WieselPlus da war. Die Zahlen zählen im Profil (Trainings, Quote, Spiele), in der Statistik „ganze Saison“ und bei Abzeichen nach Anzahl – nicht für Level, Meilensteine, Treue und Rekorde.</p>
    <div class="f"><label>Saison<select id="alt-saison">${ss.map(x => `<option value="${x.ab}"${x.ab === s.ab ? ' selected' : ''}>${esc(saisonName(x.ab))} (ab ${A.fmtDay(x.ab)})${x.bis > heute ? ' · läuft' : ''}</option>`).join('')}</select></label>
    <label>Stand bis<input type="date" id="alt-stand" value="${stand}" min="${s.ab}" max="${s.bis > heute ? tagMinus(heute) : tagMinus(s.bis)}"></label>
    <label>Trainings gesamt<input id="alt-tn" inputmode="numeric" value="${esc(tn)}"></label><label>Spiele gesamt<input id="alt-sn" inputmode="numeric" value="${esc(sn)}"></label></div>
    <p class="hint" style="margin-top:-4px">„Stand bis“ = letzter Tag, den die Zahlen abdecken (vorgeschlagen: Tag vor der ersten Antwort in WieselPlus). Spiele und Trainings bis dahin zählen nur über diese Zahlen. Die Gesamtzahlen gelten für alle, pro Person änderbar (z. B. wer später dazukam).</p>
    ${ms.length ? `<table class="aw"><tr><th>Name</th><th>Trainings</th><th>Spiele</th></tr>${ms.map(zeile).join('')}</table>` : '<div class="empty">Noch niemand im Kader.</div>'}
    <p class="hint">Leeres Feld = nichts übernehmen. Alle Felder leeren und speichern löscht die Werte dieser Saison.</p>
    <p class="hint">„Im Team seit“: Termine vor diesem Tag zählen für die Person nicht (Quote, Statistik, Trend, Abzeichen). Leer = von Anfang an dabei. Wer neu in den Kader kommt, bekommt automatisch den Tag des Eintrags.</p>
    <details><summary class="hint">… oder aus Excel/CSV übernehmen</summary>
    <p class="hint">Spalten: ${ALT_KOPF.join(', ')}. Am einfachsten die Vorlage herunterladen (alle aus dem Kader stehen schon drin), ausfüllen und hier wieder auswählen.</p>
    <p>${knopf('alt-vorlage', 'Vorlage (Excel) herunterladen')}</p>
    <div class="f"><label class="w">Datei (.xlsx oder .csv)<input type="file" id="alt-datei" accept=".csv,.txt,.tsv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>
    <label class="w">… oder Liste einfügen (z. B. aus Excel kopiert, oder „Jonas Becker 25/32 8/12“)<textarea id="alt-text" rows="4" placeholder="Jonas Becker 25/32 8/12&#10;Tom Schulz 8/32"></textarea></label></div>
    <p>${knopf('alt-liste', 'In die Tabelle übernehmen')}</p><div id="alt-unbekannt"></div></details>
    <p>${knopf('alt-speichern', 'Speichern', false)} ${knopf('start', 'Zurück zu Import & Export')}</p>`);
  $('#alt-saison').addEventListener('change', e => dAltwerte(e.target.value));
  $('#alt-datei').addEventListener('change', () => altListe().catch(e => alert('Fehler: ' + (e.message || e))));
  for (const f of ['tn', 'sn']) $('#alt-' + f).addEventListener('input', e => document.querySelectorAll(`#dlg input[data-f="${f}"][data-auto="1"]`).forEach(i => { i.value = e.target.value; }));
  document.querySelectorAll('#dlg input[data-f$="n"]').forEach(i => i.addEventListener('input', () => { i.dataset.auto = i.value === $('#alt-' + i.dataset.f).value ? '1' : ''; i.classList.toggle('geaend', !i.dataset.auto); }));
}
const altFeld = (mid, f) => document.querySelector(`#dlg input[data-alt="${CSS.escape(mid)}"][data-f="${f}"]`);
async function altListe() {
  const datei = $('#alt-datei')?.files?.[0], text = $('#alt-text').value;
  let r;
  if (datei) {
    const buf = await datei.arrayBuffer();
    if (/\.xls$/i.test(datei.name)) throw new Error('Alte .xls-Dateien gehen nicht. Bitte in Excel „Speichern unter“ → .xlsx oder CSV.');
    r = altTabelleLesen(/\.xlsx$/i.test(datei.name) || new Uint8Array(buf.slice(0, 2)).join() === '80,75' ? await xlsxLesen(buf) : csvLesen(textDekodieren(buf)), A.aktive());
    $('#alt-datei').value = '';
  } else if (/[\t;]/.test(text)) r = altTabelleLesen(csvLesen(text), A.aktive());
  else r = { seit: {}, ...altListeLesen(text, A.aktive()) };
  const { werte, seit, unbekannt } = r;
  for (const [mid, x] of Object.entries(werte)) for (const f of ['t', 'tn', 's', 'sn']) { const i = altFeld(mid, f); if (!i || (f.startsWith('s') && !x.sn)) continue; i.value = x[f]; if (f.endsWith('n')) i.dispatchEvent(new Event('input')); }
  for (const [mid, d] of Object.entries(seit)) { const i = document.querySelector(`#dlg input[data-seit="${CSS.escape(mid)}"]`); if (i) i.value = d; }
  const n = new Set([...Object.keys(werte), ...Object.keys(seit)]).size;
  $('#alt-unbekannt').innerHTML = `<p class="hint">${n} Personen übernommen.${unbekannt.length ? ` Nicht erkannt: ${unbekannt.map(A.esc).join(' · ')}` : ''}</p>`;
}
// Vorlage: alle aus dem Kader mit den Werten, die gerade im Fenster stehen
function altVorlage() {
  const v = (mid, f) => altFeld(mid, f)?.value ?? '', zeilen = [ALT_KOPF];
  for (const m of A.aktive()) { const s = document.querySelector(`#dlg input[data-seit="${CSS.escape(m.id)}"]`)?.value || '';
    zeilen.push([m.name, ...['t', 'tn', 's', 'sn'].map(f => { const x = v(m.id, f); return /^\d+$/.test(x) ? Number(x) : x; }), s ? `${s.slice(8)}.${s.slice(5, 7)}.${s.slice(0, 4)}` : '']); }
  herunterladen(xlsxSchreiben([{ name: 'Alte Anwesenheit', zeilen }]), dateiName('xlsx').replace('.xlsx', '-anwesenheit.xlsx'));
}
async function altSpeichern(btn) {
  const { S, fb, TEAM, heute } = A, s = altSaisons().find(x => x.ab === $('#alt-saison').value), stand = $('#alt-stand').value;
  const max = s.bis > heute ? tagMinus(heute) : tagMinus(s.bis);
  if (!stand || stand < s.ab || stand > max) return alert(`„Stand bis“ muss zwischen ${A.fmtDay(s.ab)} und ${A.fmtDay(max)} liegen.`);
  const zahl = v => { const n = Number(String(v).trim()); return String(v).trim() === '' ? null : Number.isInteger(n) && n >= 0 && n <= 999 ? n : NaN; };
  const p = {}, fehler = [];
  for (const m of A.aktive()) {
    const [t, tn, sp, sn] = ['t', 'tn', 's', 'sn'].map(f => zahl(altFeld(m.id, f)?.value ?? ''));
    if (t == null && sp == null) continue;
    if ([t, tn, sp, sn].some(Number.isNaN) || (t != null && (tn == null || t > tn)) || (sp != null && (sn == null || sp > sn))) { fehler.push(m.name); continue; }
    p[m.id] = { t: t ?? 0, tn: t == null ? 0 : tn, s: sp ?? 0, sn: sp == null ? 0 : sn };
  }
  if (fehler.length) return alert(`Bitte prüfen (ganze Zahlen, „da“ höchstens „von“): ${fehler.join(', ')}`);
  // „Im Team seit“ je Person (mitglieder[].seit); Personen per Einladungslink wandern dabei in die Kaderliste (wie beim Bearbeiten im Kader)
  let seitNeu = false;
  const liste = A.alleMitglieder().map(({ perLink, seit, ...x }) => {
    const i = document.querySelector(`#dlg input[data-seit="${CSS.escape(x.id)}"]`), v = i ? (i.value <= heute ? i.value : heute) : seit || '';
    if (v !== (seit || '')) seitNeu = true;
    return v ? { ...x, seit: v } : x;
  });
  btn.disabled = true;
  const neu = altwerteNeu(S.doc.altwerte, s.ab, s.bis, stand, p);
  await fb.fs.updateDoc(fb.fs.doc(fb.db, 'teams', TEAM), { altwerte: neu, ...(seitNeu ? { mitglieder: liste } : {}) });
  S.doc.altwerte = neu; if (seitNeu) S.doc.mitglieder = liste; A.render();
  A.zeige('Alte Anwesenheit gespeichert', `<p>${Object.keys(p).length ? `Für ${Object.keys(p).length} Personen gespeichert (Saison ${A.esc(saisonName(s.ab))}, Stand ${A.fmtDay(stand)}).` : `Die übernommenen Werte der Saison ${A.esc(saisonName(s.ab))} sind gelöscht.`}</p>
    <p class="hint">Sie zählen ab jetzt im Profil, in der Statistik „ganze Saison“ und bei Abzeichen nach Anzahl.</p><p>${knopf('alt', 'Nochmal ändern')} ${knopf('start', 'Zurück zu Import & Export')}</p>`);
}

// ----- Mitglieder -----
let M = null; // { zeilen, map, hatKopf }
function dMitgliederImport() {
  M = null;
  A.zeige('Mitglieder importieren', `<p class="hint">Eine Tabelle mit einer Zeile pro Person. Erkannt werden Spalten wie <b>Name</b> (oder Vor- und Nachname), <b>Nummer</b>, <b>E-Mail</b>, <b>Rolle</b>, <b>Geburtstag</b> und <b>Position</b>. Du kannst die Zuordnung danach ändern.</p>
    <div class="f"><label class="w">Datei (.xlsx oder .csv)<input type="file" id="dx-datei" accept=".csv,.txt,.tsv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"></label>
    <label class="w">… oder Liste einfügen (eine Person pro Zeile, Spalten mit Tab, ; oder ,)<textarea id="dx-text" rows="5" placeholder="Max Mustermann;7;max@example.de&#10;Erika Musterfrau;12"></textarea></label>
    <div class="w">${knopf('m-lesen', 'Vorschau', false)}</div></div>
    <div id="dx-vorschau"></div>
    <p class="hint">Aus SpielerPlus: Mitgliederliste im Browser öffnen, Namen markieren und kopieren, hier einfügen. Oder die Liste aus der Vereinsverwaltung als Excel speichern.</p>`);
  $('#dx-datei').addEventListener('change', () => mitgliederLesen());
}
async function mitgliederLesen() {
  const datei = $('#dx-datei')?.files?.[0], text = $('#dx-text')?.value.trim();
  let zeilen;
  if (datei) {
    const buf = await datei.arrayBuffer();
    if (/\.xls$/i.test(datei.name)) throw new Error('Alte .xls-Dateien gehen nicht. Bitte in Excel „Speichern unter“ → .xlsx oder CSV.');
    zeilen = /\.xlsx$/i.test(datei.name) || new Uint8Array(buf.slice(0, 2)).join() === '80,75' ? await xlsxLesen(buf) : csvLesen(textDekodieren(buf));
  } else if (text) zeilen = csvLesen(text);
  else return alert('Bitte eine Datei wählen oder eine Liste einfügen.');
  if (!zeilen.length) return alert('In der Datei stehen keine Zeilen.');
  M = { zeilen, ...spaltenRaten(zeilen) };
  vorschauMitglieder();
}
function pruefen(personen) {
  const { S } = A, alle = A.alleMitglieder(), namen = new Set(alle.map(m => m.name.trim().toLowerCase()));
  const mails = new Set(Object.keys(S.zug)), gesehen = new Set();
  return personen.map(p => {
    const k = p.name.toLowerCase(), probleme = [];
    let neu = true;
    if (namen.has(k)) { probleme.push('schon im Kader'); neu = false; }
    if (gesehen.has(k)) { probleme.push('doppelt in der Liste'); neu = false; }
    gesehen.add(k);
    if (p.email && !EMAIL.test(p.email)) { probleme.push('E-Mail ungültig, wird weggelassen'); p.email = ''; }
    if (p.email && mails.has(p.email)) { probleme.push('E-Mail schon vergeben, wird weggelassen'); p.email = ''; }
    if (p.email) mails.add(p.email);
    return { ...p, neu, probleme };
  });
}
function vorschauMitglieder() {
  const { esc } = A, { zeilen, map, hatKopf } = M;
  M.personen = pruefen(personenAus(zeilen, map, hatKopf));
  const bsp = zeilen[hatKopf ? 1 : 0] || [];
  const auswahl = map.map((f, i) => `<label>${esc(hatKopf ? zeilen[0][i] || `Spalte ${i + 1}` : `Spalte ${i + 1}`)}<span class="hint"> z. B. „${esc(String(bsp[i] ?? '').slice(0, 24))}“</span><select data-spalte="${i}">${Object.entries(FELDER).map(([k, t]) => `<option value="${k}"${k === f ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`).join('');
  const neu = M.personen.filter(p => p.neu).length;
  const namenDa = ['name', 'vorname', 'nachname'].some(f => map.includes(f));
  const spalten = `<details${namenDa ? '' : ' open'}><summary><b>Spalten zuordnen</b> <span class="hint">(${map.filter(Boolean).map(f => FELDER[f]).join(', ') || 'nichts erkannt'})</span></summary><div class="f">${auswahl}<label class="w chk"><input type="checkbox" id="dx-kopf"${hatKopf ? ' checked' : ''}> erste Zeile ist eine Überschrift</label></div></details>`;
  $('#dx-vorschau').innerHTML = `${spalten}
    <h3>${M.personen.length} Personen gefunden, ${neu} neu</h3>
    ${M.personen.length ? `<div class="scroll"><table><tr><th></th><th>#</th><th>Name</th><th>Rolle</th><th>E-Mail</th><th>Hinweis</th></tr>${M.personen.map((p, i) => `<tr><td><input type="checkbox" data-pi="${i}"${p.neu ? ' checked' : ''}></td><td class="nr">${esc(p.nr)}</td><td>${esc(p.name)}${p.geb ? ` <span class="hint">🎂 ${esc(p.geb.slice(3))}.${esc(p.geb.slice(0, 2))}.</span>` : ''}</td><td>${esc(p.rolle)}${p.pos ? ` <span class="hint">${esc(p.pos)}</span>` : ''}</td><td class="hint">${esc(p.email || '–')}</td><td class="hint">${esc(p.probleme.join(', '))}</td></tr>`).join('')}</table></div>
    <p class="hint">Wer eine E-Mail hat, kann sich gleich mit dieser Adresse anmelden und sieht das Team (als Mitglied). Trainer-Rechte vergibst du danach im Kader. Ohne E-Mail kannst du später einen Einladungslink schicken.</p>
    <p>${knopf('m-speichern', 'Ausgewählte in den Kader übernehmen', false)}</p>` : '<div class="hint">Keine Namen erkannt. Bitte die Spalte „Name“ zuordnen.</div>'}`;
  $('#dx-vorschau').querySelectorAll('[data-spalte]').forEach(s => s.addEventListener('change', () => {
    const i = Number(s.dataset.spalte); if (s.value) M.map = M.map.map(f => f === s.value ? '' : f); M.map[i] = s.value; vorschauMitglieder();
  }));
  $('#dx-kopf').addEventListener('change', e => { M.hatKopf = e.target.checked; vorschauMitglieder(); });
}
async function mitgliederSpeichern(btn) {
  const { S, fb, TEAM, uid } = A;
  const wahl = [...document.querySelectorAll('[data-pi]')].filter(x => x.checked).map(x => M.personen[Number(x.dataset.pi)]);
  if (!wahl.length) return alert('Niemand ausgewählt.');
  if (wahl.length > 150) return alert('Bitte höchstens 150 Personen auf einmal.');
  btn.disabled = true; btn.textContent = 'Speichert …';
  const { doc, writeBatch } = fb.fs, b = writeBatch(fb.db), neue = [];
  for (const p of wahl) {
    const m = { id: uid() + Math.random().toString(36).slice(2, 4), name: p.name, nr: p.nr, rolle: p.rolle };
    neue.push(m);
    if (p.email) {
      b.set(doc(fb.db, 'teams', TEAM, 'zugang', p.email), { email: p.email, rolle: 'mitglied', mitglied: m.id });
      b.set(doc(fb.db, 'users', p.email, 'teams', TEAM), { rolle: 'mitglied', mitglied: m.id });
    }
    if (p.geb || p.pos) b.set(doc(fb.db, 'teams', TEAM, 'namen', m.id), { name: m.name, nr: m.nr, ...(p.geb ? { geb: p.geb } : {}), ...(p.pos ? { pos: p.pos } : {}) });
  }
  const liste = [...A.alleMitglieder().map(({ perLink, ...x }) => x), ...neue];
  b.set(doc(fb.db, 'teams', TEAM), { mitglieder: liste }, { merge: true });
  await b.commit();
  S.doc.mitglieder = liste;
  A.render();
  A.zeige('Mitglieder importiert', `<p><b>${neue.length}</b> Personen stehen jetzt im Kader${wahl.some(p => p.email) ? `, ${wahl.filter(p => p.email).length} davon können sich direkt mit ihrer E-Mail anmelden` : ''}.</p>
    <p class="hint">Trainer-Rechte und Kassenwart vergibst du im Kader durch Antippen der Person. Wer keine E-Mail hat, bekommt den Einladungslink (Verwalten → Einladungslink).</p><p>${knopf('start', 'Zurück zu Import & Export')}</p>`);
}

// ----- Termine (iCal) -----
let T = null;
function dTermineImport() {
  T = null;
  A.zeige('Termine importieren', `<p class="hint">Eine Kalenderdatei (.ics). Die Termine werden als <b>Extras</b> angelegt, mit Zu- und Absagen wie gewohnt. Spiele und Trainings kommen in WieselPlus automatisch (Spielplan und Vereinsseite), deshalb sind sie in der Vorschau erst einmal abgewählt.</p>
    <div class="f"><label class="w">Kalenderdatei (.ics)<input type="file" id="dx-ics" accept=".ics,text/calendar"></label>
    <label class="w chk"><input type="checkbox" id="dx-alt"> auch vergangene Termine zeigen</label></div>
    <div id="dx-vorschau"></div>
    <details class="hint"><summary>So bekommst du die Datei aus SpielerPlus</summary><ol class="schritte">
      <li>In SpielerPlus im Team unter <b>Einstellungen → Kalender-Sync</b> den Kalender-Link kopieren.</li>
      <li>Den Link in die Adresszeile des Browsers einfügen, <code>webcal://</code> vorne durch <code>https://</code> ersetzen und öffnen. Der Browser lädt eine .ics-Datei herunter.</li>
      <li>Diese Datei hier auswählen.</li></ol>
      <p>Aus Google Kalender: Einstellungen → Kalender → „Exportieren“. Aus Apple Kalender: Ablage → Exportieren.</p></details>`);
  $('#dx-ics').addEventListener('change', async () => { const f = $('#dx-ics').files[0]; if (!f) return; T = icsLesen(textDekodieren(await f.arrayBuffer())); vorschauTermine(); });
  $('#dx-alt').addEventListener('change', () => T && vorschauTermine());
}
function vorschauTermine() {
  const { esc, S, heute, fmtDay } = A, alt = $('#dx-alt').checked;
  const da = new Set(Object.values(S.extras || {}).map(x => `${x.datum}|${(x.titel || '').toLowerCase()}`));
  const ARTEN = { spiel: 'Spiel?', training: 'Training?', extra: 'Extra' };
  T.forEach(e => { e.doppelt = da.has(`${e.datum}|${e.titel.toLowerCase()}`); e.laeuft = e.datum >= heute || (e.wiederholung !== 'keine' && (!e.serieBis || e.serieBis >= heute)); });
  const liste = T.map((e, i) => ({ e, i })).filter(({ e }) => alt || e.laeuft);
  const WD = { w1: 'jede Woche', w2: 'alle 2 Wochen', m1: 'jeden Monat' };
  $('#dx-vorschau').innerHTML = `<h3>${liste.length} Termine${T.length > liste.length ? ` <span class="hint">(${T.length - liste.length} vergangene ausgeblendet)</span>` : ''}</h3>
    ${liste.length ? `<div class="scroll"><table><tr><th></th><th>Datum</th><th>Titel</th><th>Art</th><th>Hinweis</th></tr>${liste.map(({ e, i }) => `<tr${e.abgesagt ? ' style="opacity:.5"' : ''}><td><input type="checkbox" data-ti="${i}"${e.art === 'extra' && !e.doppelt && !e.abgesagt && e.laeuft ? ' checked' : ''}></td>
      <td>${fmtDay(e.datum)}${e.von ? `<br><span class="hint">${esc(e.von)}${e.bis ? '–' + esc(e.bis) : ''}</span>` : ''}</td><td>${esc(e.titel)}${e.ort ? `<br><span class="hint">${esc(e.ort)}</span>` : ''}</td>
      <td>${ARTEN[e.art]}</td><td class="hint">${[e.doppelt ? 'gibt es schon' : '', e.abgesagt ? 'abgesagt' : '', e.wiederholung !== 'keine' ? `${WD[e.wiederholung]}${e.serieBis ? ' bis ' + fmtDay(e.serieBis) : ', ein Jahr lang'}` : '', e.reiheUnklar ? 'Wiederholung nicht übernehmbar, nur erster Termin' : ''].filter(Boolean).join(', ')}</td></tr>`).join('')}</table></div>
      <p class="hint">Mit „?“ markierte Termine sehen nach Spiel oder Training aus. Nimm sie nur, wenn sie nicht ohnehin schon in WieselPlus stehen.</p>
      <p>${knopf('t-speichern', 'Ausgewählte als Extras anlegen', false)}</p>` : '<div class="hint">Keine Termine in der Datei.</div>'}`;
}
async function termineSpeichern(btn) {
  const { fb, TEAM, uid, heute } = A;
  const wahl = [...document.querySelectorAll('[data-ti]')].filter(x => x.checked).map(x => T[Number(x.dataset.ti)]);
  if (!wahl.length) return alert('Kein Termin ausgewählt.');
  if (wahl.length > 400) return alert('Bitte höchstens 400 Termine auf einmal.');
  btn.disabled = true; btn.textContent = 'Speichert …';
  const { doc, writeBatch } = fb.fs, b = writeBatch(fb.db), einJahr = new Date(Date.now() + 365 * 864e5).toLocaleDateString('sv-SE');
  for (const e of wahl) {
    const serie = e.wiederholung !== 'keine';
    b.set(doc(fb.db, 'teams', TEAM, 'extras', uid() + Math.random().toString(36).slice(2, 4)), {
      titel: e.titel, datum: e.datum, von: e.von, bis: e.bis, ort: e.ort, info: e.info, wiederholung: e.wiederholung,
      serieBis: serie ? (e.serieBis || [einJahr, heute].sort()[1]) : null, fristStd: null, max: null, alle: true, personen: [], quelle: 'import' });
  }
  await b.commit();
  A.render();
  A.zeige('Termine importiert', `<p><b>${wahl.length}</b> Termine stehen jetzt unter Extras. Bearbeiten, absagen oder auf einzelne Personen beschränken kannst du sie wie jeden Extra-Termin.</p><p>${knopf('start', 'Zurück zu Import & Export')}</p>`);
}

// ----- Export -----
function dExport() {
  const { S, heute } = A, alle = A.alleTermine();
  const von = S.exp?.von || A.saisonStart() || alle[0]?.datum || heute, bis = S.exp?.bis || heute;
  A.zeige('Daten exportieren', `<div class="f"><label>von<input type="date" id="dx-von" value="${von}"></label><label>bis<input type="date" id="dx-bis" value="${bis}"></label>
    <label class="w chk"><input type="checkbox" id="dx-inaktiv"> auch inaktive Mitglieder</label></div>
    <p class="hint">Der Zeitraum gilt für Termine, Zusagen und Statistik. Ausgefallene Termine stehen in der Liste, zählen aber nicht in der Statistik.</p>
    <p>${knopf('x-xlsx', 'Alles als Excel (.xlsx)', false)}</p>
    <h3>Einzeln als CSV</h3><p class="aktionen">${knopf('x-kader', 'Kader')} ${knopf('x-zusagen', 'Termine & Zusagen')} ${knopf('x-statistik', 'Statistik')}${S.kw ? ` ${knopf('x-kasse', 'Kasse')} ${knopf('x-buchungen', 'Buchungen')}` : ''}</p>
    <p class="hint">Die Dateien enthalten persönliche Daten (Namen, E-Mails${S.kw ? ', Kassenstände' : ''}). Bitte nur im Team weitergeben.</p>`);
}
const ARTNAME = { spiel: 'Spiel', training: 'Training', extra: 'Extra' };
const STNAME = { y: 'Zusage', n: 'Absage', m: 'Vielleicht' };
const euroZahl = c => Math.round(c) / 100;
function tabellen() {
  const { S } = A, von = $('#dx-von').value, bis = $('#dx-bis').value, inaktiv = $('#dx-inaktiv').checked;
  S.exp = { von, bis };
  const ms = (inaktiv ? A.alleMitglieder() : A.aktive()).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  const ev = A.alleTermine().filter(e => e.datum >= von && e.datum <= bis);
  const T2 = {};
  const pos = { PG: 'Point Guard', SG: 'Shooting Guard', SF: 'Small Forward', PF: 'Power Forward', C: 'Center' };
  T2.kader = { name: 'Kader', zeilen: [['Nr', 'Name', 'Rolle', 'E-Mail', 'Zugang', 'Kassenwart', 'Position', 'Geburtstag', 'Status'],
    ...A.alleMitglieder().filter(m => inaktiv || !m.inaktiv).sort((a, b) => (a.name || '').localeCompare(b.name || '')).map(m => { const z = A.zugVon(m.id);
      return [/^\d+$/.test(m.nr || '') ? Number(m.nr) : m.nr || '', m.name, m.rolle, z?.email || '', z ? (z.rolle === 'trainer' ? 'Trainer' : 'Mitglied') : m.perLink ? 'per Link' : '', z?.kasse ? 'ja' : '',
        pos[m.pos] || m.pos || '', m.geb ? `${m.geb.slice(3)}.${m.geb.slice(0, 2)}.` : '', m.inaktiv ? 'inaktiv' : 'aktiv']; })] };
  const titel = e => e.typ === 'training' ? `Training${e.ort ? ' ' + e.ort : ''}` : e.titel;
  T2.zusagen = { name: 'Termine & Zusagen', zeilen: [['Datum', 'Uhrzeit', 'Art', 'Termin', 'Ort', 'fällt aus', 'Zusagen', 'Vielleicht', 'Absagen', 'offen', ...ms.map(m => m.name)],
    ...ev.map(e => {
      const z = { y: 0, m: 0, n: 0, o: 0 };
      const zellen = ms.map(m => { if (!A.fuer(e, m.id)) return '–'; const a = A.ant(e.id, m.id); z[a?.status || 'o']++; return a?.status ? STNAME[a.status] + (a.grund ? `: ${a.grund}` : '') : ''; });
      return [e.datum.split('-').reverse().join('.'), e.von ? e.von + (e.bis ? '–' + e.bis : '') : '', e.art === 'kg' ? 'Kampfgericht' : ARTNAME[e.typ], titel(e), e.ort || '', e.abgesagt ? 'ja' : '', z.y, z.m, z.n, z.o, ...zellen];
    })] };
  const quote = (a, b) => b ? Math.round(1000 * a / b) / 10 : '';
  T2.statistik = { name: 'Statistik', zeilen: [['Name', 'Rolle', 'Termine', 'Zusagen', 'Vielleicht', 'Absagen', 'offen', 'Zusagequote %', 'Trainings', 'Trainings zugesagt', 'Trainingsquote %', 'Spiele', 'Spiele zugesagt', 'Spielquote %'],
    ...ms.map(m => {
      const r = { y: 0, m: 0, n: 0, o: 0, t: 0, ty: 0, s: 0, sy: 0 };
      for (const e of ev) { if (e.abgesagt || !A.fuer(e, m.id)) continue; const st = A.ant(e.id, m.id)?.status || 'o'; r[st]++;
        if (e.typ === 'training') { r.t++; if (st === 'y') r.ty++; } if (e.typ === 'spiel') { r.s++; if (st === 'y') r.sy++; } }
      const n = r.y + r.m + r.n + r.o;
      return [m.name, m.rolle, n, r.y, r.m, r.n, r.o, quote(r.y, n), r.t, r.ty, quote(r.ty, r.t), r.s, r.sy, quote(r.sy, r.s)];
    })] };
  if (S.kw) {
    const KARTEN = { beitrag: 'Beitrag', strafe: 'Strafe', sonstiges: 'Sonstiges', zahlung: 'Zahlung', gutschrift: 'Gutschrift' };
    const namen = Object.fromEntries(A.alleMitglieder().map(m => [m.id, m.name]));
    T2.kasse = { name: 'Kasse', zeilen: [['Name', 'Forderungen €', 'Zahlungen/Gutschriften €', 'offen €'],
      ...A.alleMitglieder().filter(m => inaktiv || !m.inaktiv || A.buchungen(m.id).length).sort((a, b) => (a.name || '').localeCompare(b.name || '')).map(m => {
        const bs = A.buchungen(m.id), f = bs.filter(x => x.betrag > 0).reduce((s, x) => s + x.betrag, 0), z = -bs.filter(x => x.betrag < 0).reduce((s, x) => s + x.betrag, 0);
        return [m.name, euroZahl(f), euroZahl(z), euroZahl(f - z)]; })] };
    T2.buchungen = { name: 'Buchungen', zeilen: [['Datum', 'Name', 'Art', 'Text', 'Forderung €', 'Zahlung/Gutschrift €'],
      ...Object.values(S.kasse).sort((a, b) => (a.datum || '').localeCompare(b.datum || '')).map(x => [(x.datum || '').split('-').reverse().join('.'), namen[x.mid] || '(entfernt)', KARTEN[x.art] || x.art || '', x.text || '',
        x.betrag > 0 ? euroZahl(x.betrag) : '', x.betrag < 0 ? euroZahl(-x.betrag) : ''])] };
  }
  return T2;
}
function exportieren(was) {
  const T2 = tabellen();
  if (was === 'xlsx') return herunterladen(xlsxSchreiben(Object.values(T2)), dateiName('xlsx'));
  const t = T2[was]; if (!t) return;
  herunterladen(csvSchreiben(t.zeilen), `wieselplus-${A.S.team?.slug || A.TEAM}-${was}-${A.heute}.csv`, 'text/csv;charset=utf-8');
}

// ----- Backup (JSON) -----
// Liest alle Daten des Teams frisch aus Firestore (Trainer dürfen alles im eigenen Team lesen). Zeitstempel als ISO-Text.
const roh = v => v == null ? v : typeof v.toDate === 'function' ? v.toDate().toISOString() : Array.isArray(v) ? v.map(roh)
  : typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, roh(x)])) : v;
async function backup(btn) {
  const { fb, TEAM, S } = A, { doc, getDoc, getDocs, collection } = fb.fs;
  const alt = btn.innerHTML; btn.disabled = true; btn.querySelector('small') && (btn.querySelector('small').textContent = 'wird erstellt …');
  try {
    const sammlung = async (...pfad) => { try { const s = await getDocs(collection(fb.db, 'teams', TEAM, ...pfad)); return Object.fromEntries(s.docs.map(d => [d.id, roh(d.data())])); } catch (e) { console.warn(pfad.join('/'), e.code); return null; } };
    const teamDoc = await getDoc(doc(fb.db, 'teams', TEAM));
    const daten = { team: roh(teamDoc.data() || {}) };
    for (const c of ['zugang', 'termine', 'antworten', 'kasse', 'kassenkonfig', 'aufgaben', 'namen', 'beitritte', 'bilder']) daten[c] = await sammlung(c);
    daten.extras = await sammlung('extras') || {};
    for (const xid of Object.keys(daten.extras)) {
      daten.extras[xid].tage = await sammlung('extras', xid, 'tage') || {};
      const altA = await sammlung('extras', xid, 'antworten'); if (altA && Object.keys(altA).length) daten.extras[xid].antworten = altA;
    }
    const json = JSON.stringify({ format: 'wieselplus-backup', version: 1, team: TEAM, teamName: S.team?.name || '', kuerzel: S.team?.slug || '',
      erstellt: new Date().toISOString(), von: S.email, hinweis: 'Ohne Einladungslinks und Push-Geräte. Spiele und Trainingszeiten der Vereinsseite stehen nicht drin, sie kommen automatisch.', daten }, null, 1);
    herunterladen(json, dateiName('json'), 'application/json');
  } finally { btn.disabled = false; btn.innerHTML = alt; }
}
