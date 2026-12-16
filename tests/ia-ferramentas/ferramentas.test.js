// Testes das ferramentas de consulta da IA interna (infra/pocketbase/pb_hooks/ia-ferramentas.js).
// Rodar: node tests/ia-ferramentas/ferramentas.test.js
const path = require('path')
const assert = require('assert')
global.__hooks = path.resolve(__dirname, '../../infra/pocketbase/pb_hooks')
global.$os = { getenv: () => '' }

const EMP = 'EMP_A', OUTRA = 'EMP_B'
const dia = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)
const hojeMs = Date.now()
const D = 86400000
const contatosPorEmpresa = {
  [EMP]: [
    { id: 1, nome: 'Ana Souza', negocio: 'Studio Ana', etapa: 'Proposta enviada', valor: 1500, tipo: 'Lead', status: 'esperando', followup: dia(-2), origem: 'Instagram', criadoTs: hojeMs - 10 * D, hist: [{ e: 'Novo contato' }, { e: 'Proposta enviada' }], msgs: [{ de: 'cli', txt: 'Oi, quero orçamento', ts: hojeMs - 9 * D }, { de: 'eq', txt: 'Oi Ana!', ts: hojeMs - 9 * D + 30 * 60000 }, { de: 'sis', nota: true, txt: 'Ligou, pediu retorno', ts: hojeMs - 8 * D }] },
    { id: 2, nome: 'Bruno Lima', etapa: 'Novo contato', valor: 0, tipo: 'Lead', status: 'entrada', origem: 'Site', etiquetas: ['Origem: flyer'], criadoTs: hojeMs - 1 * D, msgs: [{ de: 'cli', txt: 'Bom dia', ts: hojeMs - 5 * 3600000 }] },
    { id: 3, nome: 'Carla Dias', etapa: 'Fechado', valor: 800, tipo: 'Cliente', status: 'finalizado', followup: dia(-1), origem: 'Instagram', criadoTs: hojeMs - 40 * D, hist: [{ e: 'Novo contato' }, { e: 'Proposta enviada' }, { e: 'Fechado' }], msgs: [{ de: 'cli', txt: 'Obrigada', ts: hojeMs - 20 * D }, { de: 'ia', txt: 'De nada!', ts: hojeMs - 20 * D + 2 * 60000 }] },
    { id: 5, nome: 'Dani Rocha', etapa: 'Perdido', valor: 0, tipo: 'Lead', status: 'finalizado', origem: 'Instagram', criadoTs: hojeMs - 50 * D, hist: [{ e: 'Novo contato' }, { e: 'Proposta enviada' }, { e: 'Perdido' }], msgs: [] },
    { id: 4, nome: 'Ignorado Silva', etapa: 'Novo contato', ignorado: true, msgs: [] },
  ],
  [OUTRA]: [{ id: 1, nome: 'Segredo de Outra Empresa', etapa: 'Novo contato', msgs: [] }],
}
const filtros = []
const rec = (d) => ({ getString: (k) => (k === 'dados' ? JSON.stringify(d) : ''), getInt: () => d.id })
const salvos = []
class Record { constructor() { this.v = {} } set(k, x) { this.v[k] = x } getString(k) { return String(this.v[k] || '') } }
global.Record = Record
const app = {
  logger: () => ({ warn() {}, info() {}, error() {} }),
  findCollectionByNameOrId: () => ({}),
  findRecordsByFilter(col, filtro, ord, lim, off, params) {
    filtros.push({ col, filtro, params })
    assert(/empresa = \{:e\}/.test(filtro), 'toda consulta filtra pela empresa: ' + filtro)
    if (col === 'contatos') return (contatosPorEmpresa[params.e] || []).map(rec)
    if (col === 'eventos') return [rec({ data: dia(1), hora: '10:00', titulo: 'Reunião com Ana', tipo: 'Reunião' })]
    return []
  },
  findFirstRecordByFilter() { throw new Error('sem registro') },
  save: (r) => salvos.push(r),
}
const IA = require(global.__hooks + '/ia.js')
const F = require(global.__hooks + '/ia-ferramentas.js')
const ctx = { etapas: ['Novo contato', 'Proposta enviada', 'Fechado', 'Perdido'], finais: ['Fechado', 'Perdido'] }

