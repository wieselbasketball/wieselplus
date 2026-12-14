// Konto-Mails (E-Mail bestätigen, Passwort vergessen) im WieselPlus-Design über die Cloud Function „kontomail“.
// Gibt true zurück, wenn die Function die Mail übernommen hat. Bei false (Function noch nicht hochgeladen,
// nicht erreichbar) schickt der Aufrufer die normale Firebase-Mail. Zu viele Versuche → Fehler 'too-many'.
const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';
export async function kontoMail(app, daten) {
  try {
    const F = await import(FB + 'firebase-functions.js');
    await F.httpsCallable(F.getFunctions(app, 'europe-west3'), 'kontomail', { timeout: 20000 })(daten);
    return true;
  } catch (e) {
    if (/resource-exhausted/.test(e.code || '')) { const f = new Error('too-many'); f.code = 'auth/too-many-requests'; throw f; }
    console.warn('kontomail', e.code || e.message);
    return false;
  }
}
