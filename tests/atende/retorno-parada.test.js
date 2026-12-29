// Testes do retorno automático, do pedido de parada e do adiado
// (infra/pocketbase/pb_hooks/atende.js, ia.js e a regra stDe do index.html).
// Rodar: node tests/atende/retorno-parada.test.js
const path = require('path')
const fs = require('fs')
const vm = require('vm')
const assert = require('assert')
global.__hooks = path.resolve(__dirname, '../../infra/pocketbase/pb_hooks')
global.$os = { getenv: () => '' }
global.$http = { send: () => { throw new Error('rede não deve ser usada no teste') } }

const A = require(global.__hooks + '/atende.js')
const IA = require(global.__hooks + '/ia.js')
IA.contextoEmpresa = () => ({ nome: 'Loja', etapas: ['Novo contato', 'Qualificado', 'Fechado', 'Perdido'], finais: ['Fechado', 'Perdido'], playbook: '' })

let ok = 0
function t(nome, fn) { try { fn(); ok++; console.log('ok -', nome) } catch (e) { console.log('FALHOU -', nome, '\n ', e.message); process.exitCode = 1 } }
const hoje = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10)
const util = (iso) => { const w = new Date(iso + 'T12:00:00Z').getUTCDay(); return w !== 0 && w !== 6 }
const diasEntre = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 864e5)

t('pedidoDeParada: pedidos claros em português, inglês e espanhol', () => {
  ;['Não me mande mais mensagens', 'não quero receber mais isso', 'Pare de me enviar mensagem', 'pare de me chamar por favor', 'Me tire da lista', 'quero me descadastrar',
    'unsubscribe', 'Please stop texting me', "Don't contact me again", 'remove me from your list', 'No me escribas más', 'STOP', 'Pare', 'não me chame mais'].forEach((x) => assert(A.pedidoDeParada(x), x))
})
t('pedidoDeParada: objeções e conversa normal não contam', () => {
  ;['Não quero agora', 'agora não, talvez em janeiro', 'já tenho agência', 'está caro', 'pode me mandar o preço?', 'vou pensar', 'Obrigado, pare no portão por favor', 'quero parar de pagar o iFood', 'não tenho interesse'].forEach((x) => assert(!A.pedidoDeParada(x), x))
})

const diaUtilTeste = () => A.diaUtilBR(3)
const dados = (o) => Object.assign({ tipo: 'Lead', status: 'entrada', msgs: [] }, o)
t('retorno: lead que respondeu e recebeu a resposta da IA volta em 3 dias úteis', () => {
  const d = dados({ msgs: [{ de: 'cli', txt: 'oi', ts: 1 }, { de: 'ia', txt: 'olá', ts: 2 }] })
  A.agendaRetornoSemResposta(d)
  assert(d.followup > hoje() && util(d.followup))
  assert(diasEntre(hoje(), d.followup) >= 3 && diasEntre(hoje(), d.followup) <= 5)
  assert.strictEqual(d.fuAuto, true)
})
t('retorno: 2 e 3 respostas sem retorno do cliente = 4 e 7 dias úteis; 4 = esgotado em 30', () => {
  const m = (n) => [{ de: 'cli', txt: 'oi', ts: 1 }].concat(Array.from({ length: n }, (_, i) => ({ de: i % 2 ? 'eq' : 'ia', txt: 'x', ts: 2 + i })))
  const d2 = dados({ msgs: m(2) }), d3 = dados({ msgs: m(3) }), d4 = dados({ msgs: m(4) })
  ;[d2, d3, d4].forEach(A.agendaRetornoSemResposta)
  assert(diasEntre(hoje(), d3.followup) > diasEntre(hoje(), d2.followup))
  assert.strictEqual(d4.esgotado, true)
  assert(diasEntre(hoje(), d4.followup) >= 30)
})
t('retorno: não mexe em cliente, adiado, finalizado, sem fala do cliente, nem em retorno marcado pela equipe', () => {
  const base = [{ de: 'cli', txt: 'oi', ts: 1 }, { de: 'ia', txt: 'olá', ts: 2 }]
  const casos = [dados({ tipo: 'Cliente', msgs: base }), dados({ retomar: true, followup: '2099-01-10', msgs: base }), dados({ status: 'finalizado', msgs: base }),
    dados({ msgs: [{ de: 'eq', txt: 'oi', ts: 1 }] }), dados({ followup: '2099-01-10', msgs: base }), dados({ optout: true, msgs: base })]
  casos.forEach((d) => { const antes = d.followup; A.agendaRetornoSemResposta(d); assert.strictEqual(d.followup, antes) })
})
t('retorno: retorno automático antigo é refeito quando o lead volta a falar', () => {
  const d = dados({ followup: '2099-01-10', fuAuto: true, msgs: [{ de: 'cli', txt: 'oi', ts: 1 }, { de: 'ia', txt: 'olá', ts: 2 }] })
  A.agendaRetornoSemResposta(d)
  assert(d.followup < '2099-01-10')
})

