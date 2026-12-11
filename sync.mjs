// Erzeugt docs/data/teams.json: alle Vereinsteams mit Kürzel (Adresse ?team=…) und Trainingszeiten.
// - Teams: aus dem DBB-Abruf im Repo wiesel-spielplan (teams-cache.json, spiele.json)
// - Kürzel: herren-2, damen-1, mu12-1, wu14-2 … – so heißen auch die Teamseiten auf weddinger-wiesel.de
//   (anderes Kürzel: config.json → slugs; andere Teamseite für die Trainingszeiten: config.json → seiten,
//    jeweils { "<DBB-Team-ID>": "<kürzel>" })
// - Trainings: Block „Training“ der jeweiligen Teamseite (WordPress-REST, Unterseiten von config.teamsSeite)
// Läuft täglich per GitHub Action. Schlägt ein Teil fehl, bleiben die alten Daten stehen.
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const OUT = 'docs/data/teams.json';
const cfg = JSON.parse(await readFile('config.json', 'utf8'));
const alias = cfg.hallenAlias ?? {};
const WT = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const ent = s => s.replace(/&#8211;|&ndash;/g, '–').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n));
const getJson = async url => { const r = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'wieselplus' } }); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return r.json(); };

export function parseTrainings(html) {
  const block = html.match(/ww-ti-lbl"[^>]*>\s*Training\s*<\/div>\s*<div[^>]*ww-ti-val[^>]*>([\s\S]*?)<\/div>/i)?.[1];
  if (block == null) return null; // Seite ohne Trainingsblock
  const liste = [];
  for (const zeile of block.split(/<br\s*\/?>/i)) {
    const txt = ent(zeile.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    const m = txt.match(/^(.*?)(\d{1,2})[:.](\d{2})\s*[–-]\s*(\d{1,2})[:.](\d{2})\s*(?:Uhr)?\s*(.*)$/);
    if (!m) continue;
    const tage = WT.map((t, i) => new RegExp(t.slice(0, 2), 'i').test(m[1]) ? i : -1).filter(i => i >= 0);
    for (const tag of tage) liste.push({ tag, von: `${m[2].padStart(2, '0')}:${m[3]}`, bis: `${m[4].padStart(2, '0')}:${m[5]}`, halle: alias[m[6]] ?? m[6] ?? '' });
  }
  return liste;
}

// Anzeigename und Kürzel wie auf der Vereinsseite
export function benenne(t) {
  const n = t.nummer ?? 1;
  if (/senior/i.test(t.ak || '')) { const g = t.geschlecht === 'w' ? 'Damen' : 'Herren'; return { name: `${g} ${n}`, slug: `${g.toLowerCase()}-${n}` }; }
  const g = t.geschlecht === 'w' ? 'w' : 'm';
  return { name: `${g}${t.ak ?? '?'}-${n}`, slug: `${g}${String(t.ak ?? 'x').toLowerCase()}-${n}` };
}
const sortKey = n => { const m = n.match(/U(\d+)/); return (n.startsWith('Herren') ? '0' : n.startsWith('Damen') ? '1' : '2' + String(99 - (m ? +m[1] : 0)).padStart(2, '0')) + n; };

let alt;
try { alt = JSON.parse(await readFile(OUT, 'utf8')); } catch { alt = { teams: [] }; }
const altById = Object.fromEntries((alt.teams ?? []).map(t => [t.teamId, t]));
const fehler = [];

// 1) Teams aus dem DBB-Abruf
const cache = await getJson(cfg.spielplan + 'teams-cache.json');
const spiele = (await getJson(cfg.spielplan + 'spiele.json')).spiele ?? [];
const anzahl = {}, ligen = {};
for (const s of spiele) { anzahl[s.teamId] = (anzahl[s.teamId] ?? 0) + 1; (ligen[s.teamId] ??= new Set()).add(s.liga); }
let teams = Object.entries(cache).filter(([, t]) => t.ak).map(([id, t]) => {
  const b = benenne(t);
  return { teamId: Number(id), slug: cfg.slugs?.[id] ?? b.slug, name: b.name, ligen: [...(ligen[id] ?? [])].filter(Boolean), spiele: anzahl[id] ?? 0 };
});
// Gleiches Kürzel (z. B. eigenes Pokal-Team): das Team mit den meisten Spielen behält es
teams.sort((a, b) => b.spiele - a.spiele);
const vergeben = new Set();
for (const t of teams) { if (vergeben.has(t.slug)) t.slug += '-' + t.teamId; vergeben.add(t.slug); }

// 2) Trainingszeiten von den Teamseiten
let seiten = null;
try {
  const liste = await getJson(`${cfg.website}/wp-json/wp/v2/pages?parent=${cfg.teamsSeite}&per_page=100&_fields=slug,link,content`);
  seiten = Object.fromEntries(liste.map(p => [p.slug, p]));
} catch (e) { fehler.push(`Vereinsseite: ${e.message}`); }
for (const t of teams) {
  const a = altById[t.teamId];
  if (!seiten) { if (a?.trainings) { t.trainings = a.trainings; t.quelle = a.quelle; } continue; }
  const p = seiten[cfg.seiten?.[t.teamId] ?? t.slug];
  if (!p) continue;
  t.quelle = p.link;
  const tr = parseTrainings(p.content?.rendered ?? '');
  if (tr?.length) t.trainings = tr;
}
if (seiten) {
  const belegt = new Set(teams.map(t => cfg.seiten?.[t.teamId] ?? t.slug));
  const frei = Object.keys(seiten).filter(s => !belegt.has(s));
  if (frei.length) console.log(`Teamseiten ohne DBB-Team (ggf. in config.json → seiten eintragen): ${frei.join(', ')}`);
}

teams.sort((a, b) => sortKey(a.name).localeCompare(sortKey(b.name)));
if (JSON.stringify(teams) !== JSON.stringify(alt.teams)) {
  await mkdir('docs/data', { recursive: true });
  await writeFile(OUT, JSON.stringify({ stand: new Date().toISOString(), teams }, null, 1));
  console.log(`${teams.length} Teams geschrieben, ${teams.filter(t => t.trainings).length} mit Trainingszeiten.`);
} else console.log('Keine Änderungen.');
if (fehler.length) console.warn(fehler.join('\n'));
