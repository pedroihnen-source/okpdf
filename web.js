/* Solo en la app web publicada: instalación, uso sin conexión y entrega de archivos con el menú Compartir del teléfono. */
{
  const ios = /iP(hone|ad|od)/.test(navigator.platform) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1), installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (matchMedia('(hover:hover)').matches) document.documentElement.classList.add('mouse');

  /* iPhone y iPad: guardar en Archivos, imprimir, Mail, WhatsApp y Outlook están en el mismo menú, con el archivo adjunto.
     iOS exige que ese menú se abra justo después de un toque; si preparar el PDF demoró, se pide un toque más. */
  const type = n => /\.epub$/i.test(n) ? 'application/epub+zip' : n.endsWith('.zip') ? 'application/zip' : n.endsWith('.docx') ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/pdf';
  const can = f => { try { return !!navigator.canShare?.({ files: [f] }); } catch { return false; } };
  const attempt = async f => { try { await navigator.share({ files: [f] }); return 'ok'; } catch (e) { return e.name === 'AbortError' ? 'cancel' : (console.warn(e), 'no'); } };
  const ask = (f, label) => new Promise(res => {
    const d = el('dialog', { className: 'ready' }), go = el('button', { type: 'button', className: 'main', textContent: label }), x = el('button', { type: 'button', textContent: 'Cancelar' }), dl = el('button', { type: 'button', className: 'link', textContent: 'No funciona: descargar el archivo', hidden: true }); let out = 'cancel';
    d.append(el('h2', { textContent: 'Tu archivo está listo' }), el('p', { textContent: `${f.name} (${sizeOf(f.size)})` }), dl, el('div', { className: 'row end' }, x, go)); document.body.append(d);
    go.onclick = async () => { go.disabled = true; const r = await attempt(f); go.disabled = false; if (r === 'ok') { out = r; d.close(); } else if (r === 'no') dl.hidden = false; }; dl.onclick = () => { out = 'download'; d.close(); }; x.onclick = () => d.close(); d.onclose = () => { d.remove(); res(out); }; d.showModal();
  });
  const send = async (f, label) => { const r = navigator.userActivation?.isActive === false ? 'no' : await attempt(f); return r === 'no' ? ask(f, label) : r; };
  if (Touch.on) {
    const web = deliver;
    deliver = async (name, data) => {
      name = name.replace(/[\\/:*?"<>|]+/g, '-'); const f = new File([data], name, { type: type(name) }); if (!can(f)) return web(name, data);
      const r = await send(f, 'Guardar o enviar'); if (r === 'download') return web(name, data); if (r !== 'ok') toast('No se guardó. Tus cambios siguen en pantalla.', 5000); return r === 'ok';
    };
    Share.native = async (to, name, bytes) => { const f = new File([bytes], name, { type: type(name) }); if (!can(f)) return false; const r = await send(f, 'Compartir'); return r === 'download' ? web(name, bytes) : true; };
    if (ios) printPdf = async () => { if (!doc.pages.length || !$('busy').hidden) return; const b = await guarded('Preparando la impresión', () => buildPdf(doc.pages, { fixed: true })); if (!b) return; const f = new File([b], Share.name(), { type: 'application/pdf' }); toast('En el menú, elige Imprimir.', 6000); if (!can(f) || await send(f, 'Abrir menú para imprimir') === 'download') web(f.name, b); };
  }

  addEventListener('DOMContentLoaded', () => {
    if (Touch.on) {
      if (can(new File(['%PDF-'], 'a.pdf', { type: 'application/pdf' }))) $('bShare').onclick = e => { e.stopPropagation(); $('more').hidden = true; Share.send('any'); };
      document.querySelector('.sheet .fine').textContent = `Tus archivos se procesan en este ${ios ? /iPhone/.test(navigator.platform) ? 'iPhone' : 'iPad' : 'dispositivo'}: no se suben a ningún servidor.\nVersión 1.25.0`;
      $('sBack').className = 'big';
    }
    const priv = el('a', { href: 'privacidad.html', textContent: 'Privacidad' }); priv.onclick = e => { e.preventDefault(); Home.leave(() => location.assign(priv.href)); }; document.querySelector('.sheet .fine').append('\n', priv);
    if (ios && !installed) $('sBack').after(el('p', { className: 'howto' }, el('b', { textContent: 'Instálala en la pantalla de inicio' }), el('br'), 'En Safari, toca Compartir (puede estar dentro del botón ···) y luego Agregar a inicio.'));
  });
  // Al salir de la app, iOS puede cerrarla: guardar altiro la copia local
  document.addEventListener('visibilitychange', () => { if (document.hidden && Items.typed) commit(); if (document.hidden && doc.pages.length && Store.allowed() && !Store.skip()) { clearTimeout(Store.t); Store.keep(); } });
  if (installed) navigator.storage?.persist?.().catch(() => {});

  /* Sin conexión. Una versión nueva entra sola si no hay un documento abierto; si lo hay, queda para la próxima vez. */
  if ('serviceWorker' in navigator) {
    let ours = false; const idle = () => !doc.pages.length && !Book.on && $('busy').hidden && !Main.picking, apply = w => { if (idle()) { ours = true; w.postMessage('activar'); } };
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (ours && idle()) location.reload(); });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => {
      if (r.waiting && navigator.serviceWorker.controller) apply(r.waiting);
      r.addEventListener('updatefound', () => { const w = r.installing; w.addEventListener('statechange', () => { if (w.state !== 'installed') return; if (navigator.serviceWorker.controller) apply(w); else toast('OKPDF quedó lista para usarse sin conexión.', 5000); }); });
      document.addEventListener('visibilitychange', () => { if (document.hidden) return; r.waiting && navigator.serviceWorker.controller && idle() ? apply(r.waiting) : r.update().catch(() => {}); });
    }).catch(e => console.warn('sin conexión', e));
  }
}
