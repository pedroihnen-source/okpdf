/* Elementos que agrega el usuario. Cada uno guarda m: matriz de su marco local
   (x a la derecha, y hacia abajo, en puntos) al espacio de la página PDF. La pantalla
   y el archivo final dibujan con la misma matriz y el mismo trazado. */
const INKS = ['#17172b', '#1d3fbf', '#d63a26', '#1b7f4b'], MARKS = ['#ffe14d', '#9be86a', '#ff9ecb', '#8fd3ff'];
const FAMILY = { Helvetica: 'Helvetica, Arial, "Liberation Sans", sans-serif', Times: '"Times New Roman", Times, "Liberation Serif", serif', Courier: '"Courier New", Courier, "Liberation Mono", monospace' };
const LEAD = 1.25;
const TOOLS = [
  ['select', 'mouse-pointer-2', 'Elegir', 'V'], ['text', 'type', 'Texto', 'T'], ['hl', 'highlighter', 'Resaltar', 'R'], ['ink', 'pencil', 'Lápiz', 'L'],
  ['rect', 'square', 'Recuadro', 'C'], ['line', 'minus', 'Línea', ''], ['arrow', 'move-up-right', 'Flecha', 'F'], ['check', 'check', 'Visto', 'X'], ['image', 'image', 'Imagen', ''], ['sign', 'signature', 'Firma', 'S'],
  ['note', 'message-square-text', 'Nota', 'N'], ['stamp', 'stamp', 'Timbre', ''], ['fix', 'text-cursor', 'Corregir', 'E'], ['redact', 'square-dashed-bottom', 'Tachar', '']
];

