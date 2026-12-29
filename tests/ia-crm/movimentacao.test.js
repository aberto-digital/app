// Testes da leitura do CRM pela IA após cada movimentação (infra/pocketbase/pb_hooks/ia.js: rodaCrm).
// Rodar: node tests/ia-crm/movimentacao.test.js
const path = require('path')
const assert = require('assert')
global.__hooks = path.resolve(__dirname, '../../infra/pocketbase/pb_hooks')
global.$os = { getenv: () => '' }
const chamadas = []
let falha = '', resposta = {}
global.$http = { send: (o) => {
  chamadas.push(o)
  if (falha) return { statusCode: 400, json: { error: { message: falha } }, raw: '' }
  return { statusCode: 200, json: { candidates: [{ content: { parts: [{ text: JSON.stringify(resposta) }] } }], usageMetadata: {} }, raw: '' }
} }
class Rec {
  constructor(v) { this.v = Object.assign({}, v); this.id = this.v.id || 'x' }
  set(k, x) { this.v[k] = k === 'dados' ? JSON.stringify(x) : x }
  get(k) { return this.v[k] }
  getString(k) { return this.v[k] == null ? '' : String(this.v[k]) }
  getInt(k) { return +this.v[k] || 0 }
  getBool(k) { return !!this.v[k] }
}
global.Record = Rec
const mem = new Map()
let contatos = []
const app = {
  logger: () => ({ warn() {}, info() {}, error() {} }),
  store: () => ({ get: (k) => mem.get(k), set: (k, v) => mem.set(k, v), remove: (k) => mem.delete(k), has: (k) => mem.has(k) }),
  findCollectionByNameOrId: () => ({}),
  findRecordsByFilter: (c) => c === 'ia_config' ? [new Rec({ id: 'cfg', empresa: 'E', api_key: 'k', modelo: 'gemini-x', crm_auto: true })] : c === 'contatos' ? contatos : [],
  findFirstRecordByFilter: () => { throw new Error('não há') },
  findRecordById: (c, id) => c === 'empresas' ? new Rec({ id: 'E', nome: 'abertodigital', perfil: '{}' }) : contatos.find((r) => r.id === id),
  save() {},
}
const IA = require(global.__hooks + '/ia.js')
const MIN = 60000, agora = () => Date.now()
const m = (de, min, o) => Object.assign({ de, txt: de + min, ts: agora() - min * MIN }, o)
const con = (d) => new Rec({ id: 'c' + Math.random(), local_id: 1, empresa: 'E', dados: JSON.stringify(Object.assign({ nome: 'Ana', tipo: 'Lead', etapa: 'Novo contato', status: 'esperando' }, d)) })
const roda = (d, completa) => { mem.clear(); chamadas.length = 0; contatos = [con(d)]; return IA.rodaCrm(app, completa) }
const dados = () => JSON.parse(contatos[0].v.dados)
const dia = (n) => new Date(Date.now() - 3 * 3600000 + n * 86400000).toISOString().slice(0, 10)
let ok = 0
function t(nome, fn) { falha = ''; resposta = { resumo: 'r', situacao: 'aberto' }; try { fn(); ok++; console.log('ok -', nome) } catch (e) { console.log('FALHOU -', nome, '\n ', e.message); process.exitCode = 1 } }

t('mensagem do lead assentada é lida, e só uma vez', () => {
  assert.strictEqual(roda({ msgs: [m('cli', 3)] }), 1)
  assert.strictEqual(IA.rodaCrm(app), 0)
})
t('conversa ainda em andamento espera 2 minutos', () => assert.strictEqual(roda({ msgs: [m('cli', 5), m('cli', 1)] }), 0))
t('nota privada relê o contato e vai no texto', () => {
  assert.strictEqual(roda({ ia: { ate: agora() - 50 * MIN }, msgs: [m('cli', 50), m('sis', 3, { nota: true, txt: 'falar em janeiro' })] }), 1)
  assert.ok(JSON.stringify(chamadas[0]).includes('falar em janeiro'))
})
t('ligação conta mesmo sem mensagem do lead', () => assert.strictEqual(roda({ msgs: [m('eq', 90), m('sis', 3, { txt: 'Ligação: retornar depois.' })] }), 1))
t('nossa mensagem conta se o lead já respondeu', () => assert.strictEqual(roda({ ia: { ate: agora() - 50 * MIN }, msgs: [m('cli', 50), m('eq', 3)] }), 1))
t('disparo sem resposta não gasta IA', () => assert.strictEqual(roda({ msgs: [m('eq', 3)] }), 0))
t('resposta da IA e aviso do sistema não contam', () => assert.strictEqual(roda({ ia: { ate: agora() - 50 * MIN }, msgs: [m('cli', 50), m('ia', 5), m('sis', 3, { txt: 'IA atualizou o card: etapa.' })] }), 0))
t('falha não é repetida a cada minuto', () => {
  falha = 'erro qualquer'
  roda({ msgs: [m('cli', 3)] }); assert.ok(chamadas.length > 0)
  chamadas.length = 0; IA.rodaCrm(app); assert.strictEqual(chamadas.length, 0)
})
t('duas rodadas não correm juntas', () => { roda({ msgs: [] }); contatos = [con({ msgs: [m('cli', 3)] })]; mem.set('ia_crm_rodando', agora()); assert.strictEqual(IA.rodaCrm(app), 0) })
t('data marcada pela equipe não é trocada pela IA', () => {
  resposta = { resumo: 'r', situacao: 'adiado', proximo_retorno: dia(40) }
  roda({ followup: dia(10), fuComb: dia(10), msgs: [m('cli', 3)] }); assert.strictEqual(dados().followup, dia(10))
  roda({ followup: dia(2), fuAuto: true, msgs: [m('cli', 3)] }); assert.strictEqual(dados().followup, dia(40))
})
console.log(ok + ' testes passaram')
