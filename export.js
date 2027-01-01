/* Escritura del PDF final con pdf-lib. */
const N = s => PDFLib.PDFName.of(s);

async function libDoc(src, flatten) {
  const L = PDFLib, d = await L.PDFDocument.load(src.bytes, { password: src.password ?? '', updateMetadata: false, throwOnInvalidObject: false }).catch(e => { if (src.password === undefined) return L.PDFDocument.load(src.bytes, { updateMetadata: false }); throw e; });
  fillForm(d, doc.forms[src.id]);
  if (flatten && d.catalog.get(N('AcroForm'))) { try { d.getForm().flatten(); } catch (e) { console.warn('No se pudo aplanar el formulario', e); } }
  return d;
}
const numsOf = a => a instanceof PDFLib.PDFArray ? a.asArray().map((_, i) => a.lookup(i)?.asNumber?.() ?? NaN) : [], rectOf = dict => { const [x1, y1, x2, y2] = numsOf(dict.lookup(N('Rect'))); return [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)]; };
/* El dibujo de un campo, listo para pasarlo a la hoja. null: no tiene; '': casilla sin nada que dibujar */
function faceOf(d, page, dict) {
  const L = PDFLib, [x, y, x2, y2] = rectOf(dict), w = x2 - x, h = y2 - y; let ref = dict.lookup(N('AP'))?.get?.(N('N')), ap = d.context.lookup(ref); if (ap instanceof L.PDFDict) { const on = dict.lookup(N('AS')) || N('Off'); ref = ap.get(on); ap = d.context.lookup(ref); if (!ap && on === N('Off')) return ''; }
  if (!ap?.dict || !(ref instanceof L.PDFRef)) return null;
  const bb = numsOf(ap.dict.lookup(N('BBox'))), m = numsOf(ap.dict.lookup(N('Matrix'))), M = m.length === 6 ? m : [1, 0, 0, 1, 0, 0], q = bb.length === 4 ? [[0, 1], [2, 1], [0, 3], [2, 3]].map(([i, j]) => apply(M, bb[i], bb[j])) : [[0, 0], [w, h]], X = q.map(p => p[0]), Y = q.map(p => p[1]), l = Math.min(...X), b = Math.min(...Y), W = Math.max(...X) - l, H = Math.max(...Y) - b; if (!(W > 0 && H > 0)) return '';
  ap.dict.set(N('Type'), N('XObject')); ap.dict.set(N('Subtype'), N('Form')); return () => { const k = page.node.newXObject('Campo', ref); page.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(w / W, 0, 0, h / H, x - l * w / W, y - b * h / H), L.drawObject(k), L.popGraphicsState()); };
}
/* Lo puesto encima de un campo (texto, firma, visto, imagen…) va en la hoja, y los visores dibujan los campos sobre la hoja: lo taparían. Esos campos pasan a ser
   parte de la hoja, debajo de lo agregado. Si el PDF se va a seguir editando quedan anotados en la hoja (OKPDFcampos) y vuelven al abrirlo aquí */
const HELD = 'OKPDFcampos';
function crosses(it, [x0, y0, x1, y1]) {
  const into = (x, y) => x > x0 + 1 && x < x1 - 1 && y > y0 + 1 && y < y1 - 1, over = (...b) => { const q = quadBox(it.m, ...b); return Math.min(q[2], x1) - Math.max(q[0], x0) > 1 && Math.min(q[3], y1) - Math.max(q[1], y0) > 1; };
  if (it.fix || it.t === 'note' || it.t === 'redact' || it.t === 'text' && !it.text.trim()) return false; if (it.t === 'hl') return it.rects.some(r => over(...r)); if (it.t === 'text' || it.t === 'img' || it.t === 'stamp') return over(...bounds(it));
  let p = null, first = null; for (const [c, ...n] of pathOf(it)) { const q = c === 'Z' ? first : apply(it.m, n.at(-2), n.at(-1)); if (c === 'M') first = q; else if (p) { const k = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 2) || 1; for (let i = 0; i <= k; i++) if (into(p[0] + (q[0] - p[0]) * i / k, p[1] + (q[1] - p[1]) * i / k)) return true; } p = q; } return false;
}
function underlay(d, page, items, drop, bare) {
  const an = page.node.Annots(), held = new Set(); if (!an) return;
  for (let k = 0; k < an.size(); k++) try {
    const ref = an.get(k), a = an.lookup(k), F = a?.lookup?.(N('F'))?.asNumber?.() || 0; if (!(ref instanceof PDFLib.PDFRef) || a?.lookup(N('Subtype')) !== N('Widget') || F & 2 || F & 32) continue; const box = rectOf(a); if (!items.some(i => crosses(i, box))) continue;
    const go = bare ? null : faceOf(d, page, a), up = a.lookup(N('Parent')), full = a.get(N('V')) || up?.get?.(N('V')); if (!go && go !== '' && full || full && a.lookup(N('FT')) === N('Sig')) continue; go && go(); held.add(ref);
  } catch (e) { console.warn('Campo debajo de algo agregado', e); }
  if (!held.size) return; for (let k = an.size() - 1; k >= 0; k--) if (held.has(an.get(k))) an.remove(k); if (drop) dropFields(d, held, new Set()); else page.node.set(N(HELD), d.context.obj([...held]));
}
/* drop: el archivo sale para otra persona y esos campos no vuelven */
function giveBack(d, page, drop) {
  const h = page.node.lookup(N(HELD)); page.node.delete(N(HELD)); if (!(h instanceof PDFLib.PDFArray)) return; if (drop) return dropFields(d, new Set(h.asArray()), new Set()); for (const r of h.asArray()) if (d.context.lookup(r)) page.node.addAnnot(r);
}
/* Lo que se envía lleva lo escrito en el formulario como parte de la hoja: WhatsApp y varias vistas previas no dibujan los campos, y quien recibe los vería vacíos.
   Los campos sin llenar siguen siendo campos. Cada uno por su cuenta: si uno falla, queda como estaba */
