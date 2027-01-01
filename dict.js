/* Diccionario: al elegir o resaltar una palabra aparece un botón que busca su significado en Wikcionario, explicado en español y para palabras de muchos idiomas.
   Por internet sale solo esa palabra, y solo al tocar el botón. Texto de Wikcionario: licencia CC BY-SA 4.0, se cita con enlace. */
const Dict = {
  API: 'https://es.wiktionary.org/w/api.php?', WEB: 'https://es.wiktionary.org/wiki/', IN: '.textLayer', word: '', cache: new Map(), trail: [], t: 0,
  /* Una palabra, o una expresión de hasta tres */
  clean(s) { s = String(s).replace(/\u00ad/g, '').replace(/(\p{L})-\s*\n\s*(\p{Ll})/gu, '$1$2').replace(/\s+/g, ' ').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''); return s.length < 41 && /\p{L}/u.test(s) && s.split(' ').length < 4 && !/[#<>[\]{}|]/.test(s) ? s : ''; },
  init() {
    this.ready = true; const b = $('dictGo'), d = $('dDict'); b.onpointerdown = e => e.preventDefault(); // tocar el botón no debe soltar la palabra elegida
    b.onclick = () => { const w = this.word; this.hide(); getSelection().removeAllRanges(); this.trail = []; this.show(w); }; $('dictBack').onclick = () => { this.trail.pop(); this.show(this.trail.pop()); };
    document.addEventListener('selectionchange', () => { clearTimeout(this.t); this.t = setTimeout(() => this.look(), 250); }); d.onclose = () => { this.asked = null; };
  },
  look() { const s = getSelection(), n = s.anchorNode, e = n?.nodeType === 1 ? n : n?.parentElement; if (Items.tool === 'hl' && Touch.on) return; if (s.isCollapsed || !e?.closest(this.IN)) { if (!this.kept) this.hide(); return; } this.offer(s); },
  offer(text, keep) { if (!this.ready) return; const w = this.clean(text); clearTimeout(this.kept); this.kept = 0; if (!w) return this.hide(); this.word = w; $('dictW').textContent = w; $('dictGo').hidden = false; if (keep) this.kept = setTimeout(() => this.hide(), 7000); },
  hide() { clearTimeout(this.kept); this.kept = 0; $('dictGo').hidden = true; },
  async get(w) {
    if (this.cache.has(w)) return this.cache.get(w); const r = await fetch(this.API + new URLSearchParams({ action: 'parse', page: w, prop: 'text', redirects: 1, disabletoc: 1, disableeditsection: 1, format: 'json', formatversion: 2, origin: '*' }), { referrerPolicy: 'no-referrer', credentials: 'omit', signal: AbortSignal.timeout?.(15000) });
    if (!r.ok) throw Error('Wikcionario ' + r.status); const j = await r.json(); if (j.error && j.error.code !== 'missingtitle') throw Error(j.error.code); const v = j.error ? null : this.parse(j.parse.text); this.cache.set(w, v); return v;
  },
  /* De la página se toman idioma, tipo de palabra y definiciones, siempre como texto: nada de su HTML se inserta en la app */
  parse(html) {
    const d = new DOMParser().parseFromString(html, 'text/html'), out = []; let lang, kind = ''; for (const n of d.querySelectorAll('style,script,sup.reference,.mw-editsection,table')) n.remove();
    const flat = n => { const c = n.cloneNode(true); for (const x of c.querySelectorAll('ul,ol,dl')) x.remove(); return c.textContent.replace(/\[\d+\]/g, '').replace(/\s+/g, ' ').trim(); };
    for (const n of d.querySelectorAll('h2,h3,h4,h5,dt')) {
      const t = flat(n); if (n.tagName === 'H2') { lang = { name: t, defs: [] }; out.push(lang); kind = ''; } else if (n.tagName !== 'DT') kind = /^Etimolog/i.test(t) ? '' : t;
      else if (lang && /^\d/.test(t)) { let x = n.nextElementSibling; while (x && x.tagName === 'DIV') x = x.nextElementSibling; if (x?.tagName !== 'DD') continue; const text = flat(x), about = t.replace(/^[\d.\s–-]+/, ''), base = /^(Forma|Plural|Femenino|Masculino|Participio|Gerundio|Infinitivo|Primera|Segunda|Tercera|Grafía|Variante)/.test(text) && [...x.querySelectorAll('a[title]')].at(-1)?.textContent; if (text) lang.defs.push({ kind, about, text, base: base || '' }); }
    }
    return out.filter(l => l.defs.length && !/^Referencias/.test(l.name));
  },
  async show(word) {
    const d = $('dDict'), box = $('dictBox'), ask = this.asked = {}; this.trail.push(word); $('dictBack').hidden = this.trail.length < 2; $('hDict').textContent = word; $('dictSrc').href = this.WEB + encodeURIComponent(word.replace(/ /g, '_')); box.replaceChildren(el('p', { className: 'fine', textContent: 'Buscando…' })); if (!d.open) d.showModal(); d.scrollTop = 0;
    const low = word.toLocaleLowerCase('es'), say = (...k) => { if (this.asked === ask) box.replaceChildren(...k); };
    try {
      if (!navigator.onLine) throw Error('sin conexión'); let langs = null; for (const w of new Set([low, word, low[0].toUpperCase() + low.slice(1)])) { langs = await this.get(w); if (this.asked !== ask) return; if (langs?.length) { $('dictSrc').href = this.WEB + encodeURIComponent(w.replace(/ /g, '_')); break; } }
      if (!langs?.length) return say(el('p', { textContent: `Wikcionario no tiene una definición de «${word}».` }));
      const es = langs.findIndex(l => /^(Español|Castellano)/i.test(l.name)); if (es > 0) langs = [langs[es], ...langs.filter((_, i) => i !== es)];
      const tabs = el('div', { className: 'langs' }), list = el('div'), pick = l => { for (const b of tabs.children) b.setAttribute('aria-pressed', b._l === l); let last; list.replaceChildren(...l.defs.slice(0, 30).flatMap(x => [x.kind !== last && (last = x.kind) ? el('h3', { textContent: x.kind }) : '', this.row(x)]).filter(Boolean)); };
      for (const l of langs) { const b = el('button', { type: 'button', textContent: l.name }); b._l = l; b.onclick = () => pick(l); tabs.append(b); } say(...langs.length > 1 ? [tabs] : [el('p', { className: 'fine', textContent: langs[0].name })], list); pick(langs[0]);
    } catch (e) { console.warn('Diccionario', e); say(el('p', { textContent: navigator.onLine ? 'No pude consultar Wikcionario. Prueba otra vez en un momento.' : 'El diccionario necesita conexión a internet.' })); }
  },
  row(x) { const p = el('p', { className: 'def' }, x.about ? el('em', { textContent: x.about + '. ' }) : '', x.text); if (x.base && this.clean(x.base) && x.base !== this.trail.at(-1)) { const b = el('button', { type: 'button', className: 'link', textContent: 'Ver ' + x.base }); b.onclick = () => this.show(x.base); p.append(' ', b); } return p; }
};
window.Dict = Dict;
