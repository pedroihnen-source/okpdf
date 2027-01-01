/* Abrir un PDF de Google Drive sin guardar copia. La elección ocurre en una página de Google (selector por redirección), que funciona en iPhone y iPad porque
   no necesita ventanas emergentes ni cookies de terceros. El permiso «drive.file» solo da acceso a los archivos que la persona elige.
   ID es el identificador público del cliente web de Google; no es una clave secreta. Vacío: el botón no aparece. */
const Drive = {
  ID: '', API: 'https://www.googleapis.com/drive/v3/files/', ASK: 'okpdf-drive-ida', LAST: 'okpdf-drive', KEY: 'okpdf-drive-permiso', back: null,
  get(s, k) { try { return JSON.parse(s.getItem(k)); } catch { return null; } },
  put(s, k, v) { try { v ? s.setItem(k, JSON.stringify(v)) : s.removeItem(k); } catch { /* sin memoria en este navegador */ } },
  /* La respuesta de Google viene en la dirección: se lee y se borra de inmediato */
  take() {
    const q = new URLSearchParams(location.hash.slice(1)); for (const [k, v] of new URLSearchParams(location.search)) if (!q.has(k)) q.set(k, v);
    if (!this.ID || !q.has('state') || !(q.has('access_token') || q.has('error'))) return; history.replaceState(null, '', location.pathname); this.back = q; Main.picking = true;
  },
  go(file) {
    const state = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''), p = { client_id: this.ID, redirect_uri: location.origin + location.pathname.replace(/index\.html$/, ''), response_type: 'token', scope: 'https://www.googleapis.com/auth/drive.file', state };
    if (!file) Object.assign(p, { prompt: 'consent', trigger_onepick: 'true', mimetypes: 'application/pdf,application/epub+zip' });
    if (!navigator.onLine) return toast('Para abrir un PDF de Google Drive necesitas conexión a internet.'); this.put(localStorage, this.ASK, { state, file, at: Date.now() }); location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams(p));
  },
  async finish() {
    const q = this.back; this.back = null; if (!q) return; const ask = this.get(localStorage, this.ASK); this.put(localStorage, this.ASK);
    try {
      if (ask && q.get('state') !== ask.state) return toast('Google respondió a otro pedido. Prueba otra vez.');
      if (q.has('error')) return toast(q.get('error') === 'access_denied' ? 'No se abrió ningún archivo de Google Drive.' : 'Google no dio el permiso. Detalle: ' + q.get('error').slice(0, 80), 9000);
      const token = q.get('access_token'), id = (q.get('picked_file_ids') || '').split(',')[0] || ask?.file?.id; if (!id) return toast('No elegiste ningún PDF.');
      // iOS puede volver en una ventana aparte, que no conoce el pedido: se confirma antes de abrir
      if (!ask && !await this.confirm()) return; this.put(sessionStorage, this.KEY, { token, until: Date.now() + (+q.get('expires_in') || 3000) * 1000 - 60000 }); await this.open(id, token);
    } finally { Main.picking = false; }
  },
  confirm() {
    return new Promise(res => { const d = el('dialog', { className: 'ready' }), y = el('button', { type: 'button', className: 'main', textContent: 'Abrir' }), n = el('button', { type: 'button', textContent: 'Cancelar' }); let out = false; d.append(el('h2', { textContent: '¿Abrir el PDF de Google Drive?' }), el('p', { textContent: 'Ábrelo solo si acabas de elegirlo.' }), el('div', { className: 'row end' }, n, y)); document.body.append(d); y.onclick = () => { out = true; d.close(); }; n.onclick = () => d.close(); d.onclose = () => { d.remove(); res(out); }; d.showModal(); });
  },
  async open(id, token) {
    const call = async tail => { const r = await fetch(this.API + encodeURIComponent(id) + tail, { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' }); if (!r.ok) throw Object.assign(Error('Google ' + r.status), { status: r.status }); return r; }; let f;
    try {
      busy('Abriendo desde Google Drive'); const m = await (await call('?fields=name,size&supportsAllDrives=true')).json(), r = await call('?alt=media&supportsAllDrives=true'), parts = []; let n = 0, shown = 0;
      for (const rd = r.body.getReader(); ;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; if (+m.size && n - shown > m.size / 50) { shown = n; busy('Abriendo ' + m.name, n, +m.size); } } f = new File(parts, m.name);
    } catch (e) {
      console.warn('Drive', e); if (e.status === 401) this.put(sessionStorage, this.KEY);
      return toast(e.status === 401 ? 'El permiso de Google venció. Prueba otra vez.' : e.status === 403 || e.status === 404 ? 'Google Drive no dejó leer ese archivo. Elígelo de nuevo con Abrir desde Google Drive. Detalle: ' + e.status : 'No pude traer el PDF de Google Drive. Revisa la conexión y prueba otra vez.', 10000);
    } finally { busy(); }
    await Main.ready; const drive = { id, name: f.name }; if (await openFiles([f], { drive })) this.put(localStorage, this.LAST, drive);
  },
  async init() {
    if (!this.ID) return; const b = el('button', { id: 'sDrive', className: 'big', type: 'button', textContent: 'Abrir desde Google Drive' }); $('sOpen').after(b); b.onclick = () => Home.leave(() => this.go());
    const back = !!this.back; await this.finish(); if (back && (doc.pages.length || Book.on)) return;
    // «Seguir con…»: del último PDF de Drive solo se recuerda cuál era; se vuelve a pedir a Google
    const last = this.get(localStorage, this.LAST), st = await Store.peek(); if (!last?.id || st?.doc?.pages?.length || st?.book || doc.pages.length || Book.on) return;
    const s = $('sBack'); s.textContent = `Seguir con ${last.name.replace(/\.(pdf|epub)$/i, '')} (Google Drive)`; s.hidden = false; s.onclick = () => { const k = this.get(sessionStorage, this.KEY); k && k.until > Date.now() ? this.open(last.id, k.token) : this.go(last); };
  }
};
Drive.take(); addEventListener('DOMContentLoaded', () => Drive.init());