async function pressForm(d) {
  const L = PDFLib; if (!d.catalog.get(N('AcroForm'))) return false; const form = d.getForm(), home = new Map(); let n = 0;
  for (const page of d.getPages()) { const an = page.node.Annots(); if (an) for (let k = 0; k < an.size(); k++) home.set(an.lookup(k), page); }
  const text = v => v instanceof L.PDFArray ? v.asArray().map((_, i) => text(v.lookup(i))).join('\n') : v instanceof L.PDFName ? v.decodeText() : v?.decodeText?.() ?? '';
  for (const f of form.getFields()) try {
    const a = f.acroField, type = a.getInheritableAttribute(N('FT')), v = a.getInheritableAttribute(N('V')), val = text(v instanceof L.PDFRef ? d.context.lookup(v) : v), box = type === N('Btn'); if (type === N('Sig') || !val.trim() || box && val === 'Off') continue;
    const draw = [];
    for (const { dict } of a.getWidgets()) {
      const page = home.get(dict), F = dict.lookup(N('F'))?.asNumber?.() || 0; if (!page || F & 2 || F & 32) continue; // ocultos
      const [x, y, x2, y2] = rectOf(dict), w = x2 - x, h = y2 - y; if (!(w > 0 && h > 0)) continue;
      const face = faceOf(d, page, dict); if (face === '') continue;
      if (face) { draw.push(face);
      } else { // letras fuera de la fuente del campo: el lector tendría que dibujarlas
        const flags = a.getInheritableAttribute(N('Ff'))?.asNumber?.() || 0; if (box || flags & 8192) throw Error('sin aspecto'); const many = !!(flags & 4096) && type === N('Tx'), it = { t: 'text', text: val, font: 'Helvetica', size: many ? 11 : Math.max(5, Math.min(h * .6, 12)), color: '#000000', m: [1, 0, 0, -1, x + 2, y + h - 2] }; if (many) it.max = w - 4;
        const [, , tw, th] = bounds(it), k = Math.min(1, (w - 4) / tw, (h - 2) / th); it.m = [k, 0, 0, -k, x + 2, many ? y + h - 2 : y + (h + th * k) / 2]; draw.push(() => paintOn(d, page, [it], {}));
      }
    }
    if (!draw.length) continue; for (const go of draw) await go(); form.removeField(f); n++;
  } catch (e) { console.warn('Campo sin fijar', e); }
  return n > 0;
}
function fillForm(d, vals) {
  if (!vals || !Object.keys(vals).length || !d.catalog.get(N('AcroForm'))) return;
  const L = PDFLib, form = d.getForm(); let font, need = false;
  for (const [name, { t, v, w = '' }] of Object.entries(vals)) {
    let f; try { f = form.getField(name); } catch { continue; }
    const a = f.acroField;
    if (t === 'b') {                                   // casillas y opciones: valor + estado visible de cada widget
const states = w => w?.lookup(N('AP'))?.lookup?.(N('N')), [, num, gen] = w.match(/^(\d+)R(\d*)/) || [], hit = num && d.context.lookup(L.PDFRef.of(+num, +gen || 0));
      const on = v !== 'Off' && hit instanceof L.PDFDict && states(hit)?.keys?.().find(k => k !== N('Off')) || N('Off');
      for (const x of a.getWidgets()) x.dict.set(N('AS'), states(x.dict)?.has?.(on) ? on : N('Off'));
      a.dict.set(N('V'), on); continue;
    }
    try {
      if (!Metrics.latin([].concat(v).join(''))) throw Error('fuera de Windows-1252');
      if (t === 't') f.setText(v || undefined); else v.length ? f.select(v) : f.clear();
      f.updateAppearances(font ??= form.getDefaultFont());
    } catch (e) {                                      // caracteres fuera de la fuente: el lector dibuja el campo
      console.warn(name, e); need = true;
      a.dict.set(N('V'), t === 't' ? L.PDFHexString.fromText(v) : v.length === 1 ? L.PDFHexString.fromText(v[0]) : d.context.obj(v.map(s => L.PDFHexString.fromText(s))));
      for (const w of a.getWidgets()) w.dict.delete(N('AP'));
    }
  }
  if (need) form.acroForm.dict.set(N('NeedAppearances'), L.PDFBool.True);
}

