/* Modo de lectura (solo la hoja, sin panel ni menús) y regreso a la pantalla de inicio. */
const Focus = {
  on: false,
  init() {
    $('bLect').onclick = $('bLect2').onclick = $('mLect').onclick = () => this.set(true); $('fExit').onclick = () => this.set(false);
    $('fHome').onclick = $('bHome').onclick = () => Home.show();
  },
  set(on) {
    if (on === this.on || on && !doc.pages.length) return; const v = $('viewer'), top = v.scrollTop, was = [v.scrollLeft, v.clientWidth], from = document.body.classList.contains('organizing') ? Viewer.cur : null;
    if (on) { Items.endEdit(); Notes.close(); Finder.close(); setView('read'); Items.setTool('select'); Items.dropSelection(); Panel.up = false; Panel.show(Panel.tab); }
    this.on = on; document.body.classList.toggle('focusing', on); v.scrollTop = top;
    if (Viewer.fit) Viewer.fitWidth(); else if (Viewer.isReal()) Viewer.place(); else v.scrollLeft = was[0] + (was[1] - v.clientWidth) / 2;
    Viewer.track(true); if (from !== null) Viewer.go(from); if (on) v.focus({ preventScroll: true });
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
