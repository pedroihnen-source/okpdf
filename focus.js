/* Modo de lectura (solo la hoja, sin panel ni menús) y regreso a la pantalla de inicio. */
const Focus = {
  on: false, t: 0,
  init() {
    $('bLect').onclick = $('mLect').onclick = () => this.set(true); $('fExit').onclick = () => this.set(false);
    $('fHome').onclick = $('bHome').onclick = () => Home.show();
    // La barrita se atenúa sola, pero nunca desaparece: siempre hay cómo salir
    for (const e of ['pointerdown', 'pointermove']) document.addEventListener(e, () => { if (this.on) this.wake(); }, { passive: true });
  },
  set(on) {
    if (on === this.on || on && !doc.pages.length) return; const v = $('viewer'), top = v.scrollTop, was = [v.scrollLeft, v.clientWidth];
    if (on) { Items.endEdit(); Notes.close(); Finder.close(); setView('read'); Items.setTool('select'); Items.dropSelection(); Panel.up = false; Panel.show(Panel.tab); }
    this.on = on; document.body.classList.toggle('focusing', on); v.scrollTop = top;
    if (Viewer.fit) Viewer.fitWidth(); else if (Viewer.isReal()) Viewer.place(); else v.scrollLeft = was[0] + (was[1] - v.clientWidth) / 2;
    Viewer.track(true); if (on) { this.wake(); v.focus({ preventScroll: true }); } else $('bLect').focus({ preventScroll: true });
  },
  wake() { const b = $('focusBar'); b.classList.remove('calm'); clearTimeout(this.t); this.t = setTimeout(() => b.classList.add('calm'), 3000); }
};

/* El documento sigue abierto detrás del inicio, con sus cambios: «Seguir con…» vuelve donde estaba */
const Home = {
  show() {
    if (!doc.pages.length || !$('busy').hidden) return; Items.endEdit(); Notes.close(); Finder.close(); Focus.set(false); Items.setTool('select'); Items.dropSelection();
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
