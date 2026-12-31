// Observação do atendimento (infra/pocketbase/pb_hooks/observacao.js), com banco e IA falsos. Dados inventados.
// Rodar: node tests/observacao/observacao.test.js
const path = require('path'), assert = require('assert')
global.__hooks = path.resolve(__dirname, '../../infra/pocketbase/pb_hooks')
global.$os = { getenv: () => '' }
global.$http = { send: () => { throw new Error('rede não deve ser usada no teste') } }
const DIA = 86400000
let relogio = Date.now(); const real = Date.now; Date.now = () => relogio

let seq = 0
class Record {
  constructor(col) { this.col = col; this.v = {}; this.id = 'r' + (++seq) }
  set(k, x) { this.v[k] = k === 'dados' ? JSON.stringify(x) : x }
  getString(k) { return String(this.v[k] == null ? '' : this.v[k]) }
  getBool(k) { return !!this.v[k] }
  getInt(k) { return +this.v[k] || 0 }
}
global.Record = Record
let db, loja
const app = {
  store: () => ({ get: (k) => loja[k], set: (k, v) => { loja[k] = v }, remove: (k) => { delete loja[k] } }),
  logger: () => ({ warn() {}, info() {}, error() {} }),
  findCollectionByNameOrId: (n) => n,
  findFirstRecordByFilter: (c, f, p) => { const r = (db[c] || []).find((x) => x.getString('empresa') === p.e); if (!r) throw new Error('nada'); return r },
  findRecordsByFilter: (c, f, o, l, s, p) => (db[c] || []).filter((x) => !p || !p.e || x.getString('empresa') === p.e),
  findRecordById: () => { throw new Error('nada') },
  save: (r) => { const L = db[r.col] = db[r.col] || []; if (!L.includes(r)) L.push(r) },
}
const IA = require(global.__hooks + '/ia.js'), O = require(global.__hooks + '/observacao.js'), AT = require(global.__hooks + '/atende.js'), AP = require(global.__hooks + '/aprendizado.js')
let respostas, pedidos, avisos, pausada
IA.contextoEmpresa = (a, e) => ({ nome: 'Estúdio ' + e, base: '', playbook: '', finais: [] })
IA.cfgDaEmpresa = (a, e) => ({ getString: (k) => ({ empresa: e, api_key: 'x' }[k] || '') })
IA.iaPausada = () => pausada
IA.postaChat = (a, e, d, t, txt) => avisos.push(txt)
IA.chama = (a, cfg, tipo, sis, txt) => { pedidos.push(sis + '\n@@\n' + txt); const r = respostas.shift(); if (r instanceof Error) throw r; return r || {} }
const cfg = (e) => IA.cfgDaEmpresa(app, e)
function contato(emp, id, msgs, x) { const r = new Record('contatos'); r.set('empresa', emp); r.set('local_id', id); r.set('dados', Object.assign({ msgs: msgs.map((m, i) => ({ de: m[0], txt: m[1], ts: relogio - DIA + id * 60000 + i * 1000 })) }, x)); app.save(r); return r }
function zera() { db = {}; loja = {}; respostas = []; pedidos = []; avisos = []; pausada = null }
const itens = (t) => (db.conhecimento || []).filter((r) => r.getString('tipo') === t)
const comeca = (e, x) => O.comeca(app, e, Object.assign({ dias: 15, foco: 'capricho', nunca: 'resultado garantido', trato: 'com carinho' }, x))
let ok = 0
function t(nome, fn) { zera(); try { fn(); ok++; console.log('ok -', nome) } catch (e) { console.log('FALHOU -', nome, '\n ', e.stack); process.exitCode = 1 } }