// ---- registra (resposta da IA gravada no contato) ----
function appCom(recs) {
  const salvos = []
  return {
    salvos,
    logger: () => ({ warn() {}, info() {}, error() {} }),
    findRecordById: (col, id) => recs.find((r) => r.id === id),
    findCollectionByNameOrId: () => ({}),
    findRecordsByFilter: () => recs,
    save: (r) => salvos.push(r),
  }
}
function rec(id, d) {
  const o = { id: id, v: { dados: JSON.stringify(d), empresa: 'E' } }
  o.getString = (k) => String(o.v[k] || ''); o.getInt = () => 1
  o.set = (k, x) => { o.v[k] = typeof x === 'object' ? JSON.stringify(x) : x }
  return o
}
const ler = (r) => JSON.parse(r.v.dados)
const base = () => [{ de: 'cli', txt: 'Quanto custa?', ts: Date.now() - 1000 }]

t('registra: resposta da IA tira o contato da Entrada e agenda o retorno', () => {
  const r = rec('a', dados({ msgs: base() })), app = appCom([r])
  A.registra(app, r, { texto: 'R$ 100' })
  const d = ler(r)
  assert.strictEqual(d.status, 'esperando')
  assert(d.followup > hoje())
})
t('registra: se a IA chama a equipe, continua na Entrada', () => {
  const r = rec('a', dados({ msgs: base() })), app = appCom([r])
  A.registra(app, r, { texto: 'A equipe já fala com você', chamar: true })
  assert.strictEqual(ler(r).status, 'entrada')
})
t('registra: cliente continua como estava (sem retorno automático)', () => {
  const r = rec('a', dados({ tipo: 'Cliente', msgs: base() })), app = appCom([r])
  A.registra(app, r, { texto: 'ok' })
  assert.strictEqual(ler(r).status, 'entrada')
  assert.strictEqual(ler(r).followup, undefined)
})

// ---- adiado ----
t('adiado: sai da Entrada, ganha a data e fica marcado para retomar', () => {
  const dd = dados({ msgs: base() }), r = { situacao: 'adiado', proximo_retorno: '2099-02-10', resumo: 'x' }
  IA.aplicaAnalise({ etapas: ['Novo contato', 'Fechado', 'Perdido'], finais: ['Fechado', 'Perdido'] }, { set() {} }, dd, r, 0)
  assert.strictEqual(dd.status, 'esperando')
  assert.strictEqual(dd.followup, '2099-02-10')
  assert.strictEqual(dd.retomar, true)
})

t('adiado: a data combinada (janeiro) substitui o retorno automático de 3 dias', () => {
  const dd = dados({ followup: hoje(), fuAuto: true, msgs: base() }), r = { situacao: 'adiado', proximo_retorno: '2099-01-10', resumo: 'x' }
  IA.aplicaAnalise({ etapas: ['Novo contato', 'Fechado', 'Perdido'], finais: ['Fechado', 'Perdido'] }, { set() {} }, dd, r, 0)
  assert.strictEqual(dd.followup, '2099-01-10'); assert.strictEqual(dd.fuAuto, false)
  const eq = dados({ followup: '2099-03-01', msgs: base() }) // marcado pela equipe: a IA não troca
  IA.aplicaAnalise({ etapas: ['Novo contato', 'Fechado', 'Perdido'], finais: ['Fechado', 'Perdido'] }, { set() {} }, eq, r, 0)
  assert.strictEqual(eq.followup, '2099-03-01')
})

