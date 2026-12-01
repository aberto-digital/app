// Testes do aprendizado do atendimento (infra/pocketbase/pb_hooks/aprendizado.js).
// Rodar: node tests/aprendizado/aprendizado.test.js
const path = require('path')
const assert = require('assert')
global.__hooks = path.resolve(__dirname, '../../infra/pocketbase/pb_hooks')
global.$os = { getenv: () => '' }
global.$http = { send: () => { throw new Error('rede não deve ser usada no teste') } }

const salvos = []
class Record {
  constructor() { this.v = {} }
  set(k, x) { this.v[k] = x }
  getString(k) { return String(this.v[k] || '') }
  getBool(k) { return !!this.v[k] }
}
global.Record = Record
const existentes = []
const agora = Date.now()
const contatosRecs = []
const app = {
  logger: () => ({ warn() {}, info() {}, error() {} }),
  findCollectionByNameOrId: () => ({}),
  findRecordsByFilter(col) {
    if (col === 'contatos') return contatosRecs
    if (col === 'conhecimento') return existentes
    return []
  },
  save: (r) => { salvos.push(r); if (r.v.tipo) existentes.push(r) },
}
const IA = require(global.__hooks + '/ia.js')
let ultimoTexto = '', respostaIA = {}
IA.contextoEmpresa = () => ({ nome: 'Loja X', base: 'Atendemos de seg a sex', etapas: ['Novo', 'Qualificado', 'Fechado', 'Perdido'], finais: ['Fechado', 'Perdido'], playbook: 'ARGUMENTOS APROVADOS: ...' })
IA.chama = (a, cfg, tipo, sistema, texto) => { ultimoTexto = sistema + '\n' + texto; assert.strictEqual(tipo, 'aprendizado'); return respostaIA }
IA.postaChat = () => {}
IA.lerDados = (r) => r.dados
const A = require(global.__hooks + '/aprendizado.js')

let ok = 0
function t(nome, fn) { try { fn(); ok++; console.log('ok -', nome) } catch (e) { console.log('FALHOU -', nome, '\n ', e.message); process.exitCode = 1 } }
const rec = (dados) => ({ dados, getInt: () => dados.id })
const msg = (de, txt, dt) => ({ de, txt, ts: agora - (dt || 1000) })

t('anonimiza tira telefone, e-mail e link', () => {
  const x = A.anonimiza('me chama no (11) 99123-3627 ou ana@x.com ou https://a.com/b')
  assert.ok(!/99123|ana@x|https/.test(x), x)
})

t('pontua: sem mensagem do cliente = 0; fechada pontua mais que conversa solta', () => {
  assert.strictEqual(A.pontua({ msgs: [msg('eq', 'oi')] }, agora - 86400000, ['Fechado', 'Perdido']), 0)
  const solta = A.pontua({ etapa: 'Novo', msgs: [msg('cli', 'oi')] }, agora - 86400000, ['Fechado', 'Perdido'])
  const fechada = A.pontua({ etapa: 'Fechado', msgs: [msg('cli', 'oi'), msg('eq', 'oi')] }, agora - 86400000, ['Fechado', 'Perdido'])
  assert.ok(fechada > solta)
  assert.strictEqual(A.pontua({ ignorado: true, msgs: [msg('cli', 'oi')] }, 0, []), 0)
})

t('limpaResposta limita a 3, descarta vazios e anonimiza', () => {
  const r = A.limpaResposta({ argumentos: [1, 2, 3, 4, 5].map((i) => ({ quando: 'q' + i, argumento: 'ligue 11 99999-8888 ' + i, exemplo: 'e' })).concat([{ quando: '', argumento: 'x' }]), aprendizados: [{ licao: 'l', o_que_aconteceu: 'o', ajuste: 'a' }, {}] })
  assert.strictEqual(r.argumentos.length, 3)
  assert.ok(!/99999/.test(r.argumentos[0].texto))
  assert.strictEqual(r.aprendizados.length, 1)
  assert.deepStrictEqual(A.limpaResposta(null), { argumentos: [], aprendizados: [] })
})

t('aprende grava argumentos como proposto, aprendizados como ativo, e não duplica', () => {
  contatosRecs.push(rec({ id: 7, nome: 'Ana', etapa: 'Fechado', msgs: [msg('cli', 'quanto custa? fone 11 98888-7777'), msg('eq', 'Depende do plano, posso te mostrar em 15 min?')] }))
  respostaIA = { argumentos: [{ quando: 'Cliente pergunta preço logo no início', argumento: 'Diga que depende do que o negócio precisa e ofereça 15 min.', exemplo: 'Depende do que você precisa; posso mostrar em 15 min?' }], aprendizados: [{ o_que_aconteceu: 'Preço no início', licao: 'Levar para 15 min antes do preço', ajuste: 'Oferecer chamada' }] }
  const cfg = { getString: (k) => ({ empresa: 'E1' }[k] || '') }
  const r1 = A.aprende(app, cfg, 86400000)
  assert.deepStrictEqual(r1, { analisadas: 1, propostos: 1, aprendizados: 1 })
  const arg = salvos.find((x) => x.v.tipo === 'argumento')
  assert.strictEqual(arg.v.status, 'proposto'); assert.strictEqual(arg.v.fonte, 'ia'); assert.ok(/^IA\d{4}-1$/.test(arg.v.codigo))
  assert.strictEqual(salvos.find((x) => x.v.tipo === 'aprendizado').v.status, 'ativo')
  assert.ok(!/98888/.test(ultimoTexto), 'telefone vazou para a IA')
  const r2 = A.aprende(app, cfg, 86400000)
  assert.deepStrictEqual(r2, { analisadas: 1, propostos: 0, aprendizados: 0 }, 'repetiu')
  assert.ok(/não repita/i.test(ultimoTexto) && /Cliente pergunta preço/.test(ultimoTexto))
})

t('sem conversas nada é chamado', () => {
  contatosRecs.length = 0
  const r = A.aprende(app, { getString: () => 'E1' }, 86400000)
  assert.deepStrictEqual(r, { analisadas: 0, propostos: 0, aprendizados: 0 })
})
console.log(ok + ' testes ok')
