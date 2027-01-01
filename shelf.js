/* Lo abierto en este dispositivo, en dos listas: documentos del Escritorio (place: 'desk') y libros de la Biblioteca, con su avance. Sin «place» es de Biblioteca: así
   quedaron las lecturas de antes de 1.23.0. Un ePub siempre es libro. iOS no deja volver a abrir un archivo por su ruta, así que se guarda una copia
   dentro de OKPDF; de Google Drive solo se recuerda cuál era. El avance sale de Reading: [posición, detalle, fecha, avance de 0 a 1 (opcional)]. */
const Shelf = {
  MAX: 30, ROOM: 300e6, BIG: 100e6, items: [], db: null, cur: '', // cur: la llave del documento abierto, aunque se le hayan agregado páginas de otros archivos
  open() { return this.db ??= new Promise((ok, no) => { const r = indexedDB.open('okpdf-libros', 1); r.onupgradeneeded = () => { r.result.createObjectStore('info', { keyPath: 'id' }); r.result.createObjectStore('file'); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); },
  async run(mode, fn) { let t; try { t = (await this.open()).transaction(['info', 'file'], mode); } catch { this.db = null; t = (await this.open()).transaction(['info', 'file'], mode); } const q = fn(t.objectStore('info'), t.objectStore('file')); return new Promise((ok, no) => { t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error); }); },
  seen(x) { const m = Reading.all()[x.key]; return Math.max(x.at || 0, m?.[2] || 0); },
  place: x => x.kind === 'epub' || x.place !== 'desk' ? 'lib' : 'desk', in(t) { return this.items.filter(x => this.place(x) === t); },
  spot() { const s = this.now(), x = s?.key && this.items.find(x => x.key === s.key); return x ? this.place(x) : Home.spot; },
  has(s) { return !!s?.key && this.items.some(x => x.key === s.key); },
  async load() { this.items = (await this.run('readonly', i => i.getAll())).sort((a, b) => this.seen(b) - this.seen(a)); },
  /* { key, name, title?, kind: 'pdf' | 'epub', bytes?, pages?, drive?: { id, name } } */
  async add({ key, name, title, kind = 'pdf', bytes, pages, drive, pdf, unread }) {
    try {
      if (!key || !drive && (!bytes || bytes.length > this.BIG)) return; const id = drive ? 'drive:' + drive.id : key, copy = drive ? null : bytes;
      await this.load(); const old = this.items.find(x => x.id === id), twin = old || this.items.find(x => x.key === key), lib = kind === 'epub' || twin && this.place(twin) === 'lib', place = lib ? 'lib' : Home.tab, pic = old?.key === key && old.pic, had = this.items.some(x => x.id === id && !x.away), x = { id, key, name, title: title || name.replace(/\.(pdf|epub)$/i, ''), kind, pages, drive, size: copy?.length || 0, at: Date.now(), ...(place === 'desk' && { place }), ...(unread && { unread }), ...(pic && { pic, hd: old.hd }), ...(old?.key === key && old.edited && { edited: old.edited, locked: old.locked, size: old.size, pages: old.pages }), ...(old?.key === key && old.stale && { stale: true }) };
      if (twin && lib && kind === 'pdf' && Home.tab === 'desk') toast('Este PDF ya está en tu Biblioteca. Para pasarlo al Escritorio, toca ··· en la lista.', 7000);
      const rest = this.in(place).filter(o => o.id !== id && !(o.away && o.key === key)), gone = this.items.filter(o => o.id !== id && o.away && o.key === key), out = rest.slice(this.MAX - 1); let sum = x.size; for (const o of rest.slice(0, this.MAX - 1)) { sum += o.size || 0; if (sum > this.ROOM && o.size) out.push(o); } // lo leído hace más tiempo sale primero
      await this.run('readwrite', (i, f) => { for (const o of [...out, ...gone]) { i.delete(o.id); f.delete(o.id); } i.put(x); if (copy && !had) f.put(copy, id); }); await this.load(); this.draw(); window.Sync?.later(); if (!(pic && x.hd) && bytes && !x.edited) await this.paint(x, bytes, pdf);
    } catch (e) { console.warn('Lecturas recientes', e); }
  },
  /* Se guardó el documento abierto: la copia de la lista pasa a ser esa versión, con la misma llave para no perder la página ni la sincronización. Si no se puede
     (es de Google Drive, falta espacio o pesa mucho), queda marcado que la lista solo tiene el original */
  async saved(make, locked) {
    try {
      const s = this.now(), key = s?.live && s.key; if (!key) return; await this.load(); const mine = this.items.filter(x => x.key === key && x.kind === 'pdf' && !x.away); if (!mine.length) return; let b = null;
      if (mine.some(x => x.size)) try { b = await make(); if (b.length > this.BIG) b = null; } catch (e) { console.warn('Copia de la lista', e); }
      const old = x => ({ ...x, stale: true, pic: undefined, hd: undefined }), fresh = x => ({ ...x, stale: undefined, pic: undefined, hd: undefined, size: b.length, pages: doc.pages.length, edited: Date.now(), locked: locked || undefined });
      const put = ok => this.run('readwrite', (i, f) => { for (const x of mine) if (ok && x.size) { i.put(fresh(x)); f.put(b, x.id); } else i.put(old(x)); }); await put(!!b).catch(e => { console.warn('Copia de la lista', e); return put(false); });
      await this.load(); this.draw(); if (b && !locked) for (const x of mine) if (x.size) { this.tried.delete(key); await this.paint(x, b); }
    } catch (e) { console.warn('Lista', e); }
  },
  async drop(x, all = true) {
    if (all) window.Sync?.gone(x); // también en los otros dispositivos
    await this.run('readwrite', (i, f) => { i.delete(x.id); f.delete(x.id); }); await this.load();
    if (!this.now()?.live && this.session?.key === x.key && !this.session.dirty) { await Store.clear(); this.session = null; $('sBack').hidden = true; } else if (this.now()?.key === x.key) $('sBack').hidden = false; this.draw();
  },
  /* Portada en pequeño: la del ePub, o la primera página del PDF. Se guarda solo la imagen, también en los de Google Drive */
  WIDE: 320, tried: new Set(), filling: false, soon: 0,
  async picture(kind, bytes, pdf) {
    const c = el('canvas'), W = this.WIDE, g = (w, h) => { c.width = W; c.height = Math.max(1, Math.min(W * 2, Math.round(W * h / w))); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); return x; }; let own;
    try {
      if (kind === 'epub') {
        const b = await Epub.cover(await Epub.open(bytes)); if (!b) return ''; const u = URL.createObjectURL(b), n = new Image(); try { n.src = u; await n.decode(); const w = n.naturalWidth || 300, h = n.naturalHeight || 400; if (w < 60 || h < 60) return ''; const x = g(w, h); x.imageSmoothingQuality = 'high'; x.drawImage(n, 0, 0, W, W * h / w); } finally { URL.revokeObjectURL(u); }
      } else { if (!pdf) { own = await readPdf(bytes); pdf = await own.promise; } const p = await pdf.getPage(1), v = p.getViewport({ scale: 1 }); await p.render({ canvas: c, canvasContext: g(v.width, v.height), viewport: p.getViewport({ scale: W / v.width }) }).promise; }
      return c.toDataURL('image/jpeg', .82);
    } finally { own?.destroy(); c.width = c.height = 0; }
  },
  async paint(x, bytes, pdf) {
    if (this.tried.has(x.key)) return; this.tried.add(x.key); let pic; try { pic = await this.picture(x.kind, bytes, pdf); } catch (e) { console.warn('Portada', e); if (pdf) this.tried.delete(x.key); } if (!pic) return;
    await this.run('readwrite', i => { const q = i.get(x.id); q.onsuccess = () => { if (q.result?.key === x.key) i.put({ ...q.result, pic, hd: 1 }); }; }); const o = this.items.find(o => o.id === x.id); if (o?.key === x.key) Object.assign(o, { pic, hd: 1 }); this.draw();
  },
  /* Los que ya estaban en la lista reciben su portada de a uno, mientras se está en el inicio */
  fill() {
    if (this.filling || !this.todo()) return; clearTimeout(this.soon); this.soon = setTimeout(async () => {
      if (this.filling) return; this.filling = true; try { await Main.ready; for (let x; document.body.classList.contains('empty') && $('busy').hidden && !document.hidden && (x = this.todo());) { const b = await this.run('readonly', (i, f) => f.get(x.id)); if (b) await this.paint(x, b); this.tried.add(x.key); await new Promise(r => setTimeout(r, 120)); } } catch (e) { console.warn('Portadas', e); } this.filling = false;
    }, 700);
  },
  todo() { return this.items.find(x => !(x.pic && x.hd) && x.size && x.size < 6e7 && !this.tried.has(x.key)); },
  /* Varios libros elegidos a la vez en Biblioteca: entran a la lista, sin unirse ni abrirse */
  async several(files) {
    let n = 0; const bad = []; await Main.ready;
    for (const f of files.slice(0, this.MAX)) {
      busy('Agregando ' + f.name); let own; try {
        if (f.unread) throw f.unread; const bytes = new Uint8Array(await f.arrayBuffer()), epub = Epub.is(bytes); if (!epub && !new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).includes('%PDF')) throw Error('otro formato'); if (bytes.length > this.BIG) throw Error('muy grande');
        const key = Reading.print(bytes), title = epub ? (await Epub.open(bytes)).title : ''; let pages; if (!epub) { own = await readPdf(bytes); pages = (await own.promise).numPages; } await this.add({ key, name: f.name, title, kind: epub ? 'epub' : 'pdf', bytes, pages, unread: !Reading.all()[key] }); n++;
      } catch (e) { console.warn(e); bad.push(f.name); } finally { own?.destroy(); }
    }
    bad.push(...files.slice(this.MAX).map(f => f.name)); busy(); toast((n ? `Se ${n === 1 ? 'agregó 1 libro' : `agregaron ${n} libros`} a tu Biblioteca.` : '') + (bad.length ? ` No pude agregar ${bad.join(', ')}.` : ''), bad.length ? 9000 : 4000); return n > 0;
  },
  /* Pasar de una sección a la otra. Al Escritorio, deja de sincronizarse */
  async move(x) {
    const to = this.place(x) === 'lib' ? 'desk' : 'lib', { place, ...y } = this.items.find(o => o.id === x.id) || x; y.at = Date.now(); if (to === 'desk') { y.place = 'desk'; window.Sync?.gone(x); } await this.run('readwrite', i => i.put(y)); await this.load(); if (this.now()?.key === x.key) { Home.spot = to; if (this.now().live) Store.saveState(); } this.draw(); window.Sync?.later(); toast(`«${x.title}» ahora está en ${to === 'lib' ? 'Biblioteca' : 'Escritorio'}.`, 4000);
  },
  /* Enviar, cambiar de sección o quitar */
  more(x) {
    const d = $('dItem'), s = this.now(), mine = s?.key === x.key && s; $('itT').textContent = x.title; $('itSend').hidden = !!x.away; $('itMove').hidden = x.kind === 'epub' || !!x.away; $('itMove').lastChild.textContent = this.place(x) === 'lib' ? 'Pasar al Escritorio' : 'Pasar a la Biblioteca'; const live = mine?.live && x.kind === 'pdf', own = x.kind === 'pdf' && !live && (!x.edited || x.stale); $('itSend').lastChild.textContent = own ? 'Enviar el original' : 'Enviar por correo o WhatsApp'; $('itMove').onclick = () => { d.close(); this.move(x); }; $('itI').textContent = x.away ? 'El archivo está en tu otro dispositivo. Para enviarlo desde aquí, ábrelo primero con Abrir libro.' : live ? 'Se envía con todo lo que marcaste o escribiste.' : x.stale ? `Se envía el original${x.drive ? ' que está en Google Drive' : ''}, sin los cambios que guardaste aparte.` : own ? 'Se envía el archivo tal como lo abriste, sin nada de lo que hayas tachado, firmado o escrito después.' : x.edited ? 'Se envía la última versión que guardaste, con tus cambios.' + (x.locked ? ' Pide la contraseña que le pusiste.' : '') : ''; $('itI').hidden = !$('itI').textContent;
    $('itSend').onclick = () => { d.close(); this.send(x, mine); }; $('itDrop').onclick = () => { d.close(); this.drop(x); }; d.showModal();
  },
  async send(x, mine) {
    const s = this.now(); if (!$('busy').hidden) return; if (mine?.live) return x.kind === 'epub' ? Book.send() : Share.send('any'); if (mine?.dirty) { toast('Tiene cambios sin guardar. Ábrelo y envíalo con Compartir.', 7000); return; }
    if (x.drive && s?.live && s.dirty) { if (!Store.allowed() || !await Store.keep()) return toast('Guarda primero los cambios del documento abierto.', 7000); } // se puede pasar por Google
    if (x.drive) return window.Drive?.again ? Drive.again({ ...x.drive, send: true }) : toast('Los libros de Google Drive se envían desde la app web.'); let b; try { b = await this.run('readonly', (i, f) => f.get(x.id)); } catch (e) { console.warn(e); }
    if (!b) return toast('Este dispositivo borró la copia de ese libro. Ábrelo de nuevo desde tus archivos.', 8000); return Share.file(x.name, b);
  },
  /* Documento abierto detrás del inicio, o el que quedó de la última vez */
  now() { if (Book.book) return { key: Book.key, dirty: false, live: true }; const s = new Set(doc.pages.map(p => p.src)); if (s.size) return { key: this.cur ? this.cur : s.size === 1 ? sources.get([...s][0])?.key : '', dirty: current !== clean, live: true }; return this.session; },
  async go(x) {
    if (!$('busy').hidden) return; const s = this.now(); if (s && s.key === x.key) { await $('sBack').onclick(); if (this.place(x) === 'lib' && x.kind === 'pdf' && !s.dirty) Focus.set(true); if (s.live) window.Sync?.follow(x.key); return; }
    if (x.away) { toast(`Abriste «${x.title}» en otro dispositivo. Elígelo aquí una vez y seguirás donde quedaste.`, 9000); return $('sOpen').click(); }
    Home.leave(async () => {
      if (x.drive) return window.Drive?.again ? Drive.again(x.drive) : toast('Los libros de Google Drive se abren en la app web.');
      busy('Abriendo ' + x.title); let b; try { await Main.ready; b = await this.run('readonly', (i, f) => f.get(x.id)); } catch (e) { console.warn(e); } finally { busy(); }
      if (!b) { toast('Este dispositivo borró la copia de ese libro. Ábrelo de nuevo desde tus archivos.', 8000); return this.drop(x, false); } await openFiles([new File([b], x.name)], { key: x.key });
    });
  },
  when(t) { const d = new Date(t), day = x => new Date(x).setHours(0, 0, 0, 0), n = Math.round((day(Date.now()) - day(t)) / 864e5), h = d.toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' }); return n <= 0 ? 'Hoy, ' + h : n === 1 ? 'Ayer, ' + h : d.toLocaleDateString('es', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }); },
  draw() {
    const box = $('shelf'), s = this.now(), all = Reading.all(), lib = Home.tab === 'lib', mine = this.in(Home.tab), known = this.has(s), list = document.body.classList; box.hidden = !mine.length; list.toggle('shelved', !!mine.length); if (known) $('sBack').hidden = true; list.toggle('other', !known && Home.spot !== Home.tab); // «Seguir con…» solo en la sección de ese documento
    $('shelfL').replaceChildren(...mine.sort((a, b) => this.seen(b) - this.seen(a)).map(x => {
      const m = all[x.key], part = m?.[3] ?? (x.pages ? ((m?.[0] || 0) + 1) / x.pages : 0), none = x.key === x.id && x.drive || x.unread && !m, pct = none ? 0 : Math.round(Math.min(1, part) * 100), edited = s?.key === x.key && s.dirty;
      const face = x.pic ? el('span', { className: 'kind pic' }, el('img', { src: x.pic, alt: '' })) : el('span', { className: 'kind', textContent: x.kind === 'epub' ? 'ePub' : 'PDF' }); face.dataset.t = x.title;
      const say = el('small', { textContent: [none ? lib ? 'Sin leer' : 'Sin abrir' : x.kind === 'pdf' && x.pages ? `Página ${Math.min(x.pages, (m?.[0] || 0) + 1)} de ${x.pages}` : pct + '%', this.when(this.seen(x)), x.drive && 'Google Drive', x.away && 'en otro dispositivo', edited && 'con cambios sin guardar'].filter(Boolean).join(' · ') }); say.dataset.s = none ? 'Sin leer' : pct + '%';
      const go = el('button', { type: 'button', className: 'go', title: x.title }, face, el('b', { textContent: x.title }), say, el('i')); go.lastChild.style.setProperty('--p', pct + '%');
      const no = el('button', { type: 'button', className: 'no', title: 'Más opciones' }, icon('ellipsis')); no.setAttribute('aria-label', 'Más opciones para ' + x.title);
      no.onclick = () => this.more(x); go.onclick = () => this.go(x); return el('li', { className: x.away ? 'away' : '' }, go, no);
    })); window.Sync?.draw(); this.fill();
  },
  async init(st) {
    try {
      const src = [...new Set(st?.doc?.pages?.map(p => p.src) || [])]; await this.load();
      if (src.length) { const s = src.length === 1 && await Store.run('readonly', o => o.get('src:' + src[0])); this.session = { key: st.key || (s ? s.key || Reading.print(s.bytes) : ''), dirty: !!st.dirty, name: st.docName };
        // El último documento abierto antes de existir esta lista también entra
        if (s && !st.shelf && !st.url && !st.drive && st.docName !== 'Ejemplo OKPDF') await this.add({ key: this.session.key, name: s.name, bytes: s.bytes, pages: 1 + Math.max(...st.doc.pages.map(p => p.i)) }); }
      if (st?.book) { const s = await Store.run('readonly', o => o.get('src:epub')); this.session = { key: s?.key || '', dirty: false }; if (s && !this.items.some(x => x.key === s.key)) await this.add({ key: s.key, name: s.name, title: st.book, kind: 'epub', bytes: s.bytes }); }
    } catch (e) { console.warn('Lecturas recientes', e); } this.draw();
  }
};
window.Shelf = Shelf; // otros módulos lo buscan ahí