t('adiado: a data combinada vence um retorno anterior mais próximo, mas não um da equipe mais distante', () => {
  const cx = { etapas: ['Novo contato', 'Fechado', 'Perdido'], finais: ['Fechado', 'Perdido'] }, r = { situacao: 'adiado', proximo_retorno: '2099-01-10', resumo: 'x' }
  const perto = dados({ followup: diaUtilTeste(), msgs: base() })
  IA.aplicaAnalise(cx, { set() {} }, perto, r, 0)
  assert.strictEqual(perto.followup, '2099-01-10')
  const longe = dados({ followup: '2099-06-01', msgs: base() })
  IA.aplicaAnalise(cx, { set() {} }, longe, r, 0)
  assert.strictEqual(longe.followup, '2099-06-01')
})

// ---- parada ----
t('marcaParada arquiva como perdido e ignorado, com histórico e aviso', () => {
  const r = rec('p', dados({ msgs: [{ de: 'cli', txt: 'Não me mande mais mensagens', ts: 5 }], followup: '2099-01-01' })), app = appCom([r])
  assert.strictEqual(A.marcaParada(app, r), true)
  const d = ler(r)
  assert(d.optout && d.ignorado)
  assert.strictEqual(d.status, 'finalizado'); assert.strictEqual(d.etapa, 'Perdido'); assert.strictEqual(d.followup, null)
  assert.strictEqual(d.hist[d.hist.length - 1].e, 'Perdido')
  assert(d.msgs.some((m) => m.de === 'sis' && /arquivado/.test(m.txt)))
})
t('marcaParada não arquiva cliente nem mensagem comum', () => {
  const c = rec('c', dados({ tipo: 'Cliente', msgs: [{ de: 'cli', txt: 'pare de me mandar mensagem', ts: 5 }] }))
  const n = rec('n', dados({ msgs: [{ de: 'cli', txt: 'agora não', ts: 5 }] })), app = appCom([c, n])
  assert.strictEqual(A.marcaParada(app, c), false); assert.strictEqual(A.marcaParada(app, n), false)
})
t('rodaParadas arquiva uma vez e respeita o desarquivar da equipe', () => {
  const r = rec('p', dados({ msgs: [{ de: 'cli', txt: 'unsubscribe', ts: 5 }] })), app = appCom([r])
  assert.strictEqual(A.rodaParadas(app), 1)
  const d = ler(r); delete d.ignorado; d.optout = false; d.status = 'entrada'; r.v.dados = JSON.stringify(d) // equipe desarquivou
  assert.strictEqual(A.rodaParadas(app), 0) // a mesma mensagem não arquiva de novo
})

// ---- tela: adiado vai para a Prospecção ----
t('index.html: adiado com data futura aparece na Prospecção; vencido volta pela regra do retorno', () => {
  const html = fs.readFileSync(path.resolve(__dirname, '../../index.html'), 'utf8')
  const pega = (nome) => { const i = html.indexOf('function ' + nome + '('); assert(i > 0, nome); return html.slice(i, html.indexOf('\n', i)) }
  const ctx = { HOJE: '2026-12-15', diffDias: (s) => Math.round((new Date(s + 'T12:00:00Z') - new Date('2026-12-15T12:00:00Z')) / 864e5) }
  vm.createContext(ctx)
  ;['temResposta', 'semRetornoLead', 'ultimaFala', 'retornoEsperaVenceu', 'adiadoComData', 'stDe'].forEach((n) => vm.runInContext(pega(n), ctx))
  const msgs = [{ de: 'cli', txt: 'daqui a um mês' }]
  assert.strictEqual(ctx.stDe({ tipo: 'Lead', status: 'esperando', retomar: true, followup: '2027-01-15', msgs }), 'prospeccao')
  assert.strictEqual(ctx.stDe({ tipo: 'Lead', status: 'entrada', retomar: true, followup: '2027-01-15', msgs }), 'prospeccao')
  assert.strictEqual(ctx.stDe({ tipo: 'Cliente', status: 'entrada', retomar: true, followup: '2027-01-15', msgs }), 'entrada')
  assert.strictEqual(ctx.stDe({ tipo: 'Lead', status: 'esperando', retomar: true, followup: '2026-12-14', msgs }), 'prospeccao') // venceu
  assert.strictEqual(ctx.stDe({ tipo: 'Lead', status: 'esperando', followup: '2027-01-15', msgs }), 'prospeccao') // retorno combinado para janeiro, sem a marca da IA (caso Detroit Burger)
  assert.strictEqual(ctx.stDe({ tipo: 'Lead', status: 'esperando', followup: '2026-12-20', msgs }), 'esperando') // cadência normal de 3 a 7 dias úteis: continua aguardando
  assert.strictEqual(ctx.stDe({ tipo: 'Lead', status: 'finalizado', ignorado: true, retomar: true, followup: '2027-01-15', msgs }), 'finalizado')
})

