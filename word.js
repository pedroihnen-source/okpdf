/* PDF a Word (.docx), sin salir del navegador.
   1) readPage: lee de cada página texto, líneas, rellenos e imágenes, en puntos desde arriba a la izquierda.
   2) tablas, encabezados y pies, columnas y párrafos se deducen de la geometría.
   3) DocxWriter escribe el resultado como texto editable; lo que no es texto va como figura o imagen en su lugar. */
const Word = {};
{
const near = (a, b, t) => Math.abs(a - b) <= t, hyp = Math.hypot;
const boxOf = (m, x0, y0, x1, y1) => { const p = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(q => apply(m, ...q)), X = p.map(q => q[0]), Y = p.map(q => q[1]); return { x0: Math.min(...X), y0: Math.min(...Y), x1: Math.max(...X), y1: Math.max(...Y) }; };
const cut = (a, b) => ({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) });
const area = b => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
const join = (a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
const inside = (a, b, t = 1) => a.x0 >= b.x0 - t && a.y0 >= b.y0 - t && a.x1 <= b.x1 + t && a.y1 <= b.y1 + t;
const touch = (a, b, t = 0) => a.x0 <= b.x1 + t && b.x0 <= a.x1 + t && a.y0 <= b.y1 + t && b.y0 <= a.y1 + t;
const mode = (list, w = () => 1) => { const n = new Map(); for (const v of list) n.set(v, (n.get(v) || 0) + w(v)); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0]; };

/* ---- Fuentes: del nombre interno del PDF al nombre que conoce Word ---- */
const kinds = new Map(), families = new Map(); // para que Word elija un reemplazo parecido si falta la fuente
function fontInfo(f) {
  const raw = (f?.name || '').replace(/^[A-Z]{6}\+/, ''), low = raw.toLowerCase();
  const bold = !!(f?.bold || f?.black || /bold|black|heavy|semib|demi|medi(?!um)|cmbx|sfbx/.test(low)), italic = !!(f?.italic || /italic|oblique|ital\b|cmti|cmmi|sfti/.test(low));
  let n = raw.replace(/^CIDFont\+/i, '').replace(/[-,_ ]*(bold|black|heavy|semibold|semi|demi|italic|oblique|regular|regu|medi|ital|obli|roman|medium|light|book|identity-h|psmt|ps|mt)+(?=$|[-,_ ])/gi, '').replace(/(PSMT|PS|MT)$/, '').replace(/[-,_]+$/, '');
  const k = n.toLowerCase().replace(/[^a-z]/g, ''), known = { arial: 'Arial', helvetica: 'Arial', helveticaneue: 'Arial', nimbussansl: 'Arial', nimbussans: 'Arial', liberationsans: 'Arial', arimo: 'Arial', timesnewroman: 'Times New Roman', times: 'Times New Roman', nimbusromnol: 'Times New Roman', nimbusmonl: 'Courier New', nimbusmonops: 'Courier New', nimbussanl: 'Arial', timesnew: 'Times New Roman', nimbusroman: 'Times New Roman', liberationserif: 'Times New Roman', tinos: 'Times New Roman', courier: 'Courier New', couriernew: 'Courier New', liberationmono: 'Courier New', carlito: 'Calibri', caladea: 'Cambria', trebuchet: 'Trebuchet MS', comicsans: 'Comic Sans MS', arialnarrow: 'Arial Narrow' };
  if (known[k]) n = known[k];
  else if (k.length < 3 || /^(f|g|tt|font|t)\d/i.test(n) || /^cm[a-z]*\d*$/i.test(n)) n = f?.isMonospace ? 'Courier New' : f?.isSerifFont || /^cm/i.test(n) ? 'Times New Roman' : 'Arial';
  else n = n.replace(/([a-z])([A-Z])/g, '$1 $2').trim();
  if (/^timesnewroman/.test(k)) n = 'Times New Roman'; else if (/^arial/.test(k) && k !== 'arialnarrow') n = 'Arial';
  families.set(n, f?.isMonospace ? 'modern' : f?.isSerifFont ? 'roman' : 'swiss'); kinds.set(n, families.get(n) === 'swiss' && !/sans/i.test(raw) && /serif|times|roman|georgia|garamond|cambria|palat|minion|bookman|century/i.test(raw + n) ? 'roman' : families.get(n)); return { name: n, bold, italic };
}
const tidy = s => s.normalize(/[\ufb00-\ufb06]/.test(s) ? 'NFKC' : 'NFC').replace(/[\uf0b7\uf0a7\uf076\uf0d8\u2022\u25cf]/g, m => m === '\uf0a7' ? '▪' : '•').replace(/[\ue000-\uf8ff]/g, '•').replace(/[\u0000-\u001f\ufffe\uffff]/g, '').replace(/\u00a0/g, ' ').replace(/([´¨ˆ˜])([aeiounAEIOUNı])/g, (_, a, l) => ((l === 'ı' ? 'i' : l) + ({ '´': '\u0301', '¨': '\u0308', 'ˆ': '\u0302', '˜': '\u0303' })[a]).normalize('NFC'));

