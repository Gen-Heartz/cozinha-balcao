// Service worker do Pedidos Café — permite instalar como aplicativo e abrir as telas offline.
// As rotas /api/ (pedidos, SSE) NUNCA passam pelo cache: sempre vão direto ao servidor.

var CACHE = 'pedidos-cafe-v1';
var ASSETS = [
  '/', '/caixa', '/cozinha',
  '/style.css', '/common.js', '/caixa.js', '/cozinha.js',
  '/manifest.json', '/manifest-caixa.json', '/manifest-cozinha.json',
  '/icon-192.png', '/icon-512.png'
];

self.addEventListener('install', function (e) {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return c.addAll(ASSETS)['catch'](function () {});
    })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        if (k !== CACHE) return caches['delete'](k);
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/api/') === 0) return; // tempo real: sem cache

  // Rede primeiro (conteúdo sempre atualizado); cache só como reserva offline
  e.respondWith(
    fetch(e.request).then(function (res) {
      if (res && res.status === 200) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
      }
      return res;
    })['catch'](function () {
      return caches.match(e.request, { ignoreSearch: true }).then(function (hit) {
        return hit || new Response('Sem conexão', { status: 503 });
      });
    })
  );
});
