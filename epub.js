/* Lector de libros ePub. El libro se abre en su propia pantalla, siempre en modo de lectura: no se edita ni se mezcla con un PDF.
   Un ePub es un zip con páginas web adentro. Cada capítulo se limpia (sin código ni nada que se pida a internet) y se arma en
   columnas del tamaño de la pantalla, dentro de un shadow root para que el estilo del libro no toque el de la app. */

/* ---- Zip ---- */
class Zip {
  constructor(b) {
    this.b = b; this.v = new DataView(b.buffer, b.byteOffset, b.length); this.f = new Map(); let p = b.length - 22; const v = this.v, min = Math.max(0, p - 65536);
    while (p >= min && v.getUint32(p, true) !== 0x06054b50) p--; if (p < min || p < 0) throw Error('el archivo está incompleto');
    const n = v.getUint16(p + 10, true), dec = new TextDecoder(); let q = v.getUint32(p + 16, true);
    for (let i = 0; i < n && q + 46 <= b.length && v.getUint32(q, true) === 0x02014b50; i++) {
      const l = v.getUint16(q + 28, true); this.f.set(dec.decode(b.subarray(q + 46, q + 46 + l)), { how: v.getUint16(q + 10, true), packed: v.getUint32(q + 20, true), size: v.getUint32(q + 24, true), at: v.getUint32(q + 42, true) });
      q += 46 + l + v.getUint16(q + 30, true) + v.getUint16(q + 32, true);
    }
  }
  /* Algunos libros escriben el nombre con otras mayúsculas que el archivo */
  name(n) { if (this.f.has(n)) return n; this.low ??= new Map([...this.f.keys()].map(k => [k.toLowerCase(), k])); return this.low.get(n.toLowerCase()); }
  has(n) { return !!this.name(n); }
  size(n) { return this.f.get(this.name(n))?.size || 0; }
  async bytes(n) {
    const e = this.f.get(this.name(n)); if (!e) throw Error('falta ' + n); const a = e.at + 30 + this.v.getUint16(e.at + 26, true) + this.v.getUint16(e.at + 28, true), d = this.b.subarray(a, a + e.packed);
    if (e.how === 0) return d; if (e.how !== 8) throw Error('compresión desconocida');
    return new Uint8Array(await new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  }
  async text(n) {
    const b = await this.bytes(n), enc = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : new TextDecoder('latin1').decode(b.subarray(0, 200)).match(/^\s*<\?xml[^>]*encoding=["']([\w-]+)/)?.[1] || 'utf-8';
    try { return new TextDecoder(enc).decode(b); } catch { return new TextDecoder().decode(b); }
  }
}

/* ---- Lectura del libro ---- */
const Epub = {
  is: b => b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4,
  TYPES: { svg: 'image/svg+xml', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp' },
  /* Ruta dentro del zip; null si apunta afuera del libro */
  path(from, to) { try { const u = new URL(to.trim(), 'epub://x/' + from.split('/').map(encodeURIComponent).join('/')); return u.protocol === 'epub:' && u.host === 'x' ? { file: decodeURIComponent(u.pathname.slice(1)), id: decodeURIComponent(u.hash.slice(1)) } : null; } catch { return null; } },
  xml(s) { const d = new DOMParser().parseFromString(s.replace(/^\uFEFF/, '').trim(), 'application/xml'); if (d.querySelector('parsererror')) throw Error('el índice interno está dañado'); return d; },
  tag: (d, n) => [...d.getElementsByTagNameNS('*', n)],

  async open(bytes) {
    const zip = new Zip(bytes); if (!zip.has('META-INF/container.xml')) throw Object.assign(Error('no es un ePub'), { other: true });
    // Las fuentes ofuscadas son comunes y legibles sin ellas; cualquier otro cifrado es una protección de la tienda
    if (zip.has('META-INF/encryption.xml')) {
      const d = this.xml(await zip.text('META-INF/encryption.xml')), locked = this.tag(d, 'EncryptedData').some(e => !/idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC/.test(this.tag(e, 'EncryptionMethod')[0]?.getAttribute('Algorithm') || ''));
      if (locked) throw Object.assign(Error('protegido'), { locked: true });
    }
    const opf = this.tag(this.xml(await zip.text('META-INF/container.xml')), 'rootfile')[0]?.getAttribute('full-path'); if (!opf) throw Error('no dice dónde empieza');
    const d = this.xml(await zip.text(opf)), items = new Map(), first = n => this.tag(d, n)[0]?.textContent.trim() || '';
    for (const i of this.tag(d, 'item')) { const p = this.path(opf, i.getAttribute('href') || ''); if (p) items.set(i.getAttribute('id'), { file: p.file, type: i.getAttribute('media-type') || '', props: i.getAttribute('properties') || '' }); }
    const sp = this.tag(d, 'spine')[0], fixed = this.tag(d, 'meta').some(m => m.getAttribute('property') === 'rendition:layout' && m.textContent.trim() === 'pre-paginated' || m.getAttribute('name') === 'fixed-layout' && m.getAttribute('content') === 'true');
    const spine = this.tag(d, 'itemref').map(r => ({ ...items.get(r.getAttribute('idref')), skip: r.getAttribute('linear') === 'no', fixed: /layout-reflowable/.test(r.getAttribute('properties') || '') ? false : fixed || /layout-pre-paginated/.test(r.getAttribute('properties') || '') })).filter(s => s.file && zip.has(s.file));
    if (!spine.length) throw Error('no trae capítulos'); if (spine.every(s => s.skip)) for (const s of spine) s.skip = false;
    for (const s of spine) s.size = s.skip ? 0 : zip.size(s.file) || 1;
    // Portada: la marcada como tal (ePub 3), la del índice antiguo, o la primera imagen del primer capítulo
    const pic = i => i && /^image\//.test(i.type) && zip.has(i.file) && i.file, meta = this.tag(d, 'meta').find(m => m.getAttribute('name') === 'cover')?.getAttribute('content');
    const book = { cover: pic([...items.values()].find(i => /(^|\s)cover-image(\s|$)/.test(i.props))) || pic(items.get(meta)) || '', zip, spine, title: first('title'), lang: first('language'), total: spine.reduce((n, s) => n + s.size, 0), toc: [] };
    try { book.toc = await this.toc(zip, [...items.values()], items.get(sp?.getAttribute('toc'))); } catch (e) { console.warn('índice', e); }
    return book;
  },
  async cover(book) {
    let f = book.cover; if (!f) for (const s of book.spine.slice(0, 2)) { const m = /<(?:img|image)\b[^>]*?\b(?:src|xlink:href|href)\s*=\s*["']([^"']+)/i.exec(await book.zip.text(s.file)), p = m && this.path(s.file, m[1].replace(/&amp;/g, '&')); if (p && book.zip.has(p.file)) { f = p.file; break; } }
    return f ? new Blob([await book.zip.bytes(f)], { type: this.TYPES[f.split('.').pop().toLowerCase()] || 'image/jpeg' }) : null;
  },
  async toc(zip, items, ncx) {
    const out = [], put = (name, file, href, depth) => { const p = href && this.path(file, href); name = name.replace(/\s+/g, ' ').trim(); if (name) out.push({ name, depth, ...p }); };
    const nav = items.find(i => /(^|\s)nav(\s|$)/.test(i.props));
    if (nav) {
      const d = await this.page(zip, nav.file), list = [...d.querySelectorAll('nav')].find(n => /(^|\s)toc(\s|$)/.test(n.getAttribute('epub:type') || n.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || '')) || d.querySelector('nav');
      const walk = (ol, depth) => { for (const li of ol?.children || []) { const a = [...li.children].find(x => /^(a|span)$/i.test(x.localName)); if (a) put(a.textContent, nav.file, a.getAttribute('href'), depth); walk([...li.children].find(x => x.localName === 'ol'), depth + 1); } };
      walk(list?.querySelector('ol'), 0); if (out.length) return out;
    }
    ncx ??= items.find(i => i.type === 'application/x-dtbncx+xml'); if (!ncx) return out;
    const kid = (n, t) => [...n.children].filter(x => x.localName === t), walk = (n, depth) => { for (const p of kid(n, 'navPoint')) { put(kid(p, 'navLabel')[0]?.textContent || '', ncx.file, kid(p, 'content')[0]?.getAttribute('src'), depth); walk(p, depth + 1); } };
    walk(this.tag(this.xml(await zip.text(ncx.file)), 'navMap')[0], 0); return out;
  },
  /* Capítulo como documento inerte. XHTML estricto si se puede; si viene mal escrito, como lo leería un navegador */
  async page(zip, file) {
    const names = {}, t = document.createElement('textarea'), s = (await zip.text(file)).replace(/^\uFEFF/, '').trim().replace(/&([a-z]+\d*);/gi, (m, n) => /^(amp|lt|gt|quot|apos)$/.test(n) ? m : names[n] ??= (t.innerHTML = m, t.value === m ? '&amp;' + n + ';' : t.value));
    const d = new DOMParser().parseFromString(s, 'application/xhtml+xml'); if (!d.querySelector('parsererror')) return d;
    return new DOMParser().parseFromString(s.replace(/^<\?xml[^>]*\?>/, '').replace(/<(?!(?:br|hr|img|meta|link|input|col|area|base|wbr|source|image|path|rect|circle|line|use)\b)([a-z][\w:-]*)((?:\s[^<>]*)?)\/>/gi, '<$1$2></$1>'), 'text/html');
  }
};

/* ---- Limpieza y estilo de un capítulo ---- */
class Chapter {
  constructor(zip, file, look) { Object.assign(this, { zip, file, look, urls: new Map(), made: [], sheets: [] }); }
  free() { for (const u of this.made) URL.revokeObjectURL(u); this.made = []; }
  /* Imagen del libro como blob; lo que no está en el libro no se pide */
  async pic(from, to) {
    if (/^\s*data:image\//i.test(to)) return to; const p = Epub.path(from, to), type = p && Epub.TYPES[p.file.split('.').pop().toLowerCase()]; if (!type || !this.zip.has(p.file)) return null;
    if (!this.urls.has(p.file)) { const u = URL.createObjectURL(new Blob([await this.zip.bytes(p.file)], { type })); this.made.push(u); this.urls.set(p.file, u); } return this.urls.get(p.file);
  }
  async css(text, file, deep = 0) {
    const re = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"']*))\s*\)/gi; let out = '', at = 0; text = text.replace(/\/\*[\s\S]*?\*\//g, '');
    if (deep < 4) for (const m of [...text.matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?[^;]*;/gi)]) { const p = Epub.path(file, m[1]); await this.css(p && this.zip.has(p.file) ? await this.zip.text(p.file) : '', p?.file || file, deep + 1); }
    text = text.replace(/@import[^;]*;/gi, '');
    for (const m of text.matchAll(re)) {
      const to = m[1] ?? m[2] ?? m[3], p = Epub.path(file, to), font = p && /\.(otf|ttf|woff2?)$/i.test(p.file) && this.zip.has(p.file); let u = null;
      if (font) u = 'blob:fuente/' + encodeURIComponent(p.file); else try { u = await this.pic(file, to); } catch (e) { console.warn(e); }
      out += text.slice(at, m.index) + (u ? `url("${u}")` : 'none'); at = m.index + m[0].length;
    }
    const s = new CSSStyleSheet(); try { s.replaceSync(out + text.slice(at)); } catch (e) { console.warn(e); return; } this.rules(s); this.sheets.push(s);
  }
  rules(host) {
    for (let i = host.cssRules.length - 1; i >= 0; i--) {
      const r = host.cssRules[i], kind = r.constructor.name;
      if (kind === 'CSSFontFaceRule') { this.font(r.style); host.deleteRule(i); continue; }
      if (r.selectorText) { const a = r.selectorText, b = a.replace(/(^|[\s>+~,(])(html|body)(?![\w-])/gi, (_, x, t) => x + '.bk' + t.toLowerCase()).replace(/:root\b/g, '.bkhtml'); if (a !== b) r.selectorText = b; }
      if (r.style) this.style(r.style); if (r.cssRules) this.rules(r);
    }
  }
  /* Nada que apunte afuera del libro, y medidas fijas en proporción al tamaño de letra elegido */
  style(st) {
    const k = this.look.px / 16, abs = { px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 37.8, mm: 3.78, rem: 16 }, words = { 'xx-small': .5625, 'x-small': .625, small: .8125, medium: 1, large: 1.125, 'x-large': 1.5, 'xx-large': 2, 'xxx-large': 3 };
    for (const p of [...st]) {
      const v = st.getPropertyValue(p), bad = !v || p.startsWith('--') && /[\\(]/.test(v) || /(url|image-set|image|src|cross-fade|element)\(/i.test(v) && /url\((?!["']?(blob:|data:image))|image-set|[^-\w]src\(|^src\(/i.test(v); if (bad) { st.removeProperty(p); continue; }
      if (this.look.fixed || !/^(font-size|line-height|text-indent|letter-spacing|(margin|padding)-.*)$/.test(p)) continue;
      const w = p === 'font-size' && words[v] ? words[v] * this.look.px + 'px' : v.replace(/(-?\d*\.?\d+)(px|pt|pc|in|cm|mm|rem)\b/g, (_, n, u) => +(n * abs[u] * k).toFixed(3) + 'px'); if (w !== v) st.setProperty(p, w, st.getPropertyPriority(p));
    }
  }
  font(st) {
    const m = st.getPropertyValue('src').match(/blob:fuente\/([^"')]+)/), family = st.getPropertyValue('font-family').replace(/^["']|["']$/g, ''); if (!m || !family) return;
    const file = decodeURIComponent(m[1]), weight = st.getPropertyValue('font-weight') || 'normal', style = st.getPropertyValue('font-style') || 'normal', key = [family, weight, style].join('|'), had = this.look.fonts; if (had.has(key)) return;
    had.set(key, (async () => { const f = new FontFace(family, (await this.zip.bytes(file)).slice().buffer, { weight, style }); await f.load(); document.fonts.add(f); return f; })().catch(() => null)); // ofuscada o dañada: queda la letra de reserva
  }
  async build() {
    const d = /\.svg$/i.test(this.file) ? null : await Epub.page(this.zip, this.file), root = d?.documentElement;
    if (!d) { const u = await this.pic(this.file, this.file.split('/').pop()); return this.wrap(null, null, [el('img', { src: u || '', alt: '' })]); }
    const inline = []; for (const n of d.querySelectorAll('link[rel~="stylesheet" i],style')) { if (n.localName === 'style') await this.css(n.textContent, this.file); else if (!/alternate/i.test(n.getAttribute('rel'))) { const p = Epub.path(this.file, n.getAttribute('href') || ''); if (p && this.zip.has(p.file)) await this.css(await this.zip.text(p.file), p.file); } }
    const body = d.querySelector('body') || root, m = d.querySelector('meta[name=viewport]')?.getAttribute('content') || ''; this.w = +m.match(/width\s*=\s*([\d.]+)/)?.[1] || 0; this.h = +m.match(/height\s*=\s*([\d.]+)/)?.[1] || 0;
    for (const n of d.querySelectorAll('script,style,link,meta,base,title,iframe,frame,object,embed,applet,audio,video,source,track,form>input[type=hidden],animate,animateMotion,animateTransform,set,template,noscript,portal,dialog')) { if (/^(object|audio|video)$/i.test(n.localName)) n.replaceWith(...[...n.childNodes].filter(c => c.nodeType === 1)); else n.remove(); }
    const jobs = []; for (const n of [root, ...root.querySelectorAll('*')]) for (const a of [...n.attributes]) {
      const k = a.localName.toLowerCase(), v = a.value;
      if (/^on|^data-(to|css)$/.test(k) || /^(srcset|ping|action|formaction|poster|background|data|target|is|slot|part|popover|popovertarget|command|commandfor|contenteditable|autofocus|accesskey|tabindex|nonce)$/.test(k)) { n.removeAttributeNode(a); continue; }
      if (k === 'style') { inline.push([n, v]); n.removeAttributeNode(a); continue; }
      if (k === 'src' || k === 'href' && /^image$/i.test(n.localName)) { n.removeAttributeNode(a); if (/^(img|image)$/i.test(n.localName)) jobs.push(this.pic(this.file, v).catch(() => null).then(u => { if (u) n.setAttribute(k, u); else if (n.localName === 'img') n.setAttribute('alt', n.getAttribute('alt') || ''); })); continue; }
      if (k === 'href') {
        if (v.startsWith('#') && !/^a$/i.test(n.localName)) continue; n.removeAttributeNode(a); if (!/^a$/i.test(n.localName)) continue; const p = Epub.path(this.file, v);
        if (p) { n.setAttribute('data-to', JSON.stringify(p)); n.setAttribute('role', 'link'); n.setAttribute('tabindex', '0'); } else if (/^(https?|mailto):/i.test(v.trim())) { n.setAttribute('href', v.trim()); n.setAttribute('target', '_blank'); n.setAttribute('rel', 'noopener noreferrer'); } continue;
      }
      // Atributos de dibujo (fill, filter…) que apunten afuera
      if (/url\(/i.test(v) && !/^\s*url\(\s*["']?#/.test(v)) n.removeAttributeNode(a);
      if (k === 'height' && n.localName === 'img' && !this.look.fixed) n.removeAttributeNode(a);
    }
    await Promise.all(jobs);
    for (const [n, v] of inline) { const t = document.createElement('i'), ready = v.replace(/url\(([^)]*)\)/gi, 'none'); t.style.cssText = ready; this.style(t.style); if (t.style.cssText) n.setAttribute('data-css', t.style.cssText); }
    return this.wrap(root, body, [...body.childNodes]);
  }
  wrap(root, body, kids) {
    const make = (from, cls) => { const n = el('div'); for (const a of from?.attributes || []) if (/^(id|class|dir|lang|data-css)$/.test(a.localName)) n.setAttribute(a.localName, a.value); n.classList.add(cls); return n; };
    const h = make(root, 'bkhtml'), b = make(body === root ? null : body, 'bkbody'); if (!h.lang) h.lang = root?.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'lang') || this.look.lang || 'es';
    b.append(...kids.map(k => document.importNode(k, true))); h.append(b); for (const n of [h, ...h.querySelectorAll('[data-css]')]) if (n.dataset?.css || n.getAttribute('data-css')) { n.style.cssText = n.getAttribute('data-css'); n.removeAttribute('data-css'); }
    return h;
  }
}

/* ---- Pantalla del libro ---- */
const Book = {
  KEY: 'okpdf-libro', on: false, book: null, name: '', key: '', at: 0, page: 0, pages: 1, pos: 0, size: 100, font: '', trail: [], job: 0,
  BASE: `:host{display:block}*{box-sizing:border-box}.view{position:absolute;overflow:hidden;contain:strict;touch-action:none}.flow{position:relative;column-fill:auto;height:100%;overflow:visible}
.bkhtml,.bkbody{display:block;color:inherit;font-family:Georgia,"Iowan Old Style",serif;line-height:1.5}h1,h2,h3{line-height:1.2;break-after:avoid;text-wrap:balance}p{orphans:2;widows:2}a{color:#0a58e6}[data-to]{cursor:pointer;text-decoration:underline;text-underline-offset:2px}pre{white-space:pre-wrap}img,svg{vertical-align:middle}`,
  OVER: `.flow:not(.fix) :is(.bkhtml,.bkbody){display:block!important;position:static!important;float:none!important;width:auto!important;height:auto!important;min-height:0!important;max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;overflow:visible!important;columns:auto!important;transform:none!important;writing-mode:horizontal-tb!important;border:0!important}
.flow:not(.fix) .bkbody{overflow-wrap:break-word;hyphens:auto;-webkit-hyphens:auto}.flow:not(.fix) :is(img,svg,image,table,pre,math){max-width:100%!important}.flow:not(.fix) :is(img,svg){max-height:var(--h)!important;object-fit:contain;break-inside:avoid}
.flow.set .bkbody,.flow.set .bkbody :not(pre,code,kbd,samp,pre *,code *,math,math *,svg *){font-family:var(--font)!important}
.dark .flow:not(.fix) :is(.bkhtml,.bkbody,.bkbody :not(img,svg,svg *)){color:inherit!important;background-color:transparent!important;background-image:none!important;border-color:#ffffff40!important;text-shadow:none!important}.dark .flow:not(.fix) a{color:#8ab6ff!important}.dark :is(img,svg){filter:brightness(.85)}.dark .flow:not(.fix) :is(img,svg){background:#fff}.dark .fix{filter:brightness(.8)}`,
  FONTS: [['', 'Del libro'], ['Georgia,"Iowan Old Style",serif', 'Con serifa'], ['Figtree,system-ui,sans-serif', 'Sin serifa']],

  init() {
    try { const o = JSON.parse(localStorage.getItem(this.KEY)) || {}; this.size = Math.min(220, Math.max(60, +o.size || 100)); this.font = this.FONTS.some(f => f[0] === o.font) ? o.font : ''; } catch { /* sin memoria en este navegador */ }
    this.root = $('kView').attachShadow({ mode: 'open' }); this.box = el('div'); this.root.append(this.box);
    const sheet = t => { const s = new CSSStyleSheet(); s.replaceSync(t); return s; }; this.base = sheet(this.BASE); this.over = sheet(this.OVER);
    $('kHome').onclick = () => this.home(); $('kSend').onclick = () => this.send(); $('kPrev').onclick = () => this.turn(-1); $('kNext').onclick = () => this.turn(1); $('kBack').onclick = () => this.back(); $('kNight').onclick = () => Night.set(!Night.on);
    $('kToc').onclick = e => { e.stopPropagation(); this.index($('kList').hidden); }; $('kListX').onclick = () => this.index(false); $('kAa').onclick = e => { e.stopPropagation(); this.index(false); this.menu($('kMenu').hidden); };
    $('kLess').onclick = () => this.resize(-10); $('kMore').onclick = () => this.resize(10);
    for (const [f, n] of this.FONTS) $('kFonts').append(el('button', { type: 'button', textContent: n, value: f, onclick: () => { this.font = f; this.save(); this.redo(); } })); this.show();
    document.addEventListener('click', e => { if (!$('kMenu').hidden && !e.composedPath().includes($('kMenu'))) this.menu(false); if (!$('kList').hidden && !e.composedPath().includes($('kList'))) this.index(false); });
    this.hands(); this.keys(); new ResizeObserver(() => { clearTimeout(this.rt); this.rt = setTimeout(() => { if (this.on && this.flow) { const r = $('kView').getBoundingClientRect(); if (r.width && (r.width !== this.W || r.height !== this.H)) this.lay(); } }, 60); }).observe($('kView'));
    addEventListener('pagehide', () => this.keep()); document.addEventListener('visibilitychange', () => { if (document.hidden) this.keep(); });
  },
  busy: () => !$('busy').hidden || !!document.querySelector('dialog[open]'),

  /* ---- Abrir y cerrar ---- */
  async open(name, bytes, key = Reading.print(bytes), copy = true, drive = null) {
    const book = await Epub.open(bytes), was = Reading.all()[key], i = was && book.spine[was[0]] ? was[0] : Math.max(0, book.spine.findIndex(s => !s.skip)), look = this.look(book); this.keep();
    await this.draw(book, look, i, was ? { at: was[1] } : { page: 0 }, true); // si el primer capítulo no se puede armar, lo que estaba abierto sigue ahí
    Reading.now(); Focus.set(false); for (const s of sources.values()) s.pdf.loadingTask.destroy(); sources.clear(); Shelf.cur = ''; doc = { pages: [], forms: {} }; past = []; future = []; current = clean = snap(); clearTimeout(Store.t); Viewer.sync(); Organizer.sync();
    this.name = book.title || name.replace(/\.epub$/i, ''); this.key = key; $('kTitle').textContent = this.name; this.trail = []; Home.pending = ''; Home.spot = 'lib'; $('kBack').hidden = true; this.toc(); this.enter(); this.keep();
    window.Shelf?.add({ key, name, title: this.name, kind: 'epub', bytes, drive }); if (copy) this.copy(name, bytes).catch(e => console.warn('Sin copia local', e)); if (was && (was[0] !== 0 || was[1])) toast('Sigues donde quedaste.'); else this.hint(); return true;
  },
  enter() { document.body.classList.remove('empty', 'reading', 'organizing'); document.body.classList.add('booking'); $('toast').classList.remove('on'); this.on = true; this.lay(); $('kView').focus({ preventScroll: true }); },
  home() {
    if (!this.on || this.busy()) return; this.keep(); this.menu(false); this.index(false); this.on = false; document.body.classList.remove('booking'); document.body.classList.add('empty'); $('start').scrollTop = 0; Home.set('lib');
    const b = $('sBack'); b.textContent = 'Seguir con ' + this.name; b.hidden = false; b.onclick = () => this.enter(); Shelf.draw(); if (!b.hidden) b.focus({ preventScroll: true });
  },
  /* El archivo original del libro, con el nombre que traía */
  send() { if (!this.book) return; this.menu(false); this.index(false); return Share.file(Shelf.items.find(x => x.key === this.key)?.name || this.name + '.epub', this.book.zip.b); },
  /* Se abrió un PDF */
  close() {
    if (!this.book) return; this.keep(); this.on = false; this.job++; document.body.classList.remove('booking'); this.menu(false); this.index(false); this.part?.free(); this.box.replaceChildren(); this.root.adoptedStyleSheets = [];
    for (const p of this.fonts?.values() || []) p.then(f => f && document.fonts.delete(f)); this.fonts = this.book = this.flow = this.part = null;
  },
  copy(name, bytes) {
    return Store.run('readwrite', o => { o.clear(); Store.written.clear(); Store.written.add('epub'); o.put({ name, bytes, key: this.key }, 'src:epub'); return o.put({ sid: Store.sid, book: this.name, at: Date.now() }, 'state'); });
  },
  async restore() {
    busy('Recuperando el libro'); try { const s = await Store.run('readonly', o => o.get('src:epub')); await this.open(s.name, s.bytes, s.key, false); Store.written.add('epub'); } catch (e) { console.warn(e); busy(); return Store.failed(Shelf.items.find(x => x.key === Shelf.session?.key)?.title || 'ese libro', () => this.restore(), false); } busy();
  },
  why: e => e.locked ? 'El libro tiene la protección de la tienda donde se compró (DRM) y solo se abre en la app de esa tienda.' : e.other ? 'No es un PDF, una imagen ni un libro ePub.' : `El libro puede estar dañado. Detalle: ${String(e.message || e.name).slice(0, 120)}`,

  /* ---- Armar un capítulo ---- */
  look(book) { return { px: 18 * this.size / 100, lang: book.lang, fonts: book === this.book ? this.fonts : new Map() }; },
  async draw(book, look, i, go, first) {
    const job = ++this.job, s = book.spine[i], part = new Chapter(book.zip, s.file, { ...look, fixed: s.fixed }); let html;
    try { html = await part.build(); } catch (e) { part.free(); if (first) throw e; console.warn(e); html = part.wrap(null, null, [el('p', { textContent: 'Esta parte del libro está dañada y no se puede mostrar.' })]); }
    await Promise.race([Promise.all(look.fonts.values()), new Promise(r => setTimeout(r, 3000))]); if (job !== this.job) return part.free();
    const flow = el('div', { className: 'flow' + (s.fixed ? ' fix' : '') }), view = el('div', { className: 'view' }), old = this.part; flow.append(html); view.append(flow); view.style.visibility = 'hidden';
    if (first && this.book && this.book !== book) { for (const p of this.fonts.values()) p.then(f => f && document.fonts.delete(f)); }
    this.root.adoptedStyleSheets = [this.base, ...part.sheets, this.over]; this.box.append(view); Object.assign(this, { book, fonts: look.fonts, part, flow, view, at: i, go, units: null });
    const pics = [...html.querySelectorAll('img')]; await Promise.race([Promise.all(pics.map(p => p.complete ? 0 : new Promise(r => { p.addEventListener('load', r); p.addEventListener('error', r); }))), new Promise(r => setTimeout(r, 4000))]);
    if (job !== this.job) { view.remove(); return part.free(); } for (const v of [...this.box.children]) if (v !== view) v.remove(); old?.free(); view.style.visibility = ''; this.lay();
    if (pics.some(p => !p.complete)) for (const p of pics) p.addEventListener('load', () => { if (this.flow === flow) this.lay(); });
    view.addEventListener('scroll', () => { if (view.scrollLeft !== this.page * this.step) view.scrollLeft = this.page * this.step; }); // elegir texto hasta el borde no corre la hoja
  },
  /* Medir y paginar. `go` dice dónde quedar: {at} letra, {page} hoja (-1, la última) o {id} marca del libro */
  lay() {
    const r = $('kView').getBoundingClientRect(), { flow, view } = this; if (!flow || !r.width || !r.height) return; this.W = r.width; this.H = r.height; const s = this.book.spine[this.at], put = o => Object.assign(flow.style, o);
    this.night(); flow.classList.toggle('set', !!this.font && !s.fixed); flow.style.setProperty('--font', this.font || 'inherit');
    if (s.fixed) {
      const b = flow.querySelector('.bkbody'), w = this.part.w || Math.max(b.scrollWidth, 1), h = this.part.h || Math.max(b.scrollHeight, 1), k = Math.min(r.width / w, r.height / h); this.step = r.width; this.pages = 1; this.page = 0; this.pos = 0;
      Object.assign(view.style, { left: (r.width - w * k) / 2 + 'px', top: (r.height - h * k) / 2 + 'px', width: w * k + 'px', height: h * k + 'px' }); put({ width: w + 'px', height: h + 'px', transformOrigin: '0 0', transform: `scale(${k})`, background: '#fff', color: '#000', font: '16px/1.5 serif' }); Object.assign(b.style, { position: 'relative', width: w + 'px', height: h + 'px', margin: 0, overflow: 'hidden' }); return this.mark();
    }
    // La separación entre columnas es el doble del margen: así cada pantalla avanza siempre lo mismo
    const px = 18 * this.size / 100, two = r.width >= 1000 && r.width > r.height, n = two ? 2 : 1, gap = 2 * Math.round(Math.min(48, Math.max(22, r.width * .06))), col = Math.floor(Math.min(px * 36, r.width / n - gap)), top = r.height < 500 ? 12 : 22, h = Math.floor(r.height - top - (r.height < 500 ? 8 : 16)); this.step = n * (col + gap); this.cols = n; this.col = col + gap;
    Object.assign(view.style, { left: Math.floor((r.width - this.step) / 2) + 'px', top: top + 'px', width: this.step + 'px', height: h + 'px' }); put({ width: this.step + 'px', padding: `0 ${gap / 2}px`, columnWidth: col + 'px', columnCount: n, columnGap: gap + 'px', fontSize: px + 'px' }); flow.style.setProperty('--h', h + 'px');
    this.units ??= this.parts(); let last = 0; for (let i = this.units.length - 1; i >= 0; i--) { const p = this.pageOf(this.units[i], true); if (p !== null) { last = p; break; } } this.pages = last + 1;
    flow.querySelector(':scope>i')?.remove(); flow.append(el('i', { style: `position:absolute;top:0;left:${this.pages * this.step - 1}px;width:1px;height:1px` }));
    const g = this.go || { at: this.pos }; let p = g.page ?? 0; if (p < 0) p = last; if (g.id !== undefined) p = this.find(g.id); if (g.at !== undefined) p = this.pageAt(g.at); this.go = null; this.set(p, g.at);
  },
  set(p, at) { this.page = Math.max(0, Math.min(this.pages - 1, p)); this.view.scrollLeft = this.page * this.step; this.pos = at ?? this.first(this.page); this.mark(); this.later(); },

  /* ---- Lugar en el texto: cuántas letras hay antes. No cambia con el tamaño de la letra ni de la pantalla ---- */
  parts() {
    const out = [], w = document.createTreeWalker(this.flow.querySelector('.bkbody'), 5, n => n.nodeType === 3 ? n.data.trim() ? 1 : 2 : /^(img|svg)$/i.test(n.localName) ? 1 : 3); let at = 0;
    for (let n = w.nextNode(); n; n = w.nextNode()) { if (n.nodeType === 3 && n.parentElement.closest('svg')) continue; const len = n.nodeType === 3 ? n.length : 1; out.push({ n, at, len }); at += len; } return out;
  },
  where(r) { return Math.max(0, Math.floor((r.left - this.flow.getBoundingClientRect().left + 1) / this.step)); },
  pageOf(u, end) { let q; if (u.n.nodeType === 3) { const r = document.createRange(); r.selectNodeContents(u.n); q = r.getClientRects(); } else q = u.n.getClientRects(); q = [...q].filter(r => r.width || r.height); return q.length ? this.where(end ? q.at(-1) : q[0]) : null; },
  letter(u, o) { const r = document.createRange(); for (let k = o; k < Math.min(u.len, o + 200); k++) { r.setStart(u.n, k); r.setEnd(u.n, k + 1); const q = r.getClientRects(); if (q.length && q[0].height) return this.where(q[0]); } return null; },
  pageAt(at) {
    const us = this.units; let i = us.findLastIndex(u => u.at <= at); if (i < 0) return 0; const u = us[i], p = u.n.nodeType === 3 ? this.letter(u, Math.min(u.len - 1, at - u.at)) : this.pageOf(u); if (p !== null) return p;
    for (i++; i < us.length; i++) { const q = this.pageOf(us[i]); if (q !== null) return q; } return 0;
  },
  first(p) {
    if (!p) return 0; const us = this.units; let a = 0, b = us.length - 1; const end = i => { for (let k = i; k >= 0; k--) { const q = this.pageOf(us[k], true); if (q !== null) return q; } return -1; };
    while (a < b) { const m = a + b >> 1; if (end(m) >= p) b = m; else a = m + 1; } const u = us[a]; if (!u) return 0; if (u.n.nodeType !== 3) return u.at;
    let x = 0, y = u.len - 1; while (x < y) { const m = x + y >> 1, q = this.letter(u, m); if (q === null || q >= p) y = m; else x = m + 1; } return u.at + x;
  },
  find(id) {
    const n = id && (this.flow.querySelector('#' + CSS.escape(id)) || this.flow.querySelector(`[name="${CSS.escape(id)}"]`)); if (!n) return 0; const q = n.getClientRects()[0]; if (q && (q.width || q.height)) return this.where(q);
    const u = this.units.find(u => n.contains(u.n) || n.compareDocumentPosition(u.n) & 4); return u ? this.pageOf(u) ?? 0 : 0;
  },
  share() { const b = this.book; let n = 0; for (let i = 0; i < this.at; i++) n += b.spine[i].size; return (n + b.spine[this.at].size * (this.page + 1) / this.pages) / b.total; },
  later() { this.kt ||= setTimeout(() => this.keep(), 300); },
  keep() { clearTimeout(this.kt); this.kt = 0; if (this.on && this.book && this.key) Reading.put(this.key, this.at, this.pos, this.share()); },
  mark() { const pc = Math.min(100, Math.max(1, Math.round(this.share() * 100))); $('kNum').textContent = pc + ' %'; $('kOf').textContent = this.pages > 1 ? `${this.page + 1} de ${this.pages}` : ''; $('kPrev').disabled = !this.page && this.near(-1) < 0; $('kNext').disabled = this.page >= this.pages - 1 && this.near(1) < 0; },

  /* ---- Moverse ---- */
  near(d) { const s = this.book.spine; for (let i = this.at + d; s[i]; i += d) if (!s[i].skip) return i; return -1; },
  async turn(d) {
    if (!this.on || this.moving || this.busy()) return; const p = this.page + d; if (p >= 0 && p < this.pages) return this.set(p);
    const i = this.near(d); if (i < 0) { if (d > 0) toast('Llegaste al final del libro.', 1500); return; } await this.jump(i, { page: d > 0 ? 0 : -1 });
  },
  async jump(i, go) { this.moving = true; const t = setTimeout(() => this.on && busy('Preparando el capítulo'), 500); try { await this.draw(this.book, this.look(this.book), i, go); } finally { clearTimeout(t); busy(); this.moving = false; } },
  async to(p, back = true) {
    if (this.moving) return; const i = this.book.spine.findIndex(s => s.file === p.file), j = i < 0 ? this.book.spine.findIndex(s => s.file.toLowerCase() === p.file?.toLowerCase()) : i; if (j < 0) return toast('Ese enlace apunta a algo que no viene en el libro.');
    if (back) { this.trail.push([this.at, this.pos]); $('kBack').hidden = false; } if (j === this.at) this.set(this.find(p.id)); else await this.jump(j, { id: p.id });
  },
  async back() { if (this.moving) return; const t = this.trail.pop(); $('kBack').hidden = !this.trail.length; if (t) t[0] === this.at ? this.set(this.pageAt(t[1]), t[1]) : await this.jump(t[0], { at: t[1] }); },

  /* ---- Índice, letra y vista nocturna ---- */
  toc() {
    $('kToc').hidden = !this.book.toc.length; $('kItems').replaceChildren(...this.book.toc.map(t => { const b = el('button', { type: 'button', textContent: t.name, disabled: !t.file }); b.style.paddingLeft = 12 + Math.min(4, t.depth) * 16 + 'px'; b.onclick = () => { this.index(false); this.to(t); }; return b; }));
  },
  index(on) {
    $('kList').hidden = !on; $('kToc').setAttribute('aria-expanded', on); if (!on) return; $('toast').classList.remove('on'); this.menu(false); const s = this.book.spine; let cur = -1;
    this.book.toc.forEach((t, k) => { const i = s.findIndex(x => x.file === t.file); if (i < 0 || i > this.at || i === this.at && t.id && !s[i].fixed && this.find(t.id) > this.page) return; cur = k; });
    [...$('kItems').children].forEach((b, k) => b.setAttribute('aria-current', k === cur)); $('kItems').children[cur]?.scrollIntoView({ block: 'center' });
  },
  menu(on) { if (on) $('toast').classList.remove('on'); $('kMenu').hidden = !on; $('kAa').setAttribute('aria-expanded', on); },
  show() { $('kSize').textContent = this.size + '%'; $('kLess').disabled = this.size <= 60; $('kMore').disabled = this.size >= 220; for (const b of $('kFonts').children) b.setAttribute('aria-pressed', b.value === this.font); },
  save() { this.show(); try { localStorage.setItem(this.KEY, JSON.stringify({ size: this.size, font: this.font })); } catch { /* sigue hasta cerrar */ } },
  resize(d) { this.size = Math.min(220, Math.max(60, this.size + d)); this.save(); clearTimeout(this.st); this.st = setTimeout(() => this.redo(), 120); },
  redo() { if (this.book) this.draw(this.book, this.look(this.book), this.at, { at: this.pos }); },
  /* El color de fondo que trae el libro llega hasta los bordes de la pantalla */
  night() { if (!this.flow) return; this.box.className = ''; const b = [...this.flow.querySelectorAll('.bkbody,.bkhtml')].map(n => getComputedStyle(n).backgroundColor).filter(c => !/^(transparent|rgba\(.*, 0\))$/.test(c)).at(-1); this.box.className = Night.on ? 'dark' : ''; $('book').style.background = Night.on || this.book.spine[this.at].fixed ? '' : b || ''; },
  hint() { if (!Touch.on) return; try { if (localStorage.getItem('okpdf-toque')) return; localStorage.setItem('okpdf-toque', '1'); } catch { /* sin memoria */ } toast('Toca la hoja para avanzar. Toca el lado izquierdo para volver.', 6000); },

  /* ---- Dedo, mouse y teclado: tocar avanza, el tercio izquierdo retrocede y deslizar de lado también pasa la hoja ---- */
  hands() {
    const v = $('kView'), sel = () => { const s = this.root.getSelection?.() || getSelection(); return s.type === 'Range' && String(s) ? s : null; }, link = e => e.composedPath().find(n => n.localName === 'a' && (n.dataset?.to || n.getAttribute('href'))); let t0 = null, wheel = 0;
    const open = () => !$('kMenu').hidden || !$('kList').hidden, side = x => { const r = v.getBoundingClientRect(); return x - r.left < r.width / 3 ? -1 : 1; };
    v.addEventListener('touchstart', e => { const t = e.touches[0]; t0 = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, at: performance.now(), link: link(e), sel: !!sel(), open: open() } : null; }, { passive: true });
    v.addEventListener('touchcancel', () => { t0 = null; });
    v.addEventListener('touchend', e => {
      const a = t0, t = e.changedTouches[0]; t0 = null; if (!a || e.touches.length) return; const dx = t.clientX - a.x, dy = t.clientY - a.y, ms = performance.now() - a.at;
      if (a.open) return; if (a.sel || sel()) { if (ms < 350 && Math.hypot(dx, dy) < 10) { sel()?.removeAllRanges(); if (e.cancelable) e.preventDefault(); } return; }
      if (Math.abs(dx) > 40 && Math.abs(dx) > 1.5 * Math.abs(dy) && ms < 900) { if (e.cancelable) e.preventDefault(); return this.turn(dx < 0 ? 1 : -1); }
      if (a.link || ms > 350 || Math.hypot(dx, dy) > 10) return; if (e.cancelable) e.preventDefault(); this.turn(side(a.x));
    }, { passive: false });
    const go = (e, a) => { if (a?.dataset.to) { e.preventDefault(); this.to(JSON.parse(a.dataset.to)); } }; this.root.addEventListener('click', e => go(e, link(e))); this.root.addEventListener('keydown', e => { if (e.key === 'Enter') go(e, link(e)); });
    v.addEventListener('wheel', e => { if (e.ctrlKey) return; e.preventDefault(); const now = performance.now(), quiet = now - wheel > 160, d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX; wheel = now; if (quiet && Math.abs(d) > 3) this.turn(d > 0 ? 1 : -1); }, { passive: false });
  },
  keys() {
    addEventListener('keydown', e => {
      if (!this.on || this.busy() || e.altKey) return; const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), run = f => { e.preventDefault(); e.stopImmediatePropagation(); f(); };
      if (mod) { if (k === '+' || k === '=') run(() => this.resize(10)); else if (k === '-') run(() => this.resize(-10)); else if (k === '0') run(() => this.resize(100 - this.size)); return; }
      if (k === 'escape') return run(() => { if ($('kMenu').hidden && $('kList').hidden) this.home(); this.menu(false); this.index(false); }); if (e.target.closest?.('button') && (k === ' ' || k === 'enter')) return; if (!$('kList').hidden || !$('kMenu').hidden) return;
      const d = { arrowleft: -1, pageup: -1, arrowup: -1, arrowright: 1, pagedown: 1, arrowdown: 1, ' ': e.shiftKey ? -1 : 1 }[k]; if (d) run(() => this.turn(d));
    });
  }
};
