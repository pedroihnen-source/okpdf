/* Numeración, marca de agua, timbres, notas, panel lateral y menú Más. */

/* Marco de una página tal como se ve: x a la derecha, y hacia abajo, desde la esquina superior izquierda */
function viewFrame(p) {
  const m = sources.get(p.src).meta[p.i], [x0, y0, x1, y1] = m.view, r = (((m.rotate + p.rot) % 360) + 360) % 360, q = r % 180;
  return { m: { 0: [1, 0, 0, -1, x0, y1], 90: [0, 1, 1, 0, x0, y0], 180: [-1, 0, 0, 1, x1, y0], 270: [0, -1, -1, 0, x1, y1] }[r], w: q ? y1 - y0 : x1 - x0, h: q ? x1 - x0 : y1 - y0 };
}
/* doc.num y doc.mark son ajustes del documento; los elementos que producen se rehacen con cada cambio */
const Marks = {
  items(p, i, total) {
    const out = [], f = viewFrame(p), { num, mark } = doc;
    if (mark?.text) {
      const it = { t: 'text', grp: 'mark', text: mark.text, size: 100, font: 'Helvetica', bold: true, color: mark.color, op: mark.op, max: 1e5 }, an = Math.atan2(f.h, f.w), long = Math.hypot(f.w, f.h) * .72; it.size = Math.round(Math.min(100 * long / Metrics.width(it, it.text), f.w * .3) * 10) / 10;
      const [, , w, h] = bounds(it), c = Math.cos(an), s = Math.sin(an); it.m = mul(mul(f.m, [c, -s, s, c, f.w / 2, f.h / 2]), [1, 0, 0, 1, -w / 2, -h / 2]); out.push({ ...it, id: 'mark-' + p.id });
    }
    if (num && !(num.skip && i === 0)) {
      const n = i + num.from - (num.skip ? 1 : 0), it = { t: 'text', grp: 'num', text: num.fmt.replace('{n}', n).replace('{N}', total + num.from - 1 - (num.skip ? 1 : 0)), size: 10, font: 'Helvetica', bold: false, color: INKS[0], max: 1e5 }, [, , w, h] = bounds(it), x = { c: (f.w - w) / 2, d: f.w - w - 36, i: 36 }[num.pos[1]], y = num.pos[0] === 'a' ? 18 : f.h - h - 18; it.m = mul(f.m, [1, 0, 0, 1, x, y]); out.push({ ...it, id: 'num-' + p.id });
    }
    return out;
  },
  renew() {
    doc.pages.forEach((p, i) => {
      const old = p.items.filter(k => k.grp), now = doc.num || doc.mark ? this.items(p, i, doc.pages.length) : []; if (!old.length && !now.length) return;
      if (JSON.stringify(old.map(k => ({ ...k, id: 0 }))) === JSON.stringify(now.map(k => ({ ...k, id: 0 })))) return; p.items = [...now, ...p.items.filter(k => !k.grp)]; Viewer.refresh(p.id);
    });
  },
  init() {
    const n = $('dNum'), nf = n.querySelector('form'), m = $('dMark'), mf = m.querySelector('form');
    this.openNum = () => { const v = doc.num || { fmt: '{n}', pos: 'bc', from: 1, skip: false }; nf.fmt.value = v.fmt; nf.pos.value = v.pos; nf.from.value = v.from; nf.skip.checked = v.skip; $('nmOff').hidden = !doc.num; n.returnValue = ''; n.showModal(); };
    n.onclose = () => { if (!n.returnValue) return; doc.num = n.returnValue === 'off' ? undefined : { fmt: nf.fmt.value, pos: nf.pos.value, from: Math.max(0, parseInt(nf.from.value, 10) || 1), skip: nf.skip.checked }; commit(); toast(doc.num ? 'Páginas numeradas. Si las reordenas, los números se corrigen solos.' : 'Se quitó la numeración'); };
    this.openMark = () => { const v = doc.mark || { text: 'BORRADOR', color: '#5a5a6b', op: .16 }; mf.txt.value = v.text; mf.col.value = v.color; mf.op.value = v.op; $('mkOff').hidden = !doc.mark; m.returnValue = ''; m.showModal(); mf.txt.select(); };
    m.onclose = () => { if (!m.returnValue) return; const t = mf.txt.value.trim(); doc.mark = m.returnValue === 'off' || !t ? undefined : { text: t, color: mf.col.value, op: +mf.op.value }; commit(); toast(doc.mark ? 'Marca de agua puesta en todas las páginas' : 'Se quitó la marca de agua'); };
  }
};

