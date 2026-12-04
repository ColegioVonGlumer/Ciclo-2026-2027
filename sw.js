const VERSION = 'vg-20261204-003921';
const BASE = ['./', 'index.html', 'manifest.webmanifest', 'sello.svg', 'sello-blanco.svg', 'icon-192.png', 'icon-512.png', 'badge-96.png', 'apple-touch-icon.png',
  'lato-400-normal.woff2', 'lato-700-normal.woff2', 'lato-900-italic.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(BASE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

/* Primero internet, para recibir los cambios al momento; sin conexión, la última copia que este dispositivo ya abrió.
   Las copias para descargar (.bin) y lo de otros sitios (hoja de Google, Firebase) no se guardan. */
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.endsWith('.bin')) return;
  e.respondWith(
    fetch(req).then((r) => {
      if (r.ok) { const copia = r.clone(); caches.open(VERSION).then((c) => c.put(req, copia)); }
      return r;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});

/* Notificaciones push: el mensaje llega de Firebase con título, texto y las direcciones que abre al tocarla.
   url abre la pantalla exacta; hecha (solo en tareas) abre la app y la marca como hecha. */
/* Anota cada push que llega a este dispositivo (hora, título, etiqueta; los últimos 30) para saber si un aviso nunca llegó o llegó y no se mostró. Se ve en Ajustes, Notificaciones. */
function anotarPush(titulo, tag) {
  return new Promise((fin) => {
    try {
      const q = indexedDB.open('vg-push', 1);
      q.onupgradeneeded = () => q.result.createObjectStore('log', { autoIncrement: true });
      q.onerror = () => fin();
      q.onsuccess = () => {
        const db = q.result, tx = db.transaction('log', 'readwrite'), st = tx.objectStore('log');
        st.add({ t: Date.now(), titulo, tag });
        st.count().onsuccess = (ev) => { if (ev.target.result > 30) st.openCursor().onsuccess = (c) => { if (c.target.result) c.target.result.delete(); }; };
        tx.oncomplete = tx.onerror = tx.onabort = () => { db.close(); fin(); };
      };
    } catch (err) { fin(); }
  });
}

self.addEventListener('push', (e) => {
  let p = {};
  try { p = e.data ? e.data.json() : {}; } catch (err) {}
  const d = p.data || p, n = p.notification || {};
  const opciones = { body: d.cuerpo || n.body || '', icon: 'icon-192.png', badge: 'badge-96.png', data: { url: d.url || '', hecha: d.hecha || '' } };
  if (d.tag) opciones.tag = d.tag;
  // Formato A (compacta): sin botones. B (detallada): abrir y, en tareas, marcar hecha. C (resumen): un botón para abrirlo.
  if (d.formato === 'a') opciones.actions = [];
  else if (d.hecha) opciones.actions = [{ action: 'abrir', title: d.boton || 'Abrir tarea' }, { action: 'hecha', title: 'Marcar hecha' }];
  else if (d.formato === 'b' || d.formato === 'c') opciones.actions = [{ action: 'abrir', title: d.boton || 'Abrir' }];
  e.waitUntil(Promise.all([self.registration.showNotification(d.titulo || n.title || 'Colegio Von Glumer', opciones), anotarPush(d.titulo || n.title || '', d.tag || '')]));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const datos = e.notification.data || {};
  const destino = e.action === 'hecha' && datos.hecha ? datos.hecha : datos.url;
  const url = new URL(destino || './', self.registration.scope).href;
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (l) => {
    const c = l.find((x) => x.url.startsWith(self.registration.scope));
    if (!c) return clients.openWindow(url);
    const ventana = await c.focus().catch(() => c);
    try { await (ventana || c).navigate(url); } catch (err) { /* un cliente sin control no se puede redirigir: queda enfocado */ }
  }));
});