let ok = 0
function t(nome, fn) { try { fn(); ok++; console.log('ok -', nome) } catch (e) { console.log('FALHOU -', nome, '\n ', e.message); process.exitCode = 1 } }

const ex = F.criaExecutor(app, EMP, ctx)

t('resumo_funil conta por etapa, ignora contatos ignorados e acha atrasos', () => {
  const r = ex('resumo_funil', {})
  assert.strictEqual(r.total_contatos, 4)
  assert.strictEqual(r.por_etapa['Proposta enviada'].valor, 1500)
  assert.strictEqual(r.aguardando_equipe, 1)
  assert.strictEqual(r.aguardando_cliente, 1)
  assert.strictEqual(r.retornos_vencidos, 1) // o de Carla é de contato fechado: não conta
  assert.strictEqual(r.sem_atividade_7_dias, 1)
})
t('buscar_contatos por texto sem acento', () => {
  const r = ex('buscar_contatos', { texto: 'ANA' })
  assert.strictEqual(r.total_encontrados, 1)
  assert(/Ana Souza/.test(r.contatos[0]))
})
t('buscar_contatos por dias sem atividade e por status', () => {
  assert.strictEqual(ex('buscar_contatos', { dias_sem_atividade: 5 }).total_encontrados, 2)
  assert.strictEqual(ex('buscar_contatos', { status: 'entrada' }).contatos.length, 1)
})
t('buscar_contatos ordena por valor e respeita o limite', () => {
  const r = ex('buscar_contatos', { ordenar: 'valor', limite: 1 })
  assert.strictEqual(r.mostrando, 1)
  assert(/Ana Souza/.test(r.contatos[0]))
})
t('retorno_ate inclui atrasados', () => {
  assert.strictEqual(ex('buscar_contatos', { retorno_ate: dia(0) }).total_encontrados, 2)
})
t('ver_contato devolve conversa e notas; id inexistente dá erro', () => {
  const r = ex('ver_contato', { id: 1 })
  assert(/quero orçamento/.test(r.ultimas_mensagens.join ? r.ultimas_mensagens.join('\n') : r.ultimas_mensagens))
  assert(/Ligou/.test(String(r.notas_da_equipe)))
  assert.ok(ex('ver_contato', { id: 99 }).erro)
})
t('agenda limita o intervalo e formata', () => {
  const r = ex('agenda', { de: dia(0), ate: '2099-01-01' })
  assert(r.ate <= dia(63))
  assert(/Reunião com Ana/.test(r.eventos[0]))
  assert.ok(ex('agenda', { de: 'lixo' }).eventos)
})
t('conversao_funil: chegaram por etapa, fechados e onde perdeu', () => {
  const r = ex('conversao_funil', {})
  assert.strictEqual(r.contatos_criados, 4)
  assert.strictEqual(r.por_etapa[0].chegaram, 4)
  assert.strictEqual(r.por_etapa[1].chegaram, 3)
  assert.strictEqual(r.por_etapa[1].pct_da_etapa_anterior, 75)
  assert.strictEqual(r.fechados, 1)
  assert.strictEqual(r.perdidos, 1)
  assert.deepStrictEqual(r.perdidos_por_etapa_alcancada, { 'Proposta enviada': 1 })
  assert(/histórico/.test(r.aviso))
  assert.strictEqual(ex('conversao_funil', { dias: 30 }).contatos_criados, 2)
})
t('por_origem usa a etiqueta Origem: (QR do flyer) e soma valores', () => {
  const r = ex('por_origem', {})
  const ig = r.grupos.find((g) => g.origem === 'Instagram'), fl = r.grupos.find((g) => g.origem === 'flyer')
  assert.strictEqual(ig.contatos, 3); assert.strictEqual(ig.fechados, 1); assert.strictEqual(ig.perdidos, 1)
  assert.strictEqual(ig.valor_fechado, 800); assert.strictEqual(ig.valor_em_aberto, 1500); assert.strictEqual(ig.taxa_fechamento_pct, 33.3)
  assert.strictEqual(fl.contatos, 1)
  assert.strictEqual(ex('por_origem', { agrupar: 'canal' }).agrupado_por, 'canal')
})
t('dinheiro_parado soma só contatos em aberto com valor e parados', () => {
  const r = ex('dinheiro_parado', { dias_min: 5 })
  assert.strictEqual(r.contatos_parados, 1)
  assert.strictEqual(r.valor_total_parado, 1500)
  assert.strictEqual(ex('dinheiro_parado', { dias_min: 30 }).contatos_parados, 0)
})
t('tempo_resposta: mediana da equipe e da IA e conversas sem resposta há mais de 3h', () => {
  const r = ex('tempo_resposta', { dias: 60 })
  assert.strictEqual(r.equipe.mediana_min, 30)
  assert.strictEqual(r.ia_e_chatbot.mediana_min, 2)
  assert.strictEqual(r.sem_resposta_ha_mais_de_3h, 1)
  assert(/Bruno Lima/.test(r.mais_antigas[0]))
})
t('ferramenta desconhecida e nome herdado não executam', () => {
  assert.ok(ex('apagar_tudo', {}).erro)
  assert.ok(ex('constructor', {}).erro)
  assert.ok(ex('__proto__', {}).erro)
})
t('a IA não escolhe a empresa: argumento empresa é ignorado e só a da conta é consultada', () => {
  filtros.length = 0
  const r = ex('buscar_contatos', { empresa: OUTRA, texto: 'Segredo' })
  assert.strictEqual(r.total_encontrados, 0)
  assert(filtros.every((f) => f.params.e === EMP))
})
t('declaracoes não têm parâmetro de empresa', () => {
  assert(!/"empresa"/i.test(JSON.stringify(F.declaracoes())))
})