/* Un PDF guardado aquí se puede seguir editando: lo agregado va en un flujo aparte, marcado /OKPDF, junto
   con su descripción. Al abrirlo se quita ese flujo y los elementos vuelven a ser elementos. */
const Reedit = {
  tag(d, page, items, before, cache) {
    const L = PDFLib, c = d.context, pics = c.obj({}), res = [];
    for (const it of items) if (it.pic) pics.set(N(it.pic), cache['pic:' + it.pic] ??= c.register(c.stream(b64bytes(pictures[it.pic].split(',')[1]), { Mime: L.PDFHexString.fromText(pictures[it.pic].slice(5).split(';')[0]) })));
    for (const k of ['Font', 'XObject', 'ExtGState']) for (const n of page.node.Resources().lookup(N(k)).keys()) if (!before.has(k + n)) res.push(k, n.decodeText());
    const data = c.register(c.flateStream(new TextEncoder().encode(JSON.stringify({ v: 1, items, res, marks: { num: doc.num, mark: doc.mark } })), { Pics: pics }));
    page.getContentStream().dict.set(N('OKPDF'), data);
  },
  names(page) { const r = page.node.normalizedEntries(), s = new Set(); for (const k of ['Font', 'XObject', 'ExtGState']) for (const n of r[k].keys()) s.add(k + n); return s; },
  async unpack(src) {
    const L = PDFLib; let hit = false; for (let i = 0; !hit && i < src.bytes.length; i += 1 << 20) hit = new TextDecoder('latin1').decode(src.bytes.subarray(i, i + (1 << 20) + 8)).includes('/OKPDF'); if (!hit) return;
    try {
      const d = await L.PDFDocument.load(src.bytes, { password: src.password ?? '', updateMetadata: false, throwOnInvalidObject: false }).catch(e => { if (src.password === undefined) return L.PDFDocument.load(src.bytes, { updateMetadata: false }); throw e; }), all = d.getPages(), out = [], add = {}; let marks;
      all.forEach((page, i) => {
        const list = page.node.Contents(); if (!(list instanceof L.PDFArray)) return;
        for (let k = list.size() - 1; k >= 0; k--) {
          const s = list.lookup(k), data = s?.dict?.lookup(N('OKPDF')); if (!data?.dict) continue; const j = JSON.parse(new TextDecoder().decode(L.decodePDFRawStream(data).decode())); if (j.v !== 1) continue;
          const pics = data.dict.lookup(N('Pics')); for (const id of pics?.keys?.() || []) { const p = pics.lookup(id), mime = p.dict.lookup(N('Mime')).decodeText(); if (!/^image\/(png|jpeg)$/.test(mime)) throw Error('imagen'); add[id.decodeText()] = `data:${mime};base64,` + b64(p.contents); }
          list.remove(k); (out[i] ??= []).unshift(...j.items.map(it => ({ ...it, id: uid() }))); marks = j.marks; const res = page.node.Resources(); for (let q = 0; q < j.res.length; q += 2) res?.lookup(N(j.res[q]))?.delete?.(N(j.res[q + 1]));
        }
        giveBack(d, page); const an = page.node.Annots(); if (an) for (let k = an.size() - 1; k >= 0; k--) if (an.lookup(k)?.get?.(N('OKPDF'))) an.remove(k);
      });
      if (!out.length) return; sweep(d, new Set(all.map(p => p.ref))); await swapSource(src, await d.save({ rewrite: true, updateFieldAppearances: false, addDefaultPage: false }));
      Object.assign(pictures, add); src.items = out; src.marks = marks || {};
    } catch (e) { console.warn('No se pudo recuperar lo editable', e); }
  }
};
/* Un archivo que sale de OKPDF para otra persona va sin los datos para seguir editándolo, que pueden traer de versiones antiguas el texto original de una corrección */
Reedit.seal = async bytes => {
  const text = (t, b) => { for (let i = 0; i < b.length; i += 1 << 20) if (new TextDecoder('latin1').decode(b.subarray(i, i + (1 << 20) + 8)).includes(t)) return true; }; if (text('/Encrypt', bytes)) return bytes; // uno con contraseña sale tal como se guardó
  const mine = text('/OKPDF', bytes), L = PDFLib; let d; try { d = await L.PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: false }); if (!mine && (!d.catalog.get(N('AcroForm')) || signed(d) || !await pressForm(d))) return bytes; } catch (e) { if (mine) throw e; console.warn(e); return bytes; }
  const pages = d.getPages(); if (mine) await pressForm(d);
  for (const page of pages) { const c = page.node.Contents();
    if (mine && page.node.get(N(HELD))) giveBack(d, page, true); else if (mine && c instanceof L.PDFArray) for (let k = 0; k < c.size(); k++) { const s = c.lookup(k)?.dict?.lookup(N('OKPDF')); if (s?.dict) try { underlay(d, page, JSON.parse(new TextDecoder().decode(L.decodePDFRawStream(s).decode())).items, true, true); } catch (e) { console.warn(e); } } // guardado antes de 1.24.5: el campo vacío taparía lo de encima
 for (const s of c instanceof L.PDFArray ? c.asArray().map(r => d.context.lookup(r)) : [c]) s?.dict?.delete(N('OKPDF')); const an = page.node.Annots(); if (an) for (let k = an.size() - 1; k >= 0; k--) if (an.lookup(k)?.get?.(N('OKPDF'))) an.remove(k); }
  await d.flush(); sweep(d, new Set(pages.map(p => p.ref))); return d.save({ rewrite: true, updateFieldAppearances: false, addDefaultPage: false });
};
const signed = d => d.getForm().getFields().some(f => f.acroField.getInheritableAttribute(N('FT')) === N('Sig') && f.acroField.getInheritableAttribute(N('V'))); // cambiarlo anularía la firma electrónica
const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 32766) s += btoa(String.fromCharCode(...u.subarray(i, i + 32766))); return s; };

