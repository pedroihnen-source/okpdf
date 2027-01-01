/* Guarda la app completa en el dispositivo. El build pone la lista de archivos y una huella de su contenido. */
const NAME = 'okpdf-5f71f51bd9f2', FILES = ["./","ask.js","core.js","dict.js","drive.js","epub.js","export.js","fix.js","focus.js","fonts.css","icon-small.svg","icon.svg","icons/192.png","icons/512.png","icons/apple-180.png","icons/lleno-512.png","items.js","link.js","main.js","manifest.webmanifest","marks.js","night.js","ocr.js","organize.js","privacidad.html","reading.js","redact.js","sample.js","shelf.js","style.css","sync.js","touch.js","vendor/assets.js","vendor/compat.js","vendor/ocr-worker.js","vendor/ocr.js","vendor/pdf-lib.min.js","vendor/pdf.min.mjs","vendor/pdf.worker.js","viewer.js","web.js","word.js"];
self.addEventListener('install', e => e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('okpdf-') && n !== NAME).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('message', e => { if (e.data === 'activar') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(NAME).then(c => c.match(e.request.mode === 'navigate' && !u.pathname.endsWith('/privacidad.html') ? './' : e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
