// Clique na notificação: para onde o service worker manda o app. Rodar: node tests/push/clique.test.js
const vm = require('vm'), fs = require('fs'), path = require('path'), assert = require('assert')
const src = fs.readFileSync(path.join(__dirname, '../../sw.js'), 'utf8')
async function clica(n, aberto) {
  const h = {}, r = {}; let p
  const janela = { url: 'https://app.exemplo/#mensagens', postMessage: (m) => { r.msg = m }, focus: () => { r.foco = true } }
  const self = { addEventListener: (t, f) => { h[t] = f }, registration: { scope: 'https://app.exemplo/' }, clients: { matchAll: async () => (aberto ? [janela] : []), openWindow: async (u) => { r.url = u } } }
  vm.runInNewContext(src, { self, URL })
  h.notificationclick({ notification: Object.assign({ close() {} }, n), waitUntil: (x) => { p = x } }); await p
  return r
}
(async () => {
  const nova = { body: '4 leads da busca entraram em Conversas > Leads.', data: { url: '/?busca=2026-01-01-p-1#mensagens' } }
  assert.strictEqual((await clica(nova, true)).msg.busca, '2026-01-01-p-1')
  assert.strictEqual((await clica(nova)).url, 'https://app.exemplo/?busca=2026-01-01-p-1#mensagens')
  // notificações que já estavam na tela, sem destino
  const antiga = { body: nova.body, timestamp: 5000, data: { url: '/#mensagens', ia: true } }
  assert.strictEqual(decodeURIComponent((await clica(antiga, true)).msg.busca), 't:5000')
  assert.strictEqual((await clica(antiga)).url, 'https://app.exemplo/?busca=t%3A5000#mensagens')
  assert.strictEqual((await clica({ body: 'Mensagens prontas da noite: 2 aberturas', data: { url: '/#mensagens' } }, true)).msg.busca, 'prontas')
  // as outras seguem como antes
  const msg = await clica({ body: 'Oi', data: { url: '/#mensagens', contato: 7 } }, true)
  assert.strictEqual(msg.msg.busca, ''); assert.strictEqual(msg.msg.contato, 7)
  console.log('ok clique na notificação')
})().catch((e) => { console.error(e); process.exit(1) })
