/* Modo de lectura (solo la hoja, sin panel ni menús) y regreso a la pantalla de inicio. */
const Focus = {
  on: false,
  init() {
    $('bLect').onclick = $('bLect2').onclick = $('mLect').onclick = () => this.set(true); $('fExit').onclick = () => this.set(false);
    $('fHome').onclick = $('bHome').onclick = () => Home.show(); if (Touch.on) this.taps();
  },
  /* Solo en este modo: tocar avanza una página y tocar el tercio izquierdo retrocede. Deslizar, dejar el dedo puesto, elegir texto, enlaces y campos siguen igual */
  taps() {
    const v = $('viewer'), marked = () => !getSelection().isCollapsed, now = () => performance.now(); let t0 = null, rolled = -1e4, turned = -1e4;
    v.addEventListener('scroll', () => { if (now() - turned > 80) rolled = now(); }, { passive: true });
    v.addEventListener('touchstart', e => {
      const t = e.touches[0]; t0 = null; if (!this.on || e.touches.length !== 1 || now() - rolled < 120 || marked() || e.target.closest('a,button,input,textarea,select,.edit')) return; // si venía deslizándose, el toque solo la detiene
      const a = document.activeElement; if (/^(INPUT|TEXTAREA|SELECT)$/.test(a?.tagName)) return a.blur(); t0 = [t.clientX, t.clientY, now(), t.identifier];
    }, { passive: true });
    v.addEventListener('touchmove', e => { const t = e.touches[0]; if (t0 && (e.touches.length !== 1 || Math.hypot(t.clientX - t0[0], t.clientY - t0[1]) > 10)) t0 = null; }, { passive: true });
    v.addEventListener('touchcancel', () => { t0 = null; });
    v.addEventListener('touchend', e => {
      const a = t0; t0 = null; if (!a || !this.on || e.touches.length || now() - a[2] > 350 || marked()) return; if (e.cancelable) e.preventDefault(); // dos toques seguidos son dos páginas, no elegir una palabra
      const r = v.getBoundingClientRect(); turned = now(); this.turn(a[0] - r.left < r.width / 3 ? -1 : 1);
    }, { passive: false });
  },
  turn(d) {
    const v = $('viewer'), top = v.getBoundingClientRect().top + 12, y = doc.pages.map(p => Viewer.views.get(p.id).el.getBoundingClientRect().top - top), i = d > 0 ? y.findIndex(k => k > 8) : y.findLastIndex(k => k < -8), was = v.scrollTop;
    if (i >= 0) Viewer.go(i); if (d > 0 && v.scrollTop === was) toast('Llegaste al final.', 1500);
  },
  set(on) {
    if (on === this.on || on && !doc.pages.length) return; const v = $('viewer'), top = v.scrollTop, end = top > 0 && top >= v.scrollHeight - v.clientHeight - 2, was = [v.scrollLeft, v.clientWidth], from = document.body.classList.contains('organizing') ? Viewer.cur : null;
    if (on) { Items.endEdit(); Notes.close(); Finder.close(); setView('read'); Items.setTool('select'); Items.dropSelection(); Panel.up = false; Panel.show(Panel.tab); }
    this.on = on; document.body.classList.toggle('focusing', on); v.scrollTop = top;
    if (Viewer.fit) Viewer.fitWidth(); else if (Viewer.isReal()) Viewer.place(); else v.scrollLeft = was[0] + (was[1] - v.clientWidth) / 2;
    if (end) v.scrollTop = v.scrollHeight; Viewer.track(true); if (from !== null) Viewer.go(from); if (on) { v.focus({ preventScroll: true }); this.hint(); }
  },
  hint() {
    if (!Touch.on || doc.pages.length < 2) return; try { if (localStorage.getItem('okpdf-toque')) return; localStorage.setItem('okpdf-toque', '1'); } catch { if (this.told) return; this.told = true; } toast('Toca la hoja para avanzar de página. Toca el lado izquierdo para volver.', 6000);
  }
};

/* El documento sigue abierto detrás del inicio, con sus cambios: «Seguir con…» vuelve donde estaba */
const Home = {
  show() {
    if (!doc.pages.length || !$('busy').hidden) return; Reading.now(); Items.endEdit(); Notes.close(); Finder.close(); Focus.set(false); Items.setTool('select'); Items.dropSelection();
    const v = $('viewer'), org = document.body.classList.contains('organizing'), at = [v.scrollTop, v.scrollLeft], b = $('sBack');
    document.body.classList.remove('reading', 'organizing'); document.body.classList.add('empty'); $('start').scrollTop = 0;
    b.textContent = 'Seguir con ' + docName; b.hidden = false; b.onclick = () => { document.body.classList.remove('empty'); setView(org ? 'org' : 'read'); if (!org) { [v.scrollTop, v.scrollLeft] = at; Viewer.track(true); } }; b.focus({ preventScroll: true });
  },
  open: () => doc.pages.length > 0 && !document.body.classList.contains('empty'),
  /* Abrir otro documento cierra el actual: si tiene cambios sin guardar, se pregunta antes */
  leave(go) {
    if (!doc.pages.length || (Items.endEdit(), current === clean)) return go();
    $('loseT').textContent = '«' + docName + '» tiene cambios que no has guardado. Si abres otro documento, se pierden.'; $('loseOk').onclick = () => { $('dLose').close(); go(); }; $('dLose').showModal();
  }
};
