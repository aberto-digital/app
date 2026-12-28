// "Gerar mensagens agora" e a rodada da noite: roda a função inteira com banco e IA falsos. Dados inventados.
// Rodar: node tests/atende/rascunhos-prospeccao.test.js
const fs = require('fs'), path = require('path'), assert = require('assert')
global.__hooks = path.resolve(__dirname, '../../infra/pocketbase/pb_hooks')
global.$os = { getenv: () => '' }
const src = fs.readFileSync(path.join(__hooks, 'ia.js'), 'utf8')
function contato(id, d) {
  const v = { empresa: 'E', dados: JSON.stringify(d) }
  return { id, getString: (k) => v[k] || '', set: (k, x) => { v[k] = JSON.stringify(x) }, dados: () => JSON.parse(v.dados) }
}
const lead = (id, score, extra) => contato(id, Object.assign({ lead: { score }, status: 'prospeccao', msgs: [] }, extra))
function roda(recs, ajustes) {
  const m = { exports: {} }
  new Function('module', 'exports', 'require', src + ';internaLigada=()=>true;iaPausada=()=>false;assistir=(a,c,rec)=>"oi "+rec.id;module.exports.roda=rodaRascunhosProspeccao')(m, m.exports, (p) => (p.includes('atende.js') ? { cfgAtendimento: () => ajustes || {} } : require(p)))
  const app = {
    findRecordsByFilter: (c, q) => (c === 'ia_config' ? [{ getString: (k) => (k === 'empresa' ? 'E' : 'x') }] : /followup/.test(q) ? [] : recs),
    findRecordById: (c, id) => (c === 'empresas' ? { getString: () => 'abertodigital' } : recs.find((r) => r.id === id)),
    save: () => {}, logger: () => ({ info: () => {}, warn: () => {} }),
  }
  const stats = {}
  return { n: m.exports.roda(app, 'E', stats), stats }
}
let a = [lead('A', 5), lead('B', 8), lead('C', 7, { rascunho: { txt: 'pronta', ts: 1, n: 0 } })]
let r = roda(a)
assert.strictEqual(r.n, 2); assert.strictEqual(r.stats.ja_tinha, 1); assert.strictEqual(a[0].dados().rascunho.txt, 'oi A'); assert.strictEqual(a[2].dados().rascunho.txt, 'pronta')
console.log('ok - gera abertura para quem não tem e mantém a que já estava pronta')
a = [lead('A', 5), lead('B', 8), lead('C', 7, { rascunho: { txt: 'pronta', ts: 1, n: 0 } })]
r = roda(a, { rascAbert: 2 })
assert.strictEqual(r.n, 1); assert.ok(a[1].dados().rascunho); assert.ok(!a[0].dados().rascunho); assert.strictEqual(r.stats.aberturas_fora_da_meta, 1)
console.log('ok - a meta de aberturas conta as que já estão prontas e começa pelo maior score')