/* ---- 1. Lectura de una página ---- */
async function readPage(pdf, num, letters, asIs) {
  const page = await pdf.getPage(num), vp = page.getViewport({ scale: 1 }), W = vp.width, H = vp.height, O = pdfjsLib.OPS, full = { x0: 0, y0: 0, x1: W, y1: H };
  const ops = await page.getOperatorList({ annotationMode: pdfjsLib.AnnotationMode.ENABLE });
  const out = { num, W, H, page, runs: [], rules: [], fills: [], pics: [], vectors: [], turned: [], hidden: 0, ghost: [], glyphs: [], adv: [], keep: new Set() };
  const fonts = new Map(), fontOf = id => { if (!fonts.has(id)) { let f; try { f = page.commonObjs.get(id); } catch { /* fuente ausente */ } fonts.set(id, { f, id, info: fontInfo(f) }); } return fonts.get(id); };
  let s = { m: vp.transform, clip: full, fill: '#000000', stroke: '#000000', fa: 1, sa: 1, lw: 1, tm: [1, 0, 0, 1, 0, 0], x: 0, y: 0, lx: 0, ly: 0, cs: 0, ws: 0, hs: 1, lead: 0, rise: 0, mode: 0, size: 1, dir: 1, font: null }; const stack = [], base = s;
  let pending = false;
  const save = () => stack.push({ ...s }), restore = () => { if (stack.length) s = stack.pop(); };
  const tint = (c, a) => { if (typeof c !== 'string' || !/^#[0-9a-f]{6}$/i.test(c)) return null; const v = [1, 3, 5].map(i => Math.round(parseInt(c.slice(i, i + 2), 16) * a + 255 * (1 - a))); return '#' + v.map(n => n.toString(16).padStart(2, '0')).join(''); };
  const add = (list, b, extra) => { const c = cut(cut(b, s.clip), full); if (c.x1 - c.x0 > -.01 && c.y1 - c.y0 > -.01 && (c.x1 > c.x0 || c.y1 > c.y0)) list.push({ ...c, ...extra }); };
  const move = (x, y) => { s.x = s.lx += x; s.y = s.ly += y; };

  const path = (op, data) => {
    const isStroke = [O.stroke, O.closeStroke].includes(op), both = [O.fillStroke, O.eoFillStroke, O.closeFillStroke, O.closeEOFillStroke].includes(op), isFill = both || [O.fill, O.eoFill].includes(op);
    if (!isStroke && !isFill) return; const subs = []; let cur, curved = false;
    for (let i = 0; i < data.length;) { const c = data[i++]; if (c === 0) { cur = [apply(s.m, data[i++], data[i++])]; subs.push(cur); } else if (c === 1) cur?.push(apply(s.m, data[i++], data[i++])); else if (c === 2) { curved = true; i += 4; cur?.push(apply(s.m, data[i++], data[i++])); } else if (c === 3) { curved = true; i += 2; cur?.push(apply(s.m, data[i++], data[i++])); } else if (cur) { cur.closed = true; } }
    const straight = p => p.every((q, i) => !i || near(q[0], p[i - 1][0], .3) || near(q[1], p[i - 1][1], .3)), bb = p => { const X = p.map(q => q[0]), Y = p.map(q => q[1]); return { x0: Math.min(...X), y0: Math.min(...Y), x1: Math.max(...X), y1: Math.max(...Y) }; };
    const fc = tint(s.fill, s.fa), sc = tint(s.stroke, s.sa), lw = Math.max(.25, s.lw * Math.sqrt(Math.abs(s.m[0] * s.m[3] - s.m[1] * s.m[2]))), simple = !curved && subs.every(p => straight(p) && (!isFill || p.length <= 5)) && (!isFill || fc) && (!(isStroke || both) || sc);
    if (!simple) { const all = subs.filter(p => p.length > 1).map(bb); if (all.length) { const b = all.reduce(join), g = isFill ? 0 : lw / 2; if (!(isFill && !both && fc === '#ffffff')) add(out.vectors, { x0: b.x0 - g, y0: b.y0 - g, x1: b.x1 + g, y1: b.y1 + g }, { color: fc }); } return; }
    if (isFill) for (const p of subs) if (p.length > 2) { const b = bb(p), w = b.x1 - b.x0, h = b.y1 - b.y0; if (Math.min(w, h) <= 2.4) { if (Math.max(w, h) > 2.4 && fc !== '#ffffff') rule(b, fc, Math.min(w, h)); } else add(out.fills, b, { color: fc, seq: out.fills.length }); }
    if (isStroke || both) for (const p of subs) { const q = p.closed || op === O.closeStroke ? [...p, p[0]] : p; for (let i = 1; i < q.length; i++) { const b = bb([q[i - 1], q[i]]); if (Math.max(b.x1 - b.x0, b.y1 - b.y0) > 1) rule(b, sc, lw); } }
  };
  const rule = (b, color, w) => { const c = cut(b, { x0: s.clip.x0 - 1, y0: s.clip.y0 - 1, x1: s.clip.x1 + 1, y1: s.clip.y1 + 1 }); if (c.x1 < c.x0 || c.y1 < c.y0) return; const horiz = c.x1 - c.x0 >= c.y1 - c.y0; out.rules.push(horiz ? { h: true, p: (c.y0 + c.y1) / 2, a: c.x0, b: c.x1, w, color } : { h: false, p: (c.x0 + c.x1) / 2, a: c.y0, b: c.y1, w, color }); };

  let shows = -1, nest = 0; // nest > 0: dentro de un formulario o anotación, fuera del contenido propio de la página
  const show = glyphs => {
    shows++; const own = nest ? -1 : out.adv.push(null) - 1, from = s.x;
    const { f, info } = s.font || {}; if (!f) return; const unit = f.fontMatrix?.[0] || .001, size = s.size, tr = mul(s.m, s.tm), hs = s.hs * s.dir;
    const a = [tr[0], tr[1]], sc = hyp(tr[2], tr[3]), ang = Math.atan2(a[1] * Math.sign(hs || 1), a[0] * Math.sign(hs || 1)), real = size * sc * (f.isType3Font ? Math.abs((f.fontMatrix?.[3] || .001) * 1000) : 1);
    const at = x => apply(tr, x, s.y + s.rise); let x = s.x, text = '', start = null, gap = 0, end = x, blank = false, before = false, gw = 0; const dings = /dingbat|wingding|webding|symbol/i.test(f.name || '');
    const flush = () => {
      const raw = text, t = tidy(text); text = ''; if (!t.trim() || start === null) { start = null; return; }
      const p = at(start), q = at(end); start = null; const ghost = s.mode === 3 || s.mode === 7; if (ghost) out.hidden += t.length;
      if (p[0] > s.clip.x1 + 2 || q[0] < s.clip.x0 - 2 || p[1] < s.clip.y0 - 1 || p[1] - real > s.clip.y1 + 1 || p[0] > W || q[0] < 0 || p[1] > H + real || p[1] < 0) return;
      const run = { op: shows, own, gw: gw * hyp(...a), key: s.font.id + '|' + s.hs, cs: s.cs * hyp(...a) * Math.abs(hs), before, after: blank, x0: p[0], x1: q[0], y: p[1], size: real, text: t, font: info.name, bold: info.bold || s.mode === 2, italic: info.italic || Math.abs(tr[2] * tr[0] + tr[3] * tr[1]) > .15 * sc * hyp(...a), color: tint(s.mode === 1 ? s.stroke : s.fill, s.fa) || '#000000' };
      if (ghost) { if (Math.abs(ang) <= .13) out.ghost.push(run); return; }
      if (dings && /[!-~]/.test(raw)) { out.keep.add(shows); out.turned.push({ x0: p[0], x1: q[0], y0: p[1] - real * .8, y1: p[1] + real * .15 }); } else if (Math.abs(ang) > .03 || f.vertical || q[0] < p[0] - .5) out.keep.add(shows), out.turned.push({ x0: Math.min(p[0], q[0]) - real, x1: Math.max(p[0], q[0]) + real, y0: Math.min(p[1], q[1]) - real, y1: Math.max(p[1], q[1]) + real }); else out.runs.push(run);
    };
    for (const g of glyphs) {
      if (typeof g === 'number') { const d = -g * size / 1000 * hs; x += d; gap += d; continue; }
      const w = (g.width * size * unit + s.cs + (g.isSpace ? s.ws : 0)) * hs, ch = g.unicode || '';
      if (/^\s*$/.test(ch)) { gap += w; x += w; blank = true; continue; }
      if (start !== null && (gap > size * hs * 1.4 || (gap > size * hs * .5 && BULLET.test(text)))) flush(); else if (start !== null && gap > size * hs * (blank ? .06 : /[´`¨ˆ˜]/.test(ch) ? .22 : .17)) text += ' ';
      if (start === null) { start = x; before = blank; gw = 0; } gw += g.width * size * unit * Math.abs(hs); gap = 0; blank = false; text += ch; if (letters) { const p = at(x), q = at(x + w - s.cs * hs); out.glyphs.push({ ch, x0: p[0], x1: q[0], y: p[1] }); } x += w; end = x - s.cs * hs;
    }
    if (own >= 0) out.adv[own] = -(x - from) * 1000 / (size * hs || 1); flush(); s.x = x;
  };

  for (let i = 0; i < ops.fnArray.length; i++) {
    const a = ops.argsArray[i];
    switch (ops.fnArray[i]) {
      case O.save: save(); break; case O.restore: restore(); break;
      case O.transform: s.m = mul(s.m, a); break;
      case O.paintFormXObjectBegin: nest++; save(); if (a[0]) s.m = mul(s.m, a[0]); if (a[1]) s.clip = cut(s.clip, boxOf(s.m, ...a[1])); break;
      case O.beginAnnotation: nest++; save(); s = { ...base, m: vp.transform, clip: full }; if (a[2]) s.m = mul(s.m, a[2]); if (a[3]) s.m = mul(s.m, a[3]); break;
      case O.beginGroup: nest++; save(); if (a[0]?.matrix) s.m = mul(s.m, a[0].matrix); break;
      case O.paintFormXObjectEnd: case O.endAnnotation: case O.endGroup: nest--; restore(); break;
      case O.setLineWidth: s.lw = a[0]; break;
      case O.setGState: for (const [k, v] of a[0]) { if (k === 'ca') s.fa = v; else if (k === 'CA') s.sa = v; else if (k === 'LW') s.lw = v; else if (k === 'Font') { s.font = fontOf(v[0]); s.size = Math.abs(v[1]); } } break;
      case O.setFillRGBColor: s.fill = a[0]; break; case O.setStrokeRGBColor: s.stroke = a[0]; break;
      case O.setFillColorN: s.fill = 'patrón'; break; case O.setStrokeColorN: s.stroke = 'patrón'; break;
      case O.setFillTransparent: s.fill = null; break; case O.setStrokeTransparent: s.stroke = null; break;
      case O.clip: case O.eoClip: pending = true; break;
      case O.constructPath: { if (a[1]?.[0]) path(a[0], a[1][0]); if (pending) { pending = false; if (a[2]) s.clip = cut(s.clip, boxOf(s.m, ...a[2])); } break; }
      case O.shadingFill: add(out.vectors, s.clip); break;
      case O.paintImageXObject: case O.paintInlineImageXObject: case O.paintImageXObjectRepeat: add(out.pics, boxOf(s.m, 0, 0, 1, 1)); break;
      case O.paintImageMaskXObject: case O.paintImageMaskXObjectRepeat: case O.paintSolidColorImageMask: add(out.vectors, boxOf(s.m, 0, 0, 1, 1)); break;
      case O.beginText: s.tm = [1, 0, 0, 1, 0, 0]; s.x = s.y = s.lx = s.ly = 0; break;
      case O.setCharSpacing: s.cs = a[0]; break; case O.setWordSpacing: s.ws = a[0]; break; case O.setHScale: s.hs = a[0] / 100; break;
      case O.setLeading: s.lead = -a[0]; break; case O.setTextRise: s.rise = a[0]; break; case O.setTextRenderingMode: s.mode = a[0] & 3 | (a[0] === 7 ? 7 : 0); break;
      case O.setFont: s.font = fontOf(a[0]); s.size = Math.abs(a[1]); s.dir = a[1] < 0 ? -1 : 1; break;
      case O.moveText: move(a[0], a[1]); break; case O.setLeadingMoveText: s.lead = a[1]; move(a[0], a[1]); break;
      case O.setTextMatrix: s.tm = [...(a.length === 6 ? a : a[0])]; s.x = s.y = s.lx = s.ly = 0; break; case O.nextLine: move(0, s.lead); break;
      case O.showText: show(a[0]); break;
    }
  }
  out.links = (await page.getAnnotations()).filter(l => l.subtype === 'Link' && /^(https?:|mailto:)/i.test(l.url || '')).map(l => ({ ...boxOf(vp.transform, ...l.rect), url: l.url }));
  // Rellenos blancos solo importan si tapan algo de color
  out.fills = out.fills.filter((f, i) => f.color !== '#ffffff' || out.fills.slice(0, i).some(g => g.color !== '#ffffff' && touch(f, g, -1)));
  const big = out.pics.some(p => area(p) > W * H * .8), chars = out.runs.reduce((n, r) => n + r.text.length, 0);
  out.scan = big && chars < 40;
  if (out.scan && !asIs && out.ghost.reduce((n, r) => n + r.text.length, 0) >= 20) { // escaneado con texto reconocido: el texto va como texto y el resto de la imagen, por partes
    out.scan = false; out.ocr = true; out.runs = out.ghost.map(r => ({ ...r, font: 'Arial', bold: false, color: '#000000', key: 'ocr', gw: r.x1 - r.x0, cs: 0, before: false, after: false })); const tilt = straighten(out.runs, W, H); snapSizes(out.runs); out.pics = []; out.fills = []; out.rules = []; out.vectors = []; await leftovers(out, tilt);
  }
  return out;
}
/* Un escaneo suele venir algo torcido: se endereza y las palabras de una línea quedan a la misma altura */
function straighten(runs, W, H) {
  const lines = []; for (const r of runs) { const l = lines.at(-1), q = l?.at(-1); if (q && r.x0 > q.x0 && Math.abs(r.y - q.y) < Math.max(q.size, r.size) * .4) l.push(r); else lines.push([r]); }
  const med = v => v.sort((a, b) => a - b)[v.length >> 1], long = lines.filter(l => l.at(-1).x1 - l[0].x0 > W * .25), k = long.length ? med(long.map(l => (l.at(-1).y - l[0].y) / (l.at(-1).x0 - l[0].x0 || 1))) : 0;
  for (const l of lines) { for (const r of l) { const d = k * (r.y - H / 2); r.y -= k * (r.x0 - W / 2); r.x0 += d; r.x1 += d; } const y = med(l.map(r => r.y)); for (const r of l) if (Math.abs(r.y - y) < r.size * .3) r.y = y; }
  return k;
}
/* Los tamaños que da el reconocimiento bailan un poco: se llevan al más común de los parecidos */
function snapSizes(runs) {
  const w = new Map(); for (const r of runs) { r.size = Math.round(r.size * 2) / 2; w.set(r.size, (w.get(r.size) || 0) + r.text.length); }
  const tops = []; for (const [v] of [...w].sort((a, b) => b[1] - a[1])) if (!tops.some(t => Math.abs(t - v) <= t * .16)) tops.push(v);
  for (const r of runs) r.size = tops.reduce((a, b) => Math.abs(b - r.size) < Math.abs(a - r.size) ? b : a);
}
/* Líneas rectas del escaneo: con ellas las tablas vuelven a ser tablas en Word */
function scanRules(pg, g, c) {
  const W = c.width, H = c.height, k = c.k, d = g.getImageData(0, 0, W, H).data, dark = new Uint8Array(W * H); for (let i = 0, j = 0; i < dark.length; i++, j += 4) dark[i] = d[j] + d[j + 1] + d[j + 2] < 480 ? 1 : 0;
  const find = (h, min) => { // franjas largas y delgadas; se tolera un pixel de desvío y cortes de hasta 3
    const N = h ? H : W, L = h ? W : H, px = h ? (n, t) => dark[n * W + t] : (n, t) => dark[t * W + n], bands = [];
    for (let n = 1; n < N - 1; n++) { let a = -1, gap = 0, own = 0; for (let t = 0; t <= L; t++) { const v = t < L && (px(n, t) || px(n - 1, t) || px(n + 1, t)); if (v) { if (a < 0) { a = t; own = 0; } own += px(n, t); gap = 0; } else if (a >= 0 && (++gap > 3 || t >= L)) { const b = t - gap + 1; if (b - a > min * k && own > (b - a) * .6) { const m = bands.find(q => n - q.n1 <= 2 && a < q.b && b > q.a); if (m) { m.n1 = n; m.a = Math.min(m.a, a); m.b = Math.max(m.b, b); } else bands.push({ n0: n, n1: n, a, b }); } a = -1; gap = 0; } } }
    const side = (q, n) => { let v = 0; for (let t = q.a; t < q.b; t++) v += n >= 0 && n < N ? px(n, t) : 0; return v / (q.b - q.a); };
    return bands.filter(q => q.n1 - q.n0 < 2.6 * k && side(q, q.n0 - 3) < .22 && side(q, q.n1 + 3) < .22).map(q => ({ h, p: (q.n0 + q.n1 + 1) / 2 / k, a: q.a / k, b: q.b / k, w: Math.max(.5, (q.n1 - q.n0 - 1) / k), color: '#000000' }));
  };
  const hs = find(true, 40), vs = find(false, 11).filter(v => hs.some(q => v.p > q.a - 4 && v.p < q.b + 4 && q.p > v.a - 4 && q.p < v.b + 4)); pg.rules = [...hs, ...vs];
}
/* Lo que queda en la imagen al quitar las palabras: fotos, firmas, timbres, logos */
async function leftovers(pg, tilt) {
  const raw = await paint(pg, true), k = raw.k, c = el('canvas', { width: raw.width, height: raw.height }), g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.setTransform(1, -tilt, tilt, 1, -tilt * c.height / 2, tilt * c.width / 2); g.drawImage(raw, 0, 0); g.setTransform(1, 0, 0, 1, 0, 0); raw.width = 0; c.k = k;
  scanRules(pg, g, c); for (const r of pg.rules) r.h ? g.fillRect(r.a * k - 3, r.p * k - r.w * k / 2 - 2, (r.b - r.a) * k + 6, r.w * k + 4) : g.fillRect(r.p * k - r.w * k / 2 - 2, r.a * k - 3, r.w * k + 4, (r.b - r.a) * k + 6);
  for (const r of pg.runs) g.fillRect((r.x0 - 1.5) * k, (r.y - r.size * .95) * k, (r.x1 - r.x0 + 3) * k, r.size * 1.28 * k);
  const cell = Math.round(4 * k), W = Math.ceil(c.width / cell), H = Math.ceil(c.height / cell), d = g.getImageData(0, 0, c.width, c.height).data, on = new Uint8Array(W * H);
  for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) { const i = (y * c.width + x) * 4; if (d[i] + d[i + 1] + d[i + 2] < 560) { const q = (y / cell | 0) * W + (x / cell | 0); if (on[q] < 255) on[q]++; } }
  for (let i = 0; i < on.length; i++) if (on[i] < 3) on[i] = 0;
  const seen = new Uint8Array(W * H), R = 2; for (let i = 0; i < on.length; i++) {
    if (!on[i] || seen[i]) continue; let x0 = W, y0 = H, x1 = 0, y1 = 0, n = 0; const todo = [i]; seen[i] = 1;
    while (todo.length) { const q = todo.pop(), x = q % W, y = q / W | 0; n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); for (let v = Math.max(0, y - R); v <= Math.min(H - 1, y + R); v++) for (let u = Math.max(0, x - R); u <= Math.min(W - 1, x + R); u++) { const j = v * W + u; if (on[j] && !seen[j]) { seen[j] = 1; todo.push(j); } } }
    const b = { x0: x0 * cell / k, y0: y0 * cell / k, x1: Math.min(pg.W, (x1 + 1) * cell / k), y1: Math.min(pg.H, (y1 + 1) * cell / k) }; if (n < 12 || b.x1 - b.x0 < 14 || b.y1 - b.y0 < 10) continue; pg.pics.push(b);
  }
  pg.pics = pg.pics.filter((b, i, all) => !all.some((o, j) => j !== i && inside(b, o, 2) && (area(o) > area(b) || j < i))); pg.canvas = c;
}
/* Imagen de la página para recortar figuras: sin el texto, que ya va como texto */
async function paint(pg, all) {
  if (pg.canvas) return pg.canvas;
  const k = Math.min(200 / 72, Math.sqrt(14e6 / (pg.W * pg.H))), vp = pg.page.getViewport({ scale: k }), c = el('canvas', { width: Math.ceil(vp.width), height: Math.ceil(vp.height) }), T = pdfjsLib.OPS.showText, nth = [];
  c.getContext('2d', { willReadFrequently: true }); // con transparencia: pdf.js usa el contexto que ya existe
  const opts = { canvas: c, viewport: vp, background: 'rgba(0,0,0,0)', annotationMode: pdfjsLib.AnnotationMode.ENABLE }; let n = 0;
  if (!all) opts.operationsFilter = (i, list) => { while (nth.length <= i) nth.push(list.fnArray[nth.length] === T ? n++ : -1); return nth[i] < 0 || pg.keep.has(nth[i]); };
  await pg.page.render(opts).promise; c.k = k; return c;
}
async function crop(c, b) {
  const x = Math.max(0, Math.floor(b.x0 * c.k)), y = Math.max(0, Math.floor(b.y0 * c.k)), w = Math.max(1, Math.min(c.width - x, Math.ceil(b.x1 * c.k) - x)), h = Math.max(1, Math.min(c.height - y, Math.ceil(b.y1 * c.k) - y));
  const o = el('canvas', { width: w, height: h }), g = o.getContext('2d'); g.drawImage(c, -x, -y); const d = g.getImageData(0, 0, w, h).data; let clear = 0, colors = new Set(); for (let i = 3; i < d.length; i += 4) if (d[i] < 250) clear++;
  for (let i = 0; i < d.length && colors.size < 400; i += 4 * 7) colors.add(d[i] << 16 | d[i + 1] << 8 | d[i + 2]);
  if (clear === w * h) return null; const photo = clear < w * h * .03 && colors.size >= 400;
  if (photo) { g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); }
  const blob = await new Promise(r => o.toBlob(r, photo ? 'image/jpeg' : 'image/png', .9)); return { ext: photo ? 'jpeg' : 'png', data: new Uint8Array(await blob.arrayBuffer()), box: { x0: x / c.k, y0: y / c.k, x1: (x + w) / c.k, y1: (y + h) / c.k } };
}

/* Compara el ancho de las letras del PDF con el de la fuente que usará Word; si difiere, se compensa con la escala de caracteres */
function fitWidths(pages) {
  const g = el('canvas').getContext('2d'), sum = new Map(), k = r => [r.key, r.font, r.bold, r.italic, Math.round(r.size)].join('|');
  for (const p of pages) for (const r of p.runs) { const t = r.text.replace(/\s/g, ''), a = sum.get(k(r)) || [0, 0]; if (a[1] > 4000) continue; g.font = `${r.italic ? 'italic ' : ''}${r.bold ? 'bold ' : ''}100px "${r.font}", ${{ roman: '"Times New Roman", serif', modern: '"Courier New", monospace', swiss: 'Arial, sans-serif' }[families.get(r.font)]}`; a[0] += r.gw; a[1] += g.measureText(t).width * r.size / 100; sum.set(k(r), a); }
  for (const p of pages) for (const r of p.runs) { const [a, b] = sum.get(k(r)), v = Math.round(100 * a / b); r.w = b && Math.abs(v - 100) > 1 ? Math.max(60, Math.min(150, v)) : 100; if (Math.abs(r.cs) < .08) r.cs = 0; }
}

/* ---- 2. Estructura ---- */
function mergeRules(rules) {
  const out = []; for (const h of [true, false]) { const list = rules.filter(r => r.h === h).sort((a, b) => a.p - b.p || a.a - b.a); const live = [];
    for (const r of list) { const m = live.find(q => near(q.p, r.p, 1.2) && r.a <= q.b + 2 && q.a <= r.b + 2 && q.color === r.color); if (m) { m.a = Math.min(m.a, r.a); m.b = Math.max(m.b, r.b); m.w = Math.max(m.w, r.w); } else live.push({ ...r }); } out.push(...live); }
  return out;
}
function findTables(pg) {
  const H = pg.rules.filter(r => r.h && r.b - r.a > 6), V = pg.rules.filter(r => !r.h && r.b - r.a > 4), group = new Map(), find = r => { while (group.get(r) !== r) r = group.get(r); return r; }; for (const r of [...H, ...V]) group.set(r, r);
  for (const h of H) for (const v of V) if (v.p >= h.a - 2 && v.p <= h.b + 2 && h.p >= v.a - 2 && h.p <= v.b + 2) group.set(find(h), find(v));
  const sets = new Map(); for (const r of group.keys()) { const k = find(r); sets.set(k, [...sets.get(k) || [], r]); }
  const uniq = v => v.sort((a, b) => a - b).reduce((o, x) => { if (!o.length || x - o.at(-1) > 3) o.push(x); return o; }, []), tables = [];
  for (const set of sets.values()) {
    const hs = set.filter(r => r.h), vs = set.filter(r => !r.h); if (hs.length < 2 || vs.length < 2) continue; const xs = uniq(vs.map(r => r.p)), ys = uniq(hs.map(r => r.p)), nc = xs.length - 1, nr = ys.length - 1; if (nc < 1 || nr < 1 || nc * nr < 2 || nc > 40) continue;
    const hAt = (i, c) => hs.find(r => near(r.p, ys[i], 3) && r.a <= (xs[c] + xs[c + 1]) / 2 && r.b >= (xs[c] + xs[c + 1]) / 2), vAt = (j, r0) => vs.find(r => near(r.p, xs[j], 3) && r.a <= (ys[r0] + ys[r0 + 1]) / 2 && r.b >= (ys[r0] + ys[r0 + 1]) / 2);
    const own = Array.from({ length: nr }, () => Array(nc).fill(null)), cells = [];
    for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) { if (own[r][c]) continue; let r2 = r, c2 = c; while (c2 + 1 < nc && !own[r][c2 + 1] && !vAt(c2 + 1, r)) c2++; while (r2 + 1 < nr && Array.from({ length: c2 - c + 1 }, (_, i) => c + i).every(k => !own[r2 + 1][k] && !hAt(r2 + 1, k)) && !Array.from({ length: c2 - c }, (_, i) => c + 1 + i).some(k => vAt(k, r2 + 1))) r2++;
      const cell = { r, c, r2, c2, x0: xs[c], x1: xs[c2 + 1], y0: ys[r], y1: ys[r2 + 1], segs: [], b: { top: hAt(r, c), bottom: hAt(r2 + 1, c), left: vAt(c, r), right: vAt(c2 + 1, r) } }; cells.push(cell); for (let i = r; i <= r2; i++) for (let j = c; j <= c2; j++) own[i][j] = cell; }
    const t = { t: 'table', xs, ys, cells, own, x0: xs[0], x1: xs.at(-1), y0: ys[0], y1: ys.at(-1) }; if (cells.length < 2 || !pg.runs.some(r => r.x0 >= t.x0 - 2 && r.x1 <= t.x1 + 4 && r.y > t.y0 && r.y < t.y1 + 2)) continue;
    if (tables.some(o => inside(t, o, 1))) continue; tables.push(t); for (const r of set) r.used = true;
  }
  pg.rules = pg.rules.filter(r => !r.used || !tables.length); return tables;
}
const segBox = r => ({ x0: r.x0, x1: r.x1, y0: r.y - r.size * .78, y1: r.y + r.size * .22 });
function segments(pg, tables) {
  // Unir trozos de una misma línea, sin cruzar bordes verticales
  const runs = pg.runs.sort((a, b) => a.y - b.y || a.x0 - b.x0), segs = [], walls = [...pg.rules.filter(r => !r.h), ...tables.flatMap(t => t.cells.flatMap(c => [{ p: c.x0, a: c.y0, b: c.y1 }, { p: c.x1, a: c.y0, b: c.y1 }]))];
  const wall = (x, y, z) => walls.some(w => w.p >= Math.min(x, y) - 1 && w.p <= Math.max(x, y) + 1 && w.a <= z && w.b >= z - 3);
  const rows = []; for (const r of runs) { let row = rows.findLast(q => Math.abs(q.y - r.y) < .3 * Math.min(q.size, r.size) || (r.size < q.size * .8 && r.y > q.y - q.size * .6 && r.y < q.y + q.size * .3 && q.runs.some(o => near(o.x1, r.x0, q.size * .5) || near(r.x1, o.x0, q.size * .3)))); if (!row) { row = rows.findLast(q => q.size < r.size * .8 && q.y > r.y - r.size * .6 && q.y < r.y && q.runs.some(o => near(r.x1, o.x0, r.size * .4) || near(o.x1, r.x0, r.size * .3))); if (row) { row.y = r.y; row.size = r.size; } } if (!row) rows.push(row = { y: r.y, size: r.size, runs: [] }); if (r.size > row.size) { row.size = r.size; row.y = r.y; } row.runs.push(r); }
  for (const row of rows) {
    let cur = null; for (const r of row.runs.sort((a, b) => a.x0 - b.x0)) {
      if (cur) { const p = cur.runs.at(-1); if (near(p.x0, r.x0, .6) && p.text === r.text) continue; const g = r.x0 - cur.x1; // sombra o negrita simulada: mismo texto encima
        if (g < Math.max(p.size, r.size) * 1.1 && g > -r.size * 1.5 && !wall(cur.x1, r.x0, row.y) && !(g > r.size * .4 && cur.runs.length < 3 && BULLET.test(cur.runs.map(q => q.text).join('').trim()))) { const sp = r.key === 'ocr' || g > Math.min(p.size, r.size) * (p.after || r.before ? .05 : .16) && !/\s$/.test(p.text) && !/^\s/.test(r.text); if (sp) p.text += ' '; cur.runs.push(r); cur.x1 = Math.max(cur.x1, r.x1); continue; } }
      cur = { t: 'line', y: row.y, x0: r.x0, x1: r.x1, runs: [r] }; segs.push(cur);
    }
  }
  for (const s of segs) {
    s.size = mode(s.runs.map(r => Math.round(r.size * 2) / 2), v => s.runs.filter(r => Math.round(r.size * 2) / 2 === v).reduce((n, r) => n + r.text.length, 0)); s.y = s.runs.find(r => near(r.size, s.size, .3))?.y ?? s.y;
    for (const r of s.runs) if (r.size < s.size * .85 && Math.abs(r.y - s.y) > s.size * .1) r.va = r.y < s.y ? 'superscript' : 'subscript';
    Object.assign(s, { y0: s.y - s.size * .78, y1: s.y + s.size * .22 }); s.text = s.runs.map(r => r.text).join('');
    // Subrayado, tachado, resaltado y enlaces
    for (const r of s.runs) {
      const w = r.x1 - r.x0; for (const u of pg.rules) if (u.h && u.a <= r.x0 + w * .15 && u.b >= r.x1 - w * .15 && u.a >= s.x0 - 4 && u.b <= s.x1 + 4) { const d = u.p - r.y; if (d > -.02 * r.size && d < r.size * .28) { r.u = true; u.drop = true; } else if (d < -r.size * .15 && d > -r.size * .4) { r.strike = true; u.drop = true; } }
      const b = segBox(r), f = pg.fills.findLast(f => f.y1 - f.y0 < r.size * 1.9 && f.x0 <= b.x0 + 2 && f.x1 >= b.x1 - 2 && f.y0 <= r.y - r.size * .4 && f.y1 >= r.y - .5 && f.x0 >= s.x0 - 6 && f.x1 <= s.x1 + 6); if (f) { r.shd = f.color; f.drop = true; }
      const l = pg.links.find(l => (r.x0 + r.x1) / 2 > l.x0 && (r.x0 + r.x1) / 2 < l.x1 && r.y - r.size * .3 > l.y0 - 1 && r.y - r.size * .3 < l.y1 + 1); if (l) r.url = l.url;
    }
  }
  pg.rules = pg.rules.filter(r => !r.drop); pg.fills = pg.fills.filter(f => !f.drop); return segs;
}
/* Figuras: dibujos con curvas, agrupados. Si traen rótulos adentro, los rótulos van en la imagen */
function figures(pg) {
  // Viñetas dibujadas (un punto o cuadrado pequeño antes de una línea) pasan a ser texto
  const dot = v => { const w = v.x1 - v.x0, h = v.y1 - v.y0; if (!v.color || w > 7 || h > 7 || w < 1.5 || !near(w, h, 1)) return false; const l = pg.runs.find(r => r.x0 - v.x1 > 1 && r.x0 - v.x1 < 26 && w < r.size * .75 && Math.abs((v.y0 + v.y1) / 2 - r.y + r.size * .32) < r.size * .22 && !pg.runs.some(o => o !== r && o.x1 > v.x0 - 40 && o.x0 < v.x0 && Math.abs(o.y - r.y) < r.size)); if (!l) return false; pg.runs.push({ ...l, x0: v.x0, x1: v.x1, text: v.square ? '▪' : '•', font: 'Arial', bold: false, italic: false, color: v.color }); return true; };
  pg.vectors = pg.vectors.filter(v => !dot(v)); pg.fills = pg.fills.filter(v => !dot({ ...v, square: true }));
  const boxes = [...pg.vectors.map(v => ({ ...v, n: 1 })), ...pg.turned.map(v => ({ ...v, n: 1, text: true }))]; if (!boxes.length) return [];
  let changed = true; while (changed) { changed = false; for (let i = 0; i < boxes.length && !changed; i++) for (let j = i + 1; j < boxes.length; j++) if (touch(boxes[i], boxes[j], 4)) { boxes[i] = { ...join(boxes[i], boxes[j]), n: boxes[i].n + boxes[j].n, text: boxes[i].text || boxes[j].text }; boxes.splice(j, 1); changed = true; break; } if (boxes.length > 1500) break; }
  const ink = b => pg.runs.reduce((k, r) => k + (touch(segBox(r), b) ? area(segBox(r)) : 0), 0) / Math.max(1, area(b)), parts = [...pg.fills.map(f => ({ ...f })), ...pg.rules.map(thick)].filter(b => area(b) < pg.W * pg.H * .15);
  for (let i = 0; i < boxes.length; i++) { let a = boxes[i]; if (a.n < 3 || a.x1 - a.x0 < 30 || a.y1 - a.y0 < 25) continue; for (let more = true; more;) { more = false; for (const list of [boxes, parts]) for (const o of list) { if (o === boxes[i] || !touch(boxes[i], o, 14)) continue; const j = join(boxes[i], o); if (area(j) > pg.W * pg.H * .45 || (list === parts && !inside(o, boxes[i], 1) && o.x1 - o.x0 > (a.x1 - a.x0) * 1.3) || ink(j) > .3) continue; boxes[i] = { ...j, n: boxes[i].n + (o.n || 1), text: boxes[i].text || o.text }; list.splice(list.indexOf(o), 1); if (list === boxes) i = boxes.findIndex(b => b.x0 === j.x0 && b.y0 === j.y0 && b.x1 === j.x1 && b.y1 === j.y1 && b.n >= 3); more = true; break; } } }
  const total = pg.runs.reduce((n, r) => n + r.text.length, 0) || 1, keep = [];
  for (const b of boxes) {
    if (b.x1 - b.x0 < .5 && b.y1 - b.y0 < .5) continue; let g = b; const chart = b.x1 - b.x0 > 30 && b.y1 - b.y0 > 30 && b.n > 2 && area(b) < pg.W * pg.H * .5;
    if (chart) { const lab = pg.runs.filter(r => touch(segBox(r), b, r.text.length < 25 ? 6 : 1)), n = lab.reduce((k, r) => k + r.text.length, 0); if (n && n < total * .4 && lab.reduce((k, r) => k + area(segBox(r)), 0) < area(b) * .3) { g = { ...lab.map(segBox).reduce(join, b), n: b.n, text: true }; pg.runs = pg.runs.filter(r => !lab.includes(r)); lab.forEach(r => pg.keep.add(r.op)); } }
    if (chart) { pg.rules = pg.rules.filter(r => !inside(r.h ? { x0: r.a, x1: r.b, y0: r.p, y1: r.p } : { x0: r.p, x1: r.p, y0: r.a, y1: r.b }, g, 3)); pg.fills = pg.fills.filter(f => !inside(f, g, 3)); } keep.push(g);
  } return keep;
}
/* Encabezados y pies: lo que se repite en el mismo lugar en todas las páginas (salvo quizá la primera) */
function repeated(pages) {
  const none = { head: [], foot: [], first: true }; if (pages.length < 2 || pages.some(p => !near(p.W, pages[0].W, 2) || !near(p.H, pages[0].H, 2))) return none;
  const all = p => [...p.segs, ...p.pics.filter(q => area(q) < p.W * p.H * .25), ...p.rules.filter(r => r.h).map(r => r.o ??= { rule: r, x0: r.a, x1: r.b, y0: r.p - r.w / 2, y1: r.p + r.w / 2 })], norm = s => s.text?.replace(/\d+/g, '#').replace(/\s+/g, '');
  const same = (a, b) => a.t === b.t && !!a.rule === !!b.rule && near(a.y0, b.y0, 2.5) && near(a.y1, b.y1, 2.5) && norm(a) === norm(b) && (near(a.x0, b.x0, 3) || near(a.x1, b.x1, 3) || near(a.x0 + a.x1, b.x0 + b.x1, 6)) && (a.t || near(a.x1, b.x1, 3));
  const out = { head: [], foot: [], first: true }, H = pages[0].H, ref = pages[1];
  for (const a of all(ref)) {
    const zone = a.y1 < H * .16 ? 'head' : a.y0 > H * .86 ? 'foot' : null; if (!zone) continue;
    const hits = pages.map(p => p === ref ? a : all(p).find(b => same(a, b))); if (hits.slice(1).some(h => !h) || (pages.length === 2 && !hits[0])) continue;
    const it = { ...a, hits }; if (a.t && /\d/.test(a.text)) { const nums = hits.map(h => h && [...h.text.matchAll(/\d+/g)].map(m => +m[0])), k = nums[1].findIndex((n, i) => nums.every((v, j) => !v || v[i] - (j + 1) === n - 2)), steady = nums[1].every((n, i) => i === k || nums.every(v => !v || v[i] === n)); if (!steady) continue; if (k >= 0) it.field = { k, start: nums[1][k] - 1 }; if (hits.every(h => !h || near(h.x1, a.x1, 1)) && a.x0 > pages[0].W / 2) it.flush = true; }
    out[zone].push(it); if (!hits[0]) out.first = false;
  }
  for (const z of ['head', 'foot']) for (const it of out[z]) pages.forEach((p, i) => { const h = it.hits[i]; if (!h) return; if (h.rule) p.rules = p.rules.filter(r => r !== h.rule); else { p.segs = p.segs.filter(s => s !== h); p.pics = p.pics.filter(s => s !== h); } });
  return out;
}
const BULLET = /^([•▪●○◦■□➢✓✔–—-]|\(?\d{1,3}[.)]|\(?[a-zA-Z][.)]|\d{1,2}(\.\d{1,2}){1,4}\.?|[ivxIVX]{1,5}[.)])$/;
/* Bloques en orden de lectura dentro de un ancho dado */
function layout(items, X0, X1) {
  const rows = []; for (const it of [...items].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0)) { const r = rows.at(-1), h = Math.min(it.y1 - it.y0, r ? r.y1 - r.y0 : 1e9); if (r && Math.min(r.y1, it.y1) - Math.max(r.y0, it.y0) > h * .45) { r.items.push(it); r.y0 = Math.min(r.y0, it.y0); r.y1 = Math.max(r.y1, it.y1); } else rows.push({ items: [it], y0: it.y0, y1: it.y1 }); }
  for (const r of rows) {
    r.items.sort((a, b) => a.x0 - b.x0); const [a, b] = r.items;
    if (b && a.t === 'line' && b.t === 'line' && BULLET.test(a.text.trim()) && b.x0 - a.x1 < 60 && near(a.y, b.y, a.size * .5)) { r.items.splice(0, 2, { ...b, x0: a.x0, y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1), mark: a.runs, tx: b.x0, text: a.text + '\t' + b.text }); }
    // Índices: título ....... página
    if (r.items.length === 1 && r.items[0].t === 'line') { const l = r.items[0], i = l.runs.findIndex(q => /[.…_]{5,}|(\. ){4,}/.test(q.text)); if (i >= 0) { const q = l.runs[i], m = q.text.match(/^(.*?)\s*(?:[._]{5,}|…{2,}|(?:\. ?){5,})\s*(.*)$/s); if (m && (m[2] || l.runs[i + 1]) && (m[1] || i > 0)) { l.leader = { left: [...l.runs.slice(0, i), ...m[1] ? [{ ...q, text: m[1] }] : []], right: [...m[2] ? [{ ...q, text: m[2] }] : [], ...l.runs.slice(i + 1)] }; } } }
  }
  const free = r => { const g = []; let x = X0 - 50; for (const it of r.items) { if (it.x0 - x > 7) g.push([x, it.x0]); x = Math.max(x, it.x1); } g.push([x, X1 + 50]); return g; }, meet = (a, b) => a.flatMap(p => b.map(q => [Math.max(p[0], q[0]), Math.min(p[1], q[1])])).filter(p => p[1] - p[0] > 7);
  const out = [];
  for (let i = 0; i < rows.length;) {
    if (rows[i].items.length < 2) { out.push(rows[i++].items[0]); continue; }
    const inner = g => g.filter(p => p[0] > X0 - 49 && p[1] < X1 + 49), pitch = Math.max(...rows[i].items.map(q => q.size || 10)) * 2.2; let g = free(rows[i]), j = i + 1;
    while (j < rows.length && rows[j].y0 - rows[j - 1].y1 < pitch * 1.6) { const n = meet(g, free(rows[j])); if (inner(n).length < 1 || inner(n).length < inner(g).length && rows[j].items.length === 1) break; g = n; j++; }
    const gut = inner(g), k = gut.length + 1, colOf = it => gut.filter(p => it.x0 >= p[1] - 1).length; let zone = rows.slice(i, j), cols = Array.from({ length: k }, (_, c) => zone.flatMap(r => r.items.filter(it => colOf(it) === c)));
    const cx = c => c.length ? [Math.min(...c.map(q => q.x0)), Math.max(...c.map(q => q.x1))] : [0, 0], fill = c => { const [a, b] = cx(c); return c.reduce((n, q) => n + (q.x1 - q.x0) / (b - a), 0) / c.length; };
    if (k <= 3 && cols.every(c => c.length >= 5 && cx(c)[1] - cx(c)[0] > 90 && fill(c) > .66)) { out.push({ t: 'cols', x0: Math.min(...zone.flatMap(r => r.items.map(q => q.x0))), y0: zone[0].y0, y1: zone.at(-1).y1, cols: cols.map(c => { const [a, b] = cx(c); return { x0: a, x1: b, blocks: layout(c, a, b) }; }) }); i = j; continue; }
    while (zone.length > 1 && zone.at(-1).items.length < 2) zone.pop(); j = i + zone.length;
    const loose = zone.some(r => r.items.length < 2) || zone.some(r => r.items.some(q => q.t !== 'line'));
    if (!loose) { // filas de una línea: tabulaciones
      cols = Array.from({ length: k }, (_, c) => zone.map(r => r.items.filter(it => colOf(it) === c))); const right = cols.map(c => { const v = c.flat(); return v.length > 1 && v.every(q => near(q.x1, v[0].x1, 1.5)) && !v.every(q => near(q.x0, v[0].x0, 1.5)); });
      for (const r of zone) out.push({ ...r.items[0], t: 'tabs', parts: r.items, right: r.items.map(q => right[colOf(q)]), x1: r.items.at(-1).x1, y0: r.y0, y1: r.y1 });
    } else { // celdas de varias líneas: tabla sin bordes
      cols = Array.from({ length: k }, (_, c) => zone.flatMap(r => r.items.filter(it => colOf(it) === c))); const xs = [Math.min(X0, zone[0].items[0].x0), ...gut.map(p => p[1] - Math.min(4, (p[1] - p[0]) / 2)), Math.max(X1, ...zone.flatMap(r => r.items.map(q => q.x1 + 2)))], starts = zone.map((r, n) => !n || (r.items.length > 1 && r.items.some(q => colOf(q) === 0) && r.y0 - zone[n - 1].y1 > -1)), ys = [...zone.filter((_, n) => starts[n]).map(r => r.y0), zone.at(-1).y1]; const cells = [];
      for (let r = 0; r < ys.length - 1; r++) for (let c = 0; c < k; c++) cells.push({ r, c, r2: r, c2: c, x0: xs[c], x1: xs[c + 1], y0: ys[r], y1: ys[r + 1], b: {}, segs: cols[c].filter(q => q.y0 >= ys[r] - 1 && (r === ys.length - 2 || q.y0 < ys[r + 1] - 1)) });
      out.push({ t: 'table', xs, ys, cells, own: Array.from({ length: ys.length - 1 }, (_, r) => cells.filter(c => c.r === r)), x0: xs[0], x1: xs.at(-1), y0: ys[0], y1: ys.at(-1) });
    } i = j;
  }
  return out;
}
/* Líneas seguidas -> párrafos */
function paragraphs(blocks, X0, X1) {
  const out = [], word = l => { const r = l.runs[0], w = l.text.trim().split(/\s+/)[0]; return (r.x1 - r.x0) * Math.min(1, w.length / Math.max(1, r.text.length)); };
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]; if (b.t !== 'line' || b.leader) { out.push(b); continue; }
    let j = i + 1, run = [b]; while (j < blocks.length && blocks[j].t === 'line' && !blocks[j].leader && near(blocks[j].size, b.size, b.size * .08) && blocks[j].y - blocks[j - 1].y < b.size * 2.3) run.push(blocks[j++]);
    const xs = run.map(l => l.x1).sort((a, b) => b - a), shared = run.length > 4 && xs.find((x, i) => xs[i + 2] !== undefined && x - xs[i + 2] < 1.2), R = shared && xs[0] - shared < 14 ? shared : Math.max(xs[0], run.length < 3 ? X1 - 1 : 0), bold = l => l.runs.every(r => r.bold); let p = null; const mid = l => (l.x0 + l.x1) / 2;
    for (const [n, l] of run.entries()) {
      const mark = l.mark || (BULLET.test(l.text.trim().split(/\s+/)[0]) && !/^[a-zA-Z]\)?$/.test(l.text.trim().split(/\s+/)[0]));
      if (p) {
        const a = p.lines.at(-1), d = l.y - a.y, full = a.x1 + word(l) + l.size * .25 > R - 1, ctr = near(mid(a), mid(l), 2) && !near(a.x0, l.x0, 2), left = p.lines.length > 1 ? p.lines[1].x0 : null;
        const flow = p.pitch ? near(d, p.pitch, p.pitch * .12 + .5) : d < l.size * 1.75 || (run[n + 1] && near(run[n + 1].y - l.y, d, .8)), aligned = ctr || (left !== null ? near(l.x0, left, 2.5) : p.lines[0].tx ? near(l.x0, p.lines[0].tx, 4) : l.x0 < a.x0 + 2.5 && a.x0 - l.x0 < 72);
        if (!mark && flow && full && aligned && bold(a) === bold(l)) { p.lines.push(l); p.pitch ||= d; continue; }
      }
      p = { t: 'p', lines: [l], X0, X1, R }; out.push(p);
    }
    i = j - 1;
  }
  for (const p of out) if (p.t === 'p') {
    const L = p.lines, a = L[0], last = L.at(-1); p.size = a.size; p.y0 = a.y0; p.y1 = last.y1; p.left = L.length > 1 ? Math.min(...L.slice(1).map(l => l.x0)) : a.tx || a.x0; p.first = a.x0 - p.left; p.right = Math.max(...L.map(l => l.x1));
    const ctr = l => near(l.x0 - X0, X1 - l.x1, Math.max(3, (X1 - X0) * .012)) && l.x0 - X0 > 12, body = L.slice(0, -1);
    p.align = a.flush ? 'right' : L.every(ctr) || (L.length > 1 && !near(L[0].x0, last.x0, 3) && L.every(l => near((l.x0 + l.x1) / 2, (a.x0 + a.x1) / 2, 2)) && !a.mark) ? 'center' : L.length === 1 ? (near(a.x1, X1, 1.5) && a.x0 > (X0 + X1) / 2 && !a.mark ? 'right' : 'left') : body.length > 1 && body.every(l => near(l.x1, p.right, 1.5)) || (body.length === 1 && near(a.x1, X1, 1.2)) ? 'both' : L.every(l => near(l.x1, p.right, 1.5)) && !L.slice(1).every(l => near(l.x0, p.left, 2)) ? 'right' : 'left';
    p.left2 = Math.abs(a.x0 + a.x1 - X0 - X1) < 3 ? 0 : a.x0 + a.x1 - X0 - X1; p.text = L.map(l => l.text).join(' ');
  }
  return out;
}

/* ---- 3. Escritura del .docx ---- */
let vocab = new Set(); // palabras del documento, para distinguir un guion propio de uno de corte de línea
const wordsOf = t => t.toLowerCase().match(/[a-záéíóúñü]+(-[a-záéíóúñü]+)*/g) || [], keepHyphen = (a, b) => { const x = wordsOf(a).at(-1), y = wordsOf(b)[0]; return !vocab.has(x + y) && vocab.has(x + '-' + y); };
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]), tw = n => Math.round(n * 20), emu = n => Math.round(n * 12700), hex = c => c.slice(1).toUpperCase();
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"', XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
let ids = 1, media, M; // M: márgenes del cuerpo {l, r, t, b, W, H}
class Part {
  constructor() { this.rels = []; }
  rel(type, target, ext) { const f = this.rels.find(r => r.type === type && r.target === target); if (f) return f.id; const id = 'rId' + (this.rels.length + 1); this.rels.push({ id, type, target, ext }); return id; }
  relsXml() { return XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + this.rels.map(r => `<Relationship Id="${r.id}" Type="${REL}${r.type}" Target="${esc(r.target)}"${r.ext ? ' TargetMode="External"' : ''}/>`).join('') + '</Relationships>'; }
  runs(list) {
    let x = ''; const same = (a, b) => ['font', 'bold', 'italic', 'color', 'u', 'strike', 'shd', 'url', 'va', 'w'].every(k => a[k] === b[k]) && near(a.cs || 0, b.cs || 0, .05) && near(a.size, b.size, .3) && !a.xml && !b.xml, m = []; for (const r of list) { if (m.length && same(m.at(-1), r)) m.at(-1).text += r.text; else m.push({ ...r }); }
    for (const r of m) {
      const base = r.va ? r.size / .65 : r.size, pr = `<w:rPr><w:rFonts w:ascii="${esc(r.font)}" w:hAnsi="${esc(r.font)}" w:cs="${esc(r.font)}" w:eastAsia="${esc(r.font)}"/>${r.bold ? '<w:b/>' : ''}${r.italic ? '<w:i/>' : ''}${r.strike ? '<w:strike/>' : ''}${r.color !== '#000000' ? `<w:color w:val="${hex(r.color)}"/>` : ''}${r.cs ? `<w:spacing w:val="${tw(r.cs)}"/>` : ''}${r.w && r.w !== 100 ? `<w:w w:val="${r.w}"/>` : ''}<w:sz w:val="${Math.max(2, Math.round(base * 2))}"/><w:szCs w:val="${Math.max(2, Math.round(base * 2))}"/>${r.u ? '<w:u w:val="single"/>' : ''}${r.shd ? `<w:shd w:val="clear" w:color="auto" w:fill="${hex(r.shd)}"/>` : ''}${r.va ? `<w:vertAlign w:val="${r.va}"/>` : ''}</w:rPr>`;
      const t = r.xml ? `<w:r>${pr}${r.xml}</w:r>` : `<w:r>${pr}` + r.text.split(/(\t|\u00ad)/).map(s => s === '\t' ? '<w:tab/>' : s === '\u00ad' ? '<w:softHyphen/>' : s ? `<w:t xml:space="preserve">${esc(s)}</w:t>` : '').join('') + '</w:r>';
      x += r.url ? `<w:hyperlink r:id="${this.rel('hyperlink', r.url, true)}">${t}</w:hyperlink>` : t;
    } return x;
  }
  picXml(im, b, inline) {
    const id = ids++, name = `image${media.length + 1}.${im.ext}`; media.push({ name, data: im.data }); const rid = this.rel('image', 'media/' + name), ext = `cx="${emu(b.x1 - b.x0)}" cy="${emu(b.y1 - b.y0)}"`;
    const g = `<wp:docPr id="${id}" name="Imagen ${id}"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${ext}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>`;
    return inline ? `<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent ${ext}/>${g}</wp:inline></w:drawing>` : this.anchor(b, ext, g);
  }
  anchor(b, ext, g) { return `<w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${ids}" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${emu(b.x0)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${emu(b.y0)}</wp:posOffset></wp:positionV><wp:extent ${ext}/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/>${g}</wp:anchor></w:drawing>`; }
  shape(b, color) { const id = ids++, ext = `cx="${emu(b.x1 - b.x0)}" cy="${emu(b.y1 - b.y0)}"`; return `<w:r><mc:AlternateContent><mc:Choice Requires="wps">${this.anchor(b, ext, `<wp:docPr id="${id}" name="Forma ${id}"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext ${ext}/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${hex(color)}"/></a:solidFill><a:ln><a:noFill/></a:ln></wps:spPr><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic>`)}</mc:Choice><mc:Fallback/></mc:AlternateContent></w:r>`; }
  /* Un párrafo. y: hasta dónde llegó lo anterior; x0,x1: ancho disponible */
  para({ align = 'left', left = 0, right = 0, first = 0, before = 0, line, exact, tabs = '', level, pre = '', body = '', brk, sect = '' }) {
    return `<w:p><w:pPr>${brk ? '<w:pageBreakBefore/>' : ''}${tabs ? `<w:tabs>${tabs}</w:tabs>` : ''}<w:spacing w:before="${Math.max(0, tw(before))}" w:after="0"${line ? ` w:line="${Math.max(20, tw(line))}" w:lineRule="${exact ? 'exact' : 'atLeast'}"` : ''}/><w:ind w:left="${tw(left)}" w:right="${tw(right)}"${first < 0 ? ` w:hanging="${tw(-first)}"` : first > 0 ? ` w:firstLine="${tw(first)}"` : ''}/><w:jc w:val="${align}"/>${level ? `<w:outlineLvl w:val="${level - 1}"/>` : ''}${sect}</w:pPr>${pre}${body}</w:p>`;
  }
  /* blocks -> xml, llevando la cuenta de la altura para que cada cosa quede donde estaba */
  flow(blocks, X0, X1, y, opt = {}) {
    const parts = []; let brk = opt.brk, pre = opt.pre || ''; const use = () => { const u = { brk, pre }; brk = false; pre = ''; return u; };
    const spacer = h => parts.push(this.para({ ...use(), line: Math.max(1, h), exact: true, body: '<w:r><w:rPr><w:sz w:val="2"/></w:rPr></w:r>' }));
    for (const b of paragraphs(blocks, X0, X1)) {
      if (brk && b.t !== 'table') { const h = (b.t === 'pic' ? b.y0 : (b.lines?.[0].y ?? b.y) - b.size) - y; if (h > 2) { spacer(h); y += h; } }
      if (b.t === 'p') {
        const n = b.lines.length, L = n > 1 ? (b.lines.at(-1).y - b.lines[0].y) / (n - 1) : b.size * 1.2, exact = L < b.size * 1.3, top = b.lines[0].y - (L - b.size * .21), wrapRight = n > 1 ? X1 - (b.align === 'both' ? b.right : Math.max(b.right, Math.min(b.R, X1)) + 1.5) : Math.min(0, X1 - b.right - (b.right - b.left) * .04 - 2);
        const list = []; b.lines.forEach((l, i) => {
          if (l.mark) list.push(...l.mark.map(r => ({ ...r })), { ...l.runs[0], text: '\t', u: false, shd: undefined, url: undefined });
          l.runs.forEach((r, k) => { let t = r.text; if (i < n - 1 && k === l.runs.length - 1) { const nx = b.lines[i + 1].text; t = /[a-záéíóúñü]-$/.test(t) && /^[a-záéíóúñü]/.test(nx) ? (keepHyphen(l.text, nx) ? t : t.slice(0, -1) + '\u00ad') : t.replace(/\u00ad$/, '').trimEnd() + (/\u00ad$/.test(t) ? '\u00ad' : /[-–/]$/.test(t) && /^\S/.test(nx) && !/ [-–]$/.test(t) ? '' : ' '); } list.push({ ...r, text: t }); });
        });
        const mk = b.lines[0].mark; parts.push(this.para({ ...use(), align: b.align, left: b.align === 'center' ? Math.max(0, b.left2) : b.align === 'right' && n === 1 ? 0 : b.left - X0, first: b.align === 'center' || b.align === 'right' ? 0 : b.first, right: b.align === 'center' ? Math.max(0, -b.left2) : b.align === 'right' ? X1 - b.right : wrapRight, before: top - y, line: L, exact, level: opt.level?.(b), tabs: mk ? `<w:tab w:val="left" w:pos="${tw(b.left - X0)}"/>` : '', body: this.runs(b.field ? withField(list, b.field) : b.lines[0].field ? withField(list, b.lines[0].field) : list) }));
        y = b.lines.at(-1).y + b.size * .21;
      } else if (b.t === 'tabs' || b.leader) {
        const items = b.leader ? null : b.parts, L = b.size * 1.2, top = b.y - (L - b.size * .21); let list, tabs = '';
        const tab = r => ({ ...r, text: '\t', u: false, shd: undefined, url: undefined });
        if (b.leader) { list = [...(b.mark ? [...b.mark, tab(b.runs[0])] : []), ...b.leader.left, tab(b.runs[0]), ...b.leader.right]; if (b.mark) tabs += `<w:tab w:val="left" w:pos="${tw(b.tx - X0)}"/>`; tabs += `<w:tab w:val="right" w:leader="dot" w:pos="${tw(b.x1 - X0)}"/>`; }
        else { list = []; items.forEach((q, i) => { if (i) { list.push(tab(q.runs[0])); tabs += `<w:tab w:val="${b.right[i] ? 'right' : 'left'}" w:pos="${tw((b.right[i] ? q.x1 : q.x0) - X0)}"/>`; } if (q.mark) { list.push(...q.mark, tab(q.runs[0])); tabs += `<w:tab w:val="left" w:pos="${tw(q.tx - X0)}"/>`; } list.push(...(q.field ? withField(q.runs, q.field) : q.runs)); }); }
        parts.push(this.para({ ...use(), left: b.x0 - X0, right: Math.min(0, X1 - b.x1 - 4), before: top - y, line: L, exact: true, tabs, body: this.runs(list) })); y = b.y + b.size * .21;
      } else if (b.t === 'pic') {
        const c = near(b.x0 - X0, X1 - b.x1, 4); parts.push(this.para({ ...use(), align: c ? 'center' : 'left', left: c ? 0 : b.x0 - X0, right: Math.min(0, X1 - b.x1), before: b.y0 - y, body: `<w:r><w:rPr><w:sz w:val="2"/></w:rPr>${this.picXml(b.im, b, true)}</w:r>` })); y = b.y1;
      } else if (b.t === 'table') { if (brk || pre || parts.at(-1)?.endsWith('</w:tbl>') || b.y0 - y > 1 || !parts.length && !opt.cell) spacer(b.y0 - y); parts.push(this.table(b, X0)); y = b.y1; }
    }
    if (brk || pre || !parts.length || (opt.cell && parts.at(-1).endsWith('</w:tbl>'))) spacer(1); return { parts, y };
  }
  table(t, X0) {
    const w = t.xs.slice(1).map((x, i) => x - t.xs[i]), bd = (k, r) => `<w:${k} ${r ? `w:val="single" w:sz="${Math.max(2, Math.min(48, Math.round(r.w * 8)))}" w:space="0" w:color="${hex(r.color)}"` : 'w:val="nil"'}/>`; let x = `<w:tbl><w:tblPr><w:tblW w:w="${tw(t.x1 - t.x0)}" w:type="dxa"/><w:tblInd w:w="${tw(t.x0 - X0)}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${w.map(v => `<w:gridCol w:w="${tw(v)}"/>`).join('')}</w:tblGrid>`;
    t.own.forEach((row, r) => {
      x += `<w:tr><w:trPr><w:trHeight w:val="${tw(t.ys[r + 1] - t.ys[r])}" w:hRule="atLeast"/></w:trPr>`; const seen = new Set();
      for (const c of row) { if (!c || seen.has(c)) continue; seen.add(c); const tall = c.r2 > c.r, start = c.r === r;
        x += `<w:tc><w:tcPr><w:tcW w:w="${tw(c.x1 - c.x0)}" w:type="dxa"/>${c.c2 > c.c ? `<w:gridSpan w:val="${c.c2 - c.c + 1}"/>` : ''}${tall ? `<w:vMerge${start ? ' w:val="restart"' : ''}/>` : ''}<w:tcBorders>${bd('top', c.b.top)}${bd('left', c.b.left)}${bd('bottom', c.b.bottom)}${bd('right', c.b.right)}</w:tcBorders>${c.shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${hex(c.shade)}"/>` : ''}</w:tcPr>${start ? this.cell(c) : '<w:p/>'}</w:tc>`; }
      x += '</w:tr>';
    }); return x + '</w:tbl>';
  }
  cell(c) {
    if (!c.segs.length) return this.para({ line: 1, exact: true }); const pad = Math.max(0, Math.min(8, Math.min(...c.segs.map(s => s.x0)) - c.x0)); const side = Math.min(pad, 5.4), X1 = c.x1 - side; const bl = layout(c.segs, c.x0 + side, X1);
    for (const b of bl) if (b.t === 'cols') { b.t = 'skip'; } const flat = bl.flatMap(b => b.t === 'skip' ? b.cols.flatMap(k => k.blocks) : [b]);
    return this.flow(flat, c.x0, c.x1, c.y0, { cell: true }).parts.join('');
  }
}
function withField(runs, f) { // número de página como campo de Word
  const out = []; let k = -1; for (const r of runs) for (const s of r.text.split(/(\d+)/)) { if (!s) continue; if (/^\d+$/.test(s) && ++k === f.k) { const q = { ...r, text: '' }; out.push({ ...q, xml: '<w:fldChar w:fldCharType="begin"/>' }, { ...q, xml: '<w:instrText xml:space="preserve"> PAGE </w:instrText>' }, { ...q, xml: '<w:fldChar w:fldCharType="separate"/>' }, { ...q, xml: `<w:t>${s}</w:t>` }, { ...q, xml: '<w:fldChar w:fldCharType="end"/>' }); } else out.push({ ...r, text: s }); } return out;
}
const thick = r => { const h = Math.max(.4, r.w) / 2; return r.h ? { x0: r.a, x1: r.b, y0: r.p - h, y1: r.p + h } : { x0: r.p - h, x1: r.p + h, y0: r.a, y1: r.b }; };

Word.readPage = (pdf, num, letters) => readPage(pdf, num, letters, true); Word.kind = n => kinds.get(n);
Word.build = async (bytes, title, tell = () => {}) => {
  ids = 1; media = []; families.clear(); const task = pdfjsLib.getDocument({ data: bytes.slice(), worker: await pdfWorker(), BinaryDataFactory: Embedded, useWorkerFetch: false, disableWorkerRendering: true, isEvalSupported: false, fontExtraProperties: true }), pdf = await task.promise;
  try {
    const pages = [], N = pdf.numPages; for (let i = 1; i <= N; i++) { tell(i - 1, N * 2); const p = await readPage(pdf, i); pages.push(p); }
    fitWidths(pages); for (const p of pages) {
      p.segs = []; p.tables = []; p.figs = []; if (p.scan) continue; p.figs = figures(p); p.rules = mergeRules(p.rules); p.tables = findTables(p);
      for (const t of p.tables) for (const c of t.cells) { const f = p.fills.findLast(f => inside(c, f, 3) && area(f) < area(t) * 1.15); if (f) { if (f.color !== '#ffffff') c.shade = f.color; f.cell = true; } } p.fills = p.fills.filter(f => !f.cell && !p.tables.some(t => t.cells.some(c => inside(f, c, 2) && area(f) > area(c) * .8 && (c.shade = f.color))));
      p.segs = segments(p, p.tables); for (const t of p.tables) { p.segs = p.segs.filter(s => { const mx = Math.min((s.x0 + s.x1) / 2, s.x0 + 12), c = t.cells.find(c => mx >= c.x0 - 2 && mx <= c.x1 + 2 && s.y - s.size * .3 >= c.y0 - 1 && s.y - s.size * .3 <= c.y1 + 1); c?.segs.push(s); return !c; }); }
    }
    vocab = new Set(pages.flatMap(p => p.runs.flatMap(r => wordsOf(r.text)))); const rep = repeated(pages.filter(p => !p.scan).length === N ? pages : []), body = pages.filter(p => !p.scan), items = p => [...p.segs, ...p.tables];
    // Márgenes del cuerpo, comunes a páginas del mismo tamaño
    const margins = new Map(), key = p => Math.round(p.W) + 'x' + Math.round(p.H); for (const p of pages) { const same = body.filter(q => key(q) === key(p)).flatMap(items), k = key(p); if (margins.has(k)) continue; const footTop = rep.foot.length ? Math.min(...rep.foot.map(q => q.y0)) - 2 : null;
      const l = same.length ? Math.max(0, Math.min(...same.map(q => q.x0))) : 36, r = same.length ? Math.min(p.W, Math.max(...same.map(q => q.x1))) : p.W - 36, t = same.length ? Math.max(0, Math.min(...same.map(q => q.y0)) - 3) : 36, bot = same.length ? Math.max(...same.map(q => q.y1)) : p.H - 36; margins.set(k, { l, r, t, b: Math.max(0, footTop && footTop > bot ? p.H - footTop : (p.H - bot) * .2), W: p.W, H: p.H }); }
    const sizes = body.flatMap(p => p.segs), bodySize = mode(sizes.map(s => s.size), v => sizes.filter(s => s.size === v).reduce((n, s) => n + s.text.length, 0) / Math.max(1, sizes.filter(s => s.size === v).length)) || 11, heads = [...new Set(sizes.filter(s => s.size >= bodySize * 1.15 && s.text.length > 2).map(s => s.size))].sort((a, b) => b - a).slice(0, 4);
    const level = b => b.text.length < 140 && b.lines.length < 4 && heads.includes(b.size) ? heads.indexOf(b.size) + 1 : 0;
    const doc = new Part(), sections = []; let sec = null; const open = (m, cols, type) => { if (sec) sections.push(sec); sec = { m, cols, type, parts: [] }; }; let stats = { scans: 0, tables: 0, pics: 0 };
    const ref = 1, headCrops = rep.head.concat(rep.foot).filter(q => !q.t && !q.rule); 
    for (const [i, p] of pages.entries()) {
      tell(N + i, N * 2); await tick(); const m = M = margins.get(key(p)); let fresh = !sec || sec.m !== m || sec.cols; if (fresh) open(m, null, sec ? 'nextPage' : null); const brk = i > 0 && !fresh; let pre = '';
      if (p.scan) { stats.scans++; const im = await crop(await paint(p, true), { x0: 0, y0: 0, x1: p.W, y1: p.H }); if (im) pre = `<w:r>${doc.picXml(im, { x0: 0, y0: 0, x1: p.W, y1: p.H })}</w:r>`; sec.parts.push(...doc.flow([], m.l, m.r, m.t, { brk, pre }).parts); p.page.cleanup(); continue; }
      const need = p.pics.length || p.figs.length || (i === ref && headCrops.length), bare = need ? await paint(p, false) : null;
      if (i === ref) for (const q of headCrops) q.im = await crop(bare, q);
      const flowPics = []; const pics = []; for (const q of p.pics) { if (p.figs.some(f => inside(q, f, 2)) || pics.some(o => inside(q, o, .5))) continue; if (Math.min(q.x1 - q.x0, q.y1 - q.y0) < 1) continue; pics.push(q); }
      for (const q of [...pics, ...p.figs]) { const im = await crop(bare, p.figs.includes(q) ? { x0: q.x0 - 1.5, y0: q.y0 - 1.5, x1: q.x1 + 1.5, y1: q.y1 + 1.5 } : q); if (!im) continue; stats.pics++; const b = im.box, alone = b.x0 >= m.l - 40 && b.x1 <= m.r + 40 && b.y0 >= m.t - 6 && b.y1 - b.y0 > 14 && ![...items(p), ...pics.filter(o => o !== q), ...p.figs.filter(o => o !== q)].some(o => Math.min(o.y1, b.y1) - Math.max(o.y0, b.y0) > 2) && !p.fills.some(f => touch(f, b, 0)); if (alone) flowPics.push({ t: 'pic', im, ...b }); else pre += `<w:r>${doc.picXml(im, b)}</w:r>`; }
      pre = p.fills.map(f => doc.shape(f, f.color)).join('') + pre + p.rules.filter(r => r.color !== '#ffffff').map(r => doc.shape(thick(r), r.color)).join(''); stats.tables += p.tables.length;
      let y = m.t, first = true; const blocks = layout([...items(p), ...flowPics], m.l, m.r); let buf = []; const put = (last) => { if (!buf.length && !(first && (pre || brk || last))) return; const f = doc.flow(buf, m.l, m.r, y, { brk: first && brk, pre: first ? pre : '', level }); sec.parts.push(...f.parts); y = f.y; first = false; buf = []; };
      for (const b of blocks) { if (b.t !== 'cols') { buf.push(b); continue; } put(); const atTop = first; const top = b.y0; if (!atTop) { if (top - y > 2) sec.parts.push(doc.para({ line: top - y, exact: true, body: '<w:r><w:rPr><w:sz w:val="2"/></w:rPr></w:r>' })); } else if (pre || brk || top - y > 2) { sec.parts.push(doc.para({ brk, pre, line: Math.max(1, top - y), exact: true })); } first = false; open(m, b.cols.map(c => ({ x0: c.x0, x1: c.x1 })), 'continuous');
        b.cols.forEach((c, n) => { const f = doc.flow(c.blocks, c.x0, c.x1, top - 1, { level, pre: n ? '<w:r><w:br w:type="column"/></w:r>' : '' }); sec.parts.push(...f.parts); }); y = b.y1; open(m, null, 'continuous'); }
      put(true); p.page.cleanup();
    }
    sections.push(sec);
    // Encabezado y pie
    const extra = [], refs = []; for (const [zone, tag] of [['head', 'hdr'], ['foot', 'ftr']]) { const list = rep[zone]; if (!list.length) continue; const part = new Part(), m = margins.get(key(pages[0])), top = Math.min(...list.map(q => q.y0)); let pre = ''; for (const q of list) if (q.rule) pre += part.shape(thick(q.rule), q.rule.color); else if (!q.t && q.im) pre += `<w:r>${part.picXml(q.im, q.im.box)}</w:r>`; const segs = list.filter(q => q.t); const f = part.flow(layout(segs, m.l, m.r), m.l, m.r, zone === 'head' ? top : segs.length ? Math.min(...segs.map(s => s.y - s.size)) : top, { pre }); const name = zone === 'head' ? 'header1.xml' : 'footer1.xml'; extra.push({ name, part, xml: `${XML}<w:${tag} ${NS} mc:Ignorable="">${f.parts.join('')}</w:${tag}>`.replace(' mc:Ignorable=""', '') }); const id = doc.rel(zone === 'head' ? 'header' : 'footer', name); refs.push(`<w:${zone === 'head' ? 'header' : 'footer'}Reference w:type="default" r:id="${id}"/>`); rep[zone + 'Dist'] = zone === 'head' ? top : pages[0].H - Math.max(...list.map(q => q.y1)); }
    const start = [...rep.head, ...rep.foot].find(q => q.field)?.field.start;
    const sect = (s, i) => `<w:sectPr>${i ? '' : refs.join('')}${s.type ? `<w:type w:val="${s.type}"/>` : ''}<w:pgSz w:w="${tw(s.m.W)}" w:h="${tw(s.m.H)}"${s.m.W > s.m.H ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="${tw(s.m.t)}" w:right="${tw(s.m.W - s.m.r)}" w:bottom="${tw(s.m.b)}" w:left="${tw(s.m.l)}" w:header="${tw(rep.headDist ?? 0)}" w:footer="${tw(rep.footDist ?? 0)}" w:gutter="0"/>${!i && start !== undefined && start !== 1 ? `<w:pgNumType w:start="${start}"/>` : ''}${s.cols ? `<w:cols w:num="${s.cols.length}" w:equalWidth="0">${s.cols.map((c, k) => `<w:col w:w="${tw(c.x1 - c.x0)}"${s.cols[k + 1] ? ` w:space="${tw(s.cols[k + 1].x0 - c.x1)}"` : ''}/>`).join('')}</w:cols>` : ''}${!i && !rep.first && refs.length ? '<w:titlePg/>' : ''}</w:sectPr>`;
    const live = sections.filter((s, i) => s.parts.length || i === 0); // la sección que cierra lleva el tipo de la primera con contenido
    let xml = ''; live.forEach((s, i) => { if (i === live.length - 1) xml += s.parts.join('') + sect(s, i); else { const z = s.parts.at(-1) || ''; const k = z.lastIndexOf('</w:pPr>'), solo = z.startsWith('<w:p>') && k > 0 && z.includes('<w:t '); xml += solo ? s.parts.slice(0, -1).join('') + z.replace('</w:pPr>', sect(s, i) + '</w:pPr>') : s.parts.join('') + `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>${sect(s, i)}</w:pPr></w:p>`; } });
    doc.rel('styles', 'styles.xml'); doc.rel('settings', 'settings.xml'); doc.rel('fontTable', 'fontTable.xml'); const enc = s => new TextEncoder().encode(s), base = mode(sizes.flatMap(s => s.runs.map(r => r.font))) || 'Arial', lang = 'es-CL', files = [];
    const types = `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/word/fontTable.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${extra.map(e => `<Override PartName="/word/${e.name}" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${e.name.startsWith('h') ? 'header' : 'footer'}+xml"/>`).join('')}</Types>`;
    files.push(['[Content_Types].xml', enc(types)], ['_rels/.rels', enc(`${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`)], ['word/document.xml', enc(`${XML}<w:document ${NS}><w:body>${xml}</w:body></w:document>`)], ['word/_rels/document.xml.rels', enc(doc.relsXml())],
      ['word/styles.xml', enc(`${XML}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${esc(base)}" w:hAnsi="${esc(base)}" w:cs="${esc(base)}"/><w:sz w:val="${Math.round(bodySize * 2)}"/><w:lang w:val="${lang}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:widowControl w:val="0"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>`)], ['word/settings.xml', enc(`${XML}<w:settings ${NS}><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`)],
      ['word/fontTable.xml', enc(`${XML}<w:fonts ${NS}>${[...families].map(([n, k]) => `<w:font w:name="${esc(n)}"><w:altName w:val="${{ roman: 'Times New Roman', modern: 'Courier New', swiss: 'Arial' }[k]}"/><w:family w:val="${k}"/></w:font>`).join('')}</w:fonts>`)],
      ['docProps/core.xml', enc(`${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(title)}</dc:title></cp:coreProperties>`)]);
    for (const e of extra) files.push(['word/' + e.name, enc(e.xml)], [`word/_rels/${e.name}.rels`, enc(e.part.relsXml())]); for (const f of media) files.push(['word/media/' + f.name, f.data]);
    return { data: zip(files), ...stats, ocr: pages.filter(p => p.ocr).length, pages: N };
  } finally { task.destroy(); }
};
}
async function saveWord() {
  if (!doc.pages.length || !$('busy').hidden) return;
  const r = await guarded('Preparando el documento', async () => { const pdf = await buildPdf(doc.pages, { flatten: true }); return Word.build(pdf, docName, (i, n) => busy('Convirtiendo a Word', i, n)); }, 'No pude convertir este PDF a Word. Tu documento sigue en pantalla.'); if (!r) return;
  if (await deliver(docName + '.docx', r.data)) toast((oldPassword() ? 'Ojo: el Word no lleva la contraseña del PDF. ' : '') + (r.scans ? (r.scans === r.pages ? 'Este PDF es escaneado y quedó como imagen. Usa Más, Reconocer texto, y conviértelo de nuevo.' : `Word guardado. ${r.scans} ${r.scans === 1 ? 'página escaneada quedó' : 'páginas escaneadas quedaron'} como imagen.`) : r.ocr ? 'Word guardado con el texto reconocido. Compáralo con el original: el reconocimiento puede equivocarse en letras o números.' : 'Word guardado. Revísalo: el formato puede variar un poco respecto del PDF.'), 8000);
}