// ---- laço com o Gemini simulado ----
const cfg = { getString: (k) => ({ empresa: EMP, api_key: 'chave', modelo: 'gemini-x' }[k] || '') }
let respostas = [], corpos = []
global.$http = { send: (req) => { corpos.push(JSON.parse(req.body)); const r = respostas.shift(); if (!r) throw new Error('sem resposta simulada'); return r } }
const uso = (a, b) => ({ promptTokenCount: a, candidatesTokenCount: b })
const pede = (name, args, ass) => ({ statusCode: 200, json: { candidates: [{ content: { role: 'model', parts: [{ functionCall: { name, args }, thoughtSignature: ass }] } }], usageMetadata: uso(100, 10) } })
const texto = (x) => ({ statusCode: 200, json: { candidates: [{ content: { role: 'model', parts: [{ text: x }] } }], usageMetadata: uso(200, 20) } })
const registros = () => salvos.filter((r) => r.v.tipo === 'pergunta')

t('laço: pede ferramenta, recebe resultado, responde; um registro de uso com a soma dos tokens', () => {
  respostas = [pede('buscar_contatos', { texto: 'ana' }, 'SIG1'), texto('{"resposta":"A Ana está esperando.","propostas":[]}')]
  corpos = []; salvos.length = 0
  const r = F.perguntar(app, cfg, 'sistema', 'Pergunta: quem espera?', ctx)
  assert.strictEqual(r.resposta, 'A Ana está esperando.')
  assert.strictEqual(corpos.length, 2)
  // o turno do modelo volta inteiro (com a assinatura) e a resposta da ferramenta vai no turno do usuário
  const c2 = corpos[1].contents
  assert.strictEqual(c2[1].role, 'model')
  assert.strictEqual(c2[1].parts[0].thoughtSignature, 'SIG1')
  assert.strictEqual(c2[2].parts[0].functionResponse.name, 'buscar_contatos')
  assert(/Ana Souza/.test(JSON.stringify(c2[2].parts[0].functionResponse.response)))
  const reg = registros()
  assert.strictEqual(reg.length, 1)
  assert.strictEqual(reg[0].v.tokens_in, 300)
  assert.strictEqual(reg[0].v.tokens_out, 30)
  assert.strictEqual(reg[0].v.ok, true)
})
t('resposta em texto puro (sem JSON) vira a resposta', () => {
  respostas = [texto('Tem 3 contatos.')]
  const r = F.perguntar(app, cfg, 's', 'p', ctx)
  assert.strictEqual(r.resposta, 'Tem 3 contatos.')
})
t('limite de passos: na última rodada as ferramentas são desligadas; se insistir, falha', () => {
  respostas = []; for (let i = 0; i <= F.MAX_PASSOS; i++) respostas.push(pede('resumo_funil', {}, 's' + i))
  corpos = []; salvos.length = 0
  assert.throws(() => F.perguntar(app, cfg, 's', 'p', ctx), /limite/)
  assert.strictEqual(corpos.length, F.MAX_PASSOS + 1)
  assert.strictEqual(corpos[F.MAX_PASSOS].toolConfig.functionCallingConfig.mode, 'NONE')
  assert.strictEqual(registros()[0].v.ok, false)
})
t('erro HTTP do Gemini lança e registra falha', () => {
  respostas = [{ statusCode: 503, json: { error: { message: 'overloaded' } } }]; salvos.length = 0
  assert.throws(() => F.perguntar(app, cfg, 's', 'p', ctx), /overloaded/)
  assert.strictEqual(registros().length, 1)
})
t('modelo que recusa thinkingBudget: repete sem ele', () => {
  respostas = [{ statusCode: 400, json: { error: { message: 'Invalid argument thinking' } } }, texto('ok')]; corpos = []
  assert.strictEqual(F.perguntar(app, cfg, 's', 'p', ctx).resposta, 'ok')
  assert.strictEqual(corpos[0].generationConfig.thinkingConfig.thinkingBudget, 0)
  assert.strictEqual(corpos[1].generationConfig.thinkingConfig, undefined)
})