async function drawItemsOn(d, page, items, cache, fixed) {
  const before = Reedit.names(page), kept = [];
  page.getContentStream(); underlay(d, page, items, fixed || items.some(i => i.t === 'redact'));
  for (const it of items) {
    if (it.t === 'redact') continue; let k = it;
    if (it.fix) { // el fondo tapa además subrayados y, si es escaneado, la imagen de las letras
      const [x, y, w, h] = it.fix.box, L = PDFLib; page.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(...it.fix.m)); page.drawRectangle({ x, y, width: w, height: h, color: rgbOf(it.fix.bg) }); page.pushOperators(L.popGraphicsState());
      const out = it.fix.gone || it.fix.out; if (!out) Fix.left++;
      // El texto original (was) nunca va en el archivo: quedaría escondido, pero legible
      k = { ...it, fix: { ...it.fix, ops: it.fix.gone ? [] : it.fix.ops, gone: undefined, was: undefined, look: undefined, ...(out && { out: true }) } };
    }
    kept.push(k);
  }
  await paintOn(d, page, items.filter(i => i.t !== 'redact' && !(i.fix && !i.text)), cache);
  if (!fixed) for (const it of items) if (it.t === 'note') { const [x, y] = apply(it.m, 0, 0), [u, v] = apply(it.m, it.w, it.h), c = d.context; page.node.addAnnot(c.register(c.obj({ Type: 'Annot', Subtype: 'Text', Rect: [Math.min(x, u), Math.min(y, v), Math.max(x, u), Math.max(y, v)], Contents: PDFLib.PDFHexString.fromText(it.text), T: PDFLib.PDFHexString.fromText('OKPDF'), M: PDFLib.PDFString.fromDate(new Date(it.at || Date.now())), Name: 'Comment', C: [1, .85, .29], F: 28, OKPDF: true }))); }
  if (!fixed && kept.length) { await d.flush(); Reedit.tag(d, page, kept, before, cache); }
}
const rgbOf = c => PDFLib.rgb(...[1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255));
async function paintOn(d, page, items, cache) {
  const L = PDFLib, col = rgbOf, line = async (it, l, x, y) => { const k = Metrics.key(it), font = cache[k] ??= await d.embedFont(L.StandardFonts[k]); page.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(1, 0, 0, -1, 0, y)); page.drawText(l, { x, y: 0, size: it.size, font, color: col(it.color), opacity: it.op }); page.pushOperators(L.popGraphicsState()); };
  for (const it of items) {
    if (it.t === 'note') continue;
    page.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(...it.m));
    const image = async (url, w, h) => { const im = cache[url] ??= await (url.startsWith('data:image/jpeg') ? d.embedJpg(url) : d.embedPng(url)); page.pushOperators(L.concatTransformationMatrix(1, 0, 0, -1, 0, h)); page.drawImage(im, { x: 0, y: 0, width: w, height: h }); };
    if (it.t === 'img') await image(pictures[it.pic], it.w, it.h);
    else if (it.t === 'hl') for (const [x, y, w, h] of it.rects) page.drawRectangle({ x, y, width: w, height: h, color: col(it.color), blendMode: L.BlendMode.Multiply });
    else if (it.t === 'text') {
      if (Metrics.std(it)) {
        for (const [i, l] of wrap(it).entries()) if (l) await line(it, l, 0, (i + .5) * it.size * LEAD + it.size * .34);
      } else {                                         // emojis u otros alfabetos: van como imagen nítida
        const [, , w, h] = bounds(it), z = 4, c = el('canvas', { width: Math.ceil(w * z) + 8, height: Math.ceil(h * z) + 8 }), x = c.getContext('2d'); x.scale(z, z); x.globalAlpha = it.op || 1; x.font = Metrics.css(it); x.fillStyle = it.color; wrap(it).forEach((l, i) => x.fillText(l, 0, (i + .5) * it.size * LEAD + it.size * .34)); await image(c.toDataURL('image/png'), c.width / z, c.height / z);
      }
    } else if (it.t === 'stamp') {
      page.pushOperators(L.setStrokingColor(col(it.color)), L.setLineWidth(it.h * .055), ...pathOf(it).map(([c, ...n]) => c === 'M' ? L.moveTo(...n) : c === 'L' ? L.lineTo(...n) : L.closePath()), L.stroke());
      for (const r of stampRows(it)) if (Metrics.latin(r.text)) await line({ ...r, color: it.color }, r.text, r.x, r.y);
    } else {
      const ops = [L.setStrokingColor(col(it.color)), L.setLineWidth(it.lw), L.setLineCap(L.LineCapStyle.Round), L.setLineJoin(it.t === 'rect' ? L.LineJoinStyle.Miter : L.LineJoinStyle.Round)];
      for (const [c, ...n] of pathOf(it)) ops.push(c === 'M' ? L.moveTo(...n) : c === 'L' ? L.lineTo(...n) : c === 'C' ? L.appendBezierCurve(...n) : L.closePath());
      page.pushOperators(...ops, L.stroke());
    }
    page.pushOperators(L.popGraphicsState());
  }
}