console.log('\n' + ok + ' testes passaram')

// ---- rascunho para leads que responderam e voltaram à Prospecção ----
{
  const D = 86400000, agora = Date.now()
  const hojeIso = new Date(agora - 3 * 3600000).toISOString().slice(0, 10)
  const ontemIso = new Date(agora - 27 * 3600000).toISOString().slice(0, 10)
  const futuro = '2099-01-10'
  const mk = (id, extra) => rec(id, dados(Object.assign({ msgs: [{ de: 'cli', txt: 'Vamos ver isso em janeiro', ts: agora - 8 * D }, { de: 'eq', txt: 'Combinado, falamos em janeiro', ts: agora - 8 * D + 60000 }], followup: ontemIso }, extra)))
  const recs = {
    voltou: mk('voltou', {}),
    futuro: mk('futuro', { followup: futuro }),
    falouPorUltimo: mk('falou', { msgs: [{ de: 'eq', txt: 'oi', ts: agora - 8 * D }, { de: 'cli', txt: 'pode falar', ts: agora - 1000 }] }),
    cliente: mk('cliente', { tipo: 'Cliente' }),
    jaTem: mk('jaTem', { rascunho: { txt: 'pronto', ts: agora, n: 1 } }),
    adiado: mk('adiado', { retomar: true }),
    parou: mk('parou', { ignorado: true, optout: true }),
  }
  const porCol = (col, f) => {
    if (col === 'ia_config') return [{ getString: (k) => ({ empresa: 'EMP', api_key: 'k', modelo: 'gemini-x' }[k] || '') }]
    if (col === 'contatos') return /followup/.test(f) ? Object.values(recs) : []
    return []
  }
  let prompts = []
  const app = {
    logger: () => ({ warn() {}, info() {}, error() {} }),
    findCollectionByNameOrId: () => ({}),
    findRecordsByFilter: (col, f) => porCol(col, f),
    findRecordById: (col, id) => (col === 'empresas' ? { getString: (k) => (k === 'nome' ? 'abertodigital' : '') } : recs[id]),
    save: () => {},
  }
  require(global.__hooks + '/atende.js').recursoLigado = () => true
  global.$http = { send: (req) => { const b = JSON.parse(req.body); prompts.push(b.systemInstruction.parts[0].text); return { statusCode: 200, json: { candidates: [{ content: { parts: [{ text: 'Oi! Passando para retomar o assunto de janeiro. Ainda faz sentido?' }] } }], usageMetadata: {} } } } }
  IA.contextoEmpresa = () => ({ nome: 'abertodigital', base: 'info', etapas: ['Novo contato', 'Fechado', 'Perdido'], finais: ['Fechado', 'Perdido'], playbook: '' })
  t('rascunho noturno: lead que respondeu e voltou ganha mensagem de retorno; os demais não', () => {
    const n = IA.rodaRascunhosProspeccao(app)
    assert.strictEqual(n, 1)
    assert(ler(recs.voltou).rascunho && /janeiro/.test(ler(recs.voltou).rascunho.txt))
    ;['futuro', 'falouPorUltimo', 'cliente', 'adiado', 'parou'].forEach((k) => assert(!ler(recs[k]).rascunho, k))
    assert.strictEqual(ler(recs.jaTem).rascunho.txt, 'pronto')
    assert(/mensagem de retorno/.test(prompts[0]))
  })
  t('rascunho noturno: não gera de novo para a mesma fase', () => {
    prompts = []
    assert.strictEqual(IA.rodaRascunhosProspeccao(app), 0)
    assert.strictEqual(prompts.length, 0)
  })
  console.log('\n' + ok + ' testes passaram (com os de rascunho)')
}