const Stamps = {
  list: [['APROBADO', '#1b7f4b'], ['RECHAZADO', '#d63a26'], ['PAGADO', '#1b7f4b'], ['RECIBIDO', '#1d3fbf'], ['COPIA', '#1d3fbf'], ['BORRADOR', '#5a5a6b'], ['CONFIDENCIAL', '#d63a26'], ['URGENTE', '#d63a26']],
  init() {
    for (const [t, c] of this.list) { const b = el('button', { type: 'button', textContent: t, className: 'st' }); b.style.color = b.style.borderColor = c; b.onclick = () => this.put(t, c); $('stList').append(b); }
    $('stOwn').onsubmit = e => { e.preventDefault(); const t = $('stT').value.trim(); if (t) this.put(t.toUpperCase(), INKS[1]); };
  },
  open() { if (doc.pages.length) $('dStamp').showModal(); },
  put(text, color) {
    $('dStamp').close(); const h = $('stD').checked ? 50 : 38, sub = $('stD').checked ? new Date().toLocaleDateString('es-CL', { day: 'numeric', month: 'long', year: 'numeric' }) : '', k = { font: 'Helvetica', bold: true, size: h * (sub ? .46 : .56) }, w = Math.max(sub ? 128 : 80, Metrics.width(k, text) / .86);
    Items.center({ t: 'stamp', text, sub, color, w, h }, w, h);
  }
};

const Notes = {
  init() { let was = innerWidth; addEventListener('resize', () => { if (innerWidth !== was) { was = innerWidth; this.close(); } }); $('viewer').addEventListener('scroll', () => this.close(), { passive: true }); },
  edit(w, it) {
    this.close(); Items.setTool('select'); Items.select(w.page, it); const r = Viewer.views.get(w.page.id).svg.querySelector(`[data-id="${it.id}"]`).getBoundingClientRect(), box = $('note'), ta = $('noteT'); this.cur = { w, it }; ta.value = it.text; box.hidden = false;
    box.style.left = Math.max(8, Math.min(innerWidth - box.offsetWidth - 8, r.right + 10)) + 'px'; box.style.top = Math.max(60, Math.min((Touch.on ? innerHeight * .5 : innerHeight) - box.offsetHeight - 12, r.top)) + 'px'; ta.focus({ preventScroll: true });
    ta.onkeydown = e => { e.stopPropagation(); if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); this.close(); } };
    $('noteOk').onclick = () => this.close(); $('noteX').onclick = () => { ta.value = ''; this.close(); };
  },
  close() {
    const c = this.cur; if (!c) return; this.cur = null; $('note').hidden = true; const f = Items.find(c.it.id); if (!f) return;
    f.it.text = $('noteT').value.trim(); if (!f.it.text) { f.page.items = f.page.items.filter(i => i !== f.it); Items.sel = null; } else f.it.at = f.it.at || new Date().toISOString(); Viewer.refresh(f.page.id); Items.props(); commit();
  }
};

