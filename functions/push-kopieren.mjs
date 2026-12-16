// Vor dem Deploy (predeploy in firebase.json): push.mjs und die Texte/Fristen der App nach functions/push/ kopieren,
// damit die Cloud Function genau denselben Push-Code ausführt wie bisher die GitHub Action.
import { mkdirSync, copyFileSync } from 'fs';
const von = p => new URL(`../${p}`, import.meta.url), nach = p => new URL(`./push/${p}`, import.meta.url);
mkdirSync(nach('docs/'), { recursive: true });
for (const f of ['push.mjs', 'profil.mjs', 'docs/pushtexte.js', 'docs/frist.js', 'docs/erfolge.js', 'docs/profil.js', 'docs/karriere.js']) copyFileSync(von(f), nach(f));
console.log('Push-Code nach functions/push/ kopiert.');
