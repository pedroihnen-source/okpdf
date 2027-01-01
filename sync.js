/* Las mismas lecturas en iPhone y iPad: la lista y la página de cada libro van a un archivo del Google Drive de la persona («OKPDF lecturas.json»). Los libros no se suben.
   Usa el permiso «drive.file» de drive.js, que también cubre los archivos que crea la app. Google da el permiso por una hora: pasada esa hora hay que tocar Sincronizar. */
const Sync = {
  FILE: 'OKPDF lecturas.json', KEY: 'okpdf-sync', UP: 'https://www.googleapis.com/upload/drive/v3/files/', job: null, t: 0, moved: new Set(), bad: '',
  get st() { return Drive.get(localStorage, this.KEY) || {}; }, save(x) { Drive.put(localStorage, this.KEY, { ...this.st, ...x }); },
  seen: (x, read) => Math.max(x.at || 0, read[x.key]?.[2] || 0),
  /* Lo que llega de Drive se revisa: solo textos, números y fechas con la forma esperada */
  clean(j) {
    const num = v => Number.isFinite(v), txt = (v, n = 300) => typeof v === 'string' && v.length <= n, o = { books: {}, read: {}, gone: {} }, each = (x, f) => { for (const [k, v] of Object.entries(x && typeof x === 'object' ? x : {})) if (k !== '__proto__' && k.length < 300) f(k, v); };
    each(j?.books, (k, b) => { if (b && txt(b.key) && txt(b.name, 1000) && txt(b.title, 1000) && /^(pdf|epub)$/.test(b.kind) && num(b.at) && k === (b.drive ? 'drive:' + b.drive.id : b.key)) o.books[k] = { key: b.key, name: b.name, title: b.title, kind: b.kind, ...(num(b.pages) && { pages: b.pages }), ...(b.drive && { drive: { id: String(b.drive.id), name: String(b.drive.name) } }), at: b.at }; });
    each(j?.read, (k, r) => { if (Array.isArray(r) && r.length > 2 && r.length < 5 && r.every(num)) o.read[k] = r; }); each(j?.gone, (k, d) => { if (num(d)) o.gone[k] = d; }); return o;
  },
  /* De cada libro vale lo más reciente. Uno quitado vuelve solo si se leyó después */
  merge(a, b) {
    const o = { books: {}, read: {}, gone: {} }; for (const s of [a, b]) { for (const [k, x] of Object.entries(s.books)) if (!(o.books[k]?.at >= x.at)) o.books[k] = x; for (const [k, r] of Object.entries(s.read)) if (!(o.read[k]?.[2] >= r[2])) o.read[k] = r; for (const [k, d] of Object.entries(s.gone)) o.gone[k] = Math.max(d, o.gone[k] || 0); }
    const live = Object.entries(o.books).filter(([, x]) => this.seen(x, o.read) > (o.gone[x.key] || 0)).sort((p, q) => this.seen(q[1], o.read) - this.seen(p[1], o.read) || (p[0] < q[0] ? -1 : 1)).slice(0, 60); // mismo orden en todos: así se nota si algo cambió
    const keys = [...new Set(live.map(l => l[1].key))].sort(), gone = Object.entries(o.gone).filter(([, d]) => Date.now() - d < 180 * 864e5).sort((p, q) => p[0] < q[0] ? -1 : 1); return { v: 1, books: Object.fromEntries(live), read: Object.fromEntries(keys.filter(k => o.read[k]).map(k => [k, o.read[k]])), gone: Object.fromEntries(gone) };
  },
  async mine() {
    await Shelf.load(); const all = Reading.all(), books = {}, read = {}; for (const x of Shelf.in('lib')) { books[x.id] = { key: x.key, name: x.name, title: x.title, kind: x.kind, pages: x.pages, drive: x.drive, at: x.at }; if (all[x.key]) read[x.key] = all[x.key]; } return this.clean({ books, read, gone: this.st.gone });
  },
  async apply(all) {
    const read = Reading.all(), local = Shelf.items, out = [], put = []; for (const [k, r] of Object.entries(all.read)) if (r[2] > (read[k]?.[2] || 0)) { if (read[k] && (read[k][0] !== r[0] || read[k][1] !== r[1])) this.moved.add(k); read[k] = r; } Reading.write(read);
    for (const [id, b] of Object.entries(all.books)) { const same = local.find(x => x.id === id), twin = local.find(x => x.key === b.key && x.id !== id); if (same) { if (b.at > same.at) put.push({ ...same, ...b }); } else if (!twin || twin.away && b.drive) { if (twin) out.push(twin.id); put.push({ id, ...b, size: 0, ...(!b.drive && { away: true }) }); } }
    for (const x of local) if (!x.size && Shelf.place(x) === 'lib' && all.gone[x.key] && !all.books[x.id]) out.push(x.id); // una copia guardada en este dispositivo no se borra desde otro
    const next = [...local.filter(x => !out.includes(x.id) && !put.some(p => p.id === x.id)), ...put].filter(x => Shelf.place(x) === 'lib').sort((a, b) => this.seen(b, read) - this.seen(a, read)), keep = put.filter(p => p.size || next.indexOf(p) < Shelf.MAX); await Shelf.run('readwrite', i => { for (const id of out) i.delete(id); for (const p of keep) i.put(p); }); await Shelf.load(); Shelf.draw();
  },
  async call(url, token, opt = {}) { const r = await fetch(url, { ...opt, headers: { Authorization: 'Bearer ' + token, ...opt.headers }, cache: 'no-store', signal: AbortSignal.timeout?.(12000) }); if (!r.ok) throw Object.assign(Error('Google ' + r.status), { status: r.status }); return r; },
  /* La cuenta que funcionó, para no volver a elegirla. Queda solo en este dispositivo */
  async who(token) { try { const m = (await (await this.call('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', token)).json()).user?.emailAddress; if (m) this.save({ mail: m }); } catch { /* se elegirá de nuevo */ } },
  token() { const k = Drive.get(localStorage, Drive.KEY); return k?.until > Date.now() ? k.token : ''; },
  flush() { Reading.now(); Book.keep(); },
  run() { return this.job ??= this.work().finally(() => { this.job = null; this.draw(); }); },
  async work() {
    const token = this.token(); clearTimeout(this.t); this.t = 0; if (!token || !navigator.onLine) return false; this.draw();
    try {
      const api = Drive.API.slice(0, -1), json = { 'Content-Type': 'application/json' }, q = new URLSearchParams({ q: `name = '${this.FILE}' and trashed = false`, orderBy: 'createdTime', pageSize: 10, fields: 'files(id)' }); let id = (await (await this.call(api + '?' + q, token)).json()).files?.[0]?.id, old = '', far = {};
      if (id) { old = await (await this.call(Drive.API + encodeURIComponent(id) + '?alt=media', token)).text(); try { far = JSON.parse(old); } catch { /* vacío */ } } if (far?.v > 1) { this.bad = 'Actualiza OKPDF para sincronizar.'; return false; }
      this.flush(); const all = this.merge(await this.mine(), this.clean(far)), text = JSON.stringify(all); await this.apply(all);
      if (text !== old) { id ||= (await (await this.call(api + '?fields=id', token, { method: 'POST', headers: json, body: JSON.stringify({ name: this.FILE, mimeType: 'application/json', description: 'Lecturas recientes de OKPDF. Si lo borras, se crea de nuevo al sincronizar.' }) })).json()).id; await this.call(this.UP + encodeURIComponent(id) + '?uploadType=media', token, { method: 'PATCH', headers: json, body: text }); }
      this.bad = ''; this.save({ on: true, at: Date.now() });
      return true;
    } catch (e) { console.warn('Sincronizar', e); if (e.status === 401) Drive.put(localStorage, Drive.KEY); this.bad = e.status === 401 ? '' : 'No se pudo sincronizar.' + (e.status ? ' Detalle: ' + e.status : ''); return false; }
  },
  /* Mientras se lee, a lo más cada 20 segundos */
  later() { if (this.st.on && this.token()) this.t ||= setTimeout(() => this.run(), 20000); },
  gone(x) { this.save({ gone: { ...this.st.gone, [x.key]: Date.now() } }); this.later(); },
  /* Al volver a la app, el libro abierto avanza a donde se leyó por última vez en otro dispositivo, si nadie lo movió entretanto */
  async wake() { if (document.hidden) { if (this.st.on) this.run(); return; } if (!this.st.on || !this.token() || Date.now() - (this.st.at || 0) < 5000) return this.draw(); const s = Shelf.now(), at = () => JSON.stringify(Reading.last[s?.key] || ''); this.flush(); const was = at(); await this.run(); this.flush(); if (s?.live && at() === was && !document.body.classList.contains('empty')) this.follow(s.key); },
  async follow(key) {
    if (!this.moved.delete(key)) return; const m = Reading.all()[key]; if (!m) return;
    if (Book.on && Book.key === key) { if (!Book.moving) await Book.jump(m[0], { at: m[1] }); } else { const k = doc.pages.findIndex(p => p.i === m[0] && sources.get(p.src)?.key === key); if (k < 0) return; Viewer.go(k, m[1]); Viewer.track(true); } toast('Sigues donde quedaste en tu otro dispositivo.');
  },
  async ask() {
    if (!navigator.onLine) return toast('Para sincronizar necesitas conexión a internet.'); if (this.token() && this.st.on) { const ok = await this.run(); return toast(ok ? 'Lecturas sincronizadas.' : this.bad || 'Google pide el permiso de nuevo. Toca Sincronizar otra vez.'); }
    if (!this.st.on && !await this.tell()) return; if (current !== clean && doc.pages.length) { if (!Store.allowed()) return Home.leave(() => Drive.go(null, true)); await Store.flush().catch(() => {}); } Drive.go(null, true);
  },
  tell() {
    return new Promise(res => { const d = el('dialog', {}), y = el('button', { type: 'button', className: 'main', textContent: 'Seguir con Google' }), n = el('button', { type: 'button', textContent: 'Ahora no' }); let out = false; d.append(el('h2', { textContent: 'Las mismas lecturas en iPhone y iPad' }), el('p', { textContent: `OKPDF guardará tu lista y la página de cada libro en tu Google Drive, en el archivo «${this.FILE}». Tus libros no se suben.` }), el('p', { textContent: 'Haz lo mismo en tu otro dispositivo, con la misma cuenta de Google.' }), el('div', { className: 'row end' }, n, y)); document.body.append(d); y.onclick = () => { out = true; d.close(); }; n.onclick = () => d.close(); d.onclose = () => { d.remove(); res(out); }; d.showModal(); });
  },
  draw() {
    const b = this.box; if (!b) return; const s = this.st, some = Shelf.in('lib').length, busy = !!this.job, late = s.on && !this.token(); some ? $('shelfL').after(b) : $('sOpen').closest('.row').after(b);
    b.firstChild.textContent = busy ? 'Sincronizando…' : s.on ? 'Sincronizar' : some ? 'Sincronizar con otro dispositivo' : 'Traer mis lecturas de otro dispositivo'; b.firstChild.disabled = busy; b.lastChild.textContent = this.bad || (s.on && s.at ? (late ? 'Última vez: ' : 'Al día: ') + Shelf.when(s.at).replace(/^(Hoy|Ayer)/, x => x.toLowerCase()) : '');
  },
  init() { if (!Drive.ID) return; const go = el('button', { type: 'button', className: 'link', id: 'sSync' }); go.onclick = () => this.ask(); this.box = el('div', { id: 'syncBox' }, go, el('small')); this.draw(); document.addEventListener('visibilitychange', () => this.wake()); }
};
window.Sync = Sync; addEventListener('DOMContentLoaded', () => Sync.init());
