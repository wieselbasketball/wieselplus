// Erzeugt docs/data/teams.json: alle aktiven Teams der Weddinger Wiesel mit Kürzel (Adresse ?team=…),
// DBB-Team-ID (für die Spiele) und Trainingszeiten.
// Quelle: Team-API der Vereinsseite (config.teamsApi, gepflegt im Control Panel der Website).
// Teams ohne DBB-ID (z. B. Freizeit, Kitasport) bekommen die ID "s-<kürzel>" und haben nur Trainings.
// DBB-Teams aus dem Spielplan-Abruf, die auf der Website fehlen, werden mit eigenem Kürzel ergänzt.
// Läuft täglich per GitHub Action. Schlägt die Website fehl, bleibt die alte Datei stehen.
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const OUT = 'docs/data/teams.json';
const cfg = JSON.parse(await readFile('config.json', 'utf8'));
const alias = cfg.hallenAlias ?? {};
const getJson = async url => { const r = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'wieselplus' } }); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return r.json(); };

// Ersatz-Kürzel für DBB-Teams, die auf der Website fehlen
function benenne(t) {
  const n = t.nummer ?? 1;
  if (/senior/i.test(t.ak || '')) { const g = t.geschlecht === 'w' ? 'Damen' : 'Herren'; return { name: `${g} ${n}`, slug: `${g.toLowerCase()}-${n}` }; }
  const g = t.geschlecht === 'w' ? 'w' : 'm';
  return { name: `${g}${t.ak ?? '?'}-${n}`, slug: `${g}${String(t.ak ?? 'x').toLowerCase()}-${n}` };
}
const sortKey = t => { const n = t.name, m = n.match(/U(\d+)/i); return (n.startsWith('Herren') ? '0' : n.startsWith('Damen') ? '1' : m ? '2' + String(99 - +m[1]).padStart(2, '0') : '3') + n; };

let alt;
try { alt = JSON.parse(await readFile(OUT, 'utf8')); } catch { alt = { teams: [] }; }

// 1) Teams von der Vereinsseite
const api = await getJson(cfg.teamsApi);
// 2) Spiele/Ligen aus dem DBB-Abruf (für Ligen-Anzeige und fehlende Teams)
const cache = await getJson(cfg.spielplan + 'teams-cache.json');
const spiele = (await getJson(cfg.spielplan + 'spiele.json')).spiele ?? [];
const ligen = {};
for (const s of spiele) (ligen[s.teamId] ??= new Set()).add(s.liga);

const teams = [];
for (const t of api.teams ?? []) {
  if (!t.aktiv) continue;
  const dbb = t.dbb?.teamPermanentId ? Number(t.dbb.teamPermanentId) : null;
  teams.push({
    teamId: dbb ?? `s-${t.slug}`, slug: t.slug, name: t.name, kategorie: t.kategorie ?? null,
    ligen: dbb ? [...(ligen[dbb] ?? [])].filter(Boolean) : [], liga: t.liga || null,
    quelle: t.seite?.url ?? null,
    trainer: (Array.isArray(t.trainer) ? t.trainer.map(x => x?.name ?? x).filter(Boolean).join(', ') : String(t.trainer ?? '')).trim() || null,
    trainings: (t.training ?? []).filter(x => x.von && x.bis && Number.isInteger(x.wochentag))
      .map(x => ({ tag: x.wochentag % 7, von: x.von, bis: x.bis, halle: alias[x.halle] ?? x.halle ?? '' })),
  });
}
const bekannt = new Set(teams.map(t => String(t.teamId))), slugs = new Set(teams.map(t => t.slug));
for (const [id, t] of Object.entries(cache)) {
  if (!t.ak || bekannt.has(id) || !ligen[id]) continue;
  const b = benenne(t);
  let slug = b.slug; if (slugs.has(slug)) slug += '-' + id; slugs.add(slug);
  teams.push({ teamId: Number(id), slug, name: b.name, kategorie: null, ligen: [...ligen[id]].filter(Boolean), liga: null, quelle: null, trainings: [] });
  console.log(`DBB-Team ${id} (${b.name}) fehlt auf der Website – als ${slug} ergänzt.`);
}
teams.sort((a, b) => sortKey(a).localeCompare(sortKey(b)));

if (JSON.stringify(teams) !== JSON.stringify(alt.teams)) {
  await mkdir('docs/data', { recursive: true });
  await writeFile(OUT, JSON.stringify({ stand: new Date().toISOString(), websiteStand: api.stand ?? null, teams }, null, 1));
  console.log(`${teams.length} Teams geschrieben, ${teams.filter(t => t.trainings.length).length} mit Trainingszeiten.`);
} else console.log('Keine Änderungen.');
