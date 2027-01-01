/* Estado, historial, apertura de archivos y utilidades comunes. */
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const svgEl = (tag, attrs = {}) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) n.setAttribute(k, attrs[k]); return n; };
const icon = name => { const s = svgEl('svg'); s.append(svgEl('use', { href: '#i-' + name })); return s; };
let seq = Date.now();
const uid = () => (seq++).toString(36);
const b64bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

/* ---- Matrices [a b c d e f] como en PDF ---- */
const mul = (m, n) => [m[0]*n[0]+m[2]*n[1], m[1]*n[0]+m[3]*n[1], m[0]*n[2]+m[2]*n[3], m[1]*n[2]+m[3]*n[3], m[0]*n[4]+m[2]*n[5]+m[4], m[1]*n[4]+m[3]*n[5]+m[5]];
const inv = m => { const d = m[0]*m[3]-m[1]*m[2]; return [m[3]/d, -m[1]/d, -m[2]/d, m[0]/d, (m[2]*m[5]-m[3]*m[4])/d, (m[1]*m[4]-m[0]*m[5])/d]; };
const apply = (m, x, y) => [m[0]*x+m[2]*y+m[4], m[1]*x+m[3]*y+m[5]];

/* ---- Estado ----
   sources: archivos abiertos, inmutables: {id,name,bytes,password,pdf,meta[]}
   doc: lo que se deshace: páginas en orden, con sus elementos, y valores de formularios */
const sources = new Map();
const pictures = {};               // id -> dataURL (inmutable, fuera del historial)
let doc = { pages: [], forms: {} };
let past = [], future = [];
let docName = 'documento';
let clean = '';                    // estado al último guardado

const snap = () => JSON.stringify(doc);
let current = snap();
function commit() {                // registrar un cambio ya hecho en doc
  clearTimeout(Items.typed); Items.typed = 0; Marks.renew(); const s = snap();
  if (s === current) return;
  past.push(current); if (past.length > 200) past.shift();
  future = []; current = s; afterChange();
}
function travel(from, to) {
  if (!from.length) return;
  to.push(current); current = from.pop(); doc = JSON.parse(current);
  Items.dropSelection(); Viewer.sync(); Organizer.sync(); afterChange();
}
const undo = () => { Items.endEdit(); travel(past, future); }, redo = () => { Items.endEdit(); travel(future, past); };
function afterChange() {
  $('bUndo').disabled = !past.length; $('bRedo').disabled = !future.length;
  Store.saveState(); Panel.changed();
}

/* ---- Avisos ---- */
let toastT;
function toast(msg, ms = 4200) { $('toast').textContent = msg; $('toast').classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('on'), ms); }
function busy(msg, done, total, stop) {
  $('busy').hidden = !msg; $('busyX').hidden = !stop; $('busyX').onclick = stop || null; if (!msg) return;
  $('busyT').textContent = msg;
  if (total) { $('busyP').max = total; $('busyP').value = done; } else $('busyP').removeAttribute('value');
}
const tick = () => new Promise(r => setTimeout(r));

