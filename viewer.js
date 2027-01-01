/* Lector: páginas en scroll continuo, zoom, miniaturas, texto, formularios y búsqueda. */
const Viewer = {
  scale: 1.2, fit: true, views: new Map(), thumbs: new Map(), io: null, tio: null, cur: 0,

  init() {
    const v = $('viewer');
    this.io = new IntersectionObserver(es => { for (const e of es) { const w = this.views.get(e.target.dataset.id); if (w) e.isIntersecting ? w.show() : w.hide(); } }, { root: v, rootMargin: '900px 0px' });
    this.tio = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) paintThumb(e.target); }, { root: $('thumbs'), rootMargin: '400px 0px' }); Panel.init();
    v.addEventListener('scroll', () => { this.track(); Reading.later(); }, { passive: true });
    v.addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); this.zoom(this.scale * Math.exp(-e.deltaY / 300), e); }, { passive: false });
    let t, was = 0; new ResizeObserver(() => { if (v.clientWidth === was) return; was = v.clientWidth; Touch.room(); clearTimeout(t); t = setTimeout(() => { if (this.fit && document.body.classList.contains('reading')) this.fitWidth(); }, 80); }).observe(v);
    $('bPrev').onclick = () => this.go(this.cur - 1); $('bNext').onclick = () => this.go(this.cur + 1);
    $('pnum').onchange = e => { const n = parseInt(e.target.value, 10); n >= 1 && n <= doc.pages.length ? this.go(n - 1) : this.track(true); };
    $('pnum').onfocus = e => e.target.select();
    $('zIn').onclick = () => this.zoom(this.scale * 1.2); $('zOut').onclick = () => this.zoom(this.scale / 1.2);
    $('zVal').onclick = () => { if (this.isReal()) { this.fit = true; this.fitWidth(); } else this.real(); };
  },
  reset() {
    for (const w of this.views.values()) w.destroy(); this.views.clear(); $('pages').replaceChildren(); $('thumbs').replaceChildren(); this.thumbs.clear();
    this.cur = 0; Finder.close(); Notes.close(); this.sync(); Panel.reset(); if (Touch.on && Math.min(innerWidth, innerHeight) <= 480) { this.fit = true; this.fitWidth(); } else this.real(); /* en un teléfono el 100% no cabe: se abre al ancho */ $('viewer').scrollTop = 0; this.track(true);
  },
  /* Todo PDF se abre al 100% y se queda así hasta que la persona cambia el tamaño. Si la hoja no cabe por poco, se centra (solo se cortan los márgenes); si no, se parte por su borde izquierdo */
  isReal() { return Math.abs(this.scale - 96 / 72) < .005; },
  real() {
    this.fit = false; this.setScale(96 / 72); this.place();
  },
  place() {
    const v = $('viewer'), w = this.views.get(doc.pages[this.cur]?.id); if (!w) return;
    const r = w.el.getBoundingClientRect(), b = v.getBoundingClientRect(); v.scrollLeft += r.left - b.left + (r.width - b.width < r.width * .2 ? (r.width - b.width) / 2 : -8);
  },
  /* Dos toques: al 100%, con el punto tocado quieto. Si ya está al 100%, en un teléfono vuelve al ancho de la pantalla; en iPad no se mueve, porque a Pedro le molestaba */
  twice(at) {
    const v = $('viewer'), wide = () => { const w = this.views.get(doc.pages[this.cur]?.id)?.el.offsetWidth || 0; return w - v.clientWidth >= w * .2; };
    if (!this.isReal()) { this.zoom(96 / 72, at); if (!wide()) this.place(); } else if (Math.min(innerWidth, innerHeight) <= 480 && wide()) { this.fit = true; this.fitWidth(at); } this.track(true);
  },
  fitWidth(at) {
    const room = $('viewer').clientWidth - (innerWidth <= 720 ? 16 : 36); if (room < 50 || !doc.pages.length) return;
    // Ancho más común: una sola hoja apaisada no achica todo el documento
    const n = {}; for (const p of doc.pages) { const w = Math.round(pageSize(p)[0]); n[w] = (n[w] || 0) + 1; }
    this.setScale(Math.min(room / Object.keys(n).reduce((a, b) => n[b] > n[a] ? b : a), 1.6), at); const v = $('viewer'); v.scrollLeft = (v.scrollWidth - v.clientWidth) / 2;
  },
  zoom(s, at) { this.fit = false; this.setScale(Math.min(6, Math.max(.2, s)), at); },
  setScale(s, at) {
    const v = $('viewer'), w = this.views.get(doc.pages[this.cur]?.id), r = v.getBoundingClientRect();
    // El punto bajo el cursor (o el borde superior) queda quieto al hacer zoom
    const ox = at ? at.clientX - r.left : r.width / 2, oy = at ? at.clientY - r.top : 0;
    const pr = w?.el.getBoundingClientRect(), fx = pr ? (ox + r.left - pr.left) / pr.width : 0, fy = pr ? (oy + r.top - pr.top) / pr.height : 0;
    Items.endEdit(); this.scale = s;
    for (const p of this.views.values()) p.layout();
    if (pr?.width) { const n = w.el.getBoundingClientRect(); v.scrollLeft += n.left + fx * n.width - r.left - ox; v.scrollTop += n.top + fy * n.height - r.top - oy; }
    $('zVal').textContent = Math.round(s / (96 / 72) * 100) + '%'; $('zVal').title = this.isReal() ? 'Ajustar al ancho' : 'Volver al 100%'; $('zVal').setAttribute('aria-label', $('zVal').textContent + '. ' + $('zVal').title); Touch.room();
  },
  sync() {                          // llevar el DOM al estado de doc
    if (!doc.pages.length) return;
    const box = $('pages'), tb = $('thumbs'), live = new Set(doc.pages.map(p => p.id));
    for (const [id, w] of this.views) if (!live.has(id)) { w.destroy(); this.views.delete(id); this.thumbs.get(id)?.remove(); this.thumbs.delete(id); }
    doc.pages.forEach((p, i) => {
      let w = this.views.get(p.id);
      if (!w) { w = new PageView(p); this.views.set(p.id, w); this.io.observe(w.el); const t = thumb(p, 104); this.thumbs.set(p.id, t); this.tio.observe(t); this.wireThumb(t, p.id); }
      w.update(p); w.el.setAttribute('aria-label', 'Página ' + (i + 1));
      const t = this.thumbs.get(p.id); updateThumb(t, p, i + 1);
      if (box.children[i] !== w.el) box.insertBefore(w.el, box.children[i] || null);
      if (tb.children[i] !== t) tb.insertBefore(t, tb.children[i] || null);
    });
    this.cur = Math.min(this.cur, doc.pages.length - 1); $('ptot').textContent = 'de ' + doc.pages.length; $('thumbTip').hidden = doc.pages.length < 2; this.track(true); Touch.room();
  },
  wireThumb(t, id) {
    const at = () => doc.pages.findIndex(q => q.id === id), moved = () => { this.go(at()); toast('Quedó como página ' + (at() + 1) + '. Puedes deshacerlo.'); }; t._id = id; t.title = 'Arrastra para cambiar el orden'; t.onclick = () => this.go(at());
    dragPage(t, { box: $('thumbs'), column: true, start: () => new Set([id]), end: moved });
    t.onkeydown = e => { const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0, to = doc.pages[at() + d]; if (!e.altKey || !d) return; e.preventDefault(); e.stopPropagation(); if (to && Organizer.moveTo(new Set([id]), to.id, d > 0)) { moved(); t.focus(); } };
  },
  refresh(pageId) { const i = doc.pages.findIndex(p => p.id === pageId); if (i < 0) return; this.views.get(pageId)?.drawItems(); updateThumb(this.thumbs.get(pageId), doc.pages[i], i + 1); },
  /* El archivo de estas páginas cambió por dentro (por ejemplo, ahora tiene texto reconocido) */
  reload(srcId) { for (const w of this.views.values()) if (w.page.src === srcId) { w.pdf = w.vp = null; w.layout(); } },
  track(force) {
    const v = $('viewer'); if (!v.clientHeight) return;
    // La página actual es la primera que se ve al menos a la mitad o que pasa del tercio de arriba; al final del documento, la última
    const top = v.getBoundingClientRect().top, mid = top + v.clientHeight * .35; let lo = 0, hi = doc.pages.length - 1;
    if (v.scrollTop > 0 && v.scrollTop >= v.scrollHeight - v.clientHeight - 2) lo = hi;
    while (lo < hi) { const m = (lo + hi) >> 1, r = this.views.get(doc.pages[m].id).el.getBoundingClientRect(); r.bottom < mid && (r.top + r.bottom) / 2 < top ? lo = m + 1 : hi = m; }
    if (lo === this.cur && !force) return; this.cur = lo;
    if (document.activeElement !== $('pnum') || force) $('pnum').value = lo + 1;
    $('fNum').textContent = lo + 1 + ' de ' + doc.pages.length; $('bPrev').disabled = lo === 0; $('bNext').disabled = lo === doc.pages.length - 1;
    for (const [id, t] of this.thumbs) { const on = id === doc.pages[lo]?.id; if (on !== (t.getAttribute('aria-current') === 'true')) { t.setAttribute('aria-current', on); if (on) { const b = $('thumbs'), y = t.offsetTop; if (y < b.scrollTop || y + t.offsetHeight > b.scrollTop + b.clientHeight) b.scrollTop = y - 40; } } }
  },
  go(i, yFrac = 0) {
    const w = this.views.get(doc.pages[i]?.id); if (!w) return;
    const v = $('viewer'); v.scrollTop += w.el.getBoundingClientRect().top - v.getBoundingClientRect().top - 12 + yFrac * w.el.offsetHeight; this.track();
  }
};

