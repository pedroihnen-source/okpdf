/* Abrir un PDF de Google Drive sin guardar copia. La elección ocurre en una página de Google (selector por redirección), que funciona en iPhone y iPad porque
   no necesita ventanas emergentes ni cookies de terceros. El permiso «drive.file» solo da acceso a los archivos que la persona elige.
   ID es el identificador público del cliente web de Google; no es una clave secreta. Vacío: el botón no aparece. */
const Drive = {
  ID: '418046087649-956bl6g6inbj0aeiu52gp246bj5tlu8j.apps.googleusercontent.com', API: 'https://www.googleapis.com/drive/v3/files/', ASK: 'okpdf-drive-ida', KEY: 'okpdf-drive-permiso', back: null,
  get(s, k) { try { return JSON.parse(s.getItem(k)); } catch { return null; } },
  put(s, k, v) { try { v ? s.setItem(k, JSON.stringify(v)) : s.removeItem(k); } catch { /* sin memoria en este navegador */ } },
  /* La respuesta de Google viene en la dirección: se lee y se borra de inmediato */
  take() {
    const q = new URLSearchParams(location.hash.slice(1)); for (const [k, v] of new URLSearchParams(location.search)) if (!q.has(k)) q.set(k, v);
    if (!this.ID || !q.has('state') || !(q.has('access_token') || q.has('error'))) return; history.replaceState(null, '', location.pathname); this.back = q; Main.picking = true;
  },
  /* Con una cuenta que ya dio permiso se pide primero sin pantallas (prompt=none); si Google necesita mostrar algo, lo dice y se repite con ellas. Elegir archivos siempre pasa por Google */
  go(file, sync, loud, only, acct) {
    const state = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''), p = { client_id: this.ID, redirect_uri: location.origin + location.pathname.replace(/index\.html$/, ''), response_type: 'token', scope: 'https://www.googleapis.com/auth/drive.file', state };
    // Un iPad puede tener varias cuentas: se elige la primera vez y después se usa la que funcionó
    const mail = acct ? '' : Sync.st.mail, pick = !file && !sync && !acct, quiet = !!mail && !pick && !loud, ask = quiet ? 'none' : [!mail && 'select_account', pick && 'consent'].filter(Boolean).join(' '); if (mail) p.login_hint = mail; if (ask) p.prompt = ask; if (pick) Object.assign(p, { trigger_onepick: 'true', allow_multiple: 'true', mimetypes: 'application/pdf,application/epub+zip', ...(only && { file_ids: only }) }); // «only»: un enlace de Drive, el selector muestra solo ese archivo
    if (!navigator.onLine) return toast('Para usar Google Drive necesitas conexión a internet.'); this.put(localStorage, this.ASK, { state, file, sync, quiet, acct, at: Date.now() }); location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams(p));
  },
  async finish() {
    const q = this.back; this.back = null; if (!q) return; const ask = this.get(localStorage, this.ASK); this.put(localStorage, this.ASK);
    try {
      if (ask && q.get('state') !== ask.state) return toast('Google respondió a otro pedido. Prueba otra vez.');
      if (q.has('error') && ask?.quiet) return this.go(ask.file, ask.sync, true); if (q.has('error')) return toast(q.get('error') === 'access_denied' ? ask?.acct ? 'No se cambió la cuenta de Google.' : ask?.sync ? 'No se sincronizó: falta tu permiso en Google.' : 'No se abrió ningún archivo de Google Drive.' : 'Google no dio el permiso. Detalle: ' + q.get('error').slice(0, 80), 9000);
      const token = q.get('access_token'), ids = (q.get('picked_file_ids') || '').split(',').filter(Boolean), id = ids[0] || ask?.file?.id; if (!id && !ask?.sync && !ask?.acct) return toast(ask ? 'No elegiste ningún PDF.' : 'Google no volvió a esta ventana. Ábrela otra vez desde tu pantalla de inicio y repite.', 9000);
      // iOS puede volver en una ventana aparte, que no conoce el pedido: se confirma antes de abrir
      if (!ask && !await this.confirm()) return;
      const was = Sync.st, mail = await Sync.who(token), other = !!was.mail && !!mail && mail !== was.mail; if (ask?.acct && !mail) return toast('No pude confirmar la cuenta nueva, así que no se cambió. Prueba otra vez.', 7000);
      // Con otra cuenta, Sincronizar se apaga: la lista de este equipo no pasa al Drive de otra persona sin que alguien lo pida
      if (mail) Sync.save({ mail, ...(other && { on: false, at: 0, gone: {} }) }); this.put(localStorage, this.KEY, { token, until: Date.now() + (+q.get('expires_in') || 3000) * 1000 - 60000 });
      this.draw(); Sync.draw(); if (ask?.acct) return toast(other ? `Ahora OKPDF usa ${mail}.` + (was.on ? ' Sincronizar quedó apagado. Actívalo si quieres usarlo con esta cuenta.' : '') : `OKPDF usa ${mail}.`, 8000);
      if (ask?.sync) { const ok = await Sync.run(); return toast(ok ? 'Lecturas sincronizadas.' : Sync.bad || 'No se pudo sincronizar.', 6000); } if (Sync.st.on) await Promise.race([Sync.run(), new Promise(r => setTimeout(r, 5000))]); ids.length > 1 ? await this.several(ids, token) : await this.open(id, token, true, ask?.file?.send);
    } finally { Main.picking = false; }
  },
  confirm() {
    return new Promise(res => { const d = el('dialog', { className: 'ready' }), y = el('button', { type: 'button', className: 'main', textContent: 'Abrir' }), n = el('button', { type: 'button', textContent: 'Cancelar' }); let out = false; d.append(el('h2', { textContent: '¿Abrir el PDF de Google Drive?' }), el('p', { textContent: 'Ábrelo solo si acabas de elegirlo.' }), el('div', { className: 'row end' }, n, y)); document.body.append(d); y.onclick = () => { out = true; d.close(); }; n.onclick = () => d.close(); d.onclose = () => { d.remove(); res(out); }; d.showModal(); });
  },
  /* Varios a la vez: quedan en Lecturas recientes, sin bajarlos. La huella de cada uno se conoce al abrirlo */
  async several(ids, token) {
    await Main.ready; busy('Agregando a tu lista'); let n = 0; const got = await Promise.all(ids.slice(0, Shelf.MAX).map(id => fetch(this.API + encodeURIComponent(id) + '?fields=name,mimeType&supportsAllDrives=true', { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(m => m && [id, m]).catch(() => null)));
    await Shelf.load(); for (const [id, m] of got.filter(Boolean).reverse()) { n++; if (!Shelf.items.some(x => x.id === 'drive:' + id)) await Shelf.add({ key: 'drive:' + id, name: m.name, kind: /epub/.test(m.mimeType) ? 'epub' : 'pdf', drive: { id, name: m.name } }); } if (got.some(Boolean) && got.every(g => !g || /epub/.test(g[1].mimeType))) Home.set('lib'); busy(); Shelf.draw();
    toast(n ? `${n === 1 ? 'Quedó 1 archivo' : `Quedaron ${n} archivos`} en tu ${Home.tab === 'lib' ? 'Biblioteca' : 'Escritorio'}. Toca la que quieras abrir.` + (n < ids.length ? ` Faltaron ${ids.length - n}.` : '') : 'No pude leer esos archivos de Google Drive. Prueba otra vez.', 7000);
  },
  /* «send»: se baja solo para el envío, sin abrirlo ni dejar copia */
  async open(id, token, fresh, send) {
    const call = async tail => { const r = await fetch(this.API + encodeURIComponent(id) + tail, { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' }); if (!r.ok) throw Object.assign(Error('Google ' + r.status), { status: r.status }); return r; }; let f;
    try {
      busy(send ? 'Trayendo el archivo de Google Drive' : 'Abriendo desde Google Drive'); const m = await (await call('?fields=name,size&supportsAllDrives=true')).json(), r = await call('?alt=media&supportsAllDrives=true'), parts = []; let n = 0, shown = 0;
      for (const rd = r.body.getReader(); ;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; if (+m.size && n - shown > m.size / 50) { shown = n; busy((send ? 'Preparando ' : 'Abriendo ') + m.name, n, +m.size); } } f = new File(parts, m.name);
    } catch (e) {
      console.warn('Drive', e); if (e.status === 401) { this.put(localStorage, this.KEY); if (!fresh) return this.go({ id, send }); }
      return toast(e.status === 401 ? 'El permiso de Google venció. Prueba otra vez.' : e.status === 403 || e.status === 404 ? 'Google Drive no dejó leer ese archivo. Revisa qué cuenta de Google estás usando o elígelo de nuevo con el botón Google Drive. Detalle: ' + e.status : 'No pude traer el PDF de Google Drive. Revisa la conexión y prueba otra vez.', 10000);
    } finally { busy(); }
    if (send) return Share.file(f.name, new Uint8Array(await f.arrayBuffer())); await Main.ready; await openFiles([f], { drive: { id, name: f.name } });
  },
  async init() {
    if (!this.ID) return; const b = el('button', { id: 'sDrive', className: 'big', type: 'button' }); b.append(el('span', { className: 'x', textContent: 'Google ' }), 'Drive'); b.setAttribute('aria-label', 'Abrir desde Google Drive'); $('sOpen').after(b); b.onclick = () => Home.leave(() => this.go());
    this.line = el('button', { type: 'button', id: 'sAcct', className: 'link', hidden: true }); this.line.onclick = () => this.account(); document.querySelector('.say .fine').before(this.line); this.draw();
    await this.finish();
  },
  /* La cuenta en uso, a la vista en el inicio: se puede cambiar por otra o quitar de este equipo */
  draw() { const b = this.line, m = Sync.st.mail; if (!b) return; b.hidden = !m; b.textContent = m ? `Cuenta de Google: ${m}. Cambiar` : ''; },
  account() {
    const d = el('dialog', { id: 'dAcct' }), b = (t, c) => el('button', { type: 'button', textContent: t, className: c || '' }), ch = b('Cambiar cuenta', 'main'), no = b('Quitar de este equipo'), x = b('Cerrar'), on = Sync.st.on;
    d.append(el('h2', { textContent: 'Cuenta de Google' }), el('p', {}, 'En este equipo, OKPDF usa ', el('b', { textContent: Sync.st.mail }), '.'), el('p', { textContent: 'Al cambiarla o quitarla, tu lista sigue aquí, pero los archivos de Google Drive solo se abren con una cuenta que tenga acceso a ellos.' + (on ? ' Sincronizar se apaga.' : '') }), el('div', { className: 'acts' }, ch, no, x)); document.body.append(d);
    ch.onclick = () => { d.close(); Home.leave(() => this.go(null, false, true, null, true)); }; no.onclick = async () => { no.disabled = ch.disabled = true; await this.forget(); d.close(); toast('OKPDF ya no usa esa cuenta en este equipo.', 6000); }; x.onclick = () => d.close(); d.onclose = () => d.remove(); d.showModal();
  },
  /* No revoca el permiso en Google: eso lo quitaría también de los otros equipos de la persona */
  async forget() { await Sync.job; clearTimeout(Sync.t); Sync.t = 0; Sync.bad = ''; this.put(localStorage, this.KEY); this.put(localStorage, Sync.KEY); this.draw(); Sync.draw(); },
  /* Desde Lecturas recientes: el permiso sobre ese archivo ya existe, se vuelve a pedir el PDF a Google */
  again(file) { const k = this.get(localStorage, this.KEY); k && k.until > Date.now() ? this.open(file.id, k.token, false, file.send) : this.go(file); }
};
window.Drive = Drive; Drive.take(); addEventListener('DOMContentLoaded', () => Drive.init());
