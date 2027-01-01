/* Corregir el texto original: se saca del contenido de la página el texto de esa línea y se escribe el nuevo encima. */
const Fix = {
  /* Correcciones del último archivo creado cuyo texto original no se pudo sacar */
  left: 0, note() { return this.left ? (this.left === 1 ? 'En 1 corrección' : `En ${this.left} correcciones`) + ' el texto original quedó tapado, no eliminado: si es un dato privado, usa Tachar.' : ''; },
  async at(w, u) {
    const p = w.page, src = sources.get(p.src), used = p.items.find(i => i.fix && [i, null].some(k => { const [x, y, a, b] = k ? bounds(i) : i.fix.box, [px, py] = apply(inv(k ? i.m : i.fix.m), ...u); return px > x - 2 && px < x + a + 2 && py > y - 2 && py < y + b + 2; })); if (used) return Items.edit(w, used);
    src.lines ??= []; const pg = await (src.lines[p.i] ??= Word.readPage(src.pdf, p.i + 1)), vp = pg.page.getViewport({ scale: 1 }), [x, y] = apply(vp.transform, ...u), all = [...pg.runs, ...pg.ghost.map(r => ({ ...r, ghost: true }))].filter((r, i, l) => l.findIndex(q => q.op === r.op && q.x0 === r.x0) === i);
    const hit = all.find(r => x > r.x0 - 3 && x < r.x1 + 3 && y > r.y - r.size && y < r.y + r.size * .3); if (!hit) { if (!(await pageText(p)).text.trim()) Ocr.offer(); return toast((await pageText(p)).text.trim() ? (Touch.on ? 'Toca' : 'Haz clic') + ' justo sobre una línea de texto' : 'Esta página es una imagen. Primero reconoce su texto.'); }
    const row = all.filter(r => Math.abs(r.y - hit.y) < hit.size * .3).sort((a, b) => a.x0 - b.x0), line = new Set([hit]); for (let more = true; more;) { more = false; const a = Math.min(...[...line].map(r => r.x0)), b = Math.max(...[...line].map(r => r.x1)); for (const r of row) if (!line.has(r) && ((r.x0 < b + hit.size * .9 && r.x1 > a - hit.size * .9) || [...line].some(q => q.own >= 0 && q.own === r.own))) { line.add(r); more = true; } }
    const runs = row.filter(r => line.has(r)); let text = ''; runs.forEach((r, i) => { const q = runs[i - 1]; if (q && !/\s$/.test(text) && (q.after || r.before || r.x0 - q.x1 > r.size * .15)) text += ' '; text += r.text; });
    const big = runs.reduce((a, b) => b.text.length > a.text.length ? b : a), x0 = runs[0].x0, x1 = Math.max(...runs.map(r => r.x1)), kind = big.ghost ? 'swiss' : Word.kind(big.font), size = Math.round(big.size * 10) / 10, back = inv(vp.transform);
    const it = { t: 'text', text, size, font: kind === 'roman' ? 'Times' : kind === 'modern' ? 'Courier' : 'Helvetica', bold: !!big.bold, ital: !!big.italic, color: big.ghost ? INKS[0] : big.color, max: 1e4 }, nat = Metrics.width(it, text), sx = Math.max(.7, Math.min(1.35, (x1 - x0) / nat)), own = [...new Set(runs.map(r => r.own))], direct = own.every(k => k >= 0);
    const top = Math.min(...runs.map(r => r.y - r.size * .92)), bottom = Math.max(...runs.map(r => r.y + r.size * .27)); it.m = mul(back, [sx, 0, 0, 1, x0, big.y - size * (LEAD / 2 + .34)]);
    it.fix = { m: back, box: [x0 - 1, top, x1 - x0 + 2, bottom - top].map(v => Math.round(v * 100) / 100), bg: this.paper(w, vp, [x0, top, x1, bottom]), ops: direct ? own : [], adv: direct ? own.map(k => Math.round(pg.adv[k] * 100) / 100) : [], n: pg.adv.length, was: text }; it.fix.look = this.look(it);
    if (!direct && !Items.warned) { Items.warned = true; toast('En esta página el texto original no se puede sacar: quedará tapado, no eliminado. Si es un dato privado, usa Tachar.', 8000); }
    Items.edit(w, Items.add(w, it));
  },
  look: it => [it.font, it.size, it.bold, it.ital, it.color].join(),
  same: it => it.text === it.fix.was && it.fix.look === Fix.look(it),
  /* Color de fondo: el más repetido alrededor de la línea en la página ya dibujada */
  paper(w, vp, [x0, y0, x1, y1]) {
    const c = w.el.querySelector('canvas'); if (!c) return '#ffffff'; const m = mul([c.width / w.vp.width, 0, 0, c.height / w.vp.height, 0, 0], mul(w.vp.transform, inv(vp.transform))), [a, b, d, e] = quadBox(m, x0, y0, x1 - x0, y1 - y0).map(Math.round), W = Math.max(1, d - a), H = Math.max(1, e - b), px = c.getContext('2d').getImageData(a, b, W, H).data, n = new Map(); let best = '#ffffff', top = 0;
    for (let i = 0; i < px.length; i += 4) { const k = (px[i] >> 2) << 12 | (px[i + 1] >> 2) << 6 | px[i + 2] >> 2, v = (n.get(k) || 0) + 1; n.set(k, v); if (v > top) { top = v; best = '#' + [0, 1, 2].map(j => px[i + j].toString(16).padStart(2, '0')).join(''); } } return best;
  },
  /* Quita del contenido los operadores de texto indicados dejando su avance, para que nada más se mueva */
  remove(d, page, items) {
    const L = PDFLib, drop = new Map(); for (const { fix } of items) fix.ops.forEach((k, i) => drop.set(k, fix.adv[i]));
    try {
      let list = page.node.Contents(); if (!list) return false; list = list instanceof L.PDFArray ? list.asArray().map(r => d.context.lookup(r)) : [list];
      const parts = list.map(s => s instanceof L.PDFRawStream ? L.decodePDFRawStream(s).decode() : s.getUnencodedContents()), src = new Uint8Array(parts.reduce((n, b) => n + b.length + 1, 0)); let at = 0; for (const b of parts) { src.set(b, at); at += b.length; src[at++] = 10; }
      const shows = this.shows(src); if (shows.length !== items[0].fix.n) return false; const out = []; let from = 0; const enc = new TextEncoder();
      shows.forEach((s, k) => { if (!drop.has(k)) return; out.push(src.subarray(from, s.from), enc.encode(` ${s.op === "'" ? 'T* ' : s.op === '"' ? s.pre + ' T* ' : ''}[${drop.get(k)}] TJ `)); from = s.to; }); out.push(src.subarray(from));
      const all = new Uint8Array(out.reduce((n, b) => n + b.length, 0)); at = 0; for (const b of out) { all.set(b, at); at += b.length; } page.node.set(N('Contents'), d.context.obj([d.context.register(d.context.flateStream(all))])); return true;
    } catch (e) { console.warn('No se pudo sacar el texto original', e); return false; }
  },
  /* Recorre el contenido y ubica cada operador que muestra texto, con sus operandos */
  shows(b) {
    const out = [], ws = c => c === 32 || c === 10 || c === 13 || c === 9 || c === 12 || c === 0, delim = c => ws(c) || c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 47 || c === 37 || c === 123 || c === 125; let i = 0, args = [];
    const str = () => { let n = 0; for (; i < b.length; i++) { if (b[i] === 92) i++; else if (b[i] === 40) n++; else if (b[i] === 41 && !--n) { i++; return; } } };
    while (i < b.length) {
      const c = b[i]; if (ws(c)) { i++; continue; } if (c === 37) { while (i < b.length && b[i] !== 10 && b[i] !== 13) i++; continue; } const s = i;
      if (c === 40) { str(); args.push(s); continue; } if (c === 60 && b[i + 1] !== 60) { while (i < b.length && b[i] !== 62) i++; i++; args.push(s); continue; }
      if (c === 91 || (c === 60 && b[i + 1] === 60)) { let n = 0; do { if (b[i] === 40) { str(); continue; } if (b[i] === 37) { while (i < b.length && b[i] !== 10 && b[i] !== 13) i++; continue; } if (b[i] === 91 || (b[i] === 60 && b[i + 1] === 60)) { n++; i += b[i] === 60 ? 2 : 1; continue; } if (b[i] === 93 || (b[i] === 62 && b[i + 1] === 62)) { n--; i += b[i] === 62 ? 2 : 1; continue; } if (b[i] === 60) while (i < b.length && b[i] !== 62) i++; i++; } while (n && i < b.length); args.push(s); continue; }
      if (c === 47) { i++; while (i < b.length && !delim(b[i])) i++; args.push(s); continue; } if (delim(c)) { i++; continue; }
      while (i < b.length && !delim(b[i])) i++; const w = String.fromCharCode(...b.subarray(s, Math.min(i, s + 12))); if (/^[+\-.\d]/.test(w) || w === 'true' || w === 'false' || w === 'null') { args.push(s); continue; }
      if (w === 'Tj' || w === 'TJ' || w === "'" || w === '"') { const need = w === '"' ? 3 : 1, from = args.at(-need) ?? s; let pre = ''; if (w === '"') { const t = String.fromCharCode(...b.subarray(from, args.at(-1))).trim().split(/\s+/); pre = `${t[0]} Tw ${t[1]} Tc`; } out.push({ from, to: i, op: w, pre }); }
      else if (w === 'ID') { i++; for (; i < b.length; i++) if (ws(b[i]) && b[i + 1] === 69 && b[i + 2] === 73 && (i + 3 >= b.length || ws(b[i + 3]))) { const tail = b.subarray(i + 3, i + 13); if (tail.every(v => v < 127 && (v > 31 || ws(v)))) { i += 3; break; } } }
      args = [];
    }
    return out;
  }
};
