// Testes dos tetos, do ritmo e da detecção de bloqueio da extensão (extensao/limites.js).
// Rodar: node tests/extensao/limites.test.js
const assert = require('assert'), path = require('path'), fs = require('fs')
const L = require('../../extensao/limites.js')
const { chromium } = require('playwright')
let n = 0
const t = (nome, f) => { f(); n++; console.log('ok -', nome) }
const manha = Date.parse('2026-12-24T12:00:00Z') // 09:00 em Brasília

t('tetos padrão: Maps 40, Google 20, Instagram 20, e por hora um terço do dia', () => {
  assert.deepStrictEqual(L.TETO_DIA, { maps: 40, google: 20, instagram: 20 })
  assert.strictEqual(L.restante(null, 'maps', manha), 14); assert.strictEqual(L.restante(null, 'instagram', manha), 7)
})
t('contadores: o teto por hora segura, o da hora seguinte libera, o do dia acaba', () => {
  let c = L.conta(null, 'instagram', 7, manha)
  assert.strictEqual(L.restante(c, 'instagram', manha), 0)
  const h2 = manha + 3600000
  assert.strictEqual(L.restante(c, 'instagram', h2), 7)
  c = L.conta(c, 'instagram', 7, h2); c = L.conta(c, 'instagram', 6, h2 + 3600000)
  assert.strictEqual(L.restante(c, 'instagram', h2 + 7200000), 0) // 20 no dia
  assert.strictEqual(L.restante(c, 'instagram', manha + 86400000), 7) // dia seguinte zera
})
t('motivoParada explica o teto da hora, o do dia e a pausa', () => {
  assert.strictEqual(L.motivoParada(null, {}, 'maps', manha), '')
  assert.ok(/por hora no Google Maps atingido \(14\)/.test(L.motivoParada(L.conta(null, 'maps', 14, manha), {}, 'maps', manha)))
  assert.ok(/Limite de hoje no Instagram/.test(L.motivoParada(L.conta(null, 'instagram', 20, manha), {}, 'instagram', manha)))
  assert.ok(/em pausa por 24 h/.test(L.motivoParada(null, L.pausaPorBloqueio({}, 'google', manha), 'google', manha)))
})
t('volta: agora, na próxima hora ou só amanhã', () => {
  assert.strictEqual(L.volta(null, {}, 'maps', manha), 'ja')
  assert.strictEqual(L.volta(L.conta(null, 'maps', 14, manha), {}, 'maps', manha), 'hora')
  assert.strictEqual(L.volta(L.conta(null, 'maps', 40, manha), {}, 'maps', manha), '')
  assert.strictEqual(L.volta(null, L.pausaPorBloqueio({}, 'maps', manha), 'maps', manha), '')
})
t('o dia vira à meia-noite de Brasília, não de Greenwich', () => {
  assert.strictEqual(L.diaBR(Date.parse('2026-12-24T02:30:00Z')), '2026-12-23'); assert.strictEqual(L.diaBR(Date.parse('2026-12-24T03:30:00Z')), '2026-12-24')
})
t('pausa entre 4 e 9 s; bloqueio pausa a fonte por 24 h', () => {
  assert.strictEqual(L.pausa(0), 4000); assert.strictEqual(L.pausa(1), 9000)
  const p = L.pausaPorBloqueio({}, 'instagram', manha)
  assert.strictEqual(L.fontePausada(p, 'instagram', manha + 23 * 3600000), true); assert.strictEqual(L.fontePausada(p, 'instagram', manha + 25 * 3600000), false); assert.strictEqual(L.fontePausada(p, 'maps', manha), false)
})
;(async () => {
  const b = await chromium.launch(), pg = await b.newPage()
  const casos = [['<p>Resultados normais</p>', null], ['<p>Nossos sistemas detectaram tráfego incomum</p>', 'captcha'], ['<iframe src="https://www.google.com/recaptcha/x"></iframe>', 'captcha'], ['<p>Ação bloqueada. Tente novamente mais tarde.</p>', 'bloqueio']]
  for (const [html, esperado] of casos) {
    await pg.setContent(html); const r = await pg.evaluate(`(${L.detectaBloqueio.toString()})()`)
    assert.strictEqual(r && r.tipo, esperado, html)
  }
  n++; console.log('ok - detectaBloqueio reconhece captcha, aviso de tráfego e ação bloqueada')
  await b.close(); console.log(n + ' testes passaram')
})().catch((e) => { console.error(e); process.exit(1) })