const viewportOf = (page, pdfPage, scale) => pdfPage.getViewport({ scale, rotation: (pdfPage.rotate + page.rot) % 360 });

class PageView {
  constructor(page) { this.page = page; this.el = el('div', { className: 'page' }); this.el.dataset.id = page.id; this.svg = svgEl('svg', { class: 'ov' }); this.el.append(this.svg); this.on = false; this.gen = 0; this.el._view = this; }
  update(page) { const turned = page.rot !== this.rot; this.page = page; this.rot = page.rot; if (!this.sized || turned) this.layout(); else { this.drawItems(); this.syncForms(); } }
  layout() {
    this.sized = true; const [w, h] = pageSize(this.page, Viewer.scale); this.el.style.width = w + 'px'; this.el.style.height = h + 'px';
    this.svg.setAttribute('viewBox', `0 0 ${w} ${h}`); this.gen++;
    this.task?.cancel(); this.textLayer?.cancel();
    if (this.on) { for (const n of this.el.querySelectorAll('.textLayer,.forms,.links,.mk')) n.remove(); this.texts = null; clearTimeout(this.wait); this.wait = setTimeout(() => this.render(), 60); }
    if (this.vp) this.setViewport(); this.drawItems();
  }
  setViewport() { this.vp = viewportOf(this.page, this.pdf, Viewer.scale); }
  show() { if (this.on) return; this.on = true; this.render(); }
  hide() {
    if (!this.on) return; if (this.el.contains(document.activeElement)) return;
    this.on = false; this.gen++; clearTimeout(this.wait); this.task?.cancel(); this.textLayer?.cancel(); this.texts = null;
    for (const c of this.el.querySelectorAll('canvas')) c.width = c.height = 0; this.photos = null;
    for (const n of this.el.querySelectorAll('canvas,.textLayer,.forms,.links,.mk')) n.remove(); this.pdf?.cleanup();
  }
  destroy() { this.hide(); this.gen++; Viewer.io.unobserve(this.el); this.el.remove(); }
  async render() {
    const gen = ++this.gen, stale = () => gen !== this.gen || !this.on, src = sources.get(this.page.src);
    try {
      this.pdf ??= await src.pdf.getPage(this.page.i + 1); if (stale()) return;
      this.setViewport(); this.drawItems(); const vp = this.vp;
      const dpr = Math.min(devicePixelRatio || 1, Math.sqrt((Touch.on ? 8e6 : 16e6) / (vp.width * vp.height)));
      const c = el('canvas', { width: Math.ceil(vp.width * dpr), height: Math.ceil(vp.height * dpr) });
      const night = Night.on; if (night) this.pdf.imageCoordinates = null; // PDF.js las mide una sola vez y quedarían con el giro anterior
      this.task?.cancel(); this.task = this.pdf.render({ canvas: c, recordImages: night, viewport: vp, transform: [c.width / vp.width, 0, 0, c.height / vp.height, 0, 0], annotationMode: pdfjsLib.AnnotationMode.ENABLE_FORMS });
      await this.task.promise; if (stale()) return;
      for (const n of this.el.querySelectorAll('canvas')) n.remove(); this.el.prepend(c);
      this.photos = night && Night.on ? Night.photos(c, this.task.imageCoordinates || this.pdf.imageCoordinates) : null; if (this.photos) c.after(this.photos);
      const [content, annots] = await Promise.all([pageText(this.page), this.pdf.getAnnotations()]); if (stale()) return;
      for (const n of this.el.querySelectorAll('.textLayer,.forms,.links')) n.remove();
      const box = el('div', { className: 'textLayer' }); box.style.setProperty('--total-scale-factor', vp.scale * vp.userUnit || vp.scale);
      this.textLayer = new pdfjsLib.TextLayer({ textContentSource: content.raw, container: box, viewport: vp });
      await this.textLayer.render(); if (stale()) return;
      box.style.width = box.style.height = '';       // el tamaño lo fija la página
      const q = vp.rotation % 180; box.style.inset = 'auto'; box.style.left = box.style.top = 0; box.style.width = (q ? vp.height : vp.width) + 'px'; box.style.height = (q ? vp.width : vp.height) + 'px';
      this.canvasAfter(box); this.texts = this.textLayer.textDivs; this.el.classList.toggle('scan', !content.text.trim());
      this.buildOverlays(annots); Finder.mark(this);
    } catch (e) { if (e.name !== 'RenderingCancelledException' && e.name !== 'AbortException' && !stale()) { console.warn(e); this.el.setAttribute('data-error', '1'); if (!Viewer.told) { Viewer.told = true; toast('No pude mostrar una página. Detalle: ' + String(e.message || e.name).slice(0, 120), 12000); } } }
  }
  canvasAfter(n) { (this.photos || this.el.querySelector('canvas')).after(n); }
  /* Capas en la orientación original de la página; el giro del usuario se aplica con CSS */
  layer(cls) {
    const b = this.pdf.getViewport({ scale: Viewer.scale }), n = el('div', { className: cls }); n.style.width = b.width + 'px'; n.style.height = b.height + 'px';
    n.style.transform = { 0: '', 90: `translate(${b.height}px,0) rotate(90deg)`, 180: `translate(${b.width}px,${b.height}px) rotate(180deg)`, 270: `translate(0,${b.width}px) rotate(270deg)` }[this.page.rot % 360];
    n.vp = b; return n;
  }
  buildOverlays(annots) {
    const links = this.layer('links'), forms = this.layer('forms');
    const put = (parent, n, rect) => { const [x1, y1] = apply(parent.vp.transform, rect[0], rect[1]), [x2, y2] = apply(parent.vp.transform, rect[2], rect[3]); Object.assign(n.style, { left: Math.min(x1, x2) + 'px', top: Math.min(y1, y2) + 'px', width: Math.abs(x2 - x1) + 'px', height: Math.abs(y2 - y1) + 'px' }); parent.append(n); return Math.abs(y2 - y1); };
    for (const a of annots) {
      if (a.subtype === 'Link') {
        if (a.url && /^(https?:|mailto:)/i.test(a.url)) put(links, el('a', { href: a.url, target: '_blank', rel: 'noopener noreferrer', title: a.url }), a.rect);
        else if (a.dest) { const n = el('a', { href: '#', title: 'Ir a la sección' }); n.onclick = e => { e.preventDefault(); this.jump(a.dest); }; put(links, n, a.rect); }
      } else if (a.subtype === 'Text' && a.contentsObj?.str) { const n = el('button', { className: 'fnote', type: 'button', title: a.contentsObj.str }, icon('message-square-text')); n.setAttribute('aria-label', 'Nota'); n.onclick = () => { Panel.up = true; Panel.show('notes'); }; put(links, n, a.rect); }
      else if (a.subtype === 'Widget' && !a.hidden && a.fieldName) this.field(a, (n, r) => put(forms, n, r), forms);
    }
    this.canvasAfter(forms); this.canvasAfter(links); this.syncForms();
  }
  async jump(dest) {
    try { const s = sources.get(this.page.src); if (typeof dest === 'string') dest = await s.pdf.getDestination(dest); const i = typeof dest[0] === 'number' ? dest[0] : await s.pdf.getPageIndex(dest[0]); const k = doc.pages.findIndex(p => p.src === s.id && p.i === i); k < 0 ? toast('Esa página ya no está en el documento') : Viewer.go(k); } catch { toast('Este enlace apunta a un lugar que no existe'); }
  }
  field(a, put) {
    let n; const S = Viewer.scale;
    if (a.checkBox || a.radioButton) {
      const on = a.checkBox ? a.exportValue : a.buttonValue;
      n = el('input', { type: a.checkBox ? 'checkbox' : 'radio', name: a.radioButton ? this.page.id + a.fieldName : '' }); n.dataset.on = on; n.dataset.init = a.fieldValue === on ? '1' : '';
      n.onchange = () => this.setField(a.fieldName, { t: 'b', v: n.checked ? on : 'Off', w: a.id });
    } else if (a.fieldType === 'Tx') {
      n = el(a.multiLine ? 'textarea' : 'input', { autocomplete: 'off', spellcheck: false }); if (a.maxLen > 0) n.maxLength = a.maxLen; if (a.password) n.type = 'password';
      n.dataset.init = Array.isArray(a.fieldValue) ? a.fieldValue.join('\n') : a.fieldValue || ''; n.style.textAlign = ['left', 'center', 'right'][a.textAlignment] || 'left';
      n.oninput = () => this.setField(a.fieldName, { t: 't', v: n.value.normalize('NFC') }, true); n.onchange = commit;
    } else if (a.fieldType === 'Ch' && a.options) {
      n = el('select', { multiple: !!a.multiSelect }); if (!a.combo && !a.multiSelect) n.size = 2;
      const opts = a.options.map(o => ({ v: o.exportValue, l: o.displayValue })); if (!a.multiSelect && !opts.some(o => o.v === '')) opts.unshift({ v: '', l: '' });
      for (const o of opts) n.append(el('option', { value: o.v, textContent: o.l }));
      n.dataset.init = JSON.stringify([].concat(a.fieldValue ?? ''));
      n.onchange = () => this.setField(a.fieldName, { t: 'c', v: [...n.selectedOptions].map(o => o.value).filter(v => v !== '') });
    } else return;
    n.dataset.f = a.fieldName; n.setAttribute('aria-label', a.alternativeText || a.fieldName); if (a.alternativeText) n.title = a.alternativeText;
    n.disabled = !!a.readOnly; const h = put(n, a.rect);
    if (n.type !== 'checkbox' && n.type !== 'radio') n.style.fontSize = (a.defaultAppearanceData?.fontSize ? a.defaultAppearanceData.fontSize * S : a.multiLine ? 11 * S : Math.min(h * .68, 13 * S)) + 'px';
  }
  setField(name, val, live) {
    (doc.forms[this.page.src] ??= {})[name] = val;
    for (const w of Viewer.views.values()) if (w.page.src === this.page.src) w.syncForms();
    if (!live) commit(); else { clearTimeout(Items.typed); Items.typed = setTimeout(commit, 800); } // queda como cambio aunque no se salga del campo
  }
  syncForms() {
    const vals = doc.forms[this.page.src] || {};
    for (const n of this.el.querySelectorAll('.forms [data-f]')) {
      const v = vals[n.dataset.f];
      if (n.type === 'checkbox' || n.type === 'radio') n.checked = v ? v.v === n.dataset.on : !!n.dataset.init;
      else if (n.tagName === 'SELECT') { const want = v ? (v.v.length ? v.v : ['']) : JSON.parse(n.dataset.init); for (const o of n.options) o.selected = want.includes(o.value); }
      else { const t = v ? v.v : n.dataset.init; if (n.value !== t) n.value = t; }
    }
  }
  drawItems() { if (!this.vp) return; paintItems(this.svg, this.page, this.vp.transform, this.vp.scale, true); }
}

