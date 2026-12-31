// Testes dos dados de anúncios da Meta (core/ads-meta.js).
// Rodar: node tests/ads-meta/ads-meta.test.js
const assert = require('assert')
const A = require('../../core/ads-meta.js')

// linha do Graph: textos viram números; a conversa repetida em dois tipos conta uma vez só
const l = A.normalizaLinha({ date_start: '2026-12-30', campaign_id: 99, ad_id: 7, spend: '12.34', impressions: '1000', reach: '800', inline_link_clicks: '25',
  actions: [{ action_type: 'onsite_conversion.messaging_conversation_started_7d', value: '4' }, { action_type: 'onsite_conversion.messaging_first_reply', value: '3' }, { action_type: 'lead', value: '2' }, { action_type: 'post_engagement', value: '50' }] })
assert.deepStrictEqual(l, { d: '2026-12-30', camp: '99', ad: '7', gasto: 12.34, impr: 1000, alcance: 800, cliques: 25, conversas: 4, leads: 2 })
assert.strictEqual(A.normalizaLinha({ date_start: '2026-12-30' }).gasto, 0)

// o exemplo é estável (mesmo dia, mesmos números) e já vem no formato interno
const hoje = '2026-12-30'
const a = A.exemplo(90, hoje), b = A.exemplo(90, hoje)
assert.deepStrictEqual(a, b)
assert.strictEqual(a.provedor, 'exemplo')
assert.ok(a.linhas.length > 300)
assert.ok(a.linhas.every((x) => x.d <= hoje && x.gasto > 0))

// resumo de 30 dias: os totais batem com a soma das linhas, e a série tem 30 dias seguidos
const R = A.resumo(a, 30, hoje)
const soma = a.linhas.filter((x) => x.d >= '2026-12-01' && x.d <= hoje).reduce((t, x) => t + x.gasto, 0)
assert.ok(Math.abs(R.total.gasto - soma) < 0.01)
assert.strictEqual(R.serie.length, 30)
assert.strictEqual(R.serie[29].d, hoje)
assert.strictEqual(R.serie[0].d, '2026-12-01')
assert.ok(Math.abs(R.serie.reduce((t, x) => t + x.gasto, 0) - R.total.gasto) < 0.01)
assert.ok(Math.abs(R.campanhas.reduce((t, x) => t + x.gasto, 0) - R.total.gasto) < 0.01)
assert.ok(Math.abs(R.anuncios.reduce((t, x) => t + x.gasto, 0) - R.total.gasto) < 0.01)
assert.strictEqual(R.total.resultados, R.total.conversas + R.total.leads)
assert.ok(Math.abs(R.total.custoResultado - R.total.gasto / R.total.resultados) < 1e-9)
assert.ok(R.melhor && R.melhor.custoResultado <= R.pior.custoResultado)
assert.notStrictEqual(R.delta.gasto, null)

// sem dados: sem divisão por zero, nada de NaN
const V = A.resumo(A.normaliza({}), 7, hoje)
assert.strictEqual(V.total.gasto, 0)
assert.strictEqual(V.total.custoResultado, null)
assert.strictEqual(V.total.ctr, null)
assert.strictEqual(V.delta.gasto, null)
assert.strictEqual(V.melhor, null)
assert.strictEqual(A.variacao(10, 0), null)
assert.strictEqual(A.variacao(15, 10), 50)

;(async () => {
  // sem Nuvem.ads: exemplo
  assert.strictEqual((await A.carrega({ nuvem: null, hoje })).provedor, 'exemplo')
  assert.strictEqual((await A.carrega({ nuvem: { logado: () => true }, hoje })).provedor, 'exemplo')
  // com Nuvem.ads e dados do Graph: usa o servidor
  const graph = { conta: { id: 'act_1', nome: 'Cliente' }, campanhas: [{ id: '1', name: 'Camp', objective: 'OUTCOME_LEADS', status: 'ACTIVE' }],
    anuncios: [{ id: '5', campaign_id: '1', name: 'Anúncio', status: 'PAUSED' }], insights: [{ date_start: hoje, campaign_id: '1', ad_id: '5', spend: '10', impressions: '500', reach: '400', inline_link_clicks: '9', actions: [{ action_type: 'lead', value: '2' }] }] }
  const real = await A.carrega({ nuvem: { logado: () => true, ads: () => Promise.resolve(graph) }, hoje })
  assert.strictEqual(real.provedor, 'meta')
  assert.strictEqual(real.campanhas[0].objetivo, 'Cadastros')
  assert.strictEqual(real.anuncios[0].status, 'pausado')
  assert.strictEqual(A.resumo(real, 7, hoje).total.leads, 2)
  // servidor sem conta ligada: volta para o exemplo
  assert.strictEqual((await A.carrega({ nuvem: { logado: () => true, ads: () => Promise.resolve({ ativo: false }) }, hoje })).provedor, 'exemplo')
  console.log('ads-meta: ok')
})().catch((e) => { console.error(e); process.exit(1) })
