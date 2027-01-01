/* Uso con el dedo (iPhone, iPad y otras pantallas táctiles): zoom con dos dedos, toques, resaltado y teclado en pantalla.
   Con mouse nada de esto actúa. */
const Touch = {
  on: matchMedia('(pointer:coarse)').matches || matchMedia('(any-pointer:coarse)').matches && navigator.maxTouchPoints > 1 && /iP(hone|ad|od)|Mac/.test(navigator.platform),
  ios: /iP(hone|ad|od)/.test(navigator.platform) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
  pen: false, was: null, toProps: false, told: false,
  finger: e => e.pointerType === 'touch' || e.pointerType === 'pen',

  init() {
    if (!this.on) return; document.documentElement.classList.add('touch');
    document.addEventListener('gesturestart', e => e.preventDefault()); // Safari: el zoom es del documento, no de toda la app
    $('pages').addEventListener('click', e => this.tap(e));
    $('viewer').addEventListener('touchstart', e => { if (e.touches.length === 2 && [...e.touches].every(t => $('viewer').contains(t.target))) this.pinch(e); else if (Items.abort) this.still(e.target); }, { passive: false });
    $('viewer').addEventListener('touchmove', e => { if (Items.abort && e.cancelable) e.preventDefault(); }, { passive: false });
    // Los botones de letra y color no cierran el teclado ni la edición
    const box = $('props'); box.addEventListener('pointerdown', () => { this.toProps = true; }); box.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); }); document.addEventListener('pointerdown', e => { if (!e.target.closest('#props')) this.toProps = false; }, true);
    $('thumbTip').textContent = 'Mantén presionada una página para moverla'; this.keyboard(); this.sideTip(); this.hold();
  },

  /* Con el dedo, estas acciones esperan al toque completo: así deslizar mueve la página en vez de escribir en ella,
     y el teclado de iOS aparece, porque solo lo permite después de un toque. */
  defer(e, f) {
    if (!e.isPrimary && e.pointerType === 'touch') return true; // el segundo dedo es de un gesto, no de la herramienta
    if (e.pointerType === 'pen') this.pen = true; this.was = Items.sel?.id; this.at = [e.clientX, e.clientY]; this.waiting = false;
    if (Items.tool === 'select' ? !f.it || f.it.id !== this.was : ['text', 'fix', 'note', 'check'].includes(Items.tool)) return this.waiting = true;
    if (this.pen && e.pointerType === 'touch' && Items.tool !== 'select') { this.pan(e); return true; } // con Apple Pencil, la mano no dibuja: mueve la página
    return false;
  },
  /* La página no se mueve hacia los lados con un dedo. A quien lo intente cuando la hoja no cabe se le dice, una vez, cómo ver el resto */
  sideTip() {
    let a = null; const v = $('viewer');
    v.addEventListener('touchstart', e => { a = e.touches.length === 1 && Items.tool === 'select' ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, { passive: true });
    v.addEventListener('touchmove', e => { if (!a || e.touches.length !== 1 || Items.abort) return; const x = Math.abs(e.touches[0].clientX - a[0]), y = Math.abs(e.touches[0].clientY - a[1]); if (x < 50 || x < 2 * y) return; a = null; if (this.sided || v.scrollWidth <= v.clientWidth + 40) return; this.sided = true; toast('Para ir hacia los lados, usa dos dedos. Si tocas el porcentaje de abajo, la hoja se ajusta al ancho.', 6000); }, { passive: true });
  },
  /* Mientras se dibuja o se mueve algo, la página no se desliza. El oyente va en el elemento tocado porque al redibujar sale del documento */
  still(t) { const no = e => { if (Items.abort && e.cancelable) e.preventDefault(); }, off = () => { t.removeEventListener('touchmove', no); t.removeEventListener('touchend', off); t.removeEventListener('touchcancel', off); }; t.addEventListener('touchmove', no, { passive: false }); t.addEventListener('touchend', off); t.addEventListener('touchcancel', off); },
  tap(e) {
    if (!this.at || Math.hypot(e.clientX - this.at[0], e.clientY - this.at[1]) > 12) return; this.at = null;
    const ev = { button: 0, pointerType: 'tap', clientX: e.clientX, clientY: e.clientY, target: document.elementFromPoint(e.clientX, e.clientY) || e.target, preventDefault() {} };
    if (this.waiting) {
      this.waiting = false; const fix = Items.tool === 'fix' && !Items.editing; if (fix) this.holdKeys(); const r = Items.down(ev);
      if (fix) Promise.resolve(r).finally(() => { if (!Items.editing) this.keys.blur(); }); return;
    }
    // Segundo toque sobre algo ya elegido: editarlo
    const f = Items.tool === 'select' && Items.at(ev); if (f?.it && f.it.id === this.was && !ev.target.dataset?.h) { if (f.it.t === 'text') Items.edit(f.w, f.it); else if (f.it.t === 'note') Notes.edit(f.w, f.it); }
  },
  /* Tocar la página, una o más veces, nunca la corre de lado: tampoco cuando Safari elige una palabra y quiere mostrarla.
     Se exceptúa escribir, porque el texto tiene que quedar a la vista. */
  hold() {
    let x = null, scale, until; const v = $('viewer');
    document.addEventListener('touchstart', e => { x = e.touches.length === 1 && v.contains(e.target) ? v.scrollLeft : null; scale = Viewer.scale; until = Infinity; }, { passive: true, capture: true });
    document.addEventListener('touchend', () => { until = Date.now() + 900; }, { passive: true, capture: true });
    v.addEventListener('scroll', () => { if (x === null || Date.now() > until || Viewer.scale !== scale || this.pinching || Items.editing || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return; if (v.scrollLeft !== x) v.scrollLeft = x; }, { passive: true });
  },
  /* iOS solo abre el teclado durante el toque; este campo lo sostiene mientras se lee la línea por corregir */
  holdKeys() { this.keys ??= document.body.appendChild(el('input', { className: 'keys', tabIndex: -1, ariaHidden: 'true' })); this.keys.focus({ preventScroll: true }); },

  tip() { if (this.on && !this.told && ['ink', 'rect', 'line', 'arrow', 'redact', 'hl'].includes(Items.tool)) { this.told = true; toast('Un dedo marca. Con dos dedos mueves y acercas la página.', 5000); } },

  pan(e) { const v = $('viewer'); let y = e.clientY; e.preventDefault(); Items.track(e, m => { v.scrollTop -= m.clientY - y; y = m.clientY; }, () => {}); },

  /* Dos dedos: mover y acercar. Durante el gesto solo se transforma lo ya dibujado; al soltar se dibuja nítido. */
  pinch(e) {
    e.preventDefault(); if (this.pinching) return; this.pinching = true; Items.abort?.(); this.at = null; this.waiting = false;
    const pages = $('pages'), v = $('viewer'), ids = [...e.touches].map(t => t.identifier), read = l => { const [a, b] = ids.map(i => [...l].find(t => t.identifier === i)); return a && b && { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1 }; };
    const s = read(e.touches), r = pages.getBoundingClientRect(), s0 = Viewer.scale, kMin = .2 / s0, kMax = 6 / s0; let now = s, k = 1; pages.style.transformOrigin = `${s.x - r.left}px ${s.y - r.top}px`;
    const move = ev => { if (ev.cancelable) ev.preventDefault(); const n = read(ev.touches); if (!n) return; now = n; k = Math.min(kMax, Math.max(kMin, n.d / s.d)); if (Math.abs(k - 1) < .04) k = 1; pages.style.transform = `translate(${k === 1 && v.scrollWidth <= v.clientWidth + 1 ? 0 : n.x - s.x}px,${n.y - s.y}px) scale(${k})`; };
    const targets = new Set([...e.touches].map(t => t.target)), end = ev => {
      if (read(ev.touches)) return; for (const t of targets) { t.removeEventListener('touchmove', move); t.removeEventListener('touchend', end); t.removeEventListener('touchcancel', end); }
      pages.style.transform = pages.style.transformOrigin = ''; this.pinching = false; if (k !== 1) Viewer.zoom(s0 * k, { clientX: s.x, clientY: s.y }); v.scrollLeft -= now.x - s.x; v.scrollTop -= now.y - s.y;
    };
    for (const t of targets) { t.addEventListener('touchmove', move, { passive: false }); t.addEventListener('touchend', end); t.addEventListener('touchcancel', end); }
  },

  /* Resaltar deslizando el dedo sobre el texto, sin la selección del sistema */
  mark(e, w) {
    const a = this.letter(w, e.clientX, e.clientY); if (!a) return; const x0 = e.clientX, y0 = e.clientY; let it = null; const drop = () => { if (it) w.page.items = w.page.items.filter(i => i !== it); };
    Items.track(e, m => {
      if (!it && Math.hypot(m.clientX - x0, m.clientY - y0) < 6) return; const b = this.letter(w, m.clientX, m.clientY); if (!b) return; const [p, q] = a.k < b.k || (a.k === b.k && a.o <= b.o) ? [a, b] : [b, a], r = document.createRange(); r.setStart(w.texts[p.k].firstChild, p.o); r.setEnd(w.texts[q.k].firstChild, q.o);
      const h = Items.rectsIn(w, r); if (!h) return; if (!it) it = Items.add(w, { t: 'hl', color: Items.style.mark, ...h }); else Object.assign(it, h); w.drawItems();
    }, () => { if (it) { Viewer.refresh(w.page.id); commit(); } }, () => { drop(); w.drawItems(); });
  },
  letter(w, x, y) {
    let best = null, min = Infinity; (w.texts || []).forEach((n, k) => { if (!n.firstChild?.length) return; const r = n.getBoundingClientRect(); if (!r.width) return; const d = Math.max(r.top - y, 0, y - r.bottom) * 4 + Math.max(r.left - x, 0, x - r.right); if (d < min) { min = d; best = k; } }); if (best === null) return null;
    const t = w.texts[best].firstChild, r = document.createRange(); let o = 0; for (; o < t.length; o++) { r.setStart(t, o); r.setEnd(t, o + 1); const b = r.getBoundingClientRect(); if (b.left + b.width / 2 > x) break; } return { k: best, o };
  },

  /* El teclado en pantalla tapa la mitad inferior: la app se achica a lo visible y muestra lo que se está escribiendo */
  keyboard() {
    const vv = window.visualViewport; if (!vv) return; let t;
    const fit = () => {
      const up = innerHeight - vv.height > 120 && Math.abs(vv.scale - 1) < .02, h = document.documentElement; h.style.setProperty('--vh', up ? vv.height + 'px' : ''); h.classList.toggle('typing', up); if (up || scrollY) scrollTo(0, 0); clearTimeout(t); if (!up) return;
      t = setTimeout(() => { const a = document.activeElement, v = $('viewer'); if (!a || !v.contains(a)) return; const r = a.getBoundingClientRect(), b = v.getBoundingClientRect(); if (r.top < b.top + 60 || r.bottom > b.bottom - 20) v.scrollTop += r.top - b.top - Math.max(64, b.height * .35); if (r.left < b.left || r.left > b.right - 60) v.scrollLeft += r.left - b.left - 30; }, 60);
    };
    vv.addEventListener('resize', fit); vv.addEventListener('scroll', () => { if (scrollY) fit(); }); document.addEventListener('focusin', () => setTimeout(fit, 350)); document.addEventListener('focusout', () => setTimeout(fit, 100));
  }
};