/* Medidas con las mismas métricas que usará el PDF */
const Metrics = {
  fonts: {}, ctx: document.createElement('canvas').getContext('2d'),
  async init() { const d = await PDFLib.PDFDocument.create(); for (const n of ['Helvetica', 'HelveticaBold', 'HelveticaOblique', 'HelveticaBoldOblique', 'TimesRoman', 'TimesRomanBold', 'TimesRomanItalic', 'TimesRomanBoldItalic', 'Courier', 'CourierBold', 'CourierOblique', 'CourierBoldOblique']) this.fonts[n] = await d.embedFont(PDFLib.StandardFonts[n]); },
  key: it => (it.font === 'Times' ? 'TimesRoman' : it.font) + (it.bold ? 'Bold' : '') + (it.ital ? it.font === 'Times' ? 'Italic' : 'Oblique' : ''),
  /* Las fuentes estándar solo cubren Windows-1252 */
  latin: s => /^[\n\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/.test(s),
  std(it) { return this.latin(it.text); },
  css: it => `${it.ital ? 'italic ' : ''}${it.bold ? 700 : 400} ${it.size}px ${FAMILY[it.font]}`,
  width(it, s) { if (this.latin(s)) return this.fonts[this.key(it)].widthOfTextAtSize(s, it.size); this.ctx.font = this.css(it); return this.ctx.measureText(s).width; }
};
function wrap(it) {
  const out = [];
  for (const para of it.text.split('\n')) {
    let line = '';
    for (const word of para.split(/(?<= )/)) {
      if (line && Metrics.width(it, (line + word).trimEnd()) > it.max) { out.push(line.trimEnd()); line = ''; }
      line += word;
      while (line.length > 1 && Metrics.width(it, line.trimEnd()) > it.max) { let k = line.length - 1; while (k > 1 && Metrics.width(it, line.slice(0, k)) > it.max) k--; out.push(line.slice(0, k)); line = line.slice(k); }
    }
    out.push(line);
  }
  return out;
}
/* Trazado como lista de [M|L|C|Z, ...números]; lo comparten SVG y PDF */
function pathOf(it) {
  if (it.t === 'rect' || it.t === 'stamp') return [['M', 0, 0], ['L', it.w, 0], ['L', it.w, it.h], ['L', 0, it.h], ['Z']];
  if (it.t === 'check') return [['M', 0, it.h * .55], ['L', it.w * .36, it.h], ['L', it.w, 0]];
  const p = it.pts;
  if (it.t === 'line' || it.t === 'arrow') {
    const [a, b] = p, out = [['M', ...a], ['L', ...b]];
    if (it.t === 'arrow') { const an = Math.atan2(b[1] - a[1], b[0] - a[0]), n = 6 + it.lw * 2.6; for (const s of [1, -1]) out.push(['M', ...b], ['L', b[0] - n * Math.cos(an + s * .5), b[1] - n * Math.sin(an + s * .5)]); }
    return out;
  }
  if (p.length < 3) return [['M', ...p[0]], ['L', ...(p[1] || [p[0][0] + .01, p[0][1]])]];
  const out = [['M', ...p[0]]]; let c = p[0];
  for (let i = 1; i < p.length - 1; i++) { const q = p[i], e = [(q[0] + p[i + 1][0]) / 2, (q[1] + p[i + 1][1]) / 2]; out.push(['C', c[0] + (q[0] - c[0]) * 2 / 3, c[1] + (q[1] - c[1]) * 2 / 3, e[0] + (q[0] - e[0]) * 2 / 3, e[1] + (q[1] - e[1]) * 2 / 3, ...e]); c = e; }
  out.push(['L', ...p.at(-1)]); return out;
}
function bounds(it) {
  if (it.t === 'text') { const L = wrap(it); return [0, 0, Math.max(8, ...L.map(l => Metrics.width(it, l))), L.length * it.size * LEAD]; }
  const pts = it.t === 'hl' ? it.rects.flatMap(r => [[r[0], r[1]], [r[0] + r[2], r[1] + r[3]]]) : it.pts;
  if (!pts) return [0, 0, it.w, it.h];
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), x = Math.min(...xs), y = Math.min(...ys); return [x, y, Math.max(...xs) - x, Math.max(...ys) - y];
}
/* Timbre: título y, si lleva, una segunda línea; el tamaño de letra sale del recuadro */
function stampRows(it) {
  const row = (text, size, base) => { const r = { text, size, font: 'Helvetica', bold: true }, w = Metrics.width(r, text), max = it.w * .88; if (w > max) r.size *= max / w; r.x = (it.w - Metrics.width(r, text)) / 2; r.y = it.h * base; return r; };
  return it.sub ? [row(it.text, it.h * .46, .53), row(it.sub, it.h * .22, .82)] : [row(it.text, it.h * .56, .7)];
}
/* Fondo que tapa el texto original de una corrección; se dibuja donde estaba, aunque la corrección se mueva */
const coverNode = f => { const g = svgEl('g', { transform: `matrix(${f.m})` }); g.append(svgEl('rect', { x: f.box[0], y: f.box[1], width: f.box[2], height: f.box[3], fill: f.bg })); return g; };
function itemNode(it) {
  const g = svgEl('g', { transform: `matrix(${it.m})` }); if (it.op) g.setAttribute('opacity', it.op);
  if (it.t === 'note') { const s = 20 / 24; g.append(svgEl('rect', { x: 0, y: 0, width: 20, height: 20, rx: 4, fill: '#ffd84a', stroke: '#6b5200', 'stroke-width': .8 }), svgEl('path', { d: 'M6 8h12M6 12h12M6 16h7', transform: `scale(${s})`, stroke: '#4a3900', 'stroke-width': 1.8, 'stroke-linecap': 'round' })); }
  else if (it.t === 'redact') g.append(svgEl('rect', { x: 0, y: 0, width: it.w, height: it.h, fill: '#000', 'fill-opacity': .72, stroke: '#d63a26', 'stroke-width': 1.2 }));
  else if (it.t === 'stamp') {
    g.append(svgEl('path', { d: `M0 0H${it.w}V${it.h}H0Z`, fill: 'none', stroke: it.color, 'stroke-width': it.h * .055 }));
    for (const r of stampRows(it)) { const t = svgEl('text', { x: r.x, y: r.y, fill: it.color, style: `font:${Metrics.css(r)};white-space:pre;text-rendering:geometricPrecision` }); t.textContent = r.text; g.append(t); }
  }
  else if (it.t === 'text') wrap(it).forEach((l, i) => { const t = svgEl('text', { x: 0, y: (i + .5) * it.size * LEAD + it.size * .34, fill: it.color, style: `font:${Metrics.css(it)};white-space:pre;text-rendering:geometricPrecision` }); t.textContent = l; g.append(t); });
  else if (it.t === 'hl') for (const [x, y, w, h] of it.rects) g.append(svgEl('rect', { x, y, width: w, height: h, fill: it.color }));
  else if (it.t === 'img') g.append(svgEl('image', { href: pictures[it.pic], width: it.w, height: it.h, preserveAspectRatio: 'none' }));
  else g.append(svgEl('path', { d: pathOf(it).map(([c, ...n]) => c + n.join(' ')).join(''), fill: 'none', stroke: it.color, 'stroke-width': it.lw, 'stroke-linecap': 'round', 'stroke-linejoin': it.t === 'rect' ? 'miter' : 'round' }));
  return g;
}
function paintItems(svg, page, tr, scale, live) {
  // Los resaltados van en una capa propia que se multiplica con la página; aquí queda solo su zona sensible
  const root = svgEl('g', { transform: `matrix(${tr})` }), under = root.cloneNode(); let low = svg.previousElementSibling;
  if (!low?.classList.contains('hl')) { low = svgEl('svg', { class: 'hl' }); svg.before(low); }
  low.setAttribute('viewBox', svg.getAttribute('viewBox')); low.replaceChildren(under);
  for (const it of page.items) if (it.fix) root.append(coverNode(it.fix));
  for (const it of page.items) {
    if (live && Items.editing === it.id) continue;
    const g = itemNode(it); if (it.t === 'hl') { under.append(g.cloneNode(true)); for (const r of g.children) r.setAttribute('fill', 'transparent'); }
    root.append(g); if (!live || it.grp) continue;
    g.classList.add('it'); if (Items.sel?.id === it.id) g.classList.add('sel'); g.dataset.id = it.id; const [x, y, w, h] = bounds(it), pad = 4 / scale;
    if (it.t !== 'hl') g.append(svgEl('rect', { x: x - pad, y: y - pad, width: w + 2 * pad, height: h + 2 * pad, fill: 'transparent' }));
    if (Items.sel?.id === it.id) {
      const f = svgEl('g', { transform: `matrix(${it.m})` }), r = (Touch.on ? 10 : 6) / scale;
      if (!['line', 'arrow'].includes(it.t)) f.append(svgEl('rect', { class: 'bx', x: x - pad, y: y - pad, width: w + 2 * pad, height: h + 2 * pad, 'stroke-width': 1.5 / scale, 'stroke-dasharray': 4 / scale }));
      const hs = it.t === 'hl' || it.t === 'note' ? [] : it.t === 'text' ? [['e', x + w + pad, y + h / 2]] : it.pts?.length === 2 && it.t !== 'ink' ? it.pts.map((p, i) => ['p' + i, ...p]) : [['nw', x - pad, y - pad], ['ne', x + w + pad, y - pad], ['sw', x - pad, y + h + pad], ['se', x + w + pad, y + h + pad]];
      for (const [k, cx, cy] of hs) f.append(svgEl('circle', { class: 'hd', cx, cy, r, 'stroke-width': 2 / scale, 'data-h': k }));
      f.dataset.id = it.id; root.append(f);
    }
  }
  svg.replaceChildren(root);
}

