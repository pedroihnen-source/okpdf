/* Última página leída de cada PDF. Se reconoce por su contenido, no por su nombre, y solo se guarda una huella con la
   página: ni el nombre ni el texto del archivo. Queda en este dispositivo. */
const Reading = {
  KEY: 'okpdf-lectura', MAX: 400, t: 0,
  /* Cada registro: [página, altura, fecha]. En los ePub: [capítulo, letra dentro del capítulo, fecha, avance de 0 a 1] */
  /* Huella rápida: largo, comienzo, final y una muestra pareja del resto */
  print(b) {
    let h = 0xdeadbeef ^ b.length, g = 0x41c6ce57 ^ b.length; const eat = x => { h = Math.imul(h ^ x, 2654435761); g = Math.imul(g ^ x, 1597334677); h ^= h >>> 15; g ^= g >>> 13; }, n = b.length, edge = 65536, step = Math.max(1, Math.floor(n / 200000));
    for (let i = 0; i < Math.min(n, edge); i++) eat(b[i]); for (let i = Math.max(edge, n - edge); i < n; i++) eat(b[i]); for (let i = edge; i < n - edge; i += step) eat(b[i]);
    return n.toString(36) + '-' + (h >>> 0).toString(36) + (g >>> 0).toString(36);
  },
  all() { try { return JSON.parse(localStorage.getItem(this.KEY)) || {}; } catch { return {}; } },
  /* Si no se movió, conserva la fecha: así, al sincronizar, no le gana a lo leído después en otro dispositivo */
  last: {}, write(m) { try { localStorage.setItem(this.KEY, JSON.stringify(m)); } catch { /* este navegador no deja guardar */ } },
  put(key, i, y, part) {
    const m = this.all(), same = o => o && o[0] === i && Math.abs(o[1] - y) < .004, still = same(this.last[key]) || same(m[key]); this.last[key] = [i, y]; if (still && m[key]) return; m[key] = [i, Math.round(y * 1000) / 1000, Date.now()]; window.Sync?.moved.delete(key); window.Sync?.later(); if (part !== undefined) m[key].push(Math.round(part * 1000) / 1000); const k = Object.keys(m); if (k.length > this.MAX) { k.sort((a, b) => m[a][2] - m[b][2]); for (const x of k.slice(0, k.length - this.MAX)) delete m[x]; }
    this.write(m);
  },
  at() { const v = $('viewer'), p = doc.pages[Viewer.cur], w = p && Viewer.views.get(p.id); if (!w || !v.clientHeight) return null; const r = w.el.getBoundingClientRect(); return { p, y: Math.max(0, Math.min(.98, (v.getBoundingClientRect().top + 12 - r.top) / r.height)) }; },
  /* Mientras se lee, cada 0,3 s y no al cerrar: iOS puede terminar la app sin avisar */
  later() { this.t ||= setTimeout(() => this.now(), 300); },
  now() { clearTimeout(this.t); this.t = 0; const a = this.at(), key = a && sources.get(a.p.src)?.key; if (key) this.put(key, a.p.i, a.y); },
  /* El archivo que se acaba de guardar también recuerda dónde iba */
  saved(bytes) { const a = this.at(); this.put(this.print(bytes), Viewer.cur, a?.y || 0); },
  find(src) { return src?.key ? this.all()[src.key] : null; },
  back(src, m) { const k = m ? doc.pages.findIndex(p => p.src === src.id && p.i === m[0]) : -1; if (k < 0 || (!k && !m[1])) return; Viewer.go(k, m[1]); Viewer.track(true); if (k) toast(`Sigues en la página ${k + 1}, donde quedaste.`); }
};
addEventListener('pagehide', () => Reading.now()); document.addEventListener('visibilitychange', () => { if (document.hidden) Reading.now(); });
