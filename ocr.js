/* Reconocimiento de texto (OCR) en este computador, con Tesseract. El texto queda invisible sobre la imagen,
   dentro del PDF: así sirve para buscar, copiar, tachar, corregir y convertir a Word. */
const Ocr = {
  /* Páginas del documento sin texto, sin repetir las duplicadas */
  async pending() { const out = [], seen = new Set(); for (const p of doc.pages) { const k = p.src + ':' + p.i; if (seen.has(k)) continue; seen.add(k); if ((await pageText(p)).text.replace(/\s/g, '').length < 12 && await this.pictured(p)) out.push(p); } return out; },
  async pictured(p) { const s = sources.get(p.src); s.pics ??= []; return s.pics[p.i] ??= (async () => { const O = pdfjsLib.OPS, l = await (await s.pdf.getPage(p.i + 1)).getOperatorList(); return l.fnArray.some(f => [O.paintImageXObject, O.paintInlineImageXObject, O.paintImageMaskXObject, O.paintImageXObjectRepeat, O.constructPath].includes(f)); })(); },
  async check() { try { const id = doc.pages[0].id, some = doc.pages.slice(0, 5); let n = 0; for (const p of some) if ((await pageText(p)).text.replace(/\s/g, '').length < 12 && await this.pictured(p)) n++; if (n > some.length / 2 && doc.pages[0]?.id === id) this.offer(); else $('hint').hidden = true; } catch (e) { console.warn(e); } },
  offer() { $('hint').hidden = false; $('hintGo').onclick = () => { $('hint').hidden = true; this.start(); }; $('hintX').onclick = () => $('hint').hidden = true; },
  async load() { if (window.OKPDF_OCR) return; await new Promise((ok, no) => { const s = el('script', { src: 'vendor/ocr.js', onload: ok, onerror: () => no(Error('Falta el reconocedor')) }); document.head.append(s); }); },
  worker() {
    const w = new Worker(OKPDF_ASSETS.ocrUrl || (this.url ??= URL.createObjectURL(new Blob([OKPDF_OCR.worker], { type: 'text/javascript' })))), wait = new Map(); let n = 0; w.onmessage = e => { const q = wait.get(e.data.id); wait.delete(e.data.id); e.data.error ? q.no(Error(e.data.error)) : q.ok(e.data.out); }; w.onerror = e => { e.preventDefault?.(); for (const q of wait.values()) q.no(Error(e.message || 'reconocedor')); };
    return { ask: m => new Promise((ok, no) => { wait.set(++n, { ok, no }); w.postMessage({ ...m, id: n }); }), end: () => { w.terminate(); for (const q of wait.values()) q.no(Error('detenido')); } };
  },
  async start() {
    if (!doc.pages.length || !$('busy').hidden) return; $('hint').hidden = true; Items.endEdit(); busy('Buscando páginas escaneadas'); await tick(); let list; try { list = await this.pending(); } finally { busy(); }
    if (!list.length) return toast('Este PDF ya tiene texto en todas sus páginas');
    let stop = false, done = 0; const team = [], halt = () => { stop = true; busy('Deteniendo'); for (const w of team) w.end(); }, show = () => { if (!stop) busy(`Reconociendo texto: ${done} de ${list.length} ${list.length === 1 ? 'página' : 'páginas'}`, done, list.length, halt); }, found = new Map(), queue = [...list]; let failed = 0; show();
    try {
      await this.load(); const run = async () => {
        const w = this.worker(); team.push(w); await w.ask({ do: 'init', data: OKPDF_OCR.data });
        while (queue.length && !stop) { const p = queue.shift(); try { const words = await this.page(w, p); if (!found.has(p.src)) found.set(p.src, new Map()); found.get(p.src).set(p.i, words); } catch (e) { if (stop) return; console.warn(e); failed++; } done++; show(); }
      };
      const r = await Promise.allSettled(Array.from({ length: Math.min(list.length, 3, Math.max(1, (navigator.hardwareConcurrency || 2) - 1)) }, run)); if (r.every(x => x.status === 'rejected') && !stop) throw r[0].reason;
      busy('Guardando el texto reconocido'); await tick(); let words = 0; for (const [id, pages] of found) { words += [...pages.values()].reduce((n, l) => n + l.length, 0); await this.bake(sources.get(id), pages); }
      busy(); Finder.close(); Store.saveState(); toast(!words ? (stop ? 'Reconocimiento detenido' : 'No encontré texto legible en estas páginas') : (stop ? 'Detenido. Se conservó lo ya reconocido. ' : 'Texto reconocido. ') + 'Ya puedes buscar, copiar y convertir a Word. Revisa los números: puede haber errores.' + (failed ? ` ${failed} páginas fallaron.` : ''), 9000);
    } catch (e) { console.error(e); busy(); toast('No pude reconocer el texto. Tu documento no cambió.', 7000); } finally { for (const w of team) w.end(); busy(); }
  },
  async page(w, p) {
    const pg = await sources.get(p.src).pdf.getPage(p.i + 1), v1 = viewportOf(p, pg, 1), k = Math.min(300 / 72, 4200 / Math.max(v1.width, v1.height)), vp = viewportOf(p, pg, k), c = el('canvas', { width: Math.round(vp.width), height: Math.round(vp.height) }); await pg.render({ canvas: c, viewport: vp }).promise;
    const png = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/png'))).arrayBuffer()); c.width = 0; const out = await w.ask({ do: 'read', png }), back = inv(vp.transform), u = Math.hypot(back[0], back[1]);
    // De píxeles a puntos de la página; x a lo largo de la línea base, y hacia abajo. Con poca inclinación las palabras van derechas: así el texto se copia en líneas
    return out.map(o => { const a = Math.atan2(o.by1 - o.by0, o.bx1 - o.bx0 || 1), slope = Math.abs(a) < .12 ? a : 0, t = Math.abs(slope) < .035 ? 0 : slope, y = o.by0 + ((t ? o.x0 : (o.x0 + o.x1) / 2) - o.bx0) * Math.tan(slope), m = mul(back, [Math.cos(t), Math.sin(t), -Math.sin(t), Math.cos(t), o.x0, y]); return { s: o.s, m: [m[0] / u, m[1] / u, m[2] / u, m[3] / u, m[4], m[5]], w: (o.x1 - o.x0) * u, size: Math.max(3, o.size * u) }; });
  },
  async bake(src, pages) {
    const d = await PDFLib.PDFDocument.load(src.bytes, { password: src.password ?? '', updateMetadata: false, throwOnInvalidObject: false }).catch(() => PDFLib.PDFDocument.load(src.bytes, { updateMetadata: false })), all = d.getPages(); for (const [i, words] of pages) await hideText(d, all[i], words);
    await swapSource(src, await d.save({ rewrite: true, updateFieldAppearances: false, addDefaultPage: false })); src.lines = src.glyphs = undefined; Viewer.reload(src.id);
  }
};
