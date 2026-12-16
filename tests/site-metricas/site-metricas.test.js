// Testes do desempenho do site (infra/pocketbase/pb_hooks/site_metricas.js), com Google falso.
// Rodar: node tests/site-metricas/site-metricas.test.js
const path = require('path')
const assert = require('assert')
global.__hooks = path.resolve(__dirname, '../../infra/pocketbase/pb_hooks')
global.$os = { getenv: () => '' }

const chamadas = []
let falhaPsi = false
global.$http = {
  send(o) {
    chamadas.push(o.url)
    if (o.url.includes('oauth2')) return { statusCode: 200, json: { access_token: 'tok' } }
    if (o.url.includes('runReport')) {
      const b = JSON.parse(o.body), dim = b.dimensions[0].name
      const v = dim === 'date' ? '20261214' : dim === 'pagePath' ? '/' : 'Organic Search'
      return { statusCode: 200, json: { rows: [{ dimensionValues: [{ value: v }], metricValues: b.metrics.map(() => ({ value: '5' })) }] } }
    }
    if (o.url.includes('searchAnalytics')) {
      const b = JSON.parse(o.body)
      const k = b.dimensions[0]
      return { statusCode: 200, json: { rows: [{ keys: [k === 'date' ? '2026-12-14' : k === 'query' ? 'agencia em aruja' : 'https://abertodigital.com/'], clicks: 3, impressions: 40, position: 7.26 }] } }
    }
    if (falhaPsi) return { statusCode: 429, json: { error: { message: 'cota' } } }
    return { statusCode: 200, json: { lighthouseResult: { categories: { performance: { score: 0.93 }, seo: { score: 1 }, accessibility: { score: 0.88 }, 'best-practices': { score: 0.9 } }, audits: { 'largest-contentful-paint': { numericValue: 1840 }, 'cumulative-layout-shift': { numericValue: 0.0123 }, 'total-blocking-time': { numericValue: 120.4 } } } } }
  },
}
class Record { constructor() { this.v = {} } set(k, x) { this.v[k] = x } getString(k) { const x = this.v[k]; return x == null ? '' : typeof x === 'object' ? JSON.stringify(x) : String(x) } }
global.Record = Record
const cfg = new Record()
Object.entries({ empresa: 'E1', propriedade: 'sc-domain:abertodigital.com', client_id: 'a', client_secret: 'b', refresh_token: 'c', paginas: 'https://abertodigital.com/\nhttp://inseguro.com/', ga_propriedade: 'properties/570532658' }).forEach(([k, v]) => cfg.set(k, v))
const guardados = {}
const app = {
  logger: () => ({ error() {} }),
  findCollectionByNameOrId: () => ({}),
  findFirstRecordByFilter(col, f, p) { if (col === 'site_google') return cfg; const r = guardados[p.f]; if (!r) throw new Error('nada'); return r },
  save(r) { guardados[r.v.fonte] = r },
}
const S = require(path.join(global.__hooks, 'site_metricas.js'))

assert.strictEqual(S.atualiza(app, 'E1'), true)
const L = S.leitura(app, 'E1')
assert.strictEqual(L.gsc.dados.dias[0].c, 3)
assert.strictEqual(L.gsc.dados.dias[0].p, 7.3)
assert.strictEqual(L.gsc.dados.consultas[0].k, 'agencia em aruja')
assert.strictEqual(L.psi.dados.paginas.length, 1, 'só https')
assert.strictEqual(L.psi.dados.paginas[0].celular.desempenho, 93)
assert.strictEqual(L.psi.dados.paginas[0].celular.lcp, 1.8)
assert.strictEqual(L.psi.dados.paginas[0].celular.cls, 0.012)
assert.strictEqual(L.psi.dados.paginas[0].celular.tbt, 120)

assert.strictEqual(L.ga.dados.dias[0].d, '2026-12-14')
assert.strictEqual(L.ga.dados.dias[0].u, 5)
assert.strictEqual(L.ga.dados.canais[0].k, 'Organic Search')
assert.ok(chamadas.some((u) => u.includes('/properties/570532658:runReport')), 'só dígitos no id')

falhaPsi = true // erro de uma fonte não apaga o último dado bom nem derruba a outra
S.atualiza(app, 'E1')
const L2 = S.leitura(app, 'E1')
assert.ok(L2.psi.erro.includes('cota'), 'o erro aparece')
assert.ok(L2.gsc.dados.dias.length === 1)

const semCfg = { ...app, findFirstRecordByFilter() { throw new Error('x') } }
assert.deepStrictEqual(S.leitura(semCfg, 'E2'), { ativo: false })

// Tela "Site" por cliente: valida, copia credenciais da agência e nunca devolve segredo
const salvos = {}
const app2 = {
  findCollectionByNameOrId: () => ({}),
  findFirstRecordByFilter(col, f, p) {
    if (col === 'empresas') { const r = new Record(); r.id = 'AG'; return r }
    const e = p && p.e ? p.e : 'AG'
    if (salvos[e]) return salvos[e]
    if (f.includes('nome')) throw new Error('x')
    if (e === 'AG') return cfg
    throw new Error('nada')
  },
  save(r) { salvos[r.v.empresa] = r },
}
assert.throws(() => S.salvaConfig(app2, 'C1', { propriedade: 'http://x.com' }), /inválida/)
assert.throws(() => S.salvaConfig(app2, 'C1', { paginas: 'http://x.com/' }), /https/)
assert.throws(() => S.salvaConfig(app2, 'C1', { paginas: '1\n2\n3\n4\n5\n6'.replace(/\d/g, 'https://x.com/$&') }), /No máximo 5/)
S.salvaConfig(app2, 'C1', { propriedade: 'sc-domain:cliente.com.br', ga_propriedade: ' 123 ', paginas: 'https://cliente.com.br/\n' })
assert.strictEqual(salvos.C1.v.refresh_token, 'c', 'copia o token da agência')
assert.strictEqual(salvos.C1.v.ga_propriedade, '123')
const pub = S.configPublica(app2, 'C1')
assert.strictEqual(pub.propriedade, 'sc-domain:cliente.com.br')
assert.ok(!JSON.stringify(pub).includes('"c"') && !('refresh_token' in pub) && !('client_secret' in pub), 'sem segredo')
assert.strictEqual(S.configPublica(app2, 'ZZ').configurada, false)
console.log('ok')
