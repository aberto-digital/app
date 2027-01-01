/* AbertoCore: service worker só para notificações push (não guarda cache do app). */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener('push', function (e) {
  var m = {};
  try { m = e.data ? e.data.json() : {}; } catch (err) { m = { corpo: e.data && e.data.text() }; }
  var titulo = m.titulo || 'AbertoCore';
  e.waitUntil(self.registration.showNotification(titulo, {
    body: m.corpo || '',
    tag: m.tag || undefined,
    renotify: !!m.tag,
    icon: 'icone-app-192.png',
    badge: 'icone-badge-96.png',
    data: { url: m.url || '/#mensagens', contato: m.contato || null, ia: !!m.ia, alvo: m.alvo || null }
  }));
});

/* O que a notificação abre: o destino vem do servidor em "alvo" (o mesmo formato do sino, abreAlvo no index.html).
   Notificação que já estava na tela antes de existir o destino: sai do endereço, do texto e do horário. */
function alvoDe(n) {
  var d = n.data || {}, url = String(d.url || ''), txt = n.body || '', a, m;
  if (d.alvo) a = Object.assign({}, d.alvo);
  else if ((m = url.match(/[?&]busca=([^&#]+)/))) a = { l: decodeURIComponent(m[1]) };
  else if (/^Mensagens prontas da noite/.test(txt)) a = { l: 'prontas' };
  else if (/^\d+ leads? da busca entr/.test(txt)) a = { l: 't:' + n.timestamp };
  else if (d.contato) a = { c: d.contato };
  else if (d.ia) a = { ia: '', ts: n.timestamp };
  else a = { v: url.split('#')[1] || 'mensagens' };
  if (a.ia != null && !a.t) a.t = txt.slice(0, 180); // com o texto o app descobre a tela certa dos avisos do assistente
  return a;
}
function ehApp(u) { // só a janela do app: a página de agendamento e as demonstrações ficam no mesmo endereço
  var base = self.registration.scope;
  return u.indexOf(base) === 0 && /^(index\.html)?([?#]|$)/.test(u.slice(base.length));
}
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var d = e.notification.data || {}, base = self.registration.scope, q = Date.now();
  var alvo = alvoDe(e.notification), clique = { alvo: alvo, q: q };
  // guarda o clique: se o app estava suspenso ou abrir sem o endereço completo (iPhone), ele encontra aqui o que abrir
  var guarda = self.caches ? self.caches.open('abertocore-notif').then(function (c) { return c.put(base + '__clique', new Response(JSON.stringify(clique))); }).catch(function () {}) : Promise.resolve();
  var abre = function () { return self.clients.openWindow(base + '#ir=' + encodeURIComponent(JSON.stringify(clique))); }; // depois do #: não sai do aparelho
  e.waitUntil(Promise.all([guarda, self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (lista) {
    lista = lista.filter(function (c) { return ehApp(c.url); });
    var c = lista.filter(function (x) { return x.focused; })[0] || lista.filter(function (x) { return x.visibilityState === 'visible'; })[0] || lista[0];
    if (!c) return abre();
    // contato, ia, destino e busca: para o app que ainda está aberto na versão anterior
    c.postMessage({ abertocoreNotif: true, alvo: alvo, q: q, contato: alvo.c || null, ia: alvo.ia != null, destino: String(d.url || '').split('#')[1] || '', busca: alvo.l ? encodeURIComponent(alvo.l) : '' });
    return Promise.resolve(c.focus()).catch(abre);
  })]));
});