/* ---- Miniaturas (también las usa el organizador) ---- */
function thumb(p, width) {
  const b = el('button', { className: 'th', type: 'button' }), ph = el('span', { className: 'ph' }); ph.style.display = 'block'; ph.append(svgEl('svg')); b.append(ph, el('small')); b._w = width; b._p = p; return b;
}
function updateThumb(b, p, n, label) {
  const ph = b.querySelector('.ph'), [w, h] = pageSize(p), k = Math.min(b._w / w, b._w * 1.35 / h);
  Object.assign(ph.style, { width: w * k + 'px', height: h * k + 'px' });
  if (b._rot !== p.rot) { b._rot = p.rot; ph.querySelector('canvas')?.remove(); b._done = false; }
  b._p = p; b.lastChild.textContent = label || n; b.setAttribute('aria-label', 'Página ' + n); b._k = k;
  if (b._seen) paintThumb(b);
}
async function paintThumb(b) {
  b._seen = true; const p = b._p, rot = p.rot, ph = b.querySelector('.ph');
  const pdfPage = await sources.get(p.src).pdf.getPage(p.i + 1), unit = viewportOf(p, pdfPage, b._k); if (b._p !== p) return;
  const svg = ph.querySelector('svg:last-child'); svg.setAttribute('viewBox', `0 0 ${unit.width} ${unit.height}`); paintItems(svg, p, unit.transform, b._k, false);
  if (b._done) return; b._done = true;
  try {
    const vp = viewportOf(p, pdfPage, b._k * Math.min(2, devicePixelRatio || 1)), c = el('canvas', { width: Math.ceil(vp.width), height: Math.ceil(vp.height) });
    await pdfPage.render({ canvas: c, viewport: vp }).promise; if (b._rot !== rot) return;
    ph.querySelector('canvas')?.remove(); ph.prepend(c);
  } catch (e) { b._done = false; console.warn(e); }
}

