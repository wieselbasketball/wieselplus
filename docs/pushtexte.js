// Texte der Push-Benachrichtigungen (gemeinsam für App-Vorschau und push.mjs).
// Platzhalter: {team} {termin} {wann} {aufgabe} {grund} {mvp} {erfolg}; Trainer-Nachrichten zusätzlich {wer} {anzahl} {mindest}. Trainer können pro Team eigene Texte setzen (teams/{t}.push.texte).
export const VORLAGEN = {
  de: {
    erinnerung: { title: '{team}: Kommst du?', body: '{termin} · {wann}. Bitte zu- oder absagen.' },
    ausfall: { title: '{team}: fällt aus', body: '{termin} am {wann} fällt aus.' },
    aufgaben: { title: '{team}: Aufgabe für dich', body: '{aufgabe} · {termin} {wann}' },
    strafe: { title: '{team}: Strafe – Aufgabe für dich', body: '{aufgabe} · {termin} {wann} ({grund})' },
    mvp: { title: '{team}: Wer war MVP?', body: '{termin} · {wann}. Stimm jetzt ab, 24 Stunden lang.' },
    mvpErgebnis: { title: '{team}: MVP steht fest 🏅', body: '{mvp} ist MVP · {termin} am {wann}' },
    aufgabenFrei: { title: '{team}: Dienste noch frei', body: '{termin} · {wann}. Eintragefrist vorbei, noch frei: {aufgabe}. Bitte einteilen.' },
    kurzAbsage: { title: '{team}: kurzfristige Absage', body: '{wer} · {termin} · {wann}' },
    voll: { title: '{team}: Termin ist voll', body: '{termin} · {wann}. Alle {anzahl} Plätze sind vergeben.' },
    wenige: { title: '{team}: zu wenige Zusagen', body: '{termin} · {wann}. Erst {anzahl} zugesagt, gewünscht sind mindestens {mindest}.' },
    antworten: { title: '{team}: {anzahl}', body: '{termin} · {wann} · {wer}' },
    abzeichen: { title: '{team}: Glückwunsch! 🎉', body: '{erfolg}' },
  },
  en: {
    erinnerung: { title: '{team}: Are you in?', body: '{termin} · {wann}. Please reply yes or no.' },
    ausfall: { title: '{team}: cancelled', body: '{termin} on {wann} is cancelled.' },
    aufgaben: { title: '{team}: A task for you', body: '{aufgabe} · {termin} {wann}' },
    strafe: { title: '{team}: Penalty – a task for you', body: '{aufgabe} · {termin} {wann} ({grund})' },
    mvp: { title: '{team}: Who was MVP?', body: '{termin} · {wann}. Vote now, open for 24 hours.' },
    mvpErgebnis: { title: '{team}: MVP is in 🏅', body: '{mvp} is MVP · {termin} on {wann}' },
    aufgabenFrei: { title: '{team}: Duties still open', body: '{termin} · {wann}. Sign-up deadline passed, still open: {aufgabe}. Please assign.' },
    kurzAbsage: { title: '{team}: late cancellation', body: '{wer} · {termin} · {wann}' },
    voll: { title: '{team}: event is full', body: '{termin} · {wann}. All {anzahl} places are taken.' },
    wenige: { title: '{team}: not enough players', body: '{termin} · {wann}. Only {anzahl} said yes, you wanted at least {mindest}.' },
    antworten: { title: '{team}: {anzahl}', body: '{termin} · {wann} · {wer}' },
    abzeichen: { title: '{team}: Congratulations! 🎉', body: '{erfolg}' },
  },
};
// „Jede Zu-/Absage“ an Trainer: xs = [{ name, status: 'y'|'n'|'m', grund }].
// Eine Antwort: Titel „Max sagt zu“, Text nur der Kommentar. Mehrere (im selben Lauf gebündelt): „2 Zusagen, 1 Absage“ und die Namen.
const ANTW = {
  de: { satz: { y: 'sagt zu', n: 'sagt ab', m: 'sagt vielleicht' }, zahl: { y: ['Zusage', 'Zusagen'], n: ['Absage', 'Absagen'], m: ['× Vielleicht', '× Vielleicht'] }, kurz: { y: 'Zu', n: 'Ab', m: 'Vielleicht' } },
  en: { satz: { y: 'is in', n: 'is out', m: 'says maybe' }, zahl: { y: ['yes', 'yes'], n: ['no', 'no'], m: ['maybe', 'maybe'] }, kurz: { y: 'Yes', n: 'No', m: 'Maybe' } },
};
export function antwortTexte(xs, lang = 'de') {
  const L = ANTW[lang] || ANTW.de, mitGrund = x => x.name + (x.grund ? ` (${x.grund})` : '');
  if (xs.length === 1) { const x = xs[0]; return { anzahl: `${x.name} ${L.satz[x.status]}`, wer: x.grund ? `„${x.grund}“` : '' }; }
  const st = ['y', 'n', 'm'].map(k => [k, xs.filter(x => x.status === k)]).filter(([, l]) => l.length);
  return {
    anzahl: st.map(([k, l]) => { const w = L.zahl[k][l.length === 1 ? 0 : 1]; return w.startsWith('×') ? `${l.length}${w}` : `${l.length} ${w}`; }).join(', '),
    wer: st.map(([k, l]) => `${L.kurz[k]}: ${l.map(mitGrund).join(', ')}`).join(' · '),
  };
}
export const ARTEN = ['erinnerung', 'ausfall', 'aufgaben', 'strafe', 'mvp', 'mvpErgebnis', 'aufgabenFrei', 'kurzAbsage', 'voll', 'wenige', 'antworten', 'abzeichen'];
const TAGE = { de: ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'], en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] };
export const wann = (datum, von, lang = 'de') => {
  if (!datum) return '';
  const d = new Date(datum + 'T12:00:00');
  const tag = lang === 'en' ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
  return `${TAGE[lang]?.[d.getDay()] ?? TAGE.de[d.getDay()]} ${tag}${von ? ' ' + von : ''}`;
};
export const terminName = (e, lang = 'de') => !e ? '' : e.typ === 'spiel' ? `${lang === 'en' ? 'Game' : 'Spiel'}: ${e.titel}`
  : e.typ === 'training' ? `${lang === 'en' ? 'Practice' : 'Training'}${e.ort ? ' ' + e.ort : ''}` : e.titel;
// Vorlage füllen; leere Platzhalter samt überflüssiger Trenner entfernen
export function fuellen(tpl, v) {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '').replace(/\(\s*\)/g, '').replace(/\s+·\s*$/g, '').replace(/^\s*·\s+/g, '').replace(/\s{2,}/g, ' ').replace(/\s+([.,])/g, '$1').trim();
}
export function nachricht(art, v, lang = 'de', eigene = {}) {
  const std = (VORLAGEN[lang] || VORLAGEN.de)[art];
  return { title: fuellen(eigene[art]?.title || std.title, v), body: fuellen(eigene[art]?.body || std.body, v) };
}
