/* ==========================================================================
   GRIFOS E GÁRGULAS — Service Worker (PWA da Ficha)
   Cacheia o "app shell" da ficha para funcionar offline e permitir instalação.
   Ao mudar arquivos, suba a versão do CACHE para forçar atualização.
   ========================================================================== */
const CACHE = 'geg-ficha-v19';
const ASSETS = [
  './',
  './index.html',
  './ui.js',
  './ficha.js',
  './carta-render.js',
  './mesa.js',
  './firebase-config.js',
  './sala.js',
  './sala-ui.js',
  './style.css',
  './data/personagens.json',
  './manifest.webmanifest',
  './assets/icon-192.png',
  './assets/icon-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request).then(hit =>
      hit || fetch(e.request).catch(() => caches.match('./index.html'))
    )
  );
});
