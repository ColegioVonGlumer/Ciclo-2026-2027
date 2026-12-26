const VERSION = 'vg-20261226-032930';
const BASE = ['./', 'index.html', 'manifest.webmanifest', 'sello.svg', 'sello-blanco.svg', 'icon-192.png', 'icon-512.png', 'badge-96.png', 'apple-touch-icon.png',
  'lato-400-normal.woff2', 'lato-700-normal.woff2', 'lato-900-italic.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(BASE)).then(() => self.skipWaiting()));
});

/* la página pregunta qué versión hay para avisar cuando la suya ya no es la última */
self.addEventListener('message', (e) => { if (e.data === 'version' && e.ports[0]) e.ports[0].postMessage(VERSION); });

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

/* Primero internet, para recibir los cambios al momento; sin conexión, la última copia que este dispositivo ya abrió.
   Las copias para descargar (.bin) y lo de otros sitios (hoja de Google, Firebase) no se guardan. */
/* Primero internet, para recibir las correcciones. Sin conexión, o si la red tarda más de 3 s, se abre la copia guardada
   y la descarga sigue para dejar lista la versión nueva en la próxima apertura. */
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.endsWith('.bin')) return;
  const guardada = () => caches.match(req, { ignoreSearch: true }).then((r) => r || (req.mode === 'navigate' ? caches.match('index.html') : undefined));
  const red = fetch(req).then((r) => {
    if (r.ok) { const copia = r.clone(); caches.open(VERSION).then((c) => c.put(req, copia)); }
    return r;
  });
  e.waitUntil(red.catch(() => {}));
  e.respondWith((async () => {
    if (self.navigator.onLine === false) { const g = await guardada(); if (g) return g; }
    const tarde = new Promise((fin) => setTimeout(() => guardada().then(fin), 3000));
    try {
      const r = await Promise.race([red, tarde]);
      return r || await red;
    } catch (err) {
      return (await guardada()) || Response.error();
    }
  })());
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
  const opciones = { body: d.cuerpo || n.body || '', icon: 'icon-192.png', badge: 'badge-96.png', data: { url: d.url || '', hecha: d.hecha || '', posp: d.posp || '', rapido: d.rapido || '', otro: d.otro || '', tag: d.tag || '' } };
  if (d.tag) opciones.tag = d.tag;
  // Avisos de una tarea con posponer: Marcar hecha, el botón rápido y Otro tiempo (los que quepan en el teléfono).
  // Si no: A (compacta) sin botones; B (detallada) abrir y, en tareas, marcar hecha; C (resumen) un botón para abrirlo.
  if (d.posp) opciones.actions = [d.hecha ? { action: 'hecha', title: 'Marcar hecha' } : null, { action: 'rapido', title: d.rapidoTxt || '+1 h' }, { action: 'otro', title: 'Otro tiempo' }]
    .filter(Boolean).slice(0, Math.min(3, (self.Notification && Notification.maxActions) || 2));
  else if (d.formato === 'a') opciones.actions = [];
  else if (d.hecha) opciones.actions = [{ action: 'abrir', title: d.boton || 'Abrir tarea' }, { action: 'hecha', title: 'Marcar hecha' }];
  else if (d.formato === 'b' || d.formato === 'c') opciones.actions = [{ action: 'abrir', title: d.boton || 'Abrir' }];
  e.waitUntil(Promise.all([self.registration.showNotification(d.titulo || n.title || 'Colegio Von Glumer', opciones), anotarPush(d.titulo || n.title || '', d.tag || '')]));
});

/* el botón rápido pospone sin abrir la aplicación; si no sale, abre la hoja para elegir la hora */
function pospRapido(datos) {
  const min = +datos.rapido || 60, hora = new Date(Date.now() + min * 60000);
  return fetch(datos.posp + '&v=' + min, { mode: 'no-cors' })
    .then(() => self.registration.showNotification('Pospuesto', { body: 'Te aviso de nuevo a las ' + hora.getHours() + ':' + ('0' + hora.getMinutes()).slice(-2) + '.', icon: 'icon-192.png', badge: 'badge-96.png', tag: datos.tag || 'pospuesto' }))
    .then(() => new Promise((fin) => setTimeout(fin, 4000)))
    .then(() => self.registration.getNotifications({ tag: datos.tag || 'pospuesto' }))
    .then((l) => l.forEach((x) => { if (x.title === 'Pospuesto') x.close(); }))
    .catch(() => abrir(datos.otro || datos.url));
}
function abrir(destino) {
  const url = new URL(destino || './', self.registration.scope).href;
  return clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (l) => {
    const c = l.find((x) => x.url.startsWith(self.registration.scope));
    if (!c) return clients.openWindow(url);
    const ventana = await c.focus().catch(() => c);
    try { await (ventana || c).navigate(url); } catch (err) { /* un cliente sin control no se puede redirigir: queda enfocado */ }
  });
}
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const datos = e.notification.data || {};
  if (e.action === 'rapido' && datos.posp) return e.waitUntil(pospRapido(datos));
  if (e.action === 'otro' && datos.otro) return e.waitUntil(abrir(datos.otro));
  e.waitUntil(abrir(e.action === 'hecha' && datos.hecha ? datos.hecha : datos.url));
});