/* El archivo que aporta más páginas se edita en su lugar (conserva formulario, marcadores y metadatos);
   las demás páginas se copian con su formulario ya fijado. */
async function buildPdf(pages, { extract = false, flatten = false, fixed = flatten, password, dpi } = {}) {
  Fix.left = 0; const L = PDFLib, count = {}; for (const p of pages) count[p.src] = (count[p.src] || 0) + 1;
  const baseId = Object.keys(count).sort((a, b) => count[b] - count[a])[0], base = await libDoc(sources.get(baseId), flatten), orig = (fixed && !flatten && await pressForm(base), base.getPages()), used = new Set(), flat = {}, cache = {}, out = [];
  for (let p of pages) {
    let page;
    if (p.src === baseId && !used.has(p.i)) { used.add(p.i); page = orig[p.i]; }
    else { const from = flat[p.src] ??= await libDoc(sources.get(p.src), true); [page] = await base.copyPages(from, [p.i]); }
    if (p.rot) page.setRotation(L.degrees((((page.getRotation().angle + p.rot) % 360) + 360) % 360));
    const fixes = p.items.filter(i => i.fix?.ops.length); if (fixes.length) { const gone = Fix.remove(base, page, fixes); p = { ...p, items: p.items.map(i => i.fix ? { ...i, fix: { ...i.fix, gone } } : i) }; }
    if (p.items.length) await drawItemsOn(base, page, p.items, cache, fixed);
    out.push(page);
  }
  const removed = orig.filter((_, i) => !used.has(i)), same = !removed.length && out.length === orig.length && out.every((p, i) => p === orig[i]);
  if (!same) {
    for (const p of out) for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) if (!p.node.get(N(k))) { const v = p.node.getInheritableAttribute(N(k)); if (v) p.node.set(N(k), v); }
    const rootRef = base.catalog.get(N('Pages')), root = base.catalog.lookup(N('Pages')); for (const k of ['Resources', 'MediaBox', 'CropBox', 'Rotate']) root.delete(N(k));
    root.set(N('Kids'), base.context.obj(out.map(p => p.ref))); root.set(N('Count'), base.context.obj(out.length)); for (const p of out) p.node.set(N('Parent'), rootRef);
  }
  await base.flush();
  if (removed.length) forget(base, removed);
  if (extract) for (const k of ['Outlines', 'Names', 'OpenAction', 'PageLabels']) base.catalog.delete(N(k));
  if (!same || pages.some(p => p.items.some(i => i.fix))) sweep(base, new Set(out.map(p => p.ref)));
  const write = x => x.save({ rewrite: true, updateFieldAppearances: false, addDefaultPage: false }), zones = new Map(); pages.forEach((p, i) => { const z = p.items.filter(k => k.t === 'redact'); if (z.length) zones.set(i, z); });
  let final = base; if (zones.size) final = await Redact.apply(await write(base), zones);
  if (dpi) await shrink(final, dpi);
  if (password) final.encrypt({ userPassword: password, ownerPassword: password, permissions: { printing: 'highResolution', modifying: true, copying: true, annotating: true, fillingForms: true, contentAccessibility: true, documentAssembly: true } });
  return write(final);
}
/* Baja el peso rehaciendo las imágenes. Solo cambia las que quedan bastante más livianas. */
async function shrink(d, dpi) {
  const L = PDFLib, c = d.context, side = Math.max(...d.getPages().map(p => Math.max(...Object.values(p.getSize())))) / 72 * dpi, n = v => v instanceof L.PDFNumber ? v.asNumber() : NaN;
  const list = c.enumerateIndirectObjects().filter(([, o]) => o instanceof L.PDFRawStream && o.dict.lookup(N('Subtype')) === N('Image') && o.contents.length > 12000), masks = new Set(list.map(([, o]) => o.dict.get(N('SMask'))).filter(Boolean));
  for (const [i, [ref, o]] of list.entries()) {
    busy('Bajando el peso de las imágenes', i, list.length); await tick();
    const D = o.dict, get = k => D.lookup(N(k)), W = n(get('Width')), H = n(get('Height')); if (masks.has(ref) || get('ImageMask') || get('Decode') || get('Mask') || n(get('BitsPerComponent')) !== 8) continue;
    let cs = get('ColorSpace'), ch = cs === N('DeviceRGB') ? 3 : cs === N('DeviceGray') ? 1 : 0; if (cs instanceof L.PDFArray) { const t = cs.lookup(0); ch = t === N('CalRGB') ? 3 : t === N('CalGray') ? 1 : t === N('ICCBased') ? n(cs.lookup(1).dict.lookup(N('N'))) : 0; } if (ch !== 1 && ch !== 3) continue;
    let f = get('Filter'); if (f instanceof L.PDFArray) f = f.size() === 1 ? f.lookup(0) : null; const k = Math.min(1, side / Math.max(W, H)), cv = el('canvas', { width: Math.max(1, Math.round(W * k)), height: Math.max(1, Math.round(H * k)) }), x = cv.getContext('2d'); x.imageSmoothingQuality = 'high';
    try {
      if (f === N('DCTDecode')) { const im = await createImageBitmap(new Blob([o.contents], { type: 'image/jpeg' }), { imageOrientation: 'none' }); if (im.width !== W || im.height !== H) continue; x.drawImage(im, 0, 0, cv.width, cv.height); im.close(); }
      else if (f === N('FlateDecode')) {
        const raw = unpredict(L.decodePDFRawStream(o).decode(), get('DecodeParms'), W, H, ch); if (!raw) continue; const px = new ImageData(W, H); for (let a = 0, b = 0; a < W * H * 4; a += 4, b += ch) { px.data[a] = raw[b]; px.data[a + 1] = raw[b + (ch > 1)]; px.data[a + 2] = raw[b + (ch > 1 ? 2 : 0)]; px.data[a + 3] = 255; }
        x.drawImage(await createImageBitmap(px), 0, 0, cv.width, cv.height);
      } else continue;
    } catch (e) { console.warn('imagen sin cambios', e); continue; }
    const data = new Uint8Array(await (await new Promise(r => cv.toBlob(r, 'image/jpeg', dpi > 120 ? .75 : .6))).arrayBuffer()); if (data.length > o.contents.length * .8) continue;
    const q = c.stream(data, { Type: 'XObject', Subtype: 'Image', Width: cv.width, Height: cv.height, BitsPerComponent: 8, ColorSpace: 'DeviceRGB', Filter: 'DCTDecode' }); for (const t of ['SMask', 'Intent', 'Interpolate', 'OC']) if (D.get(N(t))) q.dict.set(N(t), D.get(N(t))); c.assign(ref, q);
  }
}
function unpredict(raw, parms, W, H, ch) {
  const p = parms?.lookup?.(N('Predictor'))?.asNumber?.() || 1, row = W * ch; if (p === 1) return raw.length >= row * H ? raw : null; if (p < 10 || raw.length < (row + 1) * H) return null;
  const out = new Uint8Array(row * H); for (let y = 0; y < H; y++) { const t = raw[y * (row + 1)]; for (let i = 0; i < row; i++) { const v = raw[y * (row + 1) + 1 + i], a = i >= ch ? out[y * row + i - ch] : 0, b = y ? out[(y - 1) * row + i] : 0, c = y && i >= ch ? out[(y - 1) * row + i - ch] : 0; let q = 0; if (t === 1) q = a; else if (t === 2) q = b; else if (t === 3) q = (a + b) >> 1; else if (t === 4) { const e = a + b - c, f = Math.abs(e - a), g = Math.abs(e - b), h = Math.abs(e - c); q = f <= g && f <= h ? a : g <= h ? b : c; } out[y * row + i] = v + q; } } return out;
}
/* Lo eliminado debe desaparecer de verdad del archivo, no solo del índice */
function forget(d, removed) {
  const L = PDFLib, gone = new Set(removed.map(p => p.ref)), widgets = new Set();
  for (const p of removed) { const an = p.node.lookup(N('Annots')); if (an instanceof L.PDFArray) for (const r of an.asArray()) widgets.add(r); }
  dropFields(d, widgets, gone); d.catalog.delete(N('StructTreeRoot')); d.catalog.delete(N('MarkInfo')); d.catalog.delete(N('PageLabels'));
}
function dropFields(d, widgets, gone) {
  const L = PDFLib, form = d.catalog.lookup(N('AcroForm')), prune = arr => { for (let i = arr.size() - 1; i >= 0; i--) { const r = arr.get(i), f = arr.lookup(i); if (!(f instanceof L.PDFDict)) continue; const kids = f.lookup(N('Kids')); if (widgets.has(r) || gone.has(f.get(N('P')))) arr.remove(i); else if (kids instanceof L.PDFArray) { prune(kids); if (!kids.size()) arr.remove(i); } } };
  if (form instanceof L.PDFDict) { const f = form.lookup(N('Fields')); if (f instanceof L.PDFArray) prune(f); form.delete(N('XFA')); form.delete(N('CO')); }
}
function sweep(d, live) {
  const L = PDFLib, c = d.context, seen = new Set(), todo = [c.trailerInfo.Root, c.trailerInfo.Info, c.trailerInfo.ID, c.trailerInfo.Encrypt];
  while (todo.length) {
    const o = todo.pop(); if (!o || typeof o !== 'object') continue;
    if (o instanceof L.PDFRef) { if (seen.has(o)) continue; const t = c.lookup(o); if (t instanceof L.PDFDict && t.get(N('Type')) === N('Page') && !live.has(o)) continue; seen.add(o); todo.push(t); }
    else if (o instanceof L.PDFDict) todo.push(...o.values()); else if (o instanceof L.PDFArray) todo.push(...o.asArray()); else if (o.dict instanceof L.PDFDict) todo.push(...o.dict.values());
  }
  for (const [ref] of c.enumerateIndirectObjects()) if (!seen.has(ref)) c.delete(ref);
}

