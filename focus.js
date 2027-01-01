/* Modo de lectura (solo la hoja, sin panel ni menús) y regreso a la pantalla de inicio. */
const Focus = {
  on: false,
  init() {
    $('bLect').onclick = $('bLect2').onclick = $('mLect').onclick = () => this.set(true); $('fExit').onclick = () => this.set(false);
    $('fHome').onclick = $('bHome').onclick = () => Home.show(); if (Touch.on) this.taps();
  },
  /* En Leer, tocar avanza una página y tocar el tercio izquierdo retrocede; fuera de Leer un toque no mueve nada. Dos toques dejan la hoja al 100% (Viewer.twice)
     en los dos modos, por eso el avance espera un instante. Deslizar, dejar el dedo puesto, elegir texto, enlaces, campos y herramientas siguen igual */
  taps() {
    const v = $('viewer'), GAP = 280, marked = () => !getSelection().isCollapsed, now = () => performance.now(); let t0 = null, first = null, rolled = -1e4, acted = -1e4;
    const go = () => { const a = first; first = null; if (!a) return; clearTimeout(a.t); if (this.on) { acted = now(); this.turn(a.d); } };
    v.addEventListener('scroll', () => { if (now() - acted > 80) rolled = now(); }, { passive: true });
    v.addEventListener('touchstart', e => {
      const t = e.touches[0], a = first; t0 = null; if (a) clearTimeout(a.t); if (e.touches.length !== 1) { first = null; return; }
      const near = a && now() - a.at < GAP && Math.hypot(t.clientX - a.x, t.clientY - a.y) < 40; if (a && !near) go();
      if (!(this.on || Items.tool === 'select') || now() - rolled < 120 && !near || marked() || e.target.closest('a,button,input,textarea,select,.edit,.it,.hd') && !(this.on && e.target.closest('.it'))) { first = null; return; } // si venía deslizándose, el toque solo la detiene
      const f = document.activeElement; if (/^(INPUT|TEXTAREA|SELECT)$/.test(f?.tagName)) { first = null; return f.blur(); } t0 = { x: t.clientX, y: t.clientY, at: now(), near };
    }, { passive: true });
    v.addEventListener('touchmove', e => { const t = e.touches[0]; if (t0 && (e.touches.length !== 1 || Math.hypot(t.clientX - t0.x, t.clientY - t0.y) > 10)) t0 = first = null; }, { passive: true });
    v.addEventListener('touchcancel', () => { t0 = first = null; });
    v.addEventListener('touchend', e => {
      const a = t0; t0 = null; if (!a || e.touches.length || now() - a.at > 350 || marked() && !a.near) { first = null; return; }
      if ((this.on || a.near) && e.cancelable) e.preventDefault(); // que Safari no elija la palabra tocada
      if (a.near) { first = null; acted = now(); getSelection().removeAllRanges(); return Viewer.twice({ clientX: a.x, clientY: a.y }); }
      const r = v.getBoundingClientRect(); first = { x: a.x, y: a.y, at: now(), d: a.x - r.left < r.width / 3 ? -1 : 1 }; first.t = setTimeout(go, GAP);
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

/* Dos secciones en el inicio: Escritorio (trabajar con PDF) y Biblioteca (leer libros). Cada archivo está en una sola, ver Shelf.place */
const PLACES = {
  desk: { h1: 'Firma, llena y ordena tus PDF', p: 'Resalta, escribe, une documentos y pásalos a Word.', drop: ' Arrastra tus archivos hasta aquí o ábrelos.', open: 'Abrir PDF', list: 'Documentos recientes' },
  lib: { h1: 'Tus libros, donde los dejaste', p: 'Lee PDF y ePub a pantalla completa. OKPDF recuerda la página de cada uno.', drop: ' Arrastra tus libros hasta aquí o ábrelos.', open: 'Abrir libro', list: 'Seguir leyendo' }
};

/* El documento sigue abierto detrás del inicio, con sus cambios: «Seguir con…» vuelve donde estaba */
const Home = {
  KEY: 'okpdf-seccion', tab: 'desk', spot: 'desk', // tab: la sección a la vista; spot: la del documento abierto, por si no está en ninguna lista
  init() { let t = ''; try { t = localStorage.getItem(this.KEY); } catch { /* sin memoria en este navegador */ } this.known = !!PLACES[t]; this.set(this.known ? t : 'desk', false); $('pDesk').onclick = () => this.set('desk'); $('pLib').onclick = () => this.set('lib'); },
  set(t, keep = true) {
    const b = document.body, x = PLACES[t], moved = t !== this.tab; this.tab = t; if (keep) { this.known = true; try { localStorage.setItem(this.KEY, t); } catch { /* vale hasta cerrar */ } } b.classList.toggle('lib', t === 'lib'); b.classList.toggle('desk', t !== 'lib'); $('pDesk').setAttribute('aria-pressed', t !== 'lib'); $('pLib').setAttribute('aria-pressed', t === 'lib');
    if (!b.classList.contains('failed')) { document.querySelector('.sheet h1').textContent = x.h1; document.querySelector('.sheet h1 + p').textContent = x.p + (Touch.on ? '' : x.drop); } $('sOpen').textContent = x.open; $('shelfH').textContent = x.list; if (moved) $('start').scrollTop = 0; Shelf.draw();
  },
  show() {
    if (!doc.pages.length || !$('busy').hidden) return; Reading.now(); Items.endEdit(); Notes.close(); Finder.close(); Focus.set(false); Items.setTool('select'); Items.dropSelection();
    const v = $('viewer'), org = document.body.classList.contains('organizing'), at = [v.scrollTop, v.scrollLeft], b = $('sBack');
    document.body.classList.remove('reading', 'organizing'); document.body.classList.add('empty'); $('start').scrollTop = 0; this.set(Shelf.spot());
    b.textContent = 'Seguir con ' + docName; b.hidden = false; b.onclick = () => { document.body.classList.remove('empty'); setView(org ? 'org' : 'read'); if (!org) { [v.scrollTop, v.scrollLeft] = at; Viewer.track(true); } }; Shelf.draw(); if (!b.hidden) b.focus({ preventScroll: true });
  },
  open: () => doc.pages.length > 0 && !document.body.classList.contains('empty'),
  pending: '',                        // documento de la última vez, todavía sin abrir, con cambios sin guardar
  /* Abrir otro documento cierra el actual: si tiene cambios sin guardar, se pregunta antes */
  leave(go) {
    const name = doc.pages.length ? (Items.endEdit(), current !== clean && docName) : this.pending; if (!name) return go();
    $('loseT').textContent = '«' + name + '» tiene cambios que no has guardado. Si abres otro documento, se pierden.'; $('loseOk').onclick = () => { $('dLose').close(); go(); }; $('dLose').showModal();
  }
};
