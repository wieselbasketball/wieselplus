// Saisongrenzen (docs/profil.js): node tests/saison.test.mjs
import { saisonsVon, aktuellerSaisonStart, saisonAltNeu } from '../docs/profil.js';
const t = (n, a, b) => { const g = JSON.stringify(a) === JSON.stringify(b); if (!g) process.exitCode = 1; console.log(g ? '✓' : '✗', n, JSON.stringify(a)); }
t('std', saisonsVon({}, '2025-09-01', '2026-12-15'), [{ ab: '2025-08-18', bis: '2026-08-18' }, { ab: '2026-08-18', bis: '2027-08-18' }]);
t('fest', saisonsVon({ saisonStart: '2026-07-07' }, '2025-09-08', '2026-12-15'), [{ ab: '2025-07-07', bis: '2026-07-07' }, { ab: '2026-07-07', bis: '2027-07-07' }]);
t('rollt', aktuellerSaisonStart({ saisonStart: '2026-07-07' }, '2027-08-01'), '2027-07-07');
t('vor Start', aktuellerSaisonStart({ saisonStart: '2026-07-07' }, '2027-07-06'), '2026-07-07');
t('Wechsel', saisonsVon({ saisonAlt: ['2026-07-07'], saisonStart: '2027-08-20' }, '2026-07-07', '2028-09-01'), [{ ab: '2026-07-07', bis: '2027-08-20' }, { ab: '2027-08-20', bis: '2028-08-20' }, { ab: '2028-08-20', bis: '2029-08-20' }]);
t('Zukunftsstart', aktuellerSaisonStart({ saisonStart: '2027-07-01' }, '2026-12-15'), '2026-07-01');
t('Korrektur ersetzt', saisonAltNeu({ saisonStart: '2026-08-18' }, '2026-07-07'), []);
t('Neue Saison merkt alten', saisonAltNeu({ saisonStart: '2026-07-07' }, '2027-07-01'), ['2026-07-07']);
t('Profil Saisons nur ab von', saisonsVon({ saisonStart: '2026-07-07' }, '2026-12-01', '2026-12-15'), [{ ab: '2026-07-07', bis: '2027-07-07' }]);
t('Zukunft eingetragen: laufende endet dort', saisonsVon({ saisonStart: '2027-08-20', saisonAlt: ['2026-07-07'] }, '2026-12-01', '2026-12-15'), [{ ab: '2026-07-07', bis: '2027-08-20' }]);
t('Schaltjahr', saisonsVon({ saisonStart: '2024-02-29' }, '2025-03-01', '2025-03-02'), [{ ab: '2025-02-28', bis: '2026-02-28' }]);
