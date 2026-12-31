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
const loja = () => { const m = {}; return { get: (k) => m[k], set: (k, v) => { m[k] = v }, remove: (k) => { delete m[k] } } }
function roda(recs, ajustes) {
  const m = { exports: {} }
  new Function('module', 'exports', 'require', src + ';internaLigada=()=>true;iaPausada=()=>false;assistir=(a,c,rec)=>"oi "+rec.id;module.exports.roda=rodaRascunhosProspeccao')(m, m.exports, (p) => (p.includes('atende.js') ? { cfgAtendimento: () => ajustes || {} } : require(p)))
  const app = {
    findRecordsByFilter: (c, q, ordem, limite) => (c === 'ia_config' ? [{ getString: (k) => (k === 'empresa' ? 'E' : 'x') }] : /followup/.test(q) ? [] : limite > 0 ? recs.slice(0, limite) : recs), // recs vem do mais recente para o mais antigo, como no banco
    findRecordById: (c, id) => (c === 'empresas' ? { getString: () => 'abertodigital' } : recs.find((r) => r.id === id)),
    store: loja, save: () => {}, logger: () => ({ info: () => {}, warn: () => {} }),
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

// Follow-ups: a mensagem nasce só na véspera do retorno, e ninguém fica de fora por ser antigo
const dia = (n) => new Date(Date.now() - 3 * 3600000 + n * 86400000).toISOString().slice(0, 10), haDias = (n) => Date.now() - n * 86400000
const enviado = (id, fu, extra) => lead(id, 5, Object.assign({ followup: fu, msgs: [{ de: 'eq', txt: 'oi', ts: haDias(20) }] }, extra))
a = Array.from({ length: 700 }, (_, i) => enviado('N' + i, dia(5))).concat([enviado('ANTIGO', dia(-15))])
r = roda(a)
assert.strictEqual(r.n, 1); assert.ok(a[700].dados().rascunho)
console.log('ok - conta com mais de 600 leads: o retorno vencido mais antigo também recebe mensagem')
a = [enviado('HOJE', dia(0)), enviado('AMANHA', dia(1)), enviado('DEPOIS', dia(2))]
r = roda(a)
assert.deepStrictEqual(a.map((x) => !!x.dados().rascunho), [true, true, false]); assert.strictEqual(r.stats.retorno_futuro, 1)
console.log('ok - follow-up só recebe mensagem quando vence até amanhã')
a = [enviado('CEDO', dia(0), { rascunho: { txt: 'escrita logo depois do envio', ts: haDias(5), n: 1 } }), enviado('VESPERA', dia(0), { rascunho: { txt: 'da véspera', ts: haDias(1), n: 1 } }), enviado('ATRASADO', dia(-9), { rascunho: { txt: 'pronta', ts: haDias(8), n: 1 } })]
r = roda(a)
assert.strictEqual(r.n, 1); assert.strictEqual(a[0].dados().rascunho.txt, 'oi CEDO'); assert.strictEqual(a[1].dados().rascunho.txt, 'da véspera'); assert.strictEqual(a[2].dados().rascunho.txt, 'pronta')
r = roda(a)
assert.strictEqual(r.n, 0)
console.log('ok - mensagem escrita cedo demais é refeita na véspera, uma vez só')

// Botão "Gerar mensagens prontas agora": o pedido entra na fila, o cron gera em lotes de 270 s e avisa uma vez no fim
{
  const real = Date.now; let relogio = real(), segundos = 100, falha = false; Date.now = () => relogio
  try {
    const m = { exports: {} }, avisos = [], st = loja()
    const recs = Array.from({ length: 7 }, (_, i) => enviado('P' + i, dia(0)))
    const escreve = (a, c, rec) => { relogio += segundos * 1000; if (falha) throw new Error('limite de uso'); return 'oi ' + rec.id }
    new Function('module', 'exports', 'require', 'escreve', 'avisos', src + ';internaLigada=()=>true;iaPausada=()=>false;assistir=escreve;postaChat=(a,e,d,t,txt)=>avisos.push(txt)')(m, m.exports, (p) => (p.includes('atende.js') ? { cfgAtendimento: () => ({}) } : require(p)), escreve, avisos)
    const app = {
      findRecordsByFilter: (c, q) => (c === 'ia_config' ? [{ getString: (k) => (k === 'empresa' ? 'E' : 'x') }] : /followup/.test(q) ? [] : recs),
      findRecordById: (c, id) => (c === 'empresas' ? { getString: () => 'abertodigital' } : recs.find((r) => r.id === id)),
      store: () => st, save: () => {}, logger: () => ({ info: () => {}, warn: () => {} }),
    }
    const I = m.exports, prontas = () => recs.filter((x) => x.dados().rascunho).length
    assert.strictEqual(I.rodaRascunhosPedidos(app), 0) // sem pedido, o cron não gera nada
    assert.strictEqual(I.pedeRascunhos(app, 'E'), true); assert.strictEqual(I.pedeRascunhos(app, 'E'), false)
    st.set('rasc_rodando:E', relogio); I.rodaRascunhosPedidos(app)
    assert.strictEqual(prontas(), 0); assert.strictEqual(avisos.length, 0); st.remove('rasc_rodando:E') // a rodada da noite está em andamento: espera
    I.rodaRascunhosPedidos(app); assert.strictEqual(prontas(), 3); assert.strictEqual(avisos.length, 0)
    I.rodaRascunhosPedidos(app); I.rodaRascunhosPedidos(app)
    assert.strictEqual(prontas(), 7); assert.deepStrictEqual(avisos, ['7 mensagens prontas geradas.'])
    assert.strictEqual(I.rodaRascunhosPedidos(app), 0); assert.strictEqual(avisos.length, 1)
    recs.forEach((x) => { const d = x.dados(); d.rascunho = null; x.set('dados', d) }); falha = true
    I.pedeRascunhos(app, 'E'); I.rodaRascunhosPedidos(app); I.rodaRascunhosPedidos(app)
    assert.strictEqual(avisos.length, 2); assert.ok(/^Nenhuma mensagem pronta nova\. .*3 com erro da IA.*4 ficaram/.test(avisos[1]), avisos[1])
    console.log('ok - pedido do botão roda no servidor em lotes, continua sozinho, espera a rodada da noite e avisa uma vez')
  } finally { Date.now = real }
}

// Ordem: combinado com a pessoa, vencido, lead novo (até a meta), vence amanhã; maior score primeiro em cada grupo
{
  const m = { exports: {} }, ordem = [], pt = (id, score, fu, x) => enviado(id, fu, Object.assign({ lead: { score } }, x))
  const recs = [pt('AMANHA9', 9, dia(1)), lead('NOVO5', 5), lead('NOVO8', 8), lead('NOVO2', 2), pt('VENC6', 6, dia(-14)), pt('VENC7', 7, dia(0)), pt('VENC6B', 6, dia(-20)), pt('COMB4', 4, dia(1), { fuComb: dia(1) }), pt('COMB5', '5,5', dia(0), { fuComb: dia(0) }), lead('LIGOU3', 3, { followup: dia(0), fuComb: dia(0) })]
  new Function('module', 'exports', 'require', 'ordem', src + ';internaLigada=()=>true;iaPausada=()=>false;assistir=(a,c,rec)=>{ordem.push(rec.id);return "oi"};module.exports.roda=rodaRascunhosProspeccao')(m, m.exports, (p) => (p.includes('atende.js') ? { cfgAtendimento: () => ({ rascAbert: 2 }) } : require(p)), ordem)
  const st = loja(), stats = {}
  m.exports.roda({ findRecordsByFilter: (c, q) => (c === 'ia_config' ? [{ getString: (k) => (k === 'empresa' ? 'E' : 'x') }] : /followup/.test(q) ? [] : recs), findRecordById: (c, id) => (c === 'empresas' ? { getString: () => 'abertodigital' } : recs.find((r) => r.id === id)), store: () => st, save: () => {}, logger: () => ({ info: () => {}, warn: () => {} }) }, 'E', stats)
  assert.deepStrictEqual(ordem, ['COMB5', 'COMB4', 'LIGOU3', 'VENC7', 'VENC6B', 'VENC6', 'NOVO8', 'NOVO5', 'AMANHA9']); assert.strictEqual(stats.aberturas_fora_da_meta, 1)
  console.log('ok - ordem: combinados, vencidos, leads novos dentro da meta, vencem amanhã')
}
