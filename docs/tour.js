// Geführte Tour: hebt nacheinander Stellen der App hervor und erklärt sie in einer Sprechblase.
// Schritte: [{ ziel: CSS-Selektor oder Funktion → Element | leer (dann mittige Karte), titel, text }]
// Schritte, deren Ziel beim Start nicht sichtbar ist, werden weggelassen.
let aktiv = null;

export function starteTour(schritte, { ende = () => {}, abschluss = '' } = {}) {
  aktiv?.stop();
  const ov = document.createElement('div');
  ov.className = 'tour';
  ov.innerHTML = '<div class="tour-spot"></div><div class="tour-box" role="dialog" aria-live="polite"></div>';
  document.body.append(ov);
  document.body.classList.add('tour-an');
  const spot = ov.querySelector('.tour-spot'), box = ov.querySelector('.tour-box');
  let i = -1, el = null, timer = null;
  const finde = s => !s.ziel ? null : typeof s.ziel === 'function' ? s.ziel() : document.querySelector(s.ziel);
  const sichtbar = e => e && e.getClientRects().length > 0;
  schritte = schritte.filter(s => !s.ziel || sichtbar(finde(s))); // was es gerade nicht gibt, wird übersprungen

  const lege = () => {
    const vw = innerWidth, vh = innerHeight;
    if (!el || !el.isConnected) { const neu = finde(schritte[i]); if (neu) el = neu; }
    if (!el || !sichtbar(el)) {
      spot.style.cssText = `left:${vw / 2}px;top:${vh / 2}px;width:0;height:0;`;
      box.style.cssText = `left:${Math.max(12, (vw - box.offsetWidth) / 2)}px;top:${Math.max(12, (vh - box.offsetHeight) / 2)}px;`;
      box.dataset.pfeil = '';
      return;
    }
    const r = el.getBoundingClientRect(), p = 6;
    spot.style.cssText = `left:${r.left - p}px;top:${r.top - p}px;width:${r.width + 2 * p}px;height:${r.height + 2 * p}px;`;
    const bw = box.offsetWidth, bh = box.offsetHeight;
    const unten = r.bottom + p + 14 + bh <= vh - 8 || r.top - p - 14 - bh < 8 && vh - r.bottom > r.top;
    const top = unten ? r.bottom + p + 14 : r.top - p - 14 - bh;
    const left = Math.min(Math.max(10, r.left + r.width / 2 - bw / 2), vw - bw - 10);
    box.style.cssText = `left:${left}px;top:${Math.max(8, Math.min(top, vh - bh - 8))}px;--pfeil:${Math.min(Math.max(18, r.left + r.width / 2 - left), bw - 18)}px;`;
    box.dataset.pfeil = unten ? 'oben' : 'unten';
  };

  const zeige = n => {
    if (n < 0) return;
    if (n >= schritte.length) return stop(true);
    i = n; const s = schritte[i]; el = finde(s);
    if (el) el.scrollIntoView({ block: 'center', behavior: 'instant' });
    const letzter = i === schritte.length - 1;
    box.innerHTML = `<div class="tour-kopf"><span class="tour-nr">${i + 1} / ${schritte.length}</span><button class="tour-x" data-t="weg" aria-label="Tour beenden">✕</button></div>
      <h3>${s.titel}</h3><p>${s.text}</p>${letzter && abschluss ? abschluss : ''}
      <div class="tour-knoepfe">${i > 0 ? '<button class="btn alt" data-t="zurueck">Zurück</button>' : '<button class="btn alt" data-t="weg">Überspringen</button>'}
      <button class="btn" data-t="${letzter ? 'fertig' : 'weiter'}">${letzter ? 'Los geht’s' : 'Weiter'}</button></div>`;
    lege();
    requestAnimationFrame(lege);
    box.querySelector('[data-t=weiter],[data-t=fertig]')?.focus({ preventScroll: true });
  };

  const stop = fertig => {
    clearInterval(timer); removeEventListener('resize', lege); removeEventListener('scroll', lege, true); removeEventListener('keydown', taste);
    ov.remove(); document.body.classList.remove('tour-an'); aktiv = null; ende(fertig);
  };
  const taste = e => { if (e.key === 'Escape') stop(false); else if (e.key === 'ArrowRight') zeige(i + 1); else if (e.key === 'ArrowLeft' && i > 0) zeige(i - 1); };
  ov.addEventListener('click', e => {
    const t = e.target.closest('[data-t]');
    if (!t) { if (!e.target.closest('.tour-box, a')) e.preventDefault(); return; }
    e.preventDefault();
    if (t.dataset.t === 'weiter') zeige(i + 1);
    else if (t.dataset.t === 'zurueck') zeige(i - 1);
    else stop(t.dataset.t === 'fertig');
  });
  addEventListener('resize', lege); addEventListener('scroll', lege, true); addEventListener('keydown', taste);
  timer = setInterval(lege, 400); // die App rendert bei neuen Daten neu, dann das Ziel wiederfinden
  aktiv = { stop: () => stop(false) };
  zeige(0);
}
