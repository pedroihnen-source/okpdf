/* Tachar de verdad: la página se rehace como imagen con las zonas en negro, y se le vuelve a poner, invisible,
   solo el texto que queda afuera. Nada de lo tapado sigue en el archivo. */
const hitBox = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const quadBox = (m, x, y, w, h) => { const p = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(q => apply(m, ...q)), X = p.map(q => q[0]), Y = p.map(q => q[1]); return [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)]; };
/* Posición de un tramo [a,b) de un trozo de texto de PDF.js: marco local (y hacia abajo), ancho y alto */
function spanBox(it, a, b) {
  const [p, q, r, s, e, f] = it.transform, L = Math.hypot(p, q) || 1, H = Math.hypot(r, s) || it.height || 1, k = { font: 'Helvetica', size: 100 }, W = t => Metrics.width(k, t) || .01, all = W(it.str), x0 = it.width * W(it.str.slice(0, a)) / all * (a ? 1 : 0), x1 = b >= it.str.length ? it.width : it.width * W(it.str.slice(0, b)) / all;
  return { m: [p / L, q / L, -r / H, -s / H, e, f], x0, x1, h: H };
}
const Redact = {
  kinds: [['RUT', /\b\d{1,2}\.?\d{3}\.?\d{3}\s?[-‐–]\s?[\dkK]\b/g], ['Correos', /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g], ['Teléfonos', /\+\s?56[\s-]*(?:\d[\s-]?){8}\d|\+\s?\d{1,3}[\s-]?(?:\d[\s-]?){7,10}\d|\b9[\s-]?\d{4}[\s-]?\d{4}\b|\(\d{1,2}\)[\s-]?\d{3,4}[\s-]?\d{4}\b|\b2[\s-]\d{4}[\s-]?\d{4}\b/g], ['Montos', /\$\s?\d[\d.,]*\d|\$\s?\d/g]],
  /* Posición exacta letra por letra, con los anchos de la fuente del propio PDF */
  async glyphs(p) { const s = sources.get(p.src); s.glyphs ??= []; return s.glyphs[p.i] ??= Word.readPage(s.pdf, p.i + 1, true).then(r => ({ list: r.glyphs, back: inv(r.page.getViewport({ scale: 1 }).transform) })); },
  async rects(p, t, a, b) {
    const items = t.raw.items.filter(i => i.str !== undefined), out = [], G = await this.glyphs(p);
    items.forEach((it, k) => {
      const s = t.at[k], from = Math.max(a, s) - s, to = Math.min(b, s + it.str.length) - s; if (from >= to || !it.str.slice(from, to).trim()) return; const q = spanBox(it, from, to); let { x0, x1 } = q; const toLocal = inv(q.m), solid = it.str.replace(/\s/g, '').length;
      const near = G.list.map(g => { const l = apply(toLocal, ...apply(G.back, g.x0, g.y)), r = apply(toLocal, ...apply(G.back, g.x1, g.y)); return { n: g.ch.length, a: Math.min(l[0], r[0]), b: Math.max(l[0], r[0]), y: l[1] }; }).filter(g => Math.abs(g.y) < q.h * .3 && (g.a + g.b) / 2 > -1 && (g.a + g.b) / 2 < it.width + 1).sort((u, v) => u.a - v.a);
      if (near.reduce((n, g) => n + g.n, 0) === solid) { const n0 = it.str.slice(0, from).replace(/\s/g, '').length, n1 = n0 + it.str.slice(from, to).replace(/\s/g, '').length; let n = 0; x0 = 1e9; x1 = -1e9; for (const g of near) { if (n < n1 && n + g.n > n0) { x0 = Math.min(x0, g.a); x1 = Math.max(x1, g.b); } n += g.n; } } else { x0 -= q.h * .35; x1 += q.h * .35; }
      out.push({ t: 'redact', m: mul(q.m, [1, 0, 0, 1, x0 - .6, -q.h * .95]), w: x1 - x0 + 1.2, h: q.h * 1.25 });
    });
    return out;
  },
  async mark(list, what) {
    let n = 0; for (const { page, a, b } of list) { const p = doc.pages.find(q => q.id === page); if (!p) continue; const t = await pageText(p); let fresh = false; for (const r of await this.rects(p, t, a, b)) { const z = quadBox(r.m, 0, 0, r.w, r.h), c = [(z[0] + z[2]) / 2, (z[1] + z[3]) / 2], done = p.items.some(i => { if (i.t !== 'redact') return false; const q = quadBox(i.m, 0, 0, i.w, i.h); return q[0] <= z[0] + 1 && q[2] >= z[2] - 1 && c[1] > q[1] && c[1] < q[3]; }); if (!done) { p.items.push({ ...r, id: uid() }); fresh = true; } } if (fresh) { n++; Viewer.refresh(p.id); } }
    if (n) { commit(); toast(`${n === 1 ? 'Se tachó 1 ' + what[0] : `Se tacharon ${n} ${what[1]}`}. Revisa las marcas: al guardar, lo de abajo se elimina de ese archivo.`, 8000); } else toast(list.length ? 'Ya estaban tachados' : `No encontré ${what[1]}`);
  },
  async all(re, name) {
    const list = []; await guarded('Buscando', async () => { for (const p of doc.pages) { const t = await pageText(p); for (const m of t.text.matchAll(re)) list.push({ page: p.id, a: m.index, b: m.index + m[0].length }); } });
    if (!list.length && (await Ocr.pending()).length) { toast('Hay páginas escaneadas: primero reconoce su texto.', 7000); return Ocr.offer(); } await this.mark(list, { RUT: ['RUT', 'RUT'], Correos: ['correo', 'correos'], 'Teléfonos': ['teléfono', 'teléfonos'], Montos: ['monto', 'montos'] }[name]);
  },
  hits() { this.mark([...Finder.hits], ['resultado', 'resultados']); },

  async apply(bytes, zones) {
    const L = PDFLib, task = await readPdf(bytes), pdf = await task.promise, d = await L.PDFDocument.load(bytes, { updateMetadata: false }), pages = d.getPages(), widgets = new Set(), lost = []; let k = 0;
    for (const [i, list] of zones) {
      busy('Eliminando lo tachado', k++, zones.size); await tick(); const src = await pdf.getPage(i + 1), [x0, y0, x1, y1] = src.view, W = x1 - x0, H = y1 - y0, vp = src.getViewport({ scale: Math.min(190 / 72, Math.sqrt(14e6 / (W * H))) / (src.userUnit || 1), rotation: 0 }), c = el('canvas', { width: Math.ceil(vp.width), height: Math.ceil(vp.height) });
      await src.render({ canvas: c, viewport: vp }).promise; const g = c.getContext('2d'), box = list.map(z => quadBox(z.m, -.5, -.5, z.w + 1, z.h + 1)); g.fillStyle = '#000'; for (const z of list) { g.setTransform(...mul(vp.transform, z.m)); g.fillRect(-.5, -.5, z.w + 1, z.h + 1); } g.setTransform(1, 0, 0, 1, 0, 0);
      const words = []; for (const it of (await src.getTextContent()).items) for (const m of (it.str || '').matchAll(/\S+/g)) { const q = spanBox(it, m.index, m.index + m[0].length), pad = q.h * .3, z = quadBox(q.m, q.x0 - pad, -q.h * .8, q.x1 - q.x0 + 2 * pad, q.h); if (box.some(b => hitBox(b, z))) lost.push(m[0]); else words.push({ s: m[0], m: mul(q.m, [1, 0, 0, 1, q.x0, 0]), w: q.x1 - q.x0, size: q.h }); }
      const page = pages[i], node = page.node, an = node.Annots(), keep = []; if (an) for (const r of an.asArray()) { const a = d.context.lookup(r), t = a?.lookup?.(N('Subtype')), q = a?.lookup?.(N('Rect'))?.asArray?.().map(v => d.context.lookup(v).asNumber()); if (t === N('Widget')) widgets.add(r); else if ((t === N('Link') || t === N('Text')) && q && !box.some(b => hitBox(b, [Math.min(q[0], q[2]), Math.min(q[1], q[3]), Math.max(q[0], q[2]), Math.max(q[1], q[3])]))) keep.push(r); }
      const jpg = await d.embedJpg(new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', .82))).arrayBuffer())); c.width = 0;
      for (const key of ['Thumb', 'PieceInfo', 'Metadata', 'StructParents', 'B', 'AA', 'Annots', 'LastModified']) node.delete(N(key)); node.set(N('Resources'), d.context.obj({})); node.set(N('Contents'), d.context.obj([])); if (keep.length) node.set(N('Annots'), d.context.obj(keep));
      const fresh = L.PDFPage.of(node, page.ref, d); fresh.drawImage(jpg, { x: x0, y: y0, width: W, height: H }); await hideText(d, fresh, words);
    }
    dropFields(d, widgets, new Set()); for (const key of ['StructTreeRoot', 'MarkInfo', 'Metadata', 'PieceInfo', 'AF']) d.catalog.delete(N(key)); const names = d.catalog.lookup(N('Names')); if (names instanceof L.PDFDict) names.delete(N('EmbeddedFiles')); d.context.trailerInfo.Info = undefined;
    const plain = s => s.normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase(), bad = lost.map(plain).filter(s => s.length > 3), titles = []; const walk = l => { for (const o of l || []) { titles.push(plain(o.title)); walk(o.items); } }; walk(await pdf.getOutline()); if (titles.some(t => bad.some(b => t.includes(b)))) d.catalog.delete(N('Outlines'));
    task.destroy(); await d.flush(); sweep(d, new Set(pages.map(p => p.ref)));
    // Comprobación: el texto del archivo nuevo no puede tener nada bajo las zonas
    const check = await readPdf(await d.save({ updateFieldAppearances: false, addDefaultPage: false })), out = await check.promise; for (const [i, list] of zones) { const box = list.map(z => quadBox(z.m, 0, 0, z.w, z.h)); for (const it of (await (await out.getPage(i + 1)).getTextContent()).items) for (const m of (it.str || '').matchAll(/\S+/g)) { const q = spanBox(it, m.index, m.index + m[0].length); if (box.some(b => hitBox(b, quadBox(q.m, q.x0 + .5, -q.h * .6, Math.max(.1, q.x1 - q.x0 - 1), q.h * .5)))) throw Error('Quedó texto bajo una zona tachada'); } } check.destroy();
    return d;
  }
};
/* Capa de texto invisible: words = [{s, m: origen de la línea base con y hacia abajo, w, size}] */
async function hideText(d, page, words) {
  if (!words.length) return; const L = PDFLib, font = await d.embedFont(L.StandardFonts.Helvetica), key = page.node.newFontDictionary('OkText', font.ref), ops = [L.pushGraphicsState(), L.beginText(), L.setTextRenderingMode(3)];
  for (const { s, m, w, size } of words) { const t = [...s].map(ch => Metrics.latin(ch) ? ch : ch.normalize('NFKC')).join(''), u = [...t].map(ch => Metrics.latin(ch) ? ch : '?').join(''), nat = font.widthOfTextAtSize(u, size) || 1, k = mul(m, [w / nat, 0, 0, -1, 0, 0]); ops.push(L.setFontAndSize(key, size), L.setTextMatrix(...k), L.showText(font.encodeText(u + ' '))); }
  ops.push(L.endText(), L.popGraphicsState()); page.pushOperators(...ops);
}
