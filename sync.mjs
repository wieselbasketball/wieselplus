// Holt die Trainingszeiten von den Teamseiten der Vereins-Website (WordPress, Block „Training“)
// und schreibt sie nach docs/data/trainings.json. Läuft täglich per GitHub Action.
// Die Spiele selbst kommen live aus dem Repo wiesel-spielplan (DBB-Abruf), siehe docs/team.js.
// config.json → trainingsSeiten: { "<DBB teamPermanentId>": "<Seiten-Slug unter /teams/>" }
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const OUT = 'docs/data/trainings.json';
const cfg = JSON.parse(await readFile('config.json', 'utf8'));
const alias = cfg.hallenAlias ?? {};
const WT = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const ent = s => s.replace(/&#8211;|&ndash;/g, '–').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n));

export function parseTrainings(html) {
  const block = html.match(/ww-ti-lbl"[^>]*>\s*Training\s*<\/div>\s*<div[^>]*ww-ti-val[^>]*>([\s\S]*?)<\/div>/i)?.[1];
  if (block == null) throw new Error('Block „Training“ nicht gefunden');
  const liste = [];
  for (const zeile of block.split(/<br\s*\/?>/i)) {
    const txt = ent(zeile.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    const m = txt.match(/^(.*?)(\d{1,2})[:.](\d{2})\s*[–-]\s*(\d{1,2})[:.](\d{2})\s*(?:Uhr)?\s*(.*)$/);
    if (!m) continue;
    const tage = WT.map((t, i) => new RegExp(t.slice(0, 2), 'i').test(m[1]) ? i : -1).filter(i => i >= 0);
    for (const tag of tage) liste.push({ tag, von: `${m[2].padStart(2, '0')}:${m[3]}`, bis: `${m[4].padStart(2, '0')}:${m[5]}`, halle: alias[m[6]] ?? m[6] ?? '' });
  }
  if (!liste.length) throw new Error('keine Trainingszeiten erkannt');
  return liste;
}

let alt;
try { alt = JSON.parse(await readFile(OUT, 'utf8')); } catch { alt = { teams: {} }; }
const teams = { ...alt.teams };
const fehler = [];
for (const [teamId, slug] of Object.entries(cfg.trainingsSeiten ?? {})) {
  try {
    const r = await fetch(`${cfg.website}/wp-json/wp/v2/pages?slug=${encodeURIComponent(slug)}&_fields=content`, { headers: { Accept: 'application/json', 'User-Agent': 'wieselplus' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const html = (await r.json())?.[0]?.content?.rendered ?? '';
    teams[teamId] = { quelle: `${cfg.website}/teams/${slug}/`, trainings: parseTrainings(html) };
  } catch (e) {
    fehler.push(`Team ${teamId} (${slug}): ${e.message}`); // alte Zeiten bleiben stehen
  }
}
if (JSON.stringify(teams) !== JSON.stringify(alt.teams)) {
  await mkdir('docs/data', { recursive: true });
  await writeFile(OUT, JSON.stringify({ stand: new Date().toISOString(), teams }, null, 1));
  console.log(`Trainingszeiten aktualisiert (${Object.keys(teams).length} Teams).`);
} else console.log('Keine Änderungen.');
if (fehler.length) { console.warn(fehler.join('\n')); if (fehler.length === Object.keys(cfg.trainingsSeiten ?? {}).length) process.exit(1); }