const Items = {
  tool: 'select', sel: null, editing: null,
  style: { color: INKS[0], mark: MARKS[0], lw: 2, size: 14, font: 'Helvetica', bold: false, ital: false },

  init() {
    for (const [id, ic, name, key] of TOOLS) { const b = el('button', { type: 'button', title: name + (key ? ` (${key})` : '') }, icon(ic), el('span', { textContent: name })); b.dataset.t = id; b.setAttribute('aria-label', name); b.setAttribute('aria-pressed', 'false'); b.onclick = () => this.setTool(id); $('toolset').append(b); }
    const pages = $('pages');
    pages.addEventListener('pointerdown', e => this.down(e));
    pages.addEventListener('dblclick', e => { const f = this.at(e); if (f?.it?.t === 'text') this.edit(f.w, f.it); else if (f?.it?.t === 'note') Notes.edit(f.w, f.it); });
    document.addEventListener('pointerup', e => { if (this.tool === 'hl' && e.target.closest?.('#viewer')) setTimeout(() => this.markSelection()); });
    $('imgIn').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { this.place(await normalizeImage(f)); } catch { toast('No pude leer esa imagen'); } };
    this.props();
  },
  setTool(t) {
    this.endEdit();
    if (t === 'image') return $('imgIn').click();
    if (t === 'sign') return Signature.open();
    if (t === 'stamp') return Stamps.open();
    Notes.close();
    this.tool = t; if (t !== 'select') this.dropSelection();
    for (const b of $('toolset').children) b.setAttribute('aria-pressed', b.dataset.t === t);
    const v = $('viewer').classList; v.toggle('tool-draw', ['ink', 'rect', 'line', 'arrow', 'check', 'note', 'redact', 'fix'].includes(t)); v.toggle('tool-fix', t === 'fix'); v.toggle('tool-text', t === 'text'); v.toggle('tool-hl', t === 'hl');
    getSelection().removeAllRanges(); this.props(); Touch.tip();
  },
  find(id) { for (const p of doc.pages) { const it = p.items.find(i => i.id === id); if (it) return { page: p, it }; } },
  select(page, it) { const old = this.sel; this.sel = it ? { page: page.id, id: it.id } : null; if (old) Viewer.refresh(old.page); if (it) Viewer.refresh(page.id); this.props(); },
  dropSelection() { this.endEdit(); if (this.sel) this.select(null, null); },
  remove() { const f = this.sel && this.find(this.sel.id); if (!f) return; f.page.items = f.page.items.filter(i => i !== f.it); this.sel = null; Viewer.refresh(f.page.id); this.props(); commit(); },

  /* Barra de propiedades: del elemento elegido o de la herramienta */
  props() {
    const box = $('props'), f = this.sel && this.find(this.sel.id), kind = f ? f.it.t : { text: 'text', hl: 'hl', ink: 'ink', rect: 'rect', line: 'line', arrow: 'arrow', check: 'check', redact: 'redact', fix: 'fix', note: 'note' }[this.tool]; box.replaceChildren(); if (!kind) return;
    const set = (k, v) => { this.style[k === 'color' && kind === 'hl' ? 'mark' : k] = v; const g = this.sel && this.find(this.sel.id); if (g) { g.it[k] = v; Viewer.refresh(g.page.id); commit(); } this.restyle?.(); this.props(); };
    const S = f ? f.it : { ...this.style, color: kind === 'hl' ? this.style.mark : this.style.color };
    if (!f && kind === 'fix') return box.append(el('span', { className: 'tip', textContent: (Touch.on ? 'Toca' : 'Haz clic en') + ' la línea que quieres corregir' }));
    if (!f && kind === 'note') return box.append(el('span', { className: 'tip', textContent: (Touch.on ? 'Toca' : 'Haz clic') + ' donde quieres dejar la nota' }));
    if (!f && kind === 'redact') { box.append(el('span', { className: 'tip', textContent: 'Arrastra sobre lo que quieres eliminar, o busca:' })); for (const [n, re] of Redact.kinds) { const b = el('button', { textContent: n, title: 'Marcar todos en el documento' }); b.onclick = () => Redact.all(re, n); box.append(b); } return; }
    if (!['img', 'note', 'redact'].includes(kind)) for (const c of kind === 'hl' ? MARKS : INKS) { const b = el('button', { className: 'sw' + (S.color === c ? ' on' : ''), title: 'Color' }); b.style.setProperty('--c', c); b.setAttribute('aria-label', 'Color ' + c); b.onclick = () => set('color', c); box.append(b); }
    const pick = (k, opts, label) => { const s = el('select', { title: label }); s.setAttribute('aria-label', label); for (const [v, l] of opts) s.append(el('option', { value: v, textContent: l, selected: String(S[k]) === String(v) })); s.onchange = () => set(k, typeof opts[0][0] === 'number' ? +s.value : s.value); box.append(s); };
    if (kind === 'text') {
      pick('font', [['Helvetica', 'Helvetica'], ['Times', 'Times'], ['Courier', 'Courier']], 'Letra');
      pick('size', [...new Set([8, 9, 10, 11, 12, 14, 16, 18, 22, 28, 36, 48, 64, S.size])].sort((a, b) => a - b).map(n => [n, String(n).replace('.', ',') + ' pt']), 'Tamaño');
      const b = el('button', { textContent: 'N', className: S.bold ? 'on' : '', title: 'Negrita' }); b.style.fontWeight = 800; b.setAttribute('aria-label', 'Negrita'); b.setAttribute('aria-pressed', !!S.bold); b.onclick = () => set('bold', !S.bold); box.append(b);
      const c = el('button', { textContent: 'C', className: S.ital ? 'on' : '', title: 'Cursiva' }); c.style.fontStyle = 'italic'; c.setAttribute('aria-label', 'Cursiva'); c.setAttribute('aria-pressed', !!S.ital); c.onclick = () => set('ital', !S.ital); box.append(c);
    } else if (!['hl', 'img', 'note', 'redact', 'stamp'].includes(kind)) pick('lw', [1, 2, 3, 5, 8, 12].map(n => [n, n + ' pt']), 'Grosor');
    if (f) {
      if (kind === 'text') { const b = el('button', {}, icon('text-cursor-input'), 'Editar'); b.onclick = () => this.edit(Viewer.views.get(f.page.id), f.it); box.append(b); }
      if (kind === 'note') { const b = el('button', {}, icon('message-square-text'), 'Leer o editar'); b.onclick = () => Notes.edit(Viewer.views.get(f.page.id), f.it); box.append(b); }
      const b = el('button', { title: f.it.fix ? 'Volver al texto original' : 'Eliminar (Supr)' }, icon(f.it.fix ? 'undo-2' : 'trash-2'), f.it.fix ? 'Volver al original' : 'Borrar'); b.onclick = () => this.remove(); box.append(b);
    }
  },

  at(e) { const pg = e.target.closest?.('.page'); if (!pg) return; const w = pg._view, id = e.target.closest('[data-id].it, svg.ov g[data-id]')?.dataset.id; return { w, it: id && w.page.items.find(i => i.id === id), h: e.target.dataset?.h }; },
  user(w, e) { const r = w.el.getBoundingClientRect(); return w.vp.convertToPdfPoint(e.clientX - r.left, e.clientY - r.top); },
  /* Marco local derecho según cómo se ve la página ahora */
  frame(w, [ux, uy]) { const o = w.vp.convertToPdfPoint(0, 0), a = w.vp.convertToPdfPoint(1, 0), b = w.vp.convertToPdfPoint(0, 1), n = v => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l]; }; return [...n([a[0] - o[0], a[1] - o[1]]), ...n([b[0] - o[0], b[1] - o[1]]), ux, uy]; },
  add(w, it) { it.id = uid(); w.page.items.push(it); return it; },

  down(e) {
    if (e.button || e.target.closest('.edit')) return; const f = this.at(e); if (!f?.w.vp) return; const { w } = f;
    if (Touch.on && Touch.finger(e) && Touch.defer(e, f)) return;
    if (this.editing) this.endEdit();
    if (this.tool === 'select') {
      if (!f.it) { if (this.sel) this.select(null, null); return; }
      e.preventDefault(); $('viewer').focus({ preventScroll: true }); if (this.sel?.id !== f.it.id) this.select(w.page, f.it); return this.drag(e, w, f.it, f.h);
    }
    if (e.target.closest('.forms')) return;
    if (this.tool === 'text') {
      e.preventDefault(); if (f.it?.t === 'text') return this.edit(w, f.it);
      // Sobre un campo del formulario se escribe en el campo: un texto encima quedaría tapado por él en otros visores
      const box = document.elementsFromPoint(e.clientX, e.clientY).find(n => n.matches('.forms :is(input:not([type=checkbox]):not([type=radio]),textarea):not(:disabled)')); if (box) return box.focus({ preventScroll: true });
      const u = this.user(w, e), m = this.frame(w, u), { size, font, bold, ital, color } = this.style; m[4] -= m[2] * size * .6; m[5] -= m[3] * size * .6;
      const r = w.el.getBoundingClientRect(), max = Math.max(60, (r.right - e.clientX) / Viewer.scale - 8);
      return this.edit(w, this.add(w, { t: 'text', m, text: '', size, font, bold, ital, color, max }));
    }
    if (this.tool === 'fix') { e.preventDefault(); return Fix.at(w, this.user(w, e)); }
    if (this.tool === 'note') { e.preventDefault(); const it = this.add(w, { t: 'note', m: mul(this.frame(w, this.user(w, e)), [1, 0, 0, 1, -10, -10]), w: 20, h: 20, text: '', at: new Date().toISOString() }); return Notes.edit(w, it); }
    const scan = this.tool === 'hl' && w.el.classList.contains('scan'); if (this.tool === 'hl' && !scan) { if (Touch.on) { e.preventDefault(); Touch.mark(e, w); } return; }
    e.preventDefault(); this.draw(e, w, scan);
  },
  track(e, move, up, undo) {
    const id = e.pointerId, mv = x => { if (x.pointerId === id) move(x); }, off = () => { this.abort = null; removeEventListener('pointermove', mv); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); }, end = x => { if (x.pointerId !== id) return; off(); up(x); };
    this.abort = () => { off(); undo?.(); };              // un segundo dedo convierte el trazo en zoom
    if (Touch.on && Touch.finger(e)) try { e.target.closest('.page').setPointerCapture(id); } catch { /* el puntero ya se soltó */ }
    addEventListener('pointermove', mv); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  },
  draw(e, w, scan) {
    const T = this.tool, start = this.user(w, e), m = this.frame(w, start), back = inv(m), local = x => apply(back, ...this.user(w, x)), { color, lw, mark } = this.style;
    if (T === 'check') { const s = 16; this.add(w, { t: 'check', m: mul(m, [1, 0, 0, 1, -s / 2, -s / 2]), w: s, h: s * .8, color, lw }); Viewer.refresh(w.page.id); return commit(); }
    const it = this.add(w, scan ? { t: 'hl', m, rects: [[0, 0, 0, 0]], color: mark } : T === 'redact' ? { t: 'redact', m, w: 0, h: 0 } : T === 'rect' ? { t: 'rect', m, w: 0, h: 0, color, lw } : { t: T, m, pts: T === 'ink' ? [[0, 0]] : [[0, 0], [0, 0]], color, lw });
    let far = 0;
    const paint = () => w.drawItems();
    this.track(e, x => {
      for (const c of x.getCoalescedEvents?.().length ? x.getCoalescedEvents() : [x]) {
        const p = local(c).map(n => Math.round(n * 100) / 100); far = Math.max(far, Math.hypot(...p));
        if (T === 'ink') { const l = it.pts.at(-1); if (Math.hypot(p[0] - l[0], p[1] - l[1]) > .7 / Viewer.scale) it.pts.push(p); }
        else if (T === 'line' || T === 'arrow') { if (x.shiftKey) { const a = Math.round(Math.atan2(p[1], p[0]) / (Math.PI / 12)) * Math.PI / 12, d = Math.hypot(...p); p[0] = d * Math.cos(a); p[1] = d * Math.sin(a); } it.pts[1] = p; }
        else { const box = [Math.min(0, p[0]), Math.min(0, p[1]), Math.abs(p[0]), Math.abs(p[1])]; if (scan) it.rects[0] = box; else { it.m = mul(m, [1, 0, 0, 1, box[0], box[1]]); it.w = box[2]; it.h = box[3]; } }
      }
      paint();
    }, () => {
      if (far < 3 && T !== 'ink') w.page.items.pop();     // un clic sin arrastrar no deja nada
      Viewer.refresh(w.page.id); commit();
    }, () => { w.page.items = w.page.items.filter(i => i !== it); paint(); });
    paint();
  },
  drag(e, w, it, h) {
    const s = this.user(w, e), o = structuredClone(it), back = inv(o.m), b0 = bounds(o); let moved = false;
    this.track(e, x => {
      const u = this.user(w, x); if (!moved && Math.hypot(x.clientX - e.clientX, x.clientY - e.clientY) < 3) return; moved = true;
      const p = apply(back, ...u);
      if (!h) { it.m = [...o.m]; it.m[4] += u[0] - s[0]; it.m[5] += u[1] - s[1]; }
      else if (h[0] === 'p') it.pts[+h[1]] = p;
      else if (h === 'e') it.max = Math.max(it.size * 1.5, p[0]);
      else {
        const [bx, by, bw, bh] = b0, L = h.includes('w'), U = h.includes('n'), fx = L ? bx + bw : bx, fy = U ? by + bh : by;
        let nw = Math.max(4, L ? fx - p[0] : p[0] - fx), nh = Math.max(4, U ? fy - p[1] : p[1] - fy);
        if (['img', 'check', 'stamp'].includes(it.t)) { const k = Math.max(nw / bw, nh / bh, 6 / bw); nw = bw * k; nh = bh * k; }
        const nx = L ? fx - nw : fx, ny = U ? fy - nh : fy;
        if (it.pts) { it.pts = o.pts.map(q => [bw ? nx + (q[0] - bx) * nw / bw : q[0], bh ? ny + (q[1] - by) * nh / bh : q[1]]); }
        else { it.m = mul(o.m, [1, 0, 0, 1, nx, ny]); it.w = nw; it.h = nh; }
      }
      w.drawItems();
    }, () => { if (moved) { Viewer.refresh(w.page.id); commit(); } }, () => { Object.assign(it, o); w.drawItems(); });
  },
  nudge(dx, dy) { const f = this.sel && this.find(this.sel.id); if (!f) return false; const m = f.it.m; m[4] += m[0] * dx + m[2] * dy; m[5] += m[1] * dx + m[3] * dy; Viewer.refresh(f.page.id); commit(); return true; },

  /* Edición de texto sobre la página */
  edit(w, it) {
    this.endEdit(); this.editing = it.id; this.sel = { page: w.page.id, id: it.id }; w.drawItems();
    const ta = el('textarea', { className: 'edit', value: it.text, spellcheck: false }); ta.setAttribute('aria-label', 'Texto');
    const fit = () => { it.text = ta.value; const [, , bw, bh] = bounds(it); ta.style.width = Math.max(bw + it.size, 40) + 'px'; ta.style.height = bh + 'px'; };
    this.restyle = () => { ta.style.font = Metrics.css(it); ta.style.lineHeight = LEAD; ta.style.color = it.color; ta.style.transform = `matrix(${mul(w.vp.transform, it.m)})`; fit(); };
    this.restyle(); this.finish = () => {
      ta.onblur = null; this.editing = null; this.finish = this.restyle = null; it.text = ta.value.replace(/\s+$/, ''); ta.remove(); if (it.fix && Fix.same(it)) { w.page.items = w.page.items.filter(i => i !== it); this.sel = null; }
      if (!it.text && !it.fix) { w.page.items = w.page.items.filter(i => i !== it); this.sel = null; }
      Viewer.refresh(w.page.id); commit(); if (this.tool === 'text') this.setTool('select'); else this.props();
    };
    ta.oninput = fit; ta.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); this.endEdit(); } };
    ta.onblur = e => { if (Touch.toProps || e.relatedTarget?.closest?.('#props')) { setTimeout(() => this.restyle?.()); return; } this.endEdit(); };
    w.el.append(ta); ta.focus({ preventScroll: true }); this.props();
  },
  /* También lo escrito en un campo del formulario que sigue con el cursor: en iOS, tocar un botón no lo cierra */
  endEdit() { this.finish?.(); if (this.typed) commit(); },

  /* Resaltar la selección de texto */
  markSelection() {
    const s = getSelection(); if (s.isCollapsed || !s.rangeCount) return; const range = s.getRangeAt(0), touched = [];
    for (const w of Viewer.views.values()) { if (!w.texts || !range.intersectsNode(w.el)) continue; const h = this.rectsIn(w, range); if (!h) continue; this.add(w, { t: 'hl', ...h, color: this.style.mark }); touched.push(w.page.id); }
    const said = String(s); s.removeAllRanges(); if (touched.length) { Dict.offer(said, true); touched.forEach(id => Viewer.refresh(id)); commit(); }
  },
  /* Franjas, una por línea, que cubren el texto de un rango dentro de una página */
  rectsIn(w, range) {
    const base = w.el.getBoundingClientRect(), rects = [];
    for (const d of w.texts) { const n = d.firstChild; if (!n || !range.intersectsNode(n)) continue; const r = document.createRange(); r.setStart(n, n === range.startContainer ? range.startOffset : 0); r.setEnd(n, n === range.endContainer ? range.endOffset : n.length); if (r.collapsed || !r.toString().trim()) continue; rects.push(r.getBoundingClientRect()); }
    if (!rects.length) return null;
    const m = this.frame(w, w.vp.convertToPdfPoint(0, 0)), back = inv(m), out = [];
    for (const r of rects) {
      const a = apply(back, ...w.vp.convertToPdfPoint(r.left - base.left, r.top - base.top)), b = apply(back, ...w.vp.convertToPdfPoint(r.right - base.left, r.bottom - base.top)), q = [a[0], a[1], b[0] - a[0], b[1] - a[1]], l = out.at(-1);
      if (l && Math.abs(l[1] + l[3] / 2 - q[1] - q[3] / 2) < l[3] * .4 && q[0] >= l[0] && q[0] - l[0] - l[2] < q[3]) { const y = Math.min(l[1], q[1]); l[3] = Math.max(l[1] + l[3], q[1] + q[3]) - y; l[1] = y; l[2] = Math.max(l[2], q[0] + q[2] - l[0]); } else out.push(q);
    }
    return { m, rects: out };
  },

  /* Poner algo en el centro de lo visible, ya elegido para moverlo */
  async place({ url, w: iw, h: ih }, width) {
    const page = Viewer.views.get(doc.pages[Viewer.cur].id), W = width || Math.min(iw * .75, page.el.getBoundingClientRect().width / Viewer.scale * .5), pic = uid(); pictures[pic] = url; this.center({ t: 'img', pic, w: W, h: W * ih / iw }, W, W * ih / iw);
  },
  center(it, W, H) {
    const w = Viewer.views.get(doc.pages[Viewer.cur].id); if (!w?.vp) return; const v = $('viewer').getBoundingClientRect(), r = w.el.getBoundingClientRect();
    const cx = (Math.max(v.left, r.left) + Math.min(v.right, r.right)) / 2, cy = (Math.max(v.top, r.top) + Math.min(v.bottom, r.bottom)) / 2;
    const m = mul(this.frame(w, w.vp.convertToPdfPoint(cx - r.left, cy - r.top)), [1, 0, 0, 1, -W / 2, -H / 2]);
    this.setTool('select'); this.select(w.page, this.add(w, { ...it, m })); commit(); toast('Arrastra para dejarlo en su lugar. Con las esquinas cambias el tamaño.');
  }
};