/* Panel lateral: miniaturas, índice del documento, notas y, en Claude, preguntas */
const Panel = {
  tab: 'pages', run: 0,
  init() { for (const b of $('sideTabs').children) b.onclick = () => this.show(b.dataset.p); $('bSide').onclick = () => { this.up = !this.up; this.show(this.tab); }; $('viewer').addEventListener('pointerdown', () => { if (this.up) { this.up = false; this.show(this.tab); } }); $('side').addEventListener('click', e => { if (this.up && e.target.closest('.th,.list button')) { this.up = false; this.show(this.tab); } }); },
  up: false, // en pantallas chicas el panel se abre y se cierra con su botón
  show(t) {
    this.tab = t; for (const b of $('sideTabs').children) b.setAttribute('aria-pressed', b.dataset.p === t); for (const [k, id] of [['pages', 'thumbs'], ['toc', 'toc'], ['notes', 'notes'], ['ask', 'ask']]) $(id).hidden = k !== t;
    $('side').classList.toggle('wide', t !== 'pages'); $('side').classList.toggle('open', this.up); if (t === 'toc') this.toc(); if (t === 'notes') this.notes(); if (t === 'pages') Viewer.track(true);
  },
  reset() { this.up = false; this.show('pages'); this.tocOf = null; Ask.reset(); },
  changed() { clearTimeout(this.t); this.t = setTimeout(() => { if (this.tab === 'notes') this.notes(); if (this.tab === 'toc') this.toc(); }, 150); },
  async toc() {
    const ids = [...new Set(doc.pages.map(p => p.src))], key = ids.join(); if (this.tocOf === key) return; const run = ++this.run, box = el('div'); let n = 0;
    for (const id of ids) {
      const s = sources.get(id), tree = await s.pdf.getOutline().catch(() => null); if (run !== this.run) return; if (!tree?.length) continue; if (ids.length > 1) box.append(el('p', { className: 'fine', textContent: s.name }));
      const add = (list, level) => { for (const it of list) { if (++n > 3000) return; const b = el('button', { type: 'button', textContent: it.title || 'Sin título', title: it.title }); b.style.paddingLeft = 12 + level * 14 + 'px'; if (it.bold || !level) b.style.fontWeight = 650; b.onclick = () => this.jump(s, it); box.append(b); if (it.items?.length) add(it.items, level + 1); } }; add(tree, 0);
    }
    if (!n) box.append(el('p', { className: 'fine', textContent: 'Este PDF no trae índice.' })); this.tocOf = key; $('toc').replaceChildren(box);
  },
  jump(s, it) { if (it.url && /^https?:/i.test(it.url)) return open(it.url, '_blank', 'noopener'); if (it.dest) PageView.prototype.jump.call({ page: { src: s.id } }, it.dest); },
  async notes() {
    const run = ++this.run, box = el('div'); let n = 0; const row = (i, text, go) => { n++; const b = el('button', { type: 'button', className: 'nt' }, el('b', { textContent: 'Página ' + (i + 1) }), el('span', { textContent: text })); b.onclick = go; box.append(b); };
    for (const [i, p] of [...doc.pages].entries()) {
      for (const it of p.items) if (it.t === 'note' && it.text) row(i, it.text, () => { Viewer.go(i); setTimeout(() => { const f = Items.find(it.id), w = Viewer.views.get(p.id); if (f && w?.vp) { const v = $('viewer'), y = apply(w.vp.transform, it.m[4], it.m[5])[1]; v.scrollTop += w.el.getBoundingClientRect().top + y - v.getBoundingClientRect().top - v.clientHeight * .3; setTimeout(() => Notes.edit(w, f.it), 60); } }, 250); });
      const s = sources.get(p.src); s.notes ??= []; const list = s.notes[p.i] ??= (await (await s.pdf.getPage(p.i + 1)).getAnnotations()).filter(a => a.contentsObj?.str?.trim() && !['Link', 'Widget', 'Popup'].includes(a.subtype)).map(a => ({ text: a.contentsObj.str, who: a.titleObj?.str || '' })); if (run !== this.run) return;
      for (const a of list) row(i, (a.who ? a.who + ': ' : '') + a.text, () => Viewer.go(i));
    }
    if (!n) box.append(el('p', { className: 'fine', textContent: 'No hay notas. Agrega una con la herramienta Nota.' })); $('notes').replaceChildren(box);
  }
};

const Menu = {
  init() {
    const pair = [['bMore', 'more'], ['bShare', 'shareMenu']], close = () => { for (const [b, m] of pair) { $(m).hidden = true; $(b).setAttribute('aria-expanded', false); } };
    for (const [b, m] of pair) $(b).onclick = e => { e.stopPropagation(); const was = $(m).hidden; close(); if (!was) return; $(m).hidden = false; $(b).setAttribute('aria-expanded', true); const r = $(b).getBoundingClientRect(); $(m).style.top = r.bottom + 6 + 'px'; $(m).style.maxHeight = innerHeight - r.bottom - 16 + 'px'; $(m).style.right = Math.max(8, innerWidth - r.right) + 'px'; $(m).querySelector('button').focus(); };
    document.addEventListener('click', close); document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
    const on = (id, fn) => $(id).onclick = () => { close(); Items.endEdit(); fn(); };
    on('mWord', () => saveWord()); on('mPrint', () => printPdf()); on('mSave', saveOptions); on('mOcr', () => Ocr.start()); on('mNum', () => Marks.openNum()); on('mMark', () => Marks.openMark()); on('sMail', () => Share.send('mail')); on('sWa', () => Share.send('wa')); on('sAny', () => Share.send('any'));
    if (inClaude) $('mPrint').hidden = true; // un artifact no puede abrir el panel de impresión
  }
};

