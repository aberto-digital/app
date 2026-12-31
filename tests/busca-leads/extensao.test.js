// Testes do servidor da extensão do Chrome (infra/pocketbase/pb_hooks/busca_ext.js). Dados inventados.
// Rodar: node tests/busca-leads/extensao.test.js
const path = require('path'), assert = require('assert'), crypto = require('crypto')
global.__hooks = path.resolve(__dirname, '../../infra/pocketbase/pb_hooks')
global.$os = { getenv: () => '' }
global.$security = { sha256: (s) => crypto.createHash('sha256').update(s).digest('hex'), randomStringWithAlphabet: (n, a) => Array.from({ length: n }, () => a[crypto.randomInt(a.length)]).join('') }
let seq = 0
class Record {
  constructor(col) { this.col = col && col.name; this.v = {}; this.id = 'r' + (++seq) }
  set(k, x) { this.v[k] = (x && typeof x === 'object') ? JSON.stringify(x) : x }
  getString(k) { return this.v[k] == null ? '' : String(this.v[k]) }
  getInt(k) { return parseInt(this.v[k], 10) || 0 }
  getBool(k) { return !!this.v[k] }
}
global.Record = Record
function filtro(f, params) { // converte o filtro do PocketBase (só =, < e ~, && e ||) em uma função
  const js = f.replace(/(\w+)\s*(=|<|~)\s*(\{:\w+\}|'[^']*'|true)/g, (m, campo, op, val) => {
    const v = val[0] === '{' ? 'P.' + val.slice(2, -1) : val === 'true' ? 'true' : JSON.stringify(val.slice(1, -1))
    if (op === '~') return `String(r.v[${JSON.stringify(campo)}] || '').includes(${v})`
    return op === '=' ? `(r.v[${JSON.stringify(campo)}] === ${v} || String(r.v[${JSON.stringify(campo)}]) === String(${v}))` : `(String(r.v[${JSON.stringify(campo)}] || '') < ${v})`
  })
  return new Function('r', 'P', 'return ' + js)
}
function fakeApp() {
  const store = {}
  const col = (c) => store[c] || (store[c] = [])
  return {
    store,
    findCollectionByNameOrId: (n) => ({ name: n }),
    findRecordById: (c, id) => { const r = col(c).filter((x) => x.id === id)[0]; if (!r) throw new Error('nf'); return r },
    findRecordsByFilter: (c, f, ord, lim, off, P) => { let l = col(c).filter((r) => filtro(f, P || {})(r, P || {})); if (/^-/.test(ord || '')) { const k = ord.slice(1); l = l.sort((a, b) => b.getInt(k) - a.getInt(k)) } return lim ? l.slice(0, lim) : l },
    findFirstRecordByFilter: (c, f, P) => { const r = col(c).filter((x) => filtro(f, P || {})(x, P || {}))[0]; if (!r) throw new Error('nf'); return r },
    save: (r) => { if (col(r.col).indexOf(r) < 0) col(r.col).push(r) },
    delete: (r) => { store[r.col] = col(r.col).filter((x) => x !== r) },
  }
}
const E = require(path.join(global.__hooks, 'busca_ext.js'))
const agora = new Date('2026-12-24T12:00:00Z')
let n = 0
const t = (nome, f) => { f(); n++; console.log('ok -', nome) }
const aceite = { versao: '1' }