async function normalizeImage(file, dropWhite) {
  const url = URL.createObjectURL(file), img = new Image(); img.src = url; await img.decode(); URL.revokeObjectURL(url);
  const k = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight)), c = el('canvas', { width: Math.round(img.naturalWidth * k), height: Math.round(img.naturalHeight * k) }), x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height);
  if (dropWhite) { const d = x.getImageData(0, 0, c.width, c.height), a = d.data; for (let i = 0; i < a.length; i += 4) { const l = Math.min(a[i], a[i + 1], a[i + 2]); if (l > 150) a[i + 3] = Math.min(a[i + 3], Math.max(0, (225 - l) / 75 * 255)); } x.putImageData(d, 0, 0); return trim(c); }
  return { url: file.type === 'image/jpeg' ? c.toDataURL('image/jpeg', .9) : c.toDataURL('image/png'), w: c.width, h: c.height };
}
function trim(c) {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) if (d[(y * c.width + x) * 4 + 3] > 12) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null; const p = 6, w = x1 - x0 + 1 + 2 * p, h = y1 - y0 + 1 + 2 * p, o = el('canvas', { width: w, height: h }); o.getContext('2d').drawImage(c, p - x0, p - y0); return { url: o.toDataURL('image/png'), w, h };
}

const Signature = {
  mode: 'draw', color: INKS[1], strokes: [], file: null,
  init() {
    const d = $('dSig'), c = $('sigC');
    for (const b of d.querySelectorAll('[data-t]')) b.onclick = () => this.tab(b.dataset.t);
    for (const k of INKS.slice(0, 2)) { const b = el('button', { className: 'sw', type: 'button' }); b.dataset.c = k; b.style.setProperty('--c', k); b.setAttribute('aria-label', k === INKS[0] ? 'Tinta negra' : 'Tinta azul'); b.onclick = () => { this.color = k; this.paint(); }; $('sigInk').append(b); }
    c.onpointerdown = e => { e.preventDefault(); c.setPointerCapture(e.pointerId); const pt = x => { const r = c.getBoundingClientRect(); return [(x.clientX - r.left) * c.width / r.width, (x.clientY - r.top) * c.height / r.height]; }; const s = [pt(e)]; this.strokes.push(s); this.paint(); c.onpointermove = x => { for (const q of x.getCoalescedEvents?.() || [x]) s.push(pt(q)); this.paint(); }; c.onpointerup = c.onpointercancel = () => { c.onpointermove = null; }; };
    $('sigClr').onclick = () => { this.strokes = []; this.paint(); };
    $('sigT').oninput = () => this.paint();
    $('sigF').onchange = $('sigW').onchange = async () => { const f = $('sigF').files[0]; if (!f) return; try { this.file = await normalizeImage(f, $('sigW').checked); $('sigI').hidden = !this.file; if (this.file) $('sigI').src = this.file.url; } catch { toast('No pude leer esa imagen'); } };
    $('sigOk').onclick = () => this.ok();
  },
  saved() { try { return JSON.parse(localStorage.getItem('okpdf-firma')); } catch { return null; } },
  open() {
    if (!doc.pages.length) return; this.strokes = []; $('sigR').checked = false; this.tab('draw'); const s = this.saved(), box = $('sigSaved'); box.replaceChildren();
    if (s) { const use = el('button', { type: 'button', title: 'Usar la firma guardada' }, el('img', { src: s.url, alt: 'Firma guardada' })), del = el('button', { type: 'button', textContent: 'Olvidarla' }); use.onclick = () => { $('dSig').close(); Items.place(s, 150); }; del.onclick = () => { localStorage.removeItem('okpdf-firma'); box.replaceChildren(); }; box.append(use, del); }
    $('dSig').showModal();
  },
  tab(m) { this.mode = m; for (const b of $('dSig').querySelectorAll('[data-t]')) b.setAttribute('aria-pressed', b.dataset.t === m); for (const p of $('dSig').querySelectorAll('[data-p]')) p.hidden = p.dataset.p !== m; $('sigInk').hidden = m === 'img'; this.paint(); },
  paint() {
    for (const b of $('sigInk').children) b.classList.toggle('on', b.dataset.c === this.color);
    $('sigPrev').textContent = $('sigT').value || ' '; $('sigPrev').style.color = this.color;
    const c = $('sigC'), x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height); x.strokeStyle = this.color; x.lineWidth = 7; x.lineCap = x.lineJoin = 'round';
    for (const s of this.strokes) { x.beginPath(); for (const [k, ...n] of pathOf({ t: 'ink', pts: s })) k === 'M' ? x.moveTo(...n) : k === 'L' ? x.lineTo(...n) : x.bezierCurveTo(...n); x.stroke(); }
  },
  async ok() {
    let r;
    if (this.mode === 'draw') r = trim($('sigC'));
    else if (this.mode === 'img') r = this.file;
    else if ($('sigT').value.trim()) { await document.fonts.load('150px Caveat', $('sigT').value).catch(() => {}); const c = el('canvas'), x = c.getContext('2d'), t = $('sigT').value.trim(); x.font = '150px Caveat, cursive'; c.width = x.measureText(t).width + 80; c.height = 260; x.font = '150px Caveat, cursive'; x.fillStyle = this.color; x.fillText(t, 40, 170); r = trim(c); }
    if (!r) return toast('Primero dibuja, escribe o sube tu firma');
    if ($('sigR').checked) try { localStorage.setItem('okpdf-firma', JSON.stringify(r)); } catch { toast('Este navegador no dejó recordar la firma'); }
    $('dSig').close(); Items.place(r, 150);
  }
};