/* Compartir: el PDF sale con todo lo editado. El envío siempre lo confirma la persona en su correo o en WhatsApp. */
const Share = {
  native: null, // la app de Mac pone aquí su propia forma de compartir
  name: () => docName.replace(/[\\/:*?"<>|]+/g, '-') + '.pdf',
  type: n => /\.epub$/i.test(n) ? 'application/epub+zip' : 'application/pdf',
  pdf: b => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46,
  /* Un archivo tal como está: un ePub, o un libro de Lecturas recientes */
  async file(name, bytes) {
    if (/\.pdf$/i.test(name) || this.pdf(bytes)) { bytes = await guarded('Preparando el envío', () => Reedit.seal(bytes), 'No pude preparar ese PDF para enviarlo. Ábrelo y usa Compartir.'); if (!bytes) return; }
    name = name.replace(/[\\/:*?"<>|]+/g, '-'); if (this.native && await this.native('any', name, bytes) !== false) return; const f = new File([bytes], name, { type: this.type(name) });
    try { if (navigator.canShare?.({ files: [f] })) return await navigator.share({ files: [f] }); } catch (e) { if (e.name === 'AbortError') return; console.warn(e); } if (await deliver(name, bytes)) toast('Archivo descargado. Adjúntalo en tu correo o en WhatsApp.', 7000);
  },
  async send(to) {
    if (!doc.pages.length || !$('busy').hidden) return; Notes.close(); const state = (Items.endEdit(), current), pw = oldPassword(), bytes = await guarded('Preparando el PDF para compartir', () => buildPdf(doc.pages, { fixed: true, password: pw })); if (!bytes) return; if (Fix.left) toast(Fix.note(), 9000);
    if (this.native && await this.native(to, this.name(), bytes) !== false) return;
    const file = new File([bytes], this.name(), { type: 'application/pdf' }), d = $('dShare'); let can = false; try { can = !!navigator.canShare?.({ files: [file] }); } catch { /* sin permiso en esta vista */ } if (to === 'wa' && /Mac/.test(navigator.platform)) can = false; /* WhatsApp no aparece en el menú Compartir del Mac */
    const app = { mail: 'tu correo', wa: 'WhatsApp', any: 'la app que elijas' }[to]; $('shH').textContent = to === 'mail' ? 'Enviar por correo' : to === 'wa' ? 'Enviar por WhatsApp' : 'Compartir'; $('shSys').hidden = !can; $('shOr').hidden = !can; $('shWeb').hidden = to === 'any' && can;
    $('shI').textContent = `${this.name()} (${sizeOf(bytes.length)}) está listo.`; $('shSysT').textContent = `Se abre el menú Compartir de tu computador con el PDF adjunto. Ahí eliges ${app}.`;
    $('shWebT').textContent = to === 'any' ? 'Descarga el PDF y adjúntalo donde quieras.' : `Se descarga el PDF y se abre ${to === 'mail' ? 'un correo nuevo en Outlook' : 'la app de WhatsApp'}. Falta un paso tuyo: adjuntar el archivo descargado, porque una página web no puede adjuntarlo sola.${inClaude ? ' La app instalada de OKPDF lo hace sin descargar.' : ''}`; $('shGo').textContent = to === 'any' ? 'Descargar PDF' : to === 'mail' ? 'Descargar y abrir Outlook' : 'Descargar y abrir WhatsApp';
    $('shSys').onclick = async () => { try { await navigator.share({ files: [file], title: docName }); d.close(); } catch (e) { if (e.name !== 'AbortError') { console.warn(e); $('shSys').hidden = $('shOr').hidden = true; $('shWeb').hidden = false; toast('Aquí no se pudo abrir el menú Compartir. Usa la otra opción.', 6000); } } };
    $('shGo').hidden = false; $('shWa').hidden = $('shMail').hidden = true;
    const go = href => { const a = el('a', { href, target: inClaude ? '_blank' : '' }); document.body.append(a); a.click(); a.remove(); };
    $('shGo').onclick = async () => {
      if (!await deliver(this.name(), bytes)) return;
      // whatsapp: abre la app instalada; WhatsApp Web queda como alternativa, porque su página ofrece descargar la app aunque ya esté
      if (to === 'wa') { $('shSys').hidden = $('shOr').hidden = $('shGo').hidden = true; $('shWa').hidden = false; $('shWebT').textContent = 'El PDF ya está descargado. Elige el chat y adjúntalo, o arrástralo desde Descargas. Si el navegador pregunta si puede abrir WhatsApp, acepta.'; return go('whatsapp://'); }
      // Outlook de Mac y de teléfonos responde a ms-outlook:; mailto: abre el correo que el sistema tenga como predeterminado
      if (to === 'mail') {
        const q = `subject=${encodeURIComponent(docName)}&body=${encodeURIComponent(`Te comparto "${docName}".`)}`, [a, b] = $('shMail').children; a.href = 'ms-outlook://compose?' + q; b.href = 'mailto:?' + q;
        $('shSys').hidden = $('shOr').hidden = $('shGo').hidden = true; $('shMail').hidden = false; $('shWebT').textContent = 'El PDF ya está descargado. Arrástralo desde Descargas al correo nuevo. Si el navegador pregunta si puede abrir Outlook, acepta.'; return go(a.href);
      }
      d.close(); toast('PDF descargado.', 5000);
    };
    d.showModal();
  }
};

/* La OKPDF instalada desde Claude puede entregar el PDF a Outlook o WhatsApp sin descargarlo: lo deja en una carpeta temporal y lo abre con esa app.
   Pide permiso la primera vez y después de cada versión nueva. Los datos van como argumentos, nunca dentro de un comando. */
if (inClaude) window.claude.use('desktop').then(async d => {
  if (!d?.fs || await d.os.platform() !== 'darwin') return;
  const run = (cmd, args) => new Promise((ok, no) => { const c = d.childProcess.spawn(cmd, args); c.on('error', no); c.on('exit', code => ok(code === 0)); });
  const COPY = `ObjC.import('AppKit');function run(a){const p=$.NSPasteboard.generalPasteboard;p.clearContents;return p.writeObjects($([$.NSURL.fileURLWithPath(a[0])]))}`;
  const copy = f => run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', COPY, f]).catch(() => false), openWith = (id, ...f) => run('/usr/bin/open', ['-b', id, ...f]);
  Share.native = async (to, name, bytes) => {
    try {
      const root = (await d.os.tmpdir()).replace(/\/+$/, '') + '/OKPDF-compartir', dir = root + '/' + uid(), f = dir + '/' + name;
      for (const e of await d.fs.readdir(root).catch(() => [])) { const old = root + '/' + e.name; if (e.isDirectory && Date.now() - (await d.fs.stat(old)).mtimeMs > 864e5) await d.fs.rm(old, { recursive: true }).catch(() => {}); } // copias de días anteriores
      await d.fs.mkdir(dir, { recursive: true }); await d.fs.writeFile(f, bytes);
      if (to === 'any') { await d.shell.showItemInFolder(f); toast('El PDF está en la ventana del Finder. Arrástralo a la app que quieras.', 12000); return; }
      const copied = await copy(f), paste = copied ? 'pégalo con ⌘V' : 'usa Compartir, Otra app, y arrástralo';
      if (to === 'wa') { if (!await openWith('net.whatsapp.WhatsApp')) throw Error('sin WhatsApp'); toast(copied ? 'WhatsApp está abierto y el PDF quedó copiado. Elige el chat y pega con ⌘V.' : 'WhatsApp está abierto. Para adjuntar el PDF, usa Compartir, Otra app, y arrástralo al chat.', 14000); return; }
      if (await openWith('com.microsoft.Outlook', f)) return void toast(`Outlook abre un correo nuevo con el PDF. Si no aparece adjunto, haz clic en el mensaje y ${paste}.`, 14000);
      if (await openWith('com.apple.mail', f)) return void toast('Mail abre un correo nuevo con el PDF.', 9000); throw Error('sin correo');
    } catch (e) {
      console.warn(e); toast(/^EPERM/.test(e.message) ? 'Sin ese permiso, OKPDF tiene que descargar el PDF para compartirlo.' : 'No se pudo entregar el PDF a la otra app. Puedes descargarlo.', 9000); return false;
    }
  };
}).catch(e => console.warn(e));
