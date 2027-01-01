/* Vista nocturna: hoja oscura con letra clara, solo en pantalla. Los colores los cambia CSS (filter); el PDF, lo que se guarda, imprime o comparte no se toca.
   Las fotos no se invierten: se copian tal como son encima de la hoja. Un escaneo o un dibujo sobre fondo blanco cuenta como papel y sí se oscurece. */
const Night = {
  KEY: 'okpdf-noche', on: false,
  init() {
    let was = false; try { was = localStorage.getItem(this.KEY) === '1'; } catch { /* sin memoria en este navegador */ }
    $('bNight').onclick = $('fNight').onclick = $('mNight').onclick = () => this.set(!this.on); this.set(was);
  },
  set(on) {
    const changed = on !== this.on; this.on = on; document.documentElement.classList.toggle('night', on); try { localStorage.setItem(this.KEY, on ? '1' : '0'); } catch { /* sigue hasta cerrar */ }
    const name = on ? 'Vista de día' : 'Vista nocturna'; for (const id of ['bNight', 'fNight', 'kNight']) { $(id).title = name; $(id).setAttribute('aria-label', name); $(id).querySelector('use').setAttribute('href', on ? '#i-sun' : '#i-moon'); }
    $('mNight').querySelector('use').setAttribute('href', on ? '#i-sun' : '#i-moon'); $('mNight').querySelector('span').firstChild.data = name; $('mNight').querySelector('small').textContent = on ? 'Hoja blanca, como es el PDF' : 'Hoja oscura, letra clara';
    Book.night(); if (changed) for (const w of Viewer.views.values()) { w.photos?.remove(); w.photos = null; if (on && w.on) w.render(); }
  },
  /* quads: esquinas de cada imagen de la hoja, de 0 a 1 [arriba-izq, abajo-izq, arriba-der] */
  photos(c, quads) {
    const W = c.width, H = c.height, keep = [], t = el('canvas', { width: 24, height: 24 }), g = t.getContext('2d', { willReadFrequently: true });
    for (let k = 0; k + 5 < (quads?.length || 0); k += 6) {
      const q = Array.from(quads.subarray(k, k + 6), (v, i) => v * (i % 2 ? H : W)), x4 = q[2] + q[4] - q[0], y4 = q[3] + q[5] - q[1], xs = [q[0], q[2], q[4], x4], ys = [q[1], q[3], q[5], y4];
      const x0 = Math.max(0, Math.floor(Math.min(...xs))), y0 = Math.max(0, Math.floor(Math.min(...ys))), x1 = Math.min(W, Math.ceil(Math.max(...xs))), y1 = Math.min(H, Math.ceil(Math.max(...ys))), w = x1 - x0, h = y1 - y0; if (!(w > 8 && h > 8)) continue;
      g.drawImage(c, x0, y0, w, h, 0, 0, 24, 24); const d = g.getImageData(0, 0, 24, 24).data; let paper = 0, sum = 0; for (let i = 0; i < d.length; i += 4) { const l = d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11; sum += l; if (l > 170 && Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) < 40) paper++; }
      if (w * h > W * H / 2 ? sum / 576 > 140 : paper > 288) continue; keep.push({ x0, y0, x1, y1, p: [[q[0], q[1]], [q[2], q[3]], [x4, y4], [q[4], q[5]]] });
    }
    if (!keep.length) return null;
    const a = Math.min(...keep.map(k => k.x0)), b = Math.min(...keep.map(k => k.y0)), w = Math.max(...keep.map(k => k.x1)) - a, h = Math.max(...keep.map(k => k.y1)) - b, o = el('canvas', { className: 'photos', width: w, height: h }), x = o.getContext('2d');
    x.beginPath(); for (const k of keep) { k.p.forEach((p, i) => x[i ? 'lineTo' : 'moveTo'](p[0] - a, p[1] - b)); x.closePath(); } x.clip('nonzero'); x.drawImage(c, -a, -b);
    Object.assign(o.style, { left: a / W * 100 + '%', top: b / H * 100 + '%', width: w / W * 100 + '%', height: h / H * 100 + '%' }); return o;
  }
};
