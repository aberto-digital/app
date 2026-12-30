// Testes do que a IA de atendimento recebe numa conversa de prospecção e do status quando a IA já respondeu.
// Rodar: node tests/atende/conversa-venda.test.js
const path = require('path'), fs = require('fs'), vm = require('vm'), assert = require('assert')
global.__hooks = path.resolve(__dirname, '../../infra/pocketbase/pb_hooks')
global.$os = { getenv: () => '' }
const IA = require(global.__hooks + '/ia.js'), A = require(global.__hooks + '/atende.js')
let visto = null
IA.cfgDaEmpresa = () => ({ getString: () => 'k' }); IA.iaPausada = () => null
IA.contextoEmpresa = () => ({ nome: 'Loja', base: 'b', etapas: IA.ETAPAS, finais: ['Fechado', 'Perdido'], desc: 'Qualificado = cliente explicou o que precisa', playbook: 'ARGUMENTOS APROVADOS: x' })
IA.chama = (a, c, t, sis, txt, j, max) => { visto = { sis, txt, max }; return { resposta: 'oi', crm: {} } }
const app = { logger: () => ({ warn() {} }), findFirstRecordByFilter: () => ({ getString: () => '{"ia":{"ativo":true}}' }), findRecordById: () => { throw new Error('x') } }
const rec = (d) => ({ id: 'r', getString: () => JSON.stringify(d), set() {} })
const lead = { ramo: 'Lash designer', link: 'https://wa.me/5511999999999', bio: 'Agende', oportunidade: 'agenda só por WhatsApp' }
const conv = [{ de: 'eq', txt: 'Vi seu perfil', ts: 1 }, { de: 'cli', txt: 'Eu tenho, obg', ts: Date.now() }]
let ok = 0
function t(n, f) { try { f(); ok++; console.log('ok -', n) } catch (e) { console.log('FALHOU -', n, '\n ', e.message); process.exitCode = 1 } }
t('a IA recebe os dados do lead, a regra de venda, as definições das etapas e os argumentos', () => {
  const r = A.decide(app, 'E', rec({ nome: 'Ana', etapa: 'Novo contato', lead, msgs: conv }), 'Instagram')
  assert.strictEqual(r.texto, 'oi')
  ;['agenda só por WhatsApp', 'Não tem site próprio', 'COMO CONVENCER', 'NÃO qualificam', 'Qualificado = cliente explicou', 'ARGUMENTOS APROVADOS: x', 'mensagem NOSSA de prospecção'].forEach((x) => assert.ok(visto.sis.includes(x), x))
})
t('cliente atual não recebe a regra de venda', () => { A.decide(app, 'E', rec({ nome: 'Ana', tipo: 'Cliente', msgs: conv }), 'Instagram'); assert.ok(!visto.sis.includes('COMO CONVENCER')) })
const src = fs.readFileSync(path.resolve(__dirname, '../../core/nuvem.js'), 'utf8')
const bloco = src.slice(src.indexOf('if (cliDepois > cliAntes)'), src.indexOf('if (srv.wa) final.wa'))
const status = (ult, srv) => { const c = { cliDepois: 2, cliAntes: 1, srv: { status: srv }, final: { status: 'prospeccao', msgs: [{ de: 'cli' }].concat(ult, [{ de: 'sis' }]) } }; vm.runInNewContext(bloco, c); return c.final.status }
t('app fechado: IA já respondeu, vale o status do servidor', () => assert.strictEqual(status([{ de: 'ia' }], 'esperando'), 'esperando'))
t('app fechado: IA chamou a equipe, continua em Para responder', () => assert.strictEqual(status([{ de: 'ia' }], 'entrada'), 'entrada'))
t('cliente falou por último: Para responder', () => assert.strictEqual(status([], 'esperando'), 'entrada'))
console.log(ok + ' testes passaram')
