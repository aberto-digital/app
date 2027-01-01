// Clique na notificação: para onde o service worker manda o app. Rodar: node tests/push/clique.test.js
const vm = require('vm'), fs = require('fs'), path = require('path'), assert = require('assert')
const src = fs.readFileSync(path.join(__dirname, '../../sw.js'), 'utf8')
async function clica(n, aberto, o) {
  o = o || {}
  const h = {}, r = {}; let p
  const janela = (url) => ({ url, postMessage: (m) => { r.msg = m; r.em = url }, focus: async () => { if (o.semFoco) throw new Error('sem foco'); r.foco = true } })
  const lista = (o.urls || (aberto ? ['https://app.exemplo/#mensagens'] : [])).map(janela)
  const caches = { open: async () => ({ put: async (k, v) => { r.guardado = JSON.parse(v.txt) } }) }
  const self = { caches, addEventListener: (t, f) => { h[t] = f }, registration: { scope: 'https://app.exemplo/' }, clients: { matchAll: async () => lista, openWindow: async (u) => { r.url = u; r.ir = JSON.parse(decodeURIComponent(u.split('#ir=')[1])).alvo } } }
  vm.runInNewContext(src, { self, URL, Response: function (t) { this.txt = t } })
  h.notificationclick({ notification: Object.assign({ close() {} }, n), waitUntil: (x) => { p = x } }); await p
  return JSON.parse(JSON.stringify(r))
}
(async () => {
  // mensagem nova: contato e mensagem, com o app fechado e aberto
  const msg = { body: 'Oi', data: { url: '/#mensagens', contato: 7, alvo: { c: 7, m: 123 } } }
  let r = await clica(msg)
  assert.deepStrictEqual(r.ir, { c: 7, m: 123 }); assert.ok(r.url.startsWith('https://app.exemplo/#ir='), 'o destino vai depois do #')
  assert.deepStrictEqual(r.guardado.alvo, { c: 7, m: 123 })
  r = await clica(msg, true)
  assert.deepStrictEqual(r.msg.alvo, { c: 7, m: 123 }); assert.strictEqual(r.msg.contato, 7); assert.ok(r.foco && !r.url)
  assert.strictEqual(r.msg.q, r.guardado.q) // o mesmo clique pelos dois caminhos abre uma vez só
  // a página de agendamento no mesmo endereço não é o app
  r = await clica(msg, true, { urls: ['https://app.exemplo/agendar/?e=x'] }); assert.ok(r.url && !r.msg)
  r = await clica(msg, true, { urls: ['https://app.exemplo/agendar/?e=x', 'https://app.exemplo/?lang=pt#agenda'] }); assert.strictEqual(r.em, 'https://app.exemplo/?lang=pt#agenda')
  // o navegador não deixou trazer a janela para a frente: abre outra
  r = await clica(msg, true, { semFoco: true }); assert.deepStrictEqual(r.ir, { c: 7, m: 123 })
  // aviso do assistente leva o texto junto, para o app achar a tela
  r = await clica({ body: '3 contatos estão na hora de retomar.', data: { ia: true, alvo: { ia: 'abc', ts: 9 } } })
  assert.deepStrictEqual(r.ir, { ia: 'abc', ts: 9, t: '3 contatos estão na hora de retomar.' })
  // notificações que já estavam na tela, sem "alvo"
  const nova = { body: '4 leads da busca entraram em Conversas > Leads.', data: { url: '/?busca=2026-01-01-p-1#mensagens' } }
  assert.strictEqual((await clica(nova, true)).msg.busca, '2026-01-01-p-1'); assert.deepStrictEqual((await clica(nova)).ir, { l: '2026-01-01-p-1' })
  const antiga = { body: nova.body, timestamp: 5000, data: { url: '/#mensagens', ia: true } }
  assert.strictEqual(decodeURIComponent((await clica(antiga, true)).msg.busca), 't:5000'); assert.deepStrictEqual((await clica(antiga)).ir, { l: 't:5000' })
  assert.deepStrictEqual((await clica({ body: 'Mensagens prontas da noite: 2 aberturas', data: { url: '/#mensagens' } })).ir, { l: 'prontas' })
  assert.deepStrictEqual((await clica({ body: 'Oi', data: { url: '/#mensagens', contato: 7 } })).ir, { c: 7 })
  assert.deepStrictEqual((await clica({ body: 'x', data: { url: '/#agenda' } })).ir, { v: 'agenda' })
  console.log('ok clique na notificação')
})().catch((e) => { console.error(e); process.exit(1) })
