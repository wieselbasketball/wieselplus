// Fristen-Regeln für Zusagen (teams/{t}.fristen.spiel/.training) und fürs Eintragen in Aufgaben (teams/{t}.aufgabenFrist).
// Wird von der App (team.js) und vom Push-Skript (push.mjs) benutzt, damit beide gleich rechnen. Ortszeit (Europe/Berlin).
// Regel:
//   null / undefined           keine Frist
//   Zahl                       Stunden vor Beginn (so wie bisher)
//   {tag: 0–6, zeit: 'HH:MM'}  am letzten solchen Wochentag um diese Uhrzeit vor Beginn (0 = Sonntag), z. B. Di 22:00
//   {training: n}              Beginn des n-letzten Trainings vor dem Termin (1 = letztes, 2 = vorletztes, 3 = drittletztes;
//                              aus den echten Trainingszeiten, ausgefallene zählen nicht). Nur Trainings der 28 Tage davor;
//                              gibt es so viele nicht, gilt keine Frist
const ZEIT = /^([01]\d|2[0-3]):[0-5]\d$/;
export const regelOk = r => r == null || (typeof r === 'number' && r > 0 && r <= 24 * 30)
  || (typeof r === 'object' && ((Number.isInteger(r.training) && r.training >= 1 && r.training <= 3 && Object.keys(r).length === 1)
    || (Number.isInteger(r.tag) && r.tag >= 0 && r.tag <= 6 && ZEIT.test(r.zeit || '') && Object.keys(r).length === 2)));
export const beginnVon = e => new Date(`${e.datum}T${e.von || '00:00'}:00`);

// Ende der Frist als Date (oder null). trainings = Beginn-Zeitpunkte (Date oder ms) der nicht ausgefallenen Trainings.
export function fristZeit(regel, beginn, trainings = []) {
  if (regel == null || !regelOk(regel)) return null;
  const b = beginn.getTime();
  if (typeof regel === 'number') return new Date(b - regel * 36e5);
  if (regel.training) {
    const vorher = [...new Set(trainings.map(Number).filter(x => x < b && x >= b - 28 * 864e5))].sort((x, y) => y - x);
    return vorher.length >= regel.training ? new Date(vorher[regel.training - 1]) : null;
  }
  const [h, m] = regel.zeit.split(':').map(Number);
  const d = new Date(beginn.getFullYear(), beginn.getMonth(), beginn.getDate(), h, m);
  while (d.getDay() !== regel.tag || d.getTime() >= b) d.setDate(d.getDate() - 1);
  return d;
}
