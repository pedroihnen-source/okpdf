/* Organizador: ordenar, rotar, duplicar, eliminar, extraer, dividir y unir. */
const Organizer = {
  cards: new Map(), sel: new Set(), last: null, io: null,
  init() {
    this.io = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) paintThumb(e.target); }, { root: $('organizer'), rootMargin: '500px 0px' });
    const on = (id, fn) => $(id).onclick = fn;
    on('oAdd', () => { Main.append = true; $('fileIn').click(); });
    on('oBlank', () => this.blank());
    on('oAll', () => { this.sel = this.sel.size === doc.pages.length ? new Set() : new Set(doc.pages.map(p => p.id)); this.sync(); });
    on('oRot', () => { for (const p of this.picked()) p.rot = (p.rot + 90) % 360; this.done(); });
    on('oDup', () => { doc.pages = doc.pages.flatMap(p => this.sel.has(p.id) ? [p, { ...structuredClone(p), id: uid(), items: structuredClone(p.items).map(i => ({ ...i, id: uid() })) }] : [p]); this.done(); });
    on('oDel', () => this.remove());
    on('oLeft', () => this.shift(-1)); on('oRight', () => this.shift(1));
    on('oExt', () => exportPages(this.picked(), docName + ' - extracto.pdf'));
    on('oSplit', () => this.split());
    $('organizer').onclick = e => { if (!e.target.closest('.card') && this.sel.size) { this.sel.clear(); this.sync(); } };
  },
  reset() { for (const c of this.cards.values()) c.remove(); this.cards.clear(); this.sel.clear(); this.last = null; },
  picked() { return doc.pages.filter(p => this.sel.has(p.id)); },
  done() { Viewer.sync(); this.sync(); commit(); },
  sync() {
    if (!document.body.classList.contains('organizing')) return;
    const box = $('cards'), live = new Set(doc.pages.map(p => p.id)), many = new Set(doc.pages.map(p => p.src)).size > 1;
    for (const [id, c] of this.cards) if (!live.has(id)) { c.remove(); this.cards.delete(id); this.sel.delete(id); }
    doc.pages.forEach((p, i) => {
      let c = this.cards.get(p.id);
      if (!c) { c = thumb(p, 122); c.className = 'card'; c._id = p.id; this.cards.set(p.id, c); this.io.observe(c); this.wire(c, p.id); }
      updateThumb(c, p, i + 1, i + 1 + (many ? ' · ' + sources.get(p.src).name : '')); c.setAttribute('aria-pressed', this.sel.has(p.id));
      if (box.children[i] !== c) box.insertBefore(c, box.children[i] || null);
    });
    const n = this.sel.size; for (const b of document.querySelectorAll('#orgbar .sel')) b.disabled = !n;
    $('oCount').textContent = n ? n + (n === 1 ? ' elegida' : ' elegidas') : doc.pages.length === 1 ? '1 página' : doc.pages.length + ' páginas. ' + (Touch.on ? 'Mantén presionada una para moverla' : 'Arrástralas para cambiar el orden');
    $('oAll').lastChild.textContent = n === doc.pages.length ? 'Quitar selección' : 'Elegir todas';
  },
  wire(c, id) {
    c.onclick = e => {
      if (e.shiftKey && this.last) { const a = doc.pages.findIndex(p => p.id === this.last), b = doc.pages.findIndex(p => p.id === id); for (let i = Math.min(a, b); i <= Math.max(a, b); i++) this.sel.add(doc.pages[i].id); }
      else { this.sel.has(id) ? this.sel.delete(id) : this.sel.add(id); this.last = id; } this.sync();
    };
    c.ondblclick = () => { setView('read'); Viewer.go(doc.pages.findIndex(p => p.id === id)); };
    dragPage(c, { box: $('organizer'), start: () => { if (!this.sel.has(id)) { this.sel = new Set([id]); this.sync(); } return this.sel; } });
  },
  moveTo(sel, id, after) {
    const rest = doc.pages.filter(p => !sel.has(p.id)), moving = doc.pages.filter(p => sel.has(p.id)), at = doc.pages.findIndex(p => p.id === id) + (after ? 1 : 0), k = doc.pages.slice(0, at).filter(p => !sel.has(p.id)).length;
    rest.splice(k, 0, ...moving); if (rest.every((p, i) => p === doc.pages[i])) return false; doc.pages = rest; this.done(); return true;
  },
  shift(d) {
    const a = doc.pages, has = p => p && this.sel.has(p.id);
    if (d < 0) { for (let i = 1; i < a.length; i++) if (has(a[i]) && !has(a[i - 1])) [a[i - 1], a[i]] = [a[i], a[i - 1]]; } else for (let i = a.length - 2; i >= 0; i--) if (has(a[i]) && !has(a[i + 1])) [a[i + 1], a[i]] = [a[i], a[i + 1]];
    this.done();
  },
  remove() {
    const n = this.sel.size; if (!n) return; if (n === doc.pages.length) return toast('El documento tiene que quedar con al menos una página');
    doc.pages = doc.pages.filter(p => !this.sel.has(p.id)); this.done(); toast((n === 1 ? 'Se eliminó 1 página' : 'Se eliminaron ' + n + ' páginas') + '. Puedes deshacerlo.');
  },
  async blank() {
    const idx = doc.pages.map((p, i) => this.sel.has(p.id) ? i : -1), at = this.sel.size ? Math.max(...idx) + 1 : doc.pages.length, [w, h] = pageSize(doc.pages[Math.max(0, at - 1)]);
    const d = await PDFLib.PDFDocument.create(); d.addPage([w, h]); const s = await addSource('Hoja en blanco', await d.save()); doc.pages.splice(at, 0, ...pagesOf(s)); this.done();
  },
  split() {
    const n = doc.pages.length; if (n < 2) return toast('Hace falta más de una página para dividir');
    const d = $('dSplit'), f = d.querySelector('form'), plan = () => f.sp.value === 'n' ? chunks(n, parseInt($('spN').value, 10)) : ranges($('spR').value, n);
    const show = () => { const g = plan(); $('spOk').disabled = !g; $('spI').textContent = g ? (g.length === 1 ? 'Saldrá 1 archivo.' : 'Saldrán ' + g.length + ' archivos, juntos en un .zip.') : 'Escribe páginas entre 1 y ' + n + '.'; };
    f.oninput = show; $('spR').onfocus = () => { f.sp.value = 'r'; show(); }; show(); d.returnValue = ''; d.showModal();
    d.onclose = () => { if (d.returnValue === 'ok') { const g = plan(); if (g) exportSplit(g); } };
  }
};
/* Arrastrar páginas con el puntero, en el organizador (grilla) y en las miniaturas del costado (columna) */
function dragPage(c, { box, column, start, end }) {
  let lifted = false; c.addEventListener('touchmove', e => { if (lifted) e.preventDefault(); }, { passive: false }); c.oncontextmenu = e => { if (Touch.on) e.preventDefault(); };
  c.onpointerdown = e => {
    if (e.button) return; const touch = e.pointerType === 'touch'; let hold = 0; const x0 = e.clientX, y0 = e.clientY; let sel = null, ghost, over = null, after = false, raf = 0, x = x0, y = y0;
    const clear = () => { for (const t of box.querySelectorAll('.before,.after')) t.classList.remove('before', 'after'); };
    const aim = () => {
      clear(); over = null; const r = box.getBoundingClientRect(); if (x < r.left - 40 || x > r.right + 40) return; let best = Infinity;
      for (const t of box.querySelectorAll('.card,.th')) { const q = t.getBoundingClientRect(); if (q.bottom < r.top - 200 || q.top > r.bottom + 200) continue; const d = Math.hypot(column ? 0 : Math.max(q.left - x, 0, x - q.right), Math.max(q.top - y, 0, y - q.bottom)); if (d < best) { best = d; over = t; after = column ? y > q.top + q.height / 2 : x > q.left + q.width / 2; } }
      over?.classList.add(after ? 'after' : 'before');
    };
    const roll = () => { const r = box.getBoundingClientRect(), up = r.top + 50 - y, down = y - r.bottom + 50, v = up > 0 ? -up : down > 0 ? down : 0; if (v) { box.scrollTop += Math.max(-18, Math.min(18, v / 3)); aim(); } raf = requestAnimationFrame(roll); };
    const lift = () => {
        sel = start(); ghost = el('div', { className: 'ghost' }); const cv = c.querySelector('canvas'); if (cv) { const g = el('canvas', { width: cv.width, height: cv.height }); g.getContext('2d').drawImage(cv, 0, 0); ghost.append(g); }
        if (sel.size > 1) ghost.append(el('b', { textContent: sel.size })); document.body.append(ghost); document.body.classList.add('moving'); raf = requestAnimationFrame(roll); follow();
    };
    const follow = () => { ghost.style.transform = `translate(${x + (touch ? -42 : 10)}px,${y - (touch ? 130 : -8)}px)`; aim(); };
    const move = ev => {
      if (ev.pointerId !== e.pointerId) return; x = ev.clientX; y = ev.clientY;
      if (!sel) { const far = Math.hypot(x - x0, y - y0); if (touch) { if (far > 9) stop(false); return; } if (far < 6) return; lift(); }
      ev.preventDefault(); follow();
    };
    const stop = drop => {
      clearTimeout(hold); lifted = false;
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', cancel); removeEventListener('blur', cancel); removeEventListener('keydown', key, true);
      if (!sel) return; cancelAnimationFrame(raf); ghost.remove(); clear(); document.body.classList.remove('moving');
      const eat = ev => { ev.stopPropagation(); ev.preventDefault(); }; addEventListener('click', eat, { capture: true, once: true }); setTimeout(() => removeEventListener('click', eat, true), touch ? 350 : 0); // soltar no cuenta como clic
      if (drop && over && Organizer.moveTo(sel, over._id, after)) end?.();
    };
    const up = () => stop(true), cancel = () => stop(false), key = ev => { if (ev.key === 'Escape' && sel) { ev.stopPropagation(); ev.preventDefault(); stop(false); } };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', cancel); addEventListener('blur', cancel); addEventListener('keydown', key, true);
    if (touch) hold = setTimeout(() => { lifted = true; lift(); }, 380); // con el dedo se mantiene presionada; deslizar sigue moviendo la lista
  };
}
const chunks = (n, k) => k >= 1 ? Array.from({ length: Math.ceil(n / k) }, (_, i) => Array.from({ length: Math.min(k, n - i * k) }, (_, j) => i * k + j)) : null;
function ranges(txt, n) {
  const out = [];
  for (const part of txt.split(/[,;]/).map(s => s.trim()).filter(Boolean)) { const m = part.match(/^(\d+)(?:\s*[-–a]\s*(\d+))?$/); if (!m) return null; const a = +m[1], b = +(m[2] || a); if (a < 1 || b < a || b > n) return null; out.push(Array.from({ length: b - a + 1 }, (_, i) => a - 1 + i)); }
  return out.length ? out : null;
}