t('só conta resposta de pessoa: IA, cópia da IA, chatbot e abordagem inicial ficam de fora', () => {
  const m = (de, txt) => ({ de, txt, ts: 1 })
  assert.deepStrictEqual(O.daPessoa({ msgs: [m('eq', 'abertura'), m('cli', 'oi'), m('ia', 'Olá!'), m('eq', 'olá!'), m('bot', 'menu'), m('eq', 'Custa 200')] }).map((x) => x.txt), ['Custa 200'])
  assert.strictEqual(O.daPessoa({ msgs: [m('eq', 'abertura')] }).length, 0)
  comeca('A'); contato('A', 1, [['cli', 'oi'], ['ia', 'oi, sou a IA']]); contato('A', 2, [['cli', 'oi'], ['eq', 'oi!']]); contato('A', 3, [['cli', 'oi'], ['eq', 'oi!']], { ignorado: true })
  assert.deepStrictEqual(O.paraLer(app, IA, 'A', O.situacao(app, 'A')).map((x) => x.d.id), [2])
})
t('período: 15 dias por padrão, aceita 7 e 30, recusa outro número', () => {
  assert.strictEqual(comeca('A').dias, 15); assert.strictEqual(comeca('A', { dias: 30 }).dias, 30); assert.strictEqual(comeca('A', { dias: '7' }).dias, 7); assert.strictEqual(comeca('A', { dias: 99 }).dias, 15)
  assert.strictEqual(db.observacoes.length, 1)
})
t('afirmação só é sugerida com 2 conversas, mesmo em noites diferentes, e os princípios vão para a IA', () => {
  comeca('A'); contato('A', 1, [['cli', 'quanto?'], ['eq', 'A sessão custa R$ 200,00']])
  respostas = [{ fatos: [{ texto: 'A sessão custa R$ 200', conversas: [1], visto: null }] }]
  assert.strictEqual(O.observa(app, cfg('A')).propostos, 0); assert.strictEqual(itens('afirmacao').length, 0)
  assert.ok(/capricho/.test(pedidos[0]) && /resultado garantido/.test(pedidos[0]) && /com carinho/.test(pedidos[0]))
  assert.strictEqual(O.observa(app, cfg('A')).lidas, 0); assert.strictEqual(pedidos.length, 1) // sem mensagem nova, não gasta IA
  relogio += DIA; contato('A', 2, [['cli', 'valor?'], ['eq', 'fica 200 a sessão']])
  respostas = [{ fatos: [{ texto: 'Sessão: 200 reais', conversas: [1], visto: 1 }] }]
  assert.strictEqual(O.observa(app, cfg('A')).propostos, 1); assert.ok(/1\) A sessão custa R\$ 200/.test(pedidos[1]))
  assert.strictEqual(itens('afirmacao')[0].getString('status'), 'proposto'); assert.strictEqual(itens('afirmacao')[0].getString('texto'), 'A sessão custa R$ 200')
})
t('número que ninguém da equipe escreveu é descartado; telefone não vai para a IA', () => {
  comeca('A'); [1, 2].forEach((i) => contato('A', i, [['cli', 'quanto? me liga 11 98888-7777'], ['eq', 'custa 200']]))
  respostas = [{ fatos: [{ texto: 'Custa R$ 350', conversas: [1, 2] }, { texto: 'Custa 200', conversas: [1, 2] }, { texto: 'sem prova', conversas: [9] }] }]
  O.observa(app, cfg('A'))
  assert.deepStrictEqual(itens('afirmacao').map((r) => r.getString('texto')), ['Custa 200']); assert.ok(!/98888/.test(pedidos[0]))
})
t('valores diferentes viram pergunta para o dono (origem Confirmar)', () => {
  comeca('A'); contato('A', 1, [['cli', 'quanto?'], ['eq', 'custa 200']]); contato('A', 2, [['cli', 'quanto?'], ['eq', 'custa 250']])
  respostas = [{ fatos: [{ texto: 'Custa 200', conversas: [1, 2], divergencia: '200 e 250' }] }]
  O.observa(app, cfg('A')); const r = itens('afirmacao')[0]
  assert.strictEqual(r.getString('origem').indexOf('Confirmar:'), 0); assert.ok(/200 e 250/.test(r.getString('condicao')))
})
t('no máximo 5 sugestões por dia; o resto sai no dia seguinte; recusada não volta', () => {
  comeca('A'); [1, 2].forEach((i) => contato('A', i, [['cli', 'oi'], ['eq', 'explico tudo']]))
  const f = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((x) => ({ texto: 'fato ' + x, conversas: [1, 2] }))
  respostas = [{ fatos: f, argumentos: [{ quando: 'q', argumento: 'acolher antes', exemplo: '' }] }]
  assert.strictEqual(O.observa(app, cfg('A')).propostos, 5); assert.strictEqual(O.observa(app, cfg('A')).propostos, 0)
  itens('afirmacao')[0].set('status', 'recusado'); relogio += DIA
  assert.strictEqual(O.observa(app, cfg('A')).propostos, 3); assert.strictEqual(itens('argumento').length, 1)
  contato('A', 3, [['cli', 'oi'], ['eq', 'x']]); contato('A', 4, [['cli', 'oi'], ['eq', 'x']])
  respostas = [{ fatos: [{ texto: 'Fato A', conversas: [1, 2] }] }]; relogio += DIA
  assert.strictEqual(O.observa(app, cfg('A')).propostos, 0); assert.ok(/fato a/.test(pedidos[1].split('Já sugeridos')[1]))
})
t('IA falha no 2º lote: guarda o 1º e lê o resto depois; falha no 1º não marca nada como lido', () => {
  comeca('A'); for (let i = 1; i <= 15; i++) contato('A', i, [['cli', 'oi'], ['eq', 'resposta']])
  respostas = [new Error('limite')]; assert.throws(() => O.observa(app, cfg('A')))
  assert.strictEqual(O.publica(O.situacao(app, 'A')).conversas, 0)
  respostas = [{}, new Error('limite')]; assert.strictEqual(O.observa(app, cfg('A')).lidas, 10)
  respostas = [{}]; assert.strictEqual(O.observa(app, cfg('A')).lidas, 5)
})
t('uma empresa nunca vê conversa nem sugestão de outra', () => {
  comeca('A'); comeca('B'); contato('A', 1, [['cli', 'oi'], ['eq', 'segredo da A']]); contato('B', 1, [['cli', 'oi'], ['eq', 'coisa da B']])
  O.observa(app, cfg('B')); assert.ok(/coisa da B/.test(pedidos[0]) && !/segredo da A/.test(pedidos[0]))
})
t('IA de atendimento calada durante e depois do período, até o dono decidir; encerrou, volta', () => {
  const rec = contato('A', 1, [['cli', 'oi']], { iaModo: 'on' }); db.configuracoes = [new Record('configuracoes')]; db.configuracoes[0].set('empresa', 'A'); db.configuracoes[0].set('dados', { ia: { ativo: true } })
  app.findRecordById = () => rec
  const motivo = () => { respostas = [{ resposta: 'olá' }]; const r = AT.decide(app, 'A', rec, 'Instagram'); return r ? r.texto : JSON.parse(rec.v.dados).iaQuieta.motivo }
  assert.strictEqual(motivo(), 'olá'); comeca('A'); assert.ok(/em observação/.test(motivo()))
  O.mexe(app, 'A', (x) => { x.estado = 'terminou' }); assert.ok(/em observação/.test(motivo()))
  O.mexe(app, 'A', (x) => { x.estado = 'encerrada' }); assert.strictEqual(motivo(), 'olá')
})
t('rotina: pedido do botão é atendido uma vez; sem pedido, só à noite; no fim do período termina e avisa', () => {
  comeca('A'); contato('A', 1, [['cli', 'oi'], ['eq', 'oi']])
  assert.strictEqual(O.roda(app, false), 0)
  O.mexe(app, 'A', (x) => { x.pedido = 1 }); respostas = [{}]; assert.strictEqual(O.roda(app, false), 1); assert.strictEqual(avisos.length, 1); assert.strictEqual(O.roda(app, false), 0)
  assert.strictEqual(O.roda(app, true), 1); assert.strictEqual(avisos.length, 1) // à noite sem novidade não incomoda
  relogio += 16 * DIA; respostas = [{ aprendeu: 'Atende com calma.', falta: ['Quais formas de pagamento?'] }]; O.roda(app, false)
  const p = O.publica(O.situacao(app, 'A')); assert.strictEqual(p.estado, 'terminou'); assert.deepStrictEqual(p.resumo.falta, ['Quais formas de pagamento?']); assert.strictEqual(p.poucas, true)
  assert.ok(/ainda poucas/.test(avisos[1])); assert.strictEqual(O.roda(app, false), 0)
})
t('sem franquia: não lê, avisa quem pediu e ainda assim termina no prazo', () => {
  comeca('A'); pausada = { uso: 1 }; O.mexe(app, 'A', (x) => { x.pedido = 1 }); O.roda(app, false); assert.ok(/franquia/.test(avisos[0])); assert.strictEqual(pedidos.length, 0)
  relogio += 16 * DIA; respostas = [new Error('sem uso')]; O.roda(app, false); assert.strictEqual(O.situacao(app, 'A').estado, 'terminou')
})
Date.now = real
console.log('\n' + ok + ' testes passaram')