/* ---- Texto y búsqueda (sin distinguir tildes ni mayúsculas) ---- */
async function pageText(p) {
  const s = sources.get(p.src); s.text ??= [];
  return s.text[p.i] ??= (async () => {
    const raw = await (await s.pdf.getPage(p.i + 1)).getTextContent(); let text = ''; const at = [];
    for (const it of raw.items) { if (it.str === undefined) continue; at.push(text.length); text += it.str; if (it.hasEOL) text += '\n'; }
    let norm = ''; const map = [];
    for (let i = 0; i < text.length; i++) { const c = /\s/.test(text[i]) ? ' ' : text[i].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); for (const ch of c) { norm += ch; map.push(i); } }
    map.push(text.length); return { raw, text, at, norm, map };
  })();
}
const Finder = {
  hits: [], n: -1, q: '', run: 0,
  init() {
    $('bFind').onclick = () => this.open(); $('fClose').onclick = () => this.close(); $('fPrev').onclick = () => this.step(-1);
    $('find').onsubmit = e => { e.preventDefault(); this.step(1); };
    let t; $('fq').oninput = () => { clearTimeout(t); t = setTimeout(() => this.search(), 180); };
    $('fq').onkeydown = e => { if (e.key === 'Escape') this.close(); if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); this.step(-1); } };
  },
  open() { if (!doc.pages.length) return; setView('read'); $('fRed').onclick = () => Redact.hits(); $('find').hidden = false; $('fq').focus(); $('fq').select(); if ($('fq').value) this.search(); },
  close() { $('find').hidden = true; this.hits = []; this.q = ''; this.run++; this.markAll(); },
  async search() {
    const run = ++this.run, q = $('fq').value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    this.hits = []; this.n = -1; this.q = q; if (!q) { $('fn').textContent = ''; $('fRed').hidden = true; return this.markAll(); }
    const from = Viewer.cur; let noText = true;
    for (const p of [...doc.pages]) {
      const t = await pageText(p); if (run !== this.run) return; if (t.norm.trim()) noText = false;
      for (let i = t.norm.indexOf(q); i >= 0; i = t.norm.indexOf(q, i + q.length)) this.hits.push({ page: p.id, a: t.map[i], b: t.map[i + q.length - 1] + 1 });
    }
    $('fn').textContent = noText ? 'Documento escaneado, sin texto' : 'Sin resultados'; $('fRed').hidden = !this.hits.length; if (noText) Ocr.offer();
    if (this.hits.length) { const k = this.hits.findIndex(h => doc.pages.findIndex(p => p.id === h.page) >= from); this.n = (k < 0 ? 0 : k) - 1; this.step(1); } else this.markAll();
  },
  step(d) {
    if (!this.hits.length) return; this.n = (this.n + d + this.hits.length) % this.hits.length; const h = this.hits[this.n], i = doc.pages.findIndex(p => p.id === h.page); if (i < 0) return this.search();
    $('fn').textContent = (this.n + 1) + ' de ' + this.hits.length; this.want = true; if (Viewer.cur !== i) Viewer.go(i); this.markAll();
  },
  markAll() { for (const w of Viewer.views.values()) this.mark(w); },
  async mark(w) {
    for (const m of w.el.querySelectorAll('.mk')) m.remove(); if (!w.texts || !this.hits.length) return;
    const t = await pageText(w.page); if (!w.texts) return; const base = w.el.getBoundingClientRect(); for (const m of w.el.querySelectorAll('.mk')) m.remove();
    this.hits.forEach((h, n) => {
      if (h.page !== w.page.id) return; let first;
      for (let k = 0; k < t.at.length; k++) {
        const s = t.at[k], node = w.texts[k]?.firstChild; if (!node || s >= h.b || s + node.length <= h.a) continue;
        const r = document.createRange(); r.setStart(node, Math.max(0, h.a - s)); r.setEnd(node, Math.min(node.length, h.b - s)); const b = r.getBoundingClientRect(), m = el('div', { className: 'mk' + (n === this.n ? ' cur' : '') });
        Object.assign(m.style, { left: b.left - base.left + 'px', top: b.top - base.top + 'px', width: b.width + 'px', height: b.height + 'px' }); w.el.append(m); first ??= m;
      }
      if (n === this.n && first && this.want) { this.want = false; const v = $('viewer').getBoundingClientRect(), b = first.getBoundingClientRect(); if (b.top < v.top + 60 || b.bottom > v.bottom - 80) $('viewer').scrollTop += b.top - v.top - v.height * .3; if (b.left < v.left || b.right > v.right) $('viewer').scrollLeft += b.left - v.left - 40; }
    });
  }
};