/* ---- PDF.js ---- */
class Embedded {                   // fuentes y decodificadores van incluidos: nada se pide a la red
  async fetch({ filename }) { const a = OKPDF_ASSETS.bin[filename]; if (!a) throw Error('Falta ' + filename); return b64bytes(a); }
}
let worker;
/* Worker clásico y no de módulo: es el único que los navegadores aceptan al abrir el archivo desde el disco */
function pdfWorker() {
  return worker ??= new Promise(res => {
    const inPage = () => { const s = el('script', { textContent: OKPDF_ASSETS.worker }); document.head.append(s); res(new pdfjsLib.PDFWorker()); };
    try {
      const w = new Worker(OKPDF_ASSETS.workerUrl || URL.createObjectURL(new Blob([OKPDF_ASSETS.worker], { type: 'text/javascript' })));
      w.onmessage = () => { w.onmessage = w.onerror = null; res(new pdfjsLib.PDFWorker({ port: w })); };
      w.onerror = e => { e.preventDefault(); w.terminate(); inPage(); };
    } catch { inPage(); }
  });
}
function askPassword(name, wrong) {
  return new Promise(res => {
    $('pwT').textContent = wrong ? 'Esa contraseña no abre ' + name + '. Prueba otra vez.' : 'Escríbela para abrir ' + name + '.';
    $('pwI').value = ''; const d = $('dPw'); d.returnValue = ''; d.showModal(); $('pwI').focus();
    d.onclose = () => res(d.returnValue === 'ok' ? $('pwI').value : null);
  });
}
const readPdf = async (bytes, more) => pdfjsLib.getDocument({ data: bytes.slice(), worker: await pdfWorker(), BinaryDataFactory: Embedded, useWorkerFetch: false, disableWorkerRendering: true, isEvalSupported: false, ...more });
/* Cambia el contenido de un archivo abierto sin tocar sus páginas ni lo que el usuario puso encima */
async function swapSource(src, bytes) {
  const pdf = await (await readPdf(bytes)).promise, old = src.pdf; Object.assign(src, { bytes, pdf, text: [] }); Store.written.delete(src.id); old.loadingTask.destroy();
}
async function addSource(name, bytes, id = uid()) {
  const src = { id, name, bytes, password: undefined, meta: [] };
  const task = await readPdf(bytes);
  let cancelled = false, abort; const aborted = new Promise((_, no) => abort = no); aborted.catch(() => {});
  // PDF.js puede fallar fuera de su promesa (navegador antiguo): sin esto quedaría «Abriendo» para siempre
  const broke = e => { if (/pdf\.min\.mjs/.test(e.filename || '')) abort(e.error || Error(e.message)); }; addEventListener('error', broke);
  task.onPassword = async (give, reason) => {
    const was = $('busyT').textContent; busy();
    const pw = await askPassword(name, reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD);
    if (pw === null) { cancelled = true; abort(Error('cancelado')); task.destroy(); return; }
    src.password = pw; busy(was); give(pw);
  };
  try { src.pdf = await Promise.race([task.promise, aborted]); } catch (e) { if (cancelled) throw Object.assign(Error('cancelado'), { cancelled }); throw e; } finally { removeEventListener('error', broke); }
  for (let i = 1; i <= src.pdf.numPages; i++) {
    const p = await src.pdf.getPage(i);
    src.meta.push({ view: p.view, rotate: p.rotate, unit: p.userUnit || 1 });
    if (i % 25 === 0) busy('Leyendo ' + name, i, src.pdf.numPages);
  }
  sources.set(id, src);
  return src;
}
const pagesOf = src => src.meta.map((_, i) => ({ id: uid(), src: src.id, i, rot: 0, items: src.items?.[i] || [] }));
const pageSize = (p, scale = 1) => { const m = sources.get(p.src).meta[p.i], [a, b, c, d] = m.view, q = (m.rotate + p.rot) % 180, w = (c - a) * m.unit * scale, h = (d - b) * m.unit * scale; return q ? [h, w] : [w, h]; };