t('pareamento: código serve uma vez, vence em 10 minutos e exige o aceite', () => {
  const app = fakeApp(); const { codigo } = E.criaCodigo(app, 'E1', agora)
  assert.throws(() => E.parear(app, codigo, 'Chrome', null, agora), /aceitar o aviso/)
  const r = E.parear(app, codigo.toLowerCase(), 'Chrome do João', aceite, agora)
  assert.strictEqual(r.empresa, 'E1'); assert.ok(r.token.length === 40)
  assert.throws(() => E.parear(app, codigo, 'x', aceite, agora), /inválido ou vencido/)
  const outro = E.criaCodigo(app, 'E1', agora).codigo
  assert.throws(() => E.parear(app, outro, 'x', aceite, new Date(agora.getTime() + 11 * 60000)), /inválido ou vencido/)
  assert.strictEqual(JSON.parse(app.store.busca_extensoes[0].getString('aceite')).versao, '1')
  assert.ok(!JSON.stringify(app.store).includes(r.token), 'o token não pode ficar guardado em texto')
})
t('autentica: token certo entra; revogado ou inventado não', () => {
  const app = fakeApp(); const { codigo } = E.criaCodigo(app, 'E1', agora); const { token } = E.parear(app, codigo, 'c', aceite, agora)
  assert.ok(E.autentica(app, token, agora)); assert.strictEqual(E.autentica(app, 'x'.repeat(40), agora), null)
  app.store.busca_extensoes[0].set('ativo', false); assert.strictEqual(E.autentica(app, token, agora), null)
})
function cenario() {
  const app = fakeApp(); const { codigo } = E.criaCodigo(app, 'E1', agora); const { token } = E.parear(app, codigo, 'c', aceite, agora)
  const ext = E.autentica(app, token, agora)
  const perfil = new Record({ name: 'busca_perfis' }); perfil.set('empresa', 'E1'); perfil.set('modo', 'manual'); perfil.set('ativo', true)
  perfil.set('perfil', { ramos: ['salão'], cidades: ['Cidade Teste'], filtros: {}, meta: 2, recorr: { tipo: 'diaria', hora: 7 }, fontes: { places: false, navegador: true } }); app.save(perfil)
  const emp = new Record({ name: 'empresas' }); emp.id = 'E1'; emp.set('nome', 'Salão X'); emp.set('perfil', { leadsPlus: true, leadsTeto: 100 }); app.save(emp)
  app.findRecordById = ((orig) => (c, id) => { if (c === 'empresas') return emp; return orig(c, id) })(app.findRecordById)
  const B = require(path.join(global.__hooks, 'busca_leads.js'))
  return { app, ext, perfil, B }
}
t('tarefa: criada uma vez por dia, entregue, devolvida à fila depois de 30 min e fechada sem duplicar', () => {
  const { app, ext, perfil, B } = cenario()
  B.criaTarefa(app, perfil, agora); B.criaTarefa(app, perfil, agora); assert.strictEqual(app.store.busca_tarefas.length, 1)
  const a = E.proximaTarefa(app, ext, agora); assert.deepStrictEqual(a.passos.ramos, ['salão'])
  assert.strictEqual(E.proximaTarefa(app, ext, agora), null)
  assert.ok(E.proximaTarefa(app, ext, new Date(agora.getTime() + 31 * 60000)))
  const cands = [{ empresa: 'Salão Um', tel: '(11) 90000-0001', cidade: 'Cidade Teste' }, { empresa: 'Salão Dois', ig: '@saladois' }, { empresa: 'Salão Três', tel: '(11) 90000-0003' }]
  const r = E.recebeResultado(app, ext, a.id, { candidatos: cands }, agora)
  assert.strictEqual(r.stats.novos, 2) // meta 2
  assert.strictEqual(app.store.busca_lotes.length, 1); assert.strictEqual(app.store.busca_lotes[0].getString('status'), 'pendente')
  assert.deepStrictEqual(E.recebeResultado(app, ext, a.id, { candidatos: cands }, agora), { duplicado: true }); assert.strictEqual(app.store.busca_lotes.length, 1)
})
t('tarefa de outra empresa não é aceita; falha registra o motivo', () => {
  const { app, ext, perfil, B } = cenario(); const tarefa = B.criaTarefa(app, perfil, agora)
  const outra = new Record({ name: 'busca_extensoes' }); outra.set('empresa', 'E2')
  assert.throws(() => E.recebeResultado(app, outra, tarefa.id, { candidatos: [] }, agora), /não encontrada/)
  E.recebeResultado(app, ext, tarefa.id, { erro: { tipo: 'captcha', msg: 'Tráfego incomum' } }, agora)
  assert.strictEqual(tarefa.getString('estado'), 'falhou'); assert.ok(/captcha/.test(tarefa.getString('motivo')))
})
t('"Rodar agora" devolve à fila a tarefa que falhou hoje; a rotina automática não', () => {
  const { app, ext, perfil, B } = cenario(); const tarefa = B.criaTarefa(app, perfil, agora)
  E.recebeResultado(app, ext, tarefa.id, { erro: { tipo: 'janela', msg: 'fechada' } }, agora)
  B.criaTarefa(app, perfil, agora); assert.strictEqual(tarefa.getString('estado'), 'falhou')
  B.criaTarefa(app, perfil, agora, true); assert.strictEqual(tarefa.getString('estado'), 'pendente'); assert.strictEqual(tarefa.getString('motivo'), '')
  assert.strictEqual(app.store.busca_tarefas.length, 1)
  assert.strictEqual(E.proximaTarefa(app, ext, agora).id, tarefa.id)
  B.criaTarefa(app, perfil, agora, true); assert.strictEqual(tarefa.getString('estado'), 'em_andamento') // já rodando: não duplica
})
t('continua sozinha: volta na próxima hora com o que falta, soma o dia e para na meta', () => {
  const { app, ext, perfil, B } = cenario(); perfil.set('perfil', Object.assign(JSON.parse(perfil.getString('perfil')), { meta: 3 }))
  const tarefa = B.criaTarefa(app, perfil, agora); E.proximaTarefa(app, ext, agora)
  let r = E.recebeResultado(app, ext, tarefa.id, { candidatos: [{ empresa: 'Salão Um', ig: 'salaoum' }, { empresa: 'Salão Dois', ig: 'salaodois' }], continua: 'hora' }, agora)
  assert.strictEqual(r.continua, '2026-12-24T13:01:00.000Z'); assert.strictEqual(tarefa.getString('estado'), 'pendente')
  assert.strictEqual(E.proximaTarefa(app, ext, new Date('2026-12-24T12:40:00Z')), null) // ainda não é hora
  const h2 = new Date('2026-12-24T13:02:00Z'), t2 = E.proximaTarefa(app, ext, h2)
  assert.strictEqual(t2.passos.meta, 1); assert.strictEqual(t2.passos.perfil, perfil.id)
  // Salão Dois já espera aprovação: não volta como novo. O que passa da meta é devolvido como sobra.
  r = E.recebeResultado(app, ext, t2.id, { candidatos: [{ empresa: 'Salão Dois', ig: 'salaodois', chave: 'i:salaodois' }, { empresa: 'Salão Três', ig: 'salaotres', chave: 'i:salaotres' }, { empresa: 'Salão Quatro', ig: 'salaoquatro', chave: 'i:salaoquatro' }], continua: 'hora' }, h2)
  assert.deepStrictEqual(r.sobras, ['i:salaoquatro']); assert.strictEqual(r.continua, ''); assert.strictEqual(r.total.novos, 3)
  assert.strictEqual(tarefa.getString('estado'), 'concluida')
  assert.strictEqual(app.store.busca_lotes.length, 1) // o mesmo lote do dia, com ids que não se repetem
  const itens = JSON.parse(app.store.busca_lotes[0].getString('itens')); assert.strictEqual(itens.length, 3); assert.strictEqual(new Set(itens.map((i) => i.id)).size, 3)
  // meta batida e "Rodar agora": busca mais uma meta
  B.criaTarefa(app, perfil, h2, true); assert.strictEqual(E.proximaTarefa(app, ext, h2).passos.meta, 3)
})
t('meta editada no meio do dia vale para a busca de hoje: continua até a meta nova e reabre a que terminou', () => {
  const { app, ext, perfil, B } = cenario(), p0 = JSON.parse(perfil.getString('perfil'))
  const muda = (meta) => { const antes = JSON.parse(perfil.getString('perfil')); perfil.set('perfil', Object.assign({}, p0, { meta })); if (B.ajustaTarefa) B.ajustaTarefa(app, perfil, antes, agora) }
  perfil.set('ativo', true); perfil.set('perfil', Object.assign({}, p0, { meta: 2 }))
  const tarefa = B.criaTarefa(app, perfil, agora); E.proximaTarefa(app, ext, agora)
  muda(5) // com a busca rodando
  const r = E.recebeResultado(app, ext, tarefa.id, { candidatos: ['um', 'dois', 'tres'].map((n) => ({ empresa: 'Salão ' + n, ig: 'salao' + n })), continua: 'hora' }, agora)
  assert.strictEqual(r.stats.novos, 3); assert.ok(r.continua); assert.strictEqual(tarefa.getString('estado'), 'pendente')
  muda(3); assert.strictEqual(tarefa.getString('estado'), 'concluida') // já bateu
  muda(6); assert.strictEqual(tarefa.getString('estado'), 'pendente'); assert.strictEqual(E.proximaTarefa(app, ext, agora).passos.meta, 3)
})
t('não continua depois da meia-noite nem sem pedido da extensão; "Rodar agora" não espera a hora', () => {
  const { app, ext, perfil, B } = cenario(), noite = new Date('2026-12-25T02:30:00Z') // 23h30 em Brasília
  const tarefa = B.criaTarefa(app, perfil, noite); E.proximaTarefa(app, ext, noite)
  assert.strictEqual(E.recebeResultado(app, ext, tarefa.id, { candidatos: [], continua: 'hora' }, noite).continua, '')
  const c = cenario(), t2 = c.B.criaTarefa(c.app, c.perfil, agora); E.proximaTarefa(c.app, c.ext, agora)
  assert.ok(E.recebeResultado(c.app, c.ext, t2.id, { candidatos: [], continua: 'hora' }, agora).continua)
  c.B.criaTarefa(c.app, c.perfil, agora, true); assert.ok(E.proximaTarefa(c.app, c.ext, agora))
  // versão antiga da extensão não manda "continua": termina como antes
  assert.strictEqual(E.recebeResultado(c.app, c.ext, t2.id, { candidatos: [] }, agora).continua, ''); assert.strictEqual(t2.getString('estado'), 'concluida')
})
t('tarefa que esperava a hora e ficou para trás no dia seguinte é encerrada', () => {
  const { app, ext, perfil, B } = cenario(), tarefa = B.criaTarefa(app, perfil, agora); E.proximaTarefa(app, ext, agora)
  E.recebeResultado(app, ext, tarefa.id, { candidatos: [], continua: 'hora' }, agora)
  assert.strictEqual(E.proximaTarefa(app, ext, new Date('2026-12-25T12:00:00Z')), null); assert.strictEqual(tarefa.getString('estado'), 'concluida')
})
function comReceita(app) {
  const r = new Record({ name: 'busca_receitas' }); r.set('site', 'maps'); r.set('passo', 'negocio'); r.set('versao', 1); r.set('estado', 'ativa')
  r.set('json', { campos: { nome: { sel: 'h1', obrig: true } } }); app.save(r); return r
}
t('validaReceita rejeita o que é inseguro ou malformado', () => {
  assert.strictEqual(E.validaReceita({ campos: { a: { sel: 'h1', obrig: true } } }).ok, true)
  assert.strictEqual(E.validaReceita({ campos: { a: { sel: 'h1' } } }).ok, false)
  assert.strictEqual(E.validaReceita({ campos: { a: { sel: 'x{y}', obrig: true } } }).ok, false)
  assert.strictEqual(E.validaReceita({ campos: { a: { sel: 'h1', attr: 'on click', obrig: true } } }).ok, false)
  assert.strictEqual(E.validaReceita(null).ok, false)
})
t('a regra do servidor e a da extensão concordam', () => {
  const X = require(path.resolve(__dirname, '../../extensao/receita.js'))
  const amostras = [null, {}, { campos: { a: { sel: 'h1' } } }, { campos: { a: { sel: 'h1', obrig: true } } }, { campos: { a: { sel: 'h1{', obrig: true } } }, { campos: { a: { sel: 'h1', regex: '(', obrig: true } } }, { lista: { sel: 'a', attr: 'href' } }, { campos: { a: { sel: 'h1', attr: '1x', obrig: true } } }]
  amostras.forEach((a) => assert.strictEqual(E.validaReceita(a).ok, X.valida(a).ok, JSON.stringify(a)))
})
t('conserto: IA propõe, só o formato válido vira candidata, e aprovar troca a ativa', () => {
  const { app, ext } = cenario(); const ativa = comReceita(app)
  const rel = E.recebeRelatorio(app, ext, { site: 'maps', passo: 'negocio', esboco: '<h1>[valor]</h1>', faltando: ['nome'] }, agora)
  assert.ok(rel.id); assert.deepStrictEqual(E.recebeRelatorio(app, ext, { site: 'maps', passo: 'negocio', esboco: 'x' }, agora), { duplicado: true })
  const ruim = E.consertaReceita(app, {}, app.store.busca_relatorios[0], () => ({ receita: { campos: { nome: { sel: 'h1' } } }, motivo: 'x' }))
  assert.strictEqual(ruim.candidata, null); assert.strictEqual(app.store.busca_receitas.length, 1)
  let chamadas = 0
  const ok = E.consertaReceita(app, {}, app.store.busca_relatorios[0], () => (++chamadas === 1 ? { receita: { campos: { nome: { sel: '' } } } } : { receita: { campos: { nome: { sel: 'h2[role=heading]', obrig: true } } }, motivo: 'o título virou h2' }))
  assert.strictEqual(chamadas, 2); assert.strictEqual(ok.candidata.getString('estado'), 'candidata'); assert.strictEqual(ok.candidata.getInt('versao'), 2)
  assert.strictEqual(ativa.getString('estado'), 'ativa')
  E.aprovaReceita(app, ok.candidata.id, agora)
  assert.strictEqual(ativa.getString('estado'), 'antiga'); assert.strictEqual(ok.candidata.getString('estado'), 'ativa')
  assert.deepStrictEqual(E.receitasAtivas(app).map((r) => r.versao), [2])
})
t('receita nova que falha no primeiro teste real volta para a anterior', () => {
  const { app, ext } = cenario(); const v1 = comReceita(app)
  E.recebeRelatorio(app, ext, { site: 'maps', passo: 'negocio', esboco: 'x', faltando: ['nome'] }, agora)
  const c = E.consertaReceita(app, {}, app.store.busca_relatorios[0], () => ({ receita: { campos: { nome: { sel: 'h2', obrig: true } } }, motivo: 'm' })).candidata
  E.aprovaReceita(app, c.id, agora)
  const r = E.recebeRelatorio(app, ext, { site: 'maps', passo: 'negocio', esboco: 'y', faltando: ['nome'] }, new Date(agora.getTime() + 3600000))
  assert.deepStrictEqual(r, { voltou: true, versao: 1 }); assert.strictEqual(v1.getString('estado'), 'ativa'); assert.strictEqual(c.getString('estado'), 'recusada')
})
t('recusar candidata e apagar relatórios com mais de 7 dias', () => {
  const { app, ext } = cenario(); comReceita(app)
  E.recebeRelatorio(app, ext, { site: 'maps', passo: 'negocio', esboco: 'x' }, new Date('2026-12-10T12:00:00Z'))
  E.limpaRelatorios(app, agora); assert.strictEqual(app.store.busca_relatorios.length, 0)
})
t('os leads que entram juntos recebem a mesma marca, que volta na resposta para o aviso abrir só eles', () => {
  const { app, ext, perfil, B } = cenario(); perfil.set('modo', 'auto'); const tarefa = B.criaTarefa(app, perfil, agora)
  const r = E.recebeResultado(app, ext, tarefa.id, { candidatos: [{ empresa: 'Salão Um', ig: 'salaoum' }, { empresa: 'Salão Dois', ig: 'salaodois' }] }, agora)
  assert.ok(r.rodada.indexOf('2026-12-24-' + perfil.id + '-') === 0)
  assert.deepStrictEqual(app.store.contatos.map((c) => JSON.parse(c.getString('dados')).lead.rodada), [r.rodada, r.rodada])
})
t('progresso: só da própria empresa e só em andamento; some quando a tarefa termina', () => {
  const { app, ext, perfil, B } = cenario(); const tarefa = B.criaTarefa(app, perfil, agora)
  assert.ok(E.registraProgresso(app, ext, tarefa.id, { texto: 'x' }, agora).ignorado) // ainda na fila
  E.proximaTarefa(app, ext, agora)
  assert.ok(E.registraProgresso(app, ext, tarefa.id, { texto: 'Google Maps: "salão em Arujá"', fonte: 'maps', lidos: 7, candidatos: '3' }, agora).ok)
  const pr = JSON.parse(tarefa.getString('progresso')); assert.strictEqual(pr.lidos, 7); assert.strictEqual(pr.candidatos, 3); assert.ok(/salão/.test(pr.texto))
  const outra = new Record({ name: 'busca_extensoes' }); outra.set('empresa', 'E2')
  assert.throws(() => E.registraProgresso(app, outra, tarefa.id, { texto: 'x' }, agora), /não encontrada/)
  E.recebeResultado(app, ext, tarefa.id, { candidatos: [] }, agora)
  assert.ok(!tarefa.getString('progresso') || tarefa.getString('progresso') === 'null')
})
t('resumo do fim da busca: com leads, sem leads novos e falha', () => {
  assert.strictEqual(E.resumoFinal({ novos: 9, atualizados: 2 }, false), 'A busca de leads de hoje terminou: 9 leads novos e 2 contatos com dados novos, esperando a sua aprovação em Buscar leads.')
  assert.strictEqual(E.resumoFinal({ novos: 1 }, true), 'A busca de leads de hoje terminou: 1 lead novo, já em Conversas > Leads.')
  assert.strictEqual(E.resumoFinal({ novos: 0, existentes: 12 }, false), 'A busca de leads de hoje terminou sem leads novos: os 12 encontrados já estavam na sua base.')
  assert.strictEqual(E.resumoFinal({}, false), 'A busca de leads de hoje terminou sem leads novos.')
  assert.ok(/parou: A janela da busca foi fechada/.test(E.resumoFinal(null, false, 'janela: A janela da busca foi fechada.')))
})
t('totais por tipo: soma até hoje e por dia, com as tarefas antigas sem placar', () => {
  const app = fakeApp(), q = new Date('2026-12-31T15:00:00Z')
  const tar = (emp, dia, passos, perfil) => { const r = new Record({ name: 'busca_tarefas' }); r.set('empresa', emp); r.set('perfil_id', perfil || 'p1'); r.set('dia', dia); r.set('passos', passos); app.save(r) }
  assert.deepStrictEqual(E.totaisPorTipo(app, 'e1', q), { servidor: { total: 0, dias: [] }, navegador: { total: 0, dias: [] } })
  const l = new Record({ name: 'busca_lotes' }); l.set('empresa', 'e1'); l.set('perfil_id', 'p1'); l.set('dia', '2026-12-28'); l.set('stats', { novos: 9 }); app.save(l)
  tar('e1', '2026-12-28', {}) // antes de existir o resultado na tarefa: vale o lote
  tar('e1', '2026-12-29', { onde: 'navegador', resultado: { novos: 4 } })
  tar('e1', '2026-12-30', { onde: 'navegador', por: { servidor: { novos: 17 }, navegador: { novos: 13 } }, resultado: { novos: 30 } })
  tar('e1', '2026-12-31', { onde: 'servidor', por: { servidor: { novos: 5 } } }); tar('e1', '2026-12-31', { onde: 'servidor', por: { servidor: { novos: 2 } } }, 'p2')
  tar('outra', '2026-12-31', { onde: 'servidor', por: { servidor: { novos: 99 } } })
  const r = E.totaisPorTipo(app, 'e1', q)
  assert.strictEqual(r.servidor.total, 24); assert.strictEqual(r.navegador.total, 26)
  assert.deepStrictEqual(r.servidor.dias.map((d) => d.novos), [0, 0, 17, 7]); assert.deepStrictEqual(r.navegador.dias.map((d) => d.novos), [9, 4, 13, 0])
  tar('e1', '2026-12-01', { onde: 'navegador', resultado: { novos: 3 } })
  const z = E.totaisPorTipo(app, 'e1', q); assert.strictEqual(z.navegador.total, 29); assert.strictEqual(z.navegador.dias.length, 7); assert.strictEqual(z.navegador.dias[6].dia, '2026-12-31')
})
console.log(n + ' testes passaram')
