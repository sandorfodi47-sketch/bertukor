// BérTükör offline gyorsítótár – verzió cc7aea11b6
const CACHE = 'bertukor-cc7aea11b6';
const SHELL = ["assets/icons/adatvedelem.svg","assets/icons/beallitasok.svg","assets/icons/bejelentkezes.svg","assets/icons/berpapir-beolvasas.svg","assets/icons/bonusz.svg","assets/icons/ellenorzes.svg","assets/icons/elteres.svg","assets/icons/felhasznalo.svg","assets/icons/felolvasas.svg","assets/icons/feltoltes.svg","assets/icons/hianyzas.svg","assets/icons/honap.svg","assets/icons/hozzaadas.svg","assets/icons/info.svg","assets/icons/kereset.svg","assets/icons/kifizetes.svg","assets/icons/kpi.svg","assets/icons/letoltes.svg","assets/icons/levonas.svg","assets/icons/masolas.svg","assets/icons/megjegyzes.svg","assets/icons/munkaido.svg","assets/icons/nyelv.svg","assets/icons/nyomtatas.svg","assets/icons/szabalyzat.svg","assets/icons/szja.svg","assets/icons/tb-jarulek.svg","assets/icons/tema-rendszer.svg","assets/icons/tema-sotet.svg","assets/icons/tema-vilagos.svg","assets/icons/torles.svg","assets/icons/utazas.svg","assets/icons/visszaallitas.svg","assets/logo/bertukor-icon-1024.png","assets/logo/bertukor-icon-192.png","assets/logo/bertukor-icon-32.png","assets/logo/bertukor-icon-512.png","assets/logo/bertukor-logo-wide.svg","assets/logo/bertukor-logo.svg","assets/logo/favicon.ico","css/style.css","index.html","js/app.js","js/bonus.js","js/calc.js","js/history.js","js/i18n.js","js/importer.js","js/parse.js","js/sample.js","js/speech.js","manifest.webmanifest","vendor/tesseract/tesseract.min.js","vendor/qrcode/qrcode.js","./"];
// telepítéskor a böngésző átmeneti tárát megkerülve tölt (cache: 'reload'), hogy ne régi fájlok kerüljenek be
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => Promise.all(SHELL.map(u => fetch(new Request(u, { cache: 'reload' })).then(r => { if (r.ok) return c.put(u, r); }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('bertukor-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// hálózat először (mindig a friss verzió), wifi nélkül a mentett másolat
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(hit => hit || caches.match('./'))));
});