// ---- integração com ia.js: perguntar usa ferramentas e cai no modo antigo se falharem ----
const atende = require(global.__hooks + '/atende.js')
let ferrLigadas = true
atende.recursoLigado = (a, e, k) => (k === 'ferramentas' ? ferrLigadas : true)
IA.contextoEmpresa = () => ({ nome: 'Loja X', base: '', etapas: ctx.etapas, finais: ctx.finais, playbook: '' })
const antigo = () => texto('{"resposta":"resposta antiga","propostas":[]}')

t('perguntar com ferramentas ligadas: prompt sem lista de contatos', () => {
  respostas = [texto('{"resposta":"via ferramentas","propostas":[]}')]; corpos = []
  const r = IA.perguntar(app, cfg, 'quem espera?', [])
  assert(/via ferramentas/.test(r))
  assert.strictEqual(corpos.length, 1)
  assert(!/Ana Souza/.test(corpos[0].contents[0].parts[0].text))
  assert(/ferramentas de consulta/.test(corpos[0].systemInstruction.parts[0].text))
})
t('perguntar cai no modo antigo se as ferramentas falham', () => {
  respostas = [{ statusCode: 500, json: { error: { message: 'boom' } } }, antigo()]; corpos = []
  const r = IA.perguntar(app, cfg, 'quem espera?', [])
  assert(/resposta antiga/.test(r))
  assert.strictEqual(corpos.length, 2)
  assert(/Ana Souza/.test(corpos[1].contents[0].parts[0].text))
  assert(!/ferramentas de consulta/.test(corpos[1].systemInstruction.parts[0].text))
  assert(!corpos[1].tools)
})
t('perguntar com a chave desligada usa só o modo antigo', () => {
  ferrLigadas = false; respostas = [antigo()]; corpos = []
  IA.perguntar(app, cfg, 'oi', [])
  assert.strictEqual(corpos.length, 1)
  assert(!corpos[0].tools)
  assert(/Ana Souza/.test(corpos[0].contents[0].parts[0].text))
})

console.log('\n' + ok + ' testes passaram')