/* ---- Entrega ---- */
let downloads = null;                                   // disponible cuando corre como artifact en claude.ai
const inClaude = !!window.claude?.use;
if (inClaude) window.claude.use('downloads').then(d => downloads = d, () => {});
async function deliver(name, data) {
  name = name.replace(/[\\/:*?"<>|]+/g, '-'); const blob = new Blob([data], { type: name.endsWith('.zip') ? 'application/zip' : name.endsWith('.docx') ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/pdf' });
  if (inClaude) {
    if (!downloads) { toast('La descarga aún no está disponible en esta vista. Espera un momento y prueba de nuevo.', 7000); return false; }
    try { await downloads.save({ filename: name, data: blob }); return true; } catch (e) { toast(e.code === 'declined' ? 'Descarga cancelada' : 'No se pudo descargar aquí. Tus cambios siguen en pantalla.', 7000); console.warn(e); return false; }
  }
  const a = el('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
}
async function guarded(msg, fn, fail = 'No pude crear el PDF. Tus cambios siguen en pantalla.') { Items.endEdit(); busy(msg); await tick(); try { return await fn(); } catch (e) { console.error(e); toast(fail, 7000); } finally { busy(); } }
const oldPassword = (pages = doc.pages) => [...new Set(pages.map(p => p.src))].map(s => sources.get(s).password).find(Boolean);
const sizeOf = n => n > 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';
async function save({ copy = false, ...opts } = {}) {
  if (!doc.pages.length || !$('busy').hidden) return; Notes.close();
  const state = (Items.endEdit(), current), pw = 'password' in opts ? opts.password : oldPassword(), gone = doc.pages.reduce((n, p) => n + p.items.filter(i => i.t === 'redact').length, 0);
  const bytes = await guarded('Preparando tu PDF', () => buildPdf(doc.pages, { ...opts, password: pw })); if (!bytes) return;
  const tail = opts.dpi ? ' liviano' : ' editado', how = await deliver(docName + (docName.endsWith(tail) ? '' : tail) + '.pdf', bytes, { main: !copy }); if (!how) return; Reading.saved(bytes);
  const changed = state !== clean || opts.password || Shelf.items.some(x => x.edited && x.key === Shelf.now()?.key); clean = state; Store.saveState();
  // La lista del inicio se queda con lo guardado, no con el original: si después se abre o se envía desde ahí, sale con los cambios
  if (changed) await Shelf.saved(() => opts.dpi || opts.fixed && !pw ? buildPdf(doc.pages, { password: pw, fixed: !!pw && opts.fixed }) : bytes, !!pw);
  const was = [...new Set(doc.pages.map(p => p.src))].reduce((n, s) => n + sources.get(s).bytes.length, 0);
  toast([opts.dpi ? (bytes.length < was * .95 ? `PDF guardado: pesaba ${sizeOf(was)} y quedó en ${sizeOf(bytes.length)}.` : `PDF guardado (${sizeOf(bytes.length)}). Ya venía liviano: no había mucho que reducir.`) : 'PDF guardado.', pw && 'Pide contraseña para abrirse.', gone && (gone === 1 ? 'La zona tachada se eliminó de verdad en ese archivo.' : `Las ${gone} zonas tachadas se eliminaron de verdad en ese archivo.`), Fix.note(), how !== 'over' && 'El original no se modificó.'].filter(Boolean).join(' '), gone || opts.dpi || Fix.left ? 8000 : 4200);
}
function saveOptions() {
  if (!doc.pages.length) return; const d = $('dSave'), f = d.querySelector('form'); $('svP').value = oldPassword() || ''; $('svS').checked = false; $('svP').type = 'password'; f.q.value = '0'; $('svE').checked = true;
  $('svS').onchange = () => $('svP').type = $('svS').checked ? 'text' : 'password'; d.returnValue = ''; d.showModal();
  d.onclose = () => { if (d.returnValue === 'ok') save({ copy: true, dpi: +f.q.value, password: $('svP').value || undefined, fixed: !$('svE').checked }); };
}
async function printPdf() {
  if (!doc.pages.length || !$('busy').hidden) return;
  await guarded('Preparando la impresión', async () => {
    const task = await readPdf(await buildPdf(doc.pages, { fixed: true })), pdf = await task.promise, box = $('print'); box.replaceChildren(); let rule = '';
    for (let i = 1; i <= pdf.numPages; i++) {
      busy('Preparando la impresión', i, pdf.numPages); const p = await pdf.getPage(i), v = p.getViewport({ scale: 1 }), vp = p.getViewport({ scale: Math.min(200 / 72, Math.sqrt(12e6 / (v.width * v.height))) }), c = el('canvas', { width: Math.round(vp.width), height: Math.round(vp.height) }); await p.render({ canvas: c, viewport: vp, intent: 'print' }).promise;
      const im = el('img', { src: URL.createObjectURL(await new Promise(r => c.toBlob(r, 'image/jpeg', .92))), alt: '' }), name = `p${Math.round(v.width)}x${Math.round(v.height)}`; if (!rule.includes(name)) rule += `@page ${name}{size:${v.width}pt ${v.height}pt;margin:0}`; Object.assign(im.style, { page: name, width: v.width + 'pt', height: v.height - .5 + 'pt' }); box.append(im); await im.decode(); c.width = 0; p.cleanup();
    }
    box.append(el('style', { textContent: rule })); task.destroy(); busy(); addEventListener('afterprint', () => { for (const m of box.querySelectorAll('img')) URL.revokeObjectURL(m.src); box.replaceChildren(); }, { once: true }); window.print();
  }, 'No pude preparar la impresión.');
}
async function exportPages(pages, name) { const pw = oldPassword(pages), b = await guarded('Extrayendo páginas', () => buildPdf(pages, { extract: true, password: pw })); if (b && await deliver(name, b)) toast('Extracto guardado.' + (pw ? ' Pide la misma contraseña del documento.' : '') + (Fix.left ? ' ' + Fix.note() : '')); }
async function exportSplit(groups) {
  const z = await guarded('Dividiendo', async () => { const files = []; for (const [i, g] of groups.entries()) { busy('Dividiendo', i, groups.length); await tick(); files.push([`${docName} - ${g.length > 1 ? 'páginas ' + (g[0] + 1) + '-' + (g.at(-1) + 1) : 'página ' + (g[0] + 1)}.pdf`.replace(/[\\/:*?"<>|]+/g, '-'), await buildPdf(g.map(k => doc.pages[k]), { extract: true, password: oldPassword(g.map(k => doc.pages[k])) })]); } return files; });
  if (z && await deliver(z.length > 1 ? docName + ' dividido.zip' : z[0][0], z.length > 1 ? zip(z) : z[0][1])) toast(oldPassword() ? 'Listo. Los archivos piden la misma contraseña del documento.' : 'Listo');
}
/* ZIP sin compresión (los PDF ya vienen comprimidos) */
function zip(files) {
  const T = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; }), crc = b => { let c = ~0; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  const parts = [], dir = []; let at = 0; const names = new Set();
  const rec = (size, f) => { const b = new Uint8Array(size), v = new DataView(b.buffer); f((o, n) => v.setUint16(o, n, true), (o, n) => v.setUint32(o, n, true)); return b; };
  for (let [name, data] of files) {
    for (let i = 2, n = name; names.has(name); i++) name = n.replace(/\.pdf$/, ` (${i}).pdf`); names.add(name); const nb = new TextEncoder().encode(name), sum = crc(data), len = data.length, off = at, d = new Date(), date = (d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate(), time = d.getHours() << 11 | d.getMinutes() << 5;
    const h = rec(30, (s, l) => { l(0, 0x04034b50); s(4, 20); s(6, 0x800); s(10, time); s(12, date); l(14, sum); l(18, len); l(22, len); s(26, nb.length); }); parts.push(h, nb, data); at += 30 + nb.length + len;
    dir.push(rec(46, (s, l) => { l(0, 0x02014b50); s(4, 20); s(6, 20); s(8, 0x800); s(12, time); s(14, date); l(16, sum); l(20, len); l(24, len); s(28, nb.length); l(42, off); }), nb);
  }
  const size = dir.reduce((n, b) => n + b.length, 0), end = rec(22, (s, l) => { l(0, 0x06054b50); s(8, files.length); s(10, files.length); l(12, size); l(16, at); }), all = [...parts, ...dir, end], out = new Uint8Array(all.reduce((n, b) => n + b.length, 0)); let o = 0; for (const b of all) { out.set(b, o); o += b.length; } return out;
}