/* ---- Entrada de archivos ---- */
async function imageToPdf(bytes) {
  const url = URL.createObjectURL(new Blob([bytes])), img = new Image();
  try { img.src = url; await img.decode(); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  const land = img.naturalWidth > img.naturalHeight, W = land ? 841.89 : 595.28, H = land ? 595.28 : 841.89, m = 24;
  const k = Math.min((W - 2*m) / img.naturalWidth, (H - 2*m) / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
  // Pasar por canvas respeta la orientación EXIF de las fotos
  const c = el('canvas', { width: img.naturalWidth, height: img.naturalHeight }); const x = c.getContext('2d'); x.drawImage(img, 0, 0);
  const png = bytes[0] === 0x89, blob = await new Promise(r => c.toBlob(r, png ? 'image/png' : 'image/jpeg', .92));
  const data = new Uint8Array(await blob.arrayBuffer()), out = await PDFLib.PDFDocument.create();
  out.addPage([W, H]).drawImage(png ? await out.embedPng(data) : await out.embedJpg(data), { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h });
  return out.save();
}
async function openFiles(files, { append = false, at = doc.pages.length, url = '', drive = null, key: known = '', shelf = true } = {}) {
  files = [...files]; if (!files.length) return;
  if (files.length > 1 && !append && !url && Home.tab === 'lib') return Shelf.several(files);
  const fresh = [], failed = []; let why, book = null;
  for (const f of files) {
    busy('Abriendo ' + f.name); await tick();
    try {
      if (f.unread) throw f.unread; let bytes = new Uint8Array(await f.arrayBuffer()); if (!bytes.length) throw Object.assign(Error('vacío'), { empty: true });
      if (Epub.is(bytes)) { if (append || files.length > 1) throw Object.assign(Error('libro'), { book: true }); Store.url = url; await Book.open(f.name, bytes, undefined, !drive, drive).then(() => { if (Store.drive = drive) Store.clear(); }, e => { throw Object.assign(e, { epub: true }); }); busy(); return true; }
      const isImg = (bytes[0] === 0x89 && bytes[1] === 0x50) || (bytes[0] === 0xff && bytes[1] === 0xd8) || /^ftyp(hei|mif)/.test(String.fromCharCode(...bytes.subarray(4, 11)));
      if (!isImg && !new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).includes('%PDF')) throw Object.assign(Error('otro formato'), { other: true });
      if (isImg) bytes = await imageToPdf(bytes);
      const key = known || Reading.print(bytes), src = await addSource(f.name, bytes); src.key = key; book = isImg || src.password ? null : { key, name: f.name, bytes, pages: src.meta.length, drive, pdf: src.pdf }; await Reedit.unpack(src); fresh.push(src);
    } catch (e) { if (!e.cancelled) { console.warn(e); failed.push(f.name); why ??= f.unread || e.empty ? 'unread' : e; } }
  }
  busy();
  if (failed.length) toast('No pude abrir ' + failed.join(', ') + '. ' + (why === 'unread' ? 'El archivo llegó vacío.' + (Touch.ios ? ' Si está en iCloud, mantenlo presionado en Archivos, toca Descargar ahora y prueba otra vez. ' + Main.drive() : '') : why.book ? 'Un libro ePub se abre solo: no se puede unir con otros archivos.' : why.epub ? Book.why(why) : why.other ? 'No es un PDF, una imagen ni un libro ePub.' : `Puede estar dañado. Detalle: ${String(why.message || why.name).slice(0, 120)}`), 12000);
  if (!fresh.length) return;
  if (append || fresh.length > 1) for (const s of fresh) for (const it of (s.items || []).flat()) delete it?.grp;
  const pages = fresh.flatMap(pagesOf);
  if (append && doc.pages.length) {
    doc.pages.splice(at, 0, ...pages); Viewer.sync(); Organizer.sync(); commit();
    toast(pages.length === 1 ? 'Se agregó 1 página' : 'Se agregaron ' + pages.length + ' páginas');
  } else {
    Store.url = url; Store.drive = drive; Reading.now(); const was = fresh.length === 1 && Reading.find(fresh[0]);
    Focus.set(false); const keep = new Set(fresh.map(s => s.id)); // salir de Leer mide las hojas de antes: primero eso, después soltar sus archivos
    for (const [id, s] of sources) if (!keep.has(id)) { s.pdf.loadingTask.destroy(); sources.delete(id); }
    Shelf.cur = ''; await start(pages, fresh[0].name.replace(/\.[a-z]+$/i, '') + (fresh.length > 1 ? ' unido' : ''), {}, fresh.length === 1 ? fresh[0].marks : {}); if (fresh.length === 1 && !url) Shelf.cur = fresh[0].key;
    // Desde Biblioteca se entra a leer; desde Escritorio, con las herramientas
    Home.spot = shelf && !url && book && fresh.length === 1 ? Home.tab : 'desk'; if (Home.spot === 'lib') Focus.set(true); if (was) Reading.back(fresh[0], was); if (!Focus.on) Ocr.check();
    if (shelf && !url && book && fresh.length === 1) Shelf.add(book);
  }
  Store.saveState(); return true;
}
async function start(pages, name, forms = {}, marks = {}) {
  Book.close(); Focus.set(false); Home.pending = ''; doc = { pages, forms, ...marks }; past = []; future = []; current = snap(); clean = current;
  docName = name; $('fname').value = name; Store.told = false;
  document.body.classList.remove('empty'); setView('read'); $('toast').classList.remove('on');
  Items.dropSelection(); Items.setTool('select'); Viewer.reset(); Organizer.reset(); afterChange();
}
function setView(v) {
  document.body.classList.toggle('reading', v === 'read'); document.body.classList.toggle('organizing', v !== 'read');
  $('bRead').setAttribute('aria-pressed', v === 'read'); $('bOrg').setAttribute('aria-pressed', v !== 'read');
  if (v === 'read') Viewer.sync(); else { Items.dropSelection(); Organizer.sync(); }
}

/* ---- Copia local de la sesión (IndexedDB de este navegador) ---- */
const Store = {
  db: null, t: 0,
  open() { return this.db ??= new Promise((ok, no) => { const r = indexedDB.open('okpdf', 1); r.onupgradeneeded = () => r.result.createObjectStore('s'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); },
  // iOS a veces cierra la base por su cuenta: se abre de nuevo una vez antes de darla por perdida
  async begin(mode) { for (let n = 0; ; n++) try { return (await this.open()).transaction('s', mode); } catch (e) { this.db = null; if (n) throw e; } },
  async run(mode, fn) {
    const t = await this.begin(mode), q = fn(t.objectStore('s'));
    return new Promise((ok, no) => { t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error || Error('La base no respondió')); });
  },
  // Un PDF con contraseña no se guarda: quedaría copia de un archivo que alguien quiso proteger
  allowed: () => ![...sources.values()].some(s => s.password),
  // Cada pestaña es dueña de lo que escribe: si la copia es de otra pestaña, se reemplaza entera
  sid: crypto.randomUUID?.() || uid(), written: new Set(), url: '', drive: null,
  // Sin copia: un PDF de un sitio web que no se ha modificado, o uno de Google Drive sin cambios por guardar (y se borra la que hubiera)
  skip() { if (this.drive) { if (current !== clean) return false; this.clear(); return true; } return !!this.url && current === clean && !past.length; },
  saveState() {
    clearTimeout(this.t); this.mark();
    this.t = setTimeout(() => { if (doc.pages.length && !this.skip()) this.keep(); }, 500);
  },
  /* Hay cambios y ninguna copia que los respalde: se dice una vez por documento, y el botón Guardar queda con una señal hasta guardar */
  lost: false, told: false, safe() { return !this.lost && this.allowed(); },
  mark() { document.body.classList.toggle('unsafe', doc.pages.length > 0 && current !== clean && !this.safe()); },
  keep() {
    return this.flush().then(() => { this.lost = false; return true; }, e => { console.warn('Sin copia local', e); this.lost = true; return false; }).then(ok => {
      this.mark(); if (!this.told && document.body.classList.contains('unsafe')) { this.told = true; toast(this.allowed() ? 'No pude guardar una copia de tus cambios en este dispositivo; puede faltar espacio. Guarda el PDF antes de cerrar OKPDF o de abrir otro.' : 'Este PDF tiene contraseña, así que OKPDF no deja copia de tus cambios en este dispositivo. Guárdalo antes de cerrar.', 10000); } return ok;
    });
  },
  async flush() {
    const live = [...sources.values()], ok = this.allowed(), t = await this.begin('readwrite'), o = t.objectStore('s'), q = o.get('state');
    let why; q.onsuccess = () => { try {
      const mine = q.result?.sid === this.sid; if (!ok) { if (mine) o.clear(); this.written.clear(); return; }
      if (!mine) { o.clear(); this.written.clear(); }
      for (const id of this.written) if (!sources.has(id)) { o.delete('src:' + id); this.written.delete(id); }
      for (const s of live) if (!this.written.has(s.id)) { o.put({ id: s.id, name: s.name, bytes: s.bytes, key: s.key }, 'src:' + s.id); this.written.add(s.id); }
      o.put({ sid: this.sid, url: this.url, drive: this.drive, shelf: true, lib: Home.spot === 'lib', key: Shelf.cur, dirty: current !== clean, doc, pictures, docName, at: Date.now() }, 'state');
    } catch (e) { why = e; t.abort(); } };
    return new Promise((ok, no) => { t.oncomplete = () => ok(); t.onabort = t.onerror = () => { this.written.clear(); no(why || t.error || Error('La base no respondió')); }; });
  },
  clear() { clearTimeout(this.t); this.written.clear(); return this.run('readwrite', o => o.clear()).catch(() => {}); },
  peek() { return this.run('readonly', o => o.get('state')).catch(() => null); },
  async restore() {
    let st, begun = false; const added = []; try { st = await this.run('readonly', o => o.get('state')); } catch (e) { console.warn(e); return this.failed('ese documento', () => this.restore()); }
    if (!st?.doc) { toast('Esa copia ya no está en este dispositivo. Abre el archivo de nuevo.', 7000); Shelf.session = null; $('sBack').hidden = true; return Shelf.draw(); }
    busy('Recuperando ' + st.docName);
    try {
      for (const id of new Set(st.doc.pages.map(p => p.src))) {
        const s = await this.run('readonly', o => o.get('src:' + id)); if (!s) throw Error('Falta el archivo en la copia');
        const key = s.key || Reading.print(s.bytes); if (!sources.has(id)) added.push(id); (await addSource(s.name, s.bytes, id)).key = key; // las copias de antes de 1.9.5 no traen huella
      }
      Object.assign(pictures, st.pictures); this.url = st.url || ''; this.drive = st.drive || null; Shelf.cur = st.key ?? ''; begun = true; await start(st.doc.pages, st.docName, st.doc.forms, { num: st.doc.num, mark: st.doc.mark }); if (st.dirty ?? this.drive) clean = ''; // tenía cambios sin guardar
      const last = [...sources.values()].filter(s => s.key).map(s => [s, Reading.find(s)]).filter(x => x[1]).sort((a, b) => b[1][2] - a[1][2])[0]; if (last) Reading.back(...last);
    } catch (e) { // la copia no se toca: es lo único que queda de esos cambios
      console.warn(e); for (const id of begun ? [...sources.keys()] : added) { sources.get(id)?.pdf?.loadingTask?.destroy(); sources.delete(id); }
      if (begun) { doc = { pages: [], forms: {} }; past = []; future = []; current = clean = snap(); Shelf.cur = ''; this.mark(); clearTimeout(this.t); document.body.classList.remove('reading', 'organizing'); document.body.classList.add('empty'); if (st.dirty) Home.pending = st.docName; }
      busy(); return this.failed(st.docName, () => this.restore(), st.dirty);
    }
    busy();
  },
  failed(name, again, dirty = true) {
    const d = $('dBack'); $('backT').textContent = `La copia de «${name}» sigue en este dispositivo${dirty ? ', con los cambios que no habías guardado' : ''}. Prueba otra vez, ahora o más tarde. Si la descartas, ${dirty ? 'esos cambios se pierden' : 'tendrás que abrir el archivo de nuevo'}.`;
    $('backGo').onclick = () => { d.close(); again(); }; $('backNo').onclick = async () => { d.close(); await this.clear(); Shelf.session = null; Home.pending = ''; $('sBack').hidden = true; Shelf.draw(); }; if (!d.open) d.showModal();
  }
};
