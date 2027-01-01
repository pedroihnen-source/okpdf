/* Abrir un PDF o ePub publicado en un sitio web, a partir de su enlace. Se baja directo desde este dispositivo, sin servicios intermediarios:
   si el sitio no deja que otra página lea sus archivos (CORS), se explica cómo bajarlo. */
const Link = {
  MAX: 300e6, ctl: null,
  /* Direcciones que llevan a una vista previa y no al archivo */
  tidy(s) {
    s = s.trim().replace(/^<|>$/g, ''); if (!s || /\s/.test(s)) return null; let u; try { u = new URL(/^[a-z][a-z\d+.-]*:/i.test(s) && !/^[\w.-]+:\d/.test(s) ? s : 'https://' + s); } catch { return null; }
    if (!/^https?:$/.test(u.protocol) || !/\.|^localhost$/.test(u.hostname) || u.username) return null; if (u.protocol === 'http:' && location.protocol === 'https:') u.protocol = 'https:';
    const g = u.hostname === 'github.com' && /^\/([^/]+\/[^/]+)\/(?:blob|raw)\/(.+)$/.exec(u.pathname); if (g) u = new URL(`https://raw.githubusercontent.com/${g[1]}/${g[2]}`);
    if (/^(www\.)?dropbox\.com$/.test(u.hostname)) { u.hostname = 'dl.dropboxusercontent.com'; u.searchParams.delete('dl'); } return u;
  },
  drive(u) { return /^(drive|docs)\.google\.com$/.test(u.hostname) ? /\/file\/(?:u\/\d+\/)?d\/([\w-]{10,})/.exec(u.pathname)?.[1] || u.searchParams.get('id') || '' : null; },
  name(u, r, epub) {
    const h = r.headers.get('content-disposition') || '', dec = s => { try { return decodeURIComponent(s); } catch { return s; } }, c = /filename\*=(?:UTF-8'')?"?([^";]+)/i.exec(h)?.[1] || /filename="?([^";]+)/i.exec(h)?.[1], ext = epub ? '.epub' : '.pdf';
    const n = dec(c || u.pathname.split('/').filter(Boolean).pop() || u.hostname).replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').slice(0, 150); return n.toLowerCase().endsWith(ext) ? n : n.replace(/\.(pdf|epub|php|aspx?|html?)$/i, '') + ext;
  },
  async get(u, step) {
    const c = this.ctl = new AbortController(); let r; try { r = await fetch(u, { signal: c.signal, credentials: 'omit', referrerPolicy: 'no-referrer' }); } catch (e) { throw c.signal.aborted ? e : Object.assign(Error('bloqueado'), { why: 'shut' }); }
    if (!r.ok) throw Object.assign(Error('HTTP ' + r.status), { why: r.status === 404 || r.status === 410 ? 'none' : r.status === 401 || r.status === 403 ? 'login' : 'shut' });
    const all = +r.headers.get('content-length') || 0, big = () => Object.assign(Error('grande'), { why: 'big' }), parts = []; let n = 0, head = null; if (all > this.MAX) { c.abort(); throw big(); }
    for (const rd = r.body.getReader(); ;) {
      const { done, value } = await rd.read(); if (value) { parts.push(value); n += value.length; step(n, all); } if (n > this.MAX) { c.abort(); throw big(); }
      // Con el comienzo basta para saber si es un archivo o una página: no se baja el resto
      if (!head && (done || n >= 1024)) { head = new Uint8Array(await new Blob(parts).slice(0, 1024).arrayBuffer()); const t = new TextDecoder('latin1').decode(head); if (!t.includes('%PDF') && !t.startsWith('PK')) { c.abort(); throw Object.assign(Error('otro'), { why: 'page' }); } }
      if (done) break;
    }
    return new File(parts, this.name(new URL(r.url || u), r, head[0] === 0x50));
  },
  say: {
    bad: ['Ese enlace no está completo. Cópialo de nuevo desde la página.'],
    shut: ['No pude leer ese archivo. Puede que el sitio no lo permita, o que no haya conexión.', 1], login: ['Ese sitio pide permiso o una cuenta para bajar el archivo.', 1], none: ['En esa dirección ya no hay ningún archivo. Revisa el enlace.'],
    page: ['Ese enlace lleva a una página, no al archivo. En la página, mantén el dedo sobre el enlace de descarga, copia ese enlace y pégalo aquí.', 1], big: ['El archivo es demasiado grande para abrirlo desde un enlace.', 1]
  },
  fail(why, u) {
    const [t, out] = this.say[why] || this.say.shut, a = out && u && el('a', { href: u.href, target: '_blank', rel: 'noopener noreferrer', textContent: 'Abrir el enlace en el navegador' });
    this.note.replaceChildren(el('p', { textContent: t }), ...(a ? [el('p', { textContent: 'También puedes bajarlo desde el navegador y abrirlo aquí desde tus archivos.' }), el('p', {}, a)] : [])); this.note.hidden = false;
  },
  async run() {
    const u = this.tidy(this.input.value), id = u && this.drive(u); this.note.hidden = true; if (!u) return this.fail('bad');
    if (id !== null) { if (!id || !Drive.ID) { this.note.replaceChildren(el('p', { textContent: 'Ese enlace es de Google Drive. Ábrelo con el botón Google Drive.' })); this.note.hidden = false; return; } this.box.close(); return Home.leave(() => Drive.go(null, false, false, id)); }
    if (!navigator.onLine) { this.note.replaceChildren(el('p', { textContent: 'Necesitas conexión a internet.' })); this.note.hidden = false; return; }
    const say = t => { this.ok.textContent = t; }; this.ok.disabled = true; say('Buscando…'); let f;
    try { f = await this.get(u, (n, all) => say(all ? `Bajando ${Math.min(99, Math.round(n / all * 100))}%` : `Bajando ${(n / 1e6).toFixed(1).replace('.', ',')} MB`)); } catch (e) { if (this.ctl?.signal.aborted && !e.why) return; console.warn('Enlace', e); this.fail(e.why, u); return; } finally { this.ctl = null; this.ok.disabled = false; say('Abrir'); }
    if (!this.box.open) return; this.box.close(); this.input.value = ''; await Main.ready; await openFiles([f]);
  },
  show() { this.note.hidden = true; this.box.showModal(); this.input.focus(); this.input.select(); },
  init() {
    const b = el('button', { id: 'sLink', className: 'big', type: 'button', textContent: 'Enlace' }); b.append(el('span', { className: 'x', textContent: ' web' })); b.setAttribute('aria-label', 'Abrir desde un enlace web'); ($('sDrive') || $('sOpen')).after(b); b.onclick = () => Home.leave(() => this.show());
    this.input = el('input', { id: 'linkIn', type: 'url', inputMode: 'url', placeholder: 'https://', autocomplete: 'off', spellcheck: false }); this.input.setAttribute('autocapitalize', 'off'); this.input.setAttribute('aria-label', 'Enlace del PDF o ePub'); this.ok = el('button', { className: 'main', textContent: 'Abrir' }); const no = el('button', { type: 'button', textContent: 'Cancelar' }); this.note = el('div', { id: 'linkNo', hidden: true }); this.note.setAttribute('role', 'alert');
    const form = el('form', { noValidate: true }, el('h2', { textContent: 'Abrir desde un enlace' }), el('p', { textContent: 'Pega el enlace de un PDF o ePub publicado en internet.' }), this.input, this.note, el('div', { className: 'row end' }, no, this.ok)); form.onsubmit = e => { e.preventDefault(); if (!this.ok.disabled) this.run(); };
    this.box = el('dialog', { id: 'dLink' }, form); no.onclick = () => this.box.close(); this.box.onclose = () => this.ctl?.abort(); document.body.append(this.box);
  }
};
window.Link = Link; addEventListener('DOMContentLoaded', () => Link.init());
