/* Arranque, botones y atajos. */
const Main = {
  append: false, picking: false,        // picking: el selector está abierto; recargar la página perdería lo elegido
  choose(append) {
    this.append = append; this.picking = true; const n = $('fileIn');
    // iPhone y iPad: de a uno, para que tocarlo baste para abrirlo. Sin imágenes en el filtro, iOS abre directo Archivos en vez de preguntar antes por Fototeca o Cámara;
    // «octet-stream» equivale a cualquier archivo, para que ningún PDF salga en gris. Al agregar páginas se pueden elegir varios, también fotos.
    if (Touch.ios) { append ? n.removeAttribute('accept') : n.accept = 'application/pdf,application/epub+zip,application/octet-stream'; n.multiple = append; } this.mark(true); n.click();
  },
  /* iOS puede no entregar el archivo de otra app (Google Drive) o cerrar OKPDF con el selector abierto: que nunca quede en silencio */
  drive: () => $('sDrive') ? 'Si es de Google Drive, usa el botón Google Drive.' : 'iOS no siempre entrega los archivos de Google Drive.',
  mark(on) { if (Touch.ios) try { on ? localStorage.setItem('okpdf-eligiendo', Date.now()) : localStorage.removeItem('okpdf-eligiendo'); } catch { /* sin memoria en este navegador */ } },
  lost() { let t = 0; try { t = +localStorage.getItem('okpdf-eligiendo'); } catch { /* igual */ } this.mark(false); if (t && Date.now() - t < 6e5) toast('El iPhone o iPad reinició OKPDF mientras elegías el archivo. Prueba otra vez. ' + this.drive(), 16000); },
  /* Un archivo que recién se descarga puede fallar en la primera lectura */
  load: list => Promise.all(list.map(async x => { try { return new File([await Main.read(x)], x.name, { type: x.type }); } catch (err) { console.warn(err); return Object.assign(new File([], x.name), { unread: err }); } })),
  async read(f) {
    for (let k = 0, why; ; k++) { try { const b = await f.arrayBuffer(); if (b.byteLength || !Touch.ios || k > 2) return b; } catch (e) { why = e; if (!Touch.ios || k > 2) throw why; } await new Promise(r => setTimeout(r, 400 * 2 ** k)); }
  }
};
addEventListener('DOMContentLoaded', async () => {
  Touch.init(); Viewer.init(); Items.init(); Signature.init(); Organizer.init(); Finder.init(); Marks.init(); Stamps.init(); Notes.init(); Menu.init(); Ask.init(); Focus.init(); Book.init(); Night.init(); Dict.init(); Home.init();
  const ready = Main.ready = Metrics.init();
  const pick = append => { const go = () => Main.choose(append); append ? go() : Home.leave(go); };
  $('bOpen').onclick = $('sOpen').onclick = () => pick(false);
  $('fileIn').onchange = async e => {
    // Se lee todo antes de vaciar el campo: en iOS el archivo elegido es una copia temporal
    const n = e.target, list = [...n.files]; Main.mark(false); if (!list.length) { Main.picking = false; return toast('No llegó ningún archivo. ' + Main.drive(), 16000); } busy(list.length > 1 ? 'Leyendo archivos' : 'Leyendo ' + (list[0]?.name || 'el archivo'));
    const f = await Main.load(list);
    n.value = ''; try { await ready; } finally { busy(); } try { await openFiles(f, { append: Main.append }); } finally { Main.picking = false; }
  };
  $('fileIn').addEventListener('cancel', () => { Main.picking = false; Main.mark(false); if (Touch.ios) toast('No llegó ningún archivo. ' + Main.drive(), 8000); }); if (Touch.ios) Main.lost();
  $('bUndo').onclick = undo; $('bRedo').onclick = redo; $('bSave').onclick = () => save(); $('bWord').onclick = saveWord;
  $('bRead').onclick = () => setView('read'); $('bOrg').onclick = () => setView('org');
  $('fname').onchange = e => { docName = e.target.value.trim().replace(/\.pdf$/i, '') || docName; e.target.value = docName; Store.saveState(); };
  for (const b of document.querySelectorAll('dialog [data-x]')) b.onclick = () => { const d = b.closest('dialog'); d.returnValue = ''; d.close(); };

  let depth = 0, own = false; const veil = on => { if (!on) depth = 0; document.body.classList.toggle('dragging', on); }, hasFiles = e => [...e.dataTransfer?.types || []].includes('Files'), takes = e => hasFiles(e) || Touch.ios && !own && !e.target.closest?.('input,textarea'); // en el iPad hay apps que no declaran el archivo hasta soltarlo
  addEventListener('dragstart', () => { own = true; }); addEventListener('dragend', () => { own = false; veil(false); });
  addEventListener('dragenter', e => { if (takes(e)) { e.preventDefault(); depth++; veil(true); } });
  addEventListener('dragleave', e => { if (takes(e) && --depth <= 0) veil(false); });
  addEventListener('dragover', e => { if (takes(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  addEventListener('drop', async e => { if (!takes(e)) return; e.preventDefault(); veil(false); const kinds = [...e.dataTransfer.types].join(', ');
    if (!e.dataTransfer.files.length) return toast('La otra app no entregó el archivo. Guárdalo en Archivos y ábrelo con Elegir archivos.' + (kinds ? ' Detalle: ' + kinds.slice(0, 80) : ''), 14000); const add = Home.open() && (!Touch.ios || document.body.classList.contains('organizing')), f = await Main.load([...e.dataTransfer.files]); await ready;
    // En el iPad, un adjunto arrastrado desde Mail se abre; solo en Páginas se agrega al documento
    add ? openFiles(f, { append: true }) : Home.leave(() => openFiles(f)); });

  addEventListener('keydown', e => {
    if (document.querySelector('dialog[open]') || !$('busy').hidden) return;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !/checkbox|radio/.test(e.target.type), mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), open = Home.open(), org = document.body.classList.contains('organizing');
    const run = fn => { e.preventDefault(); fn(); };
    if (mod && k === 'o') return run(() => pick(false)); if (!open) return;
    if (mod && k === 's') return run(() => save()); if (mod && k === 'p') return run(() => printPdf()); if (mod && k === 'f') return run(() => Finder.open());
    if (mod && (k === '=' || k === '+')) return run(() => Viewer.zoom(Viewer.scale * 1.2)); if (mod && k === '-') return run(() => Viewer.zoom(Viewer.scale / 1.2)); if (mod && k === '0') return run(() => Viewer.real());
    if (typing) return;
    if (mod && k === 'z') return run(e.shiftKey ? redo : undo); if (mod && k === 'y') return run(redo); if (mod && k === 'a' && org) return run(() => $('oAll').click()); if (mod || e.altKey) return;
    if (k === 'delete' || k === 'backspace') return run(() => Focus.on || (org ? Organizer.remove() : Items.remove()));
    if (org) return;
    if (Focus.on) { const d = { arrowleft: -1, pageup: -1, arrowright: 1, pagedown: 1 }[k]; if (k === 'escape') run(() => $('find').hidden ? Focus.set(false) : Finder.close()); else if (d) run(() => Viewer.go(Viewer.cur + d)); return; }
    if (k === 'escape') return run(() => { Items.setTool('select'); Items.dropSelection(); });
    const step = e.shiftKey ? 10 : 1, d = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] }[k]; if (d && Items.sel) return run(() => Items.nudge(...d));
    if (k === 'pagedown') return run(() => Viewer.go(Viewer.cur + 1)); if (k === 'pageup') return run(() => Viewer.go(Viewer.cur - 1));
    const t = TOOLS.find(t => t[3].toLowerCase() === k && k); if (t) run(() => Items.setTool(t[0]));
  });

  // Aviso solo si el trabajo se perdería: sin copia local y con cambios
  addEventListener('beforeunload', e => { if (doc.pages.length && current !== clean && !Store.safe()) e.preventDefault(); });

  // Instalada desde Claude como app de escritorio: icono propio en el Dock
  window.claude?.use?.('desktop').then(async d => {
    if (d?.install && !d.app?.dock) { // en la app de Claude, antes de instalar: botón en el inicio
      const b = $('sInstall'), show = st => { if (st === 'failed') return toast('No se pudo instalar. Inténtalo de nuevo desde el menú del título OKPDF.', 7000); if (st === 'cancelled' || st === 'opened') return; b.hidden = !(st === 'available' || (st === 'installed' && d.install.open)); b.textContent = st === 'installed' ? 'Abrir la app instalada' : 'Instalar en este computador'; b.dataset.st = st; };
      b.onclick = () => d.install[b.dataset.st === 'installed' ? 'open' : 'request']().then(show, () => show('failed')); show(await d.install.state()); return;
    }
    if (!d?.app?.dock) return; const im = new Image(); im.src = document.querySelector('.logo').src; await im.decode();
    const c = el('canvas', { width: 512, height: 512 }); c.getContext('2d').drawImage(im, 50, 50, 412, 412); await d.app.dock.setIcon(c.toDataURL('image/png'));
  }).catch(e => console.warn('icono', e));

  window.claude?.hot?.snapshot?.(() => ({ open: doc.pages.length > 0 || Book.on }));
  const st = await Store.peek();
  if (st?.doc?.pages?.length) { const b = $('sBack'); b.textContent = 'Seguir con ' + st.docName; b.onclick = async () => { await ready; return Store.restore(); }; }
  else if (st?.book) { const b = $('sBack'); b.textContent = 'Seguir con ' + st.book; b.onclick = async () => { await ready; return Book.restore(); }; }
  if (st?.dirty) Home.pending = st.docName; Home.spot = st?.book || st?.lib ? 'lib' : 'desk'; await Shelf.init(st); if (!Home.known) Home.set(Shelf.in('lib').length ? 'lib' : 'desk', false); // quien ya tenía lecturas parte en Biblioteca
  if ((st?.doc?.pages?.length || st?.book) && !Shelf.now()?.live) $('sBack').hidden = Shelf.has(Shelf.session); // en la lista ya está
  window.claude?.hot?.ready?.(d => { if (d?.open && st) ready.then(() => st.book ? Book.restore() : Store.restore()); });
});
