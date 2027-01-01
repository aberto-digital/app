// Testes da busca pelo servidor (infra/pocketbase/pb_hooks/busca_servidor.js) com um Apify de mentira. Dados inventados.
// Rodar: node tests/busca-leads/servidor.test.js
const path = require('path'), assert = require('assert')
global.__hooks = path.resolve(__dirname, '../../infra/pocketbase/pb_hooks')
global.$os = { getenv: () => '' }
let seq = 0
class Record {
  constructor(col) { this.col = col && col.name; this.v = {}; this.id = 'r' + (++seq) }
  set(k, x) { this.v[k] = (x && typeof x === 'object') ? JSON.stringify(x) : x }
  getString(k) { return this.v[k] == null ? '' : String(this.v[k]) }
  getInt(k) { return parseInt(this.v[k], 10) || 0 }
  getBool(k) { return !!this.v[k] }
}
global.Record = Record
function filtro(f) {
  const js = f.replace(/(\w+)\s*(=|<|~)\s*(\{:\w+\}|'[^']*'|true)/g, (m, campo, op, val) => {
    const v = val[0] === '{' ? 'P.' + val.slice(2, -1) : val === 'true' ? 'true' : JSON.stringify(val.slice(1, -1)), c = `String(r.v[${JSON.stringify(campo)}] || '')`
    return op === '~' ? `${c}.includes(${v})` : op === '=' ? `${c} === String(${v})` : `${c} < ${v}`
  })
  return new Function('r', 'P', 'return ' + js)
}
const copia = (r) => { const c = new Record({ name: r.col }); c.id = r.id; c.v = Object.assign({}, r.v); return c }
function fakeApp() { // como no PocketBase, cada busca devolve uma cópia: só o que foi salvo vale
  const store = {}, col = (c) => store[c] || (store[c] = [])
  const busca = (c, f, P) => col(c).filter((r) => filtro(f)(r, P || {})).map(copia)
  return {
    store,
    findCollectionByNameOrId: (n) => ({ name: n }),
    findRecordById: (c, id) => { const r = col(c).filter((x) => x.id === id)[0]; if (!r) throw new Error('nf'); return copia(r) },
    findRecordsByFilter: (c, f, o, lim, off, P) => { const l = busca(c, f, P); return lim ? l.slice(0, lim) : l },
    findFirstRecordByFilter: (c, f, P) => { const r = busca(c, f, P)[0]; if (!r) throw new Error('nf'); return r },
    save: (r) => { const i = col(r.col).findIndex((x) => x.id === r.id); if (i < 0) col(r.col).push(copia(r)); else col(r.col)[i] = copia(r) },
  }
}
const B = require(path.join(global.__hooks, 'busca_leads.js')), X = require(path.join(global.__hooks, 'busca_ext.js')), V = require(path.join(global.__hooks, 'busca_servidor.js'))
const chat = []
let ia = null, pedidos = [] // IA de mentira: desligada por padrão
require.cache[require.resolve(path.join(global.__hooks, 'ia.js'))] = { id: 'ia', loaded: true, exports: { postaChat: (a, e, d, k, txt, x, y, alvo) => chat.push([txt, alvo]), cfgDaEmpresa: () => ia && { getString: () => 'k' }, iaPausada: () => null, chama: (a, c, tipo, sis, txt) => { pedidos.push([sis, JSON.parse(txt)]); return ia(sis, JSON.parse(txt)) } } }
const TK = 'apify_api_' + 'x'.repeat(30)

function apify(o) { // Apify de mentira: conta o que foi pedido e gasto
  const s = Object.assign({ usado: 0, runs: [], status: 'SUCCEEDED', maps: 6, perfis: 12 }, o)
  s.send = (q) => {
    const c = q.url.replace('https://api.apify.com/v2/', ''), ok = (json) => ({ status: 200, json, texto: '' })
    if (!/^https:\/\/api\.apify\.com/.test(q.url)) { s.sites = (s.sites || 0) + 1; return { status: 200, json: null, texto: '<a href="https://instagram.com/neg' + q.url.match(/\d+/)[0] + '">ig</a>' } }
    assert.strictEqual(q.headers.Authorization, 'Bearer ' + TK); assert.ok(!q.url.includes(TK), 'a chave não pode ir no endereço')
    if (s.http) return { status: s.http, json: {}, texto: '' }
    if (c === 'users/me/limits') return ok({ data: { monthlyUsageCycle: { endAt: '2027-01-14T23:59:59.999Z' }, limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: s.usado } } })
    if (/^acts\//.test(c)) { const r = { id: 'run' + s.runs.length, ator: c.split('/')[1], teto: Number(c.match(/maxTotalChargeUsd=([\d.]+)/)[1]), e: JSON.parse(q.body) }; s.runs.push(r); return { status: 201, json: { data: { id: r.id, defaultDatasetId: r.id } }, texto: '' } }
    const r = s.runs[Number((c.match(/run(\d+)/) || [])[1])]
    if (/^actor-runs\//.test(c)) { if (s.status === 'SUCCEEDED') s.usado += 0.05; return ok({ data: { status: s.status, defaultDatasetId: r.id, usageTotalUsd: 0.05 } }) }
    if (s.status !== 'SUCCEEDED') return ok([])
    if (/google-places/.test(r.ator)) return ok(Array.from({ length: s.maps }, (_, i) => ({ title: 'Negócio ' + (s.porNome ? r.e.searchStringsArray[0] + ' ' : '') + i, placeId: 'P' + (s.porNome ? r.e.searchStringsArray[0] : '') + i, phone: s.porNome ? '' : '(11) 90000-00' + (10 + i), categoryName: (s.cats || ['Oficina'])[i % (s.cats || [1]).length], website: i % 2 ? 'https://neg' + i + '.exemplo' : null, totalScore: 4.8, reviewsCount: 30, city: 'Cidade Teste', permanentlyClosed: i === 5 })))
    if (/search-scraper/.test(r.ator)) return ok([{ searchQuery: { term: r.e.queries.split('\n')[0] }, organicResults: Array.from({ length: s.perfis }, (_, i) => ({ url: 'https://www.instagram.com/perfil' + i + '/' })).concat((s.videos || []).map((h) => ({ url: 'https://www.instagram.com/reel/x' + h + '/', websiteTitle: 'Instagram · ' + h }))).concat([{ url: 'https://www.instagram.com/reel/AbC/' }, { url: 'https://outro.exemplo/x' }]) }])
    return ok(r.e.usernames.map((u) => ({ username: u, fullName: 'Studio ' + u, biography: (s.bios || {})[u] || 'Agende por direct', followersCount: 900, externalUrl: 'https://wa.me/55119' + String(10000000 + Number(u.replace(/\D/g, ''))), latestPosts: [{ shortCode: 'Dhfs3UKpSx3' }] })))
  }
  return s
}
const t0 = new Date('2026-12-30T12:00:00Z')
function cenario(meta, fontes, filtros) {
  const app = fakeApp()
  const emp = new Record({ name: 'empresas' }); emp.set('nome', 'abertodigital'); app.save(emp)
  const p = new Record({ name: 'busca_perfis' }); p.set('empresa', emp.id); p.set('modo', 'auto'); p.set('ativo', true)
  p.set('perfil', B.normalizaPerfil({ ramos: ['salão'], cidades: ['Cidade Teste'], meta, filtros, fontes: Object.assign({ servidor: true }, fontes) }).perfil); app.save(p)
  const k = new Record({ name: 'busca_servidor' }); k.set('chave', 'config'); k.set('dados', { token: TK }); app.save(k)
  chat.length = 0
  const c = { app, emp, p, min: 0 }
  c.perfil = () => app.findRecordById('busca_perfis', p.id)
  c.tarefa = () => app.store.busca_tarefas[app.store.busca_tarefas.length - 1]
  c.passos = () => JSON.parse(c.tarefa().getString('passos'))
  c.roda = (http, dia) => { const base = new Date(t0.getTime() + (dia || 0) * 86400000); B.rodaPerfil(app, c.perfil(), { agora: base, manual: true }); let i = 0; for (; i < 40; i++) if (V.trabalha(app, { agora: new Date(base.getTime() + i * 60000), http }).length) break; assert.ok(i < 40, 'a busca não terminou'); return i }
  return c
}
let n = 0
const t = (nome, f) => { f(); n++; console.log('ok -', nome) }

t('Maps: bate a meta, guarda o que sobrou e no outro dia usa o estoque sem pagar de novo', () => {
  const c = cenario(3), h = apify(); c.roda(h)
  assert.strictEqual(c.tarefa().getString('estado'), 'concluida'); assert.strictEqual(B.novosHoje(c.perfil(), t0), 3)
  assert.strictEqual(h.runs.length, 1); assert.strictEqual(h.runs[0].e.locationQuery, 'Cidade Teste, Brasil')
  assert.strictEqual(c.app.store.contatos.length, 3); assert.match(chat[0][0], /terminou: 3 leads novos/); assert.match(chat[0][1], /^leads:2026-12-30-r\d+-$/)
  c.roda(h, 1); assert.strictEqual(h.runs.length, 1); assert.strictEqual(c.app.store.contatos.length, 5) // 6 lidos, 1 fechado
  assert.match(c.tarefa().getString('motivo'), /já foram lidos/)
})
t('Instagram: acha os perfis no Google, lê só o necessário e não relê quem já é contato', () => {
  const c = cenario(4, { instagram: true }, { temInsta: true }), h = apify({ maps: 0 })
  const ja = new Record({ name: 'contatos' }); ja.set('empresa', c.emp.id); ja.set('dados', { usuario: '@perfil0', nome: 'Já existe' }); c.app.save(ja)
  c.roda(h)
  assert.deepStrictEqual(h.runs.map((r) => r.ator), ['apify~google-search-scraper', 'apify~instagram-profile-scraper'])
  assert.strictEqual(h.runs[1].e.usernames.length, 8); assert.ok(!h.runs[1].e.usernames.includes('perfil0')); assert.ok(h.runs[1].teto < 0.03)
  const d = JSON.parse(c.app.store.contatos[1].getString('dados')); assert.ok(d.lead.score >= 6, 'score ' + d.lead.score); assert.ok(d.tel)
  c.roda(h, 1); const lidos = h.runs.filter((r) => /instagram/.test(r.ator)).flatMap((r) => r.e.usernames); assert.strictEqual(new Set(lidos).size, lidos.length)
})
t('site do negócio completa o @ sem gastar cota', () => {
  const c = cenario(5), h = apify(); c.roda(h); assert.strictEqual(h.sites, 2)
  assert.ok(c.app.store.contatos.some((x) => /neg1/.test(x.getString('dados'))))
})
t('cota: sem saldo não começa leitura; com pouco saldo só lê perfis; sem saber o gasto, para', () => {
  let c = cenario(5, { instagram: true }), h = apify({ usado: 4.74 }); c.roda(h)
  assert.strictEqual(h.runs.length, 0); assert.match(c.tarefa().getString('motivo'), /limite deste mês.*acabou.*14\/01/); assert.strictEqual(c.tarefa().getString('estado'), 'concluida')
  c = cenario(5, { instagram: true }); h = apify({ usado: 4.4 }); c.roda(h); assert.strictEqual(h.runs.length, 0); assert.match(c.tarefa().getString('motivo'), /no fim/)
  c = cenario(5); h = apify({ usado: undefined }); h.usado = 'x'; c.roda(h); assert.strictEqual(h.runs.length, 0); assert.strictEqual(c.tarefa().getString('estado'), 'falhou')
})
t('todo o gasto pedido cabe no teto do mês', () => {
  const c = cenario(50, { instagram: true }), h = apify({ maps: 0, perfis: 300 })
  for (let d = 0; d < 15; d++) c.roda(h, d)
  assert.ok(h.usado <= V.TETO_MES + 0.05, 'gastou ' + h.usado)
})
t('chave recusada encerra na hora; queda do Apify tenta três vezes; leitura que falha não fica em laço', () => {
  let c = cenario(5), h = apify({ http: 401 }); assert.strictEqual(c.roda(h), 0); assert.match(c.tarefa().getString('motivo'), /chave .*foi recusada/); assert.match(chat[0][0], /parou/)
  c = cenario(5); h = apify({ http: 500 }); assert.strictEqual(c.roda(h), 2); assert.strictEqual(c.tarefa().getString('estado'), 'falhou')
  c = cenario(5); h = apify({ status: 'FAILED' }); c.roda(h); assert.strictEqual(h.runs.length, 1); assert.match(c.tarefa().getString('motivo'), /falhou hoje/)
})
t('só a abertodigital; a extensão não pega tarefa do servidor; a chave nunca volta', () => {
  const c = cenario(5), h = apify(); B.rodaPerfil(c.app, c.perfil(), { agora: t0 })
  assert.strictEqual(c.passos().onde, 'servidor'); assert.strictEqual(X.proximaTarefa(c.app, { getString: () => c.emp.id }, t0), null)
  assert.ok(!JSON.stringify(V.estado(c.app)).includes(TK)); assert.strictEqual(V.estado(c.app).chave, true)
  assert.throws(() => V.salvaChave(c.app, 'qualquer', h, t0), /não parece a chave certa/)
  const e = c.app.findRecordById('empresas', c.emp.id); e.set('nome', 'Salão X'); e.set('perfil', { leadsPlus: true }); c.app.save(e)
  assert.strictEqual(B.planoLeads(c.app, c.emp.id).servidor, false); V.trabalha(c.app, { agora: t0, http: h }); assert.strictEqual(h.runs.length, 0); assert.strictEqual(c.tarefa().getString('estado'), 'falhou')
})
t('Novos Leads: Personalizado inclui 700, Completo só com o módulo (300), Start não tem; extras somam no mês', () => {
  const c = cenario(5), mes = B.mesBR(new Date())
  const muda = (nome, plano, perfil) => { const e = c.app.findRecordById('empresas', c.emp.id); e.set('nome', nome); e.set('plano', plano); e.set('perfil', perfil); c.app.save(e); return B.planoLeads(c.app, c.emp.id) }
  let p = muda('Salão X', 'Completo', {}); assert.strictEqual(p.servidor, true); assert.strictEqual(p.plus, true); assert.strictEqual(p.teto, 700); assert.strictEqual(p.franquia, 700)
  p = muda('Salão X', 'Presença', {}); assert.strictEqual(p.servidor, false); assert.strictEqual(p.plus, false)
  p = muda('Salão X', 'Presença', { leadsNovos: true }); assert.strictEqual(p.servidor, true); assert.strictEqual(p.teto, 300)
  p = muda('Salão X', 'Presença', { leadsNovos: true, leadsExtra: { [mes]: 100 } }); assert.strictEqual(p.teto, 400); assert.strictEqual(p.extra, 100)
  p = muda('Salão X', 'Presença', { leadsNovos: true, leadsFranquia: 500 }); assert.strictEqual(p.teto, 500)
  p = muda('Salão X', 'Start', { leadsNovos: true }); assert.strictEqual(p.servidor, false)
  muda('Salão X', 'Presença', { leadsNovos: true, leadsExtra: { [mes]: 100 } }); const l = B.linhaAdmin(c.app, c.app.findRecordById('empresas', c.emp.id))
  assert.deepStrictEqual([l.plano, l.servidor, l.franquia, l.extra, l.teto, l.usado], ['Presença', true, 300, 100, 400, 0])
})
const chrome = (c, uso) => { const x = new Record({ name: 'busca_extensoes' }); x.set('empresa', c.emp.id); x.set('ativo', true); x.set('ultimo_uso', uso.toISOString()); c.app.save(x); return x }
t('limite do Apify antes da meta: o Chrome continua, e cada um tem o seu placar', () => {
  const c = cenario(8), h = apify({ usado: 4.15 }), x = chrome(c, t0); c.roda(h) // uma leitura do Maps cabe; a do fim não
  c.app.store.busca_servidor.forEach((r) => { if (/^mem/.test(r.getString('chave'))) { const m = JSON.parse(r.getString('dados')); assert.strictEqual(m.dia.lidos, 6) } })
  assert.strictEqual(c.passos().onde, 'servidor') // leu tudo que havia: não foi limite, então não passa
  const d = cenario(8), h2 = apify({ usado: 4.15 }); chrome(d, t0)
  const pf = d.perfil(); pf.set('perfil', Object.assign(JSON.parse(pf.getString('perfil')), { ramos: ['salão', 'barbearia'] })); d.app.save(pf); d.roda(h2)
  assert.strictEqual(d.tarefa().getString('estado'), 'pendente'); let q = d.passos()
  assert.strictEqual(q.onde, 'navegador'); assert.deepStrictEqual(q.por, { servidor: { novos: 5, lidos: 6 } }); assert.strictEqual(q.meta, 3); assert.match(chat[0][0], /automática chegou ao limite.*5 leads novos.*continua agora pelo seu Chrome/)
  const ext = { getString: () => d.emp.id }, a = new Date(t0.getTime() + 600000), tf = X.proximaTarefa(d.app, ext, a); assert.strictEqual(tf.passos.meta, 3)
  X.registraProgresso(d.app, ext, tf.id, { texto: 'x', lidos: 7 }, a)
  const r = X.recebeResultado(d.app, ext, tf.id, { candidatos: [1, 2].map((i) => ({ empresa: 'Do Chrome ' + i, tel: '(11) 95555-000' + i, chave: 'c' + i })), continua: 'ja' }, a); assert.ok(r.continua)
  q = d.passos(); assert.deepStrictEqual(q.por, { servidor: { novos: 5, lidos: 6 }, navegador: { novos: 2, lidos: 7 } }); assert.strictEqual(q.onde, 'navegador')
  B.ajustaTarefa(d.app, d.perfil(), JSON.parse(d.perfil().getString('perfil')), a); assert.strictEqual(d.passos().onde, 'navegador') // editar não devolve ao servidor sem cota
  V.trabalha(d.app, { agora: new Date(t0.getTime() + 86400000), http: h2 }); assert.strictEqual(d.tarefa().getString('estado'), 'concluida') // o dia virou
})
t('sem extensão conectada não passa; com o Chrome fechado pede para abrir; meta batida não passa', () => {
  let c = cenario(5), h = apify({ usado: 4.74 }); c.roda(h); assert.strictEqual(c.tarefa().getString('estado'), 'concluida')
  c = cenario(5); chrome(c, new Date(t0.getTime() - 3600000)); c.roda(apify({ usado: 4.74 })); assert.strictEqual(c.passos().onde, 'navegador'); assert.match(chat[0][0], /Abra o Chrome/)
  c = cenario(5); chrome(c, t0); c.roda(apify({ http: 402 })); assert.strictEqual(c.passos().onde, 'navegador')
  c = cenario(5); chrome(c, t0); c.roda(apify({ http: 401 })); assert.strictEqual(c.tarefa().getString('estado'), 'falhou')
  c = cenario(3); chrome(c, t0); c.roda(apify()); assert.strictEqual(c.tarefa().getString('estado'), 'concluida'); assert.deepStrictEqual(c.passos().por, { servidor: { novos: 3, lidos: 6 } })
})
const NOMES = { nomes: [{ ramo: 'salão', outros: ['cabeleireiro', 'Salão', 'barbearia'] }], ramos: ['manicure'], cidades: ['Cidade Vizinha', 'Cidade Teste'] }
t('ramo genérico: depois do nome escrito, segue sozinha com os outros nomes, um por dia, e avisa quando a lista acaba', () => {
  const c = cenario(30), h = apify({ porNome: true }); pedidos = []
  ia = (sis) => /outros nomes/.test(sis) ? NOMES : { fora: [] }
  const ver = () => V.lista(c.app, c.p.id, JSON.parse(c.perfil().getString('perfil')))
  c.roda(h); assert.deepStrictEqual(h.runs.map((r) => [r.e.searchStringsArray[0], r.e.maxCrawledPlacesPerSearch]), [['salão', 100], ['cabeleireiro', 60]])
  assert.match(c.tarefa().getString('motivo'), /Na próxima vez.*barbearia/); assert.strictEqual(ver(), null)
  c.roda(h, 1); assert.deepStrictEqual(h.runs.map((r) => r.e.searchStringsArray[0]), ['salão', 'cabeleireiro', 'barbearia'])
  assert.deepStrictEqual(ver(), { estado: 'acabou', ramos: ['manicure'], cidades: ['Cidade Vizinha'] }); assert.match(chat[1][0], /A lista desta busca acabou/)
  c.roda(h, 2); assert.strictEqual(h.runs.length, 3); assert.match(c.tarefa().getString('motivo'), /já foram lidos/)
  assert.strictEqual(pedidos.filter((x) => /outros nomes/.test(x[0])).length, 1) // uma chamada só
  const pf = c.perfil(), p = JSON.parse(pf.getString('perfil')); p.cidades.push('Cidade Vizinha'); pf.set('perfil', p); c.app.save(pf) // um toque na sugestão
  assert.strictEqual(ver(), null); ia = (sis) => /outros nomes/.test(sis) ? { nomes: [{ ramo: 'salão', outros: ['outro nome'] }], ramos: [], cidades: [] } : { fora: [] }
  c.roda(h, 3); assert.strictEqual(h.runs[3].e.locationQuery, 'Cidade Vizinha, Brasil'); assert.strictEqual(h.runs[4].e.searchStringsArray[0], 'cabeleireiro') // os nomes não mudam
  ia = null
})
t('incluir cidade guarda o estoque já pago; trocar o ramo descarta', () => {
  const c = cenario(2), h = apify(), mem = () => JSON.parse(c.app.store.busca_servidor.filter((r) => /^mem/.test(r.getString('chave')))[0].getString('dados')); c.roda(h); assert.strictEqual(mem().est.length, 3)
  const muda = (f) => { const pf = c.perfil(), p = JSON.parse(pf.getString('perfil')); f(p); pf.set('perfil', p); c.app.save(pf) }
  muda((p) => p.cidades.push('Cidade Vizinha')); c.roda(h, 1); assert.strictEqual(h.runs.length, 1); assert.strictEqual(mem().est.length, 1)
  muda((p) => { p.ramos = ['oficina'] }); c.roda(h, 2); assert.strictEqual(h.runs[1].e.searchStringsArray[0], 'oficina')
})
t('categoria de outro ramo fica de fora e é conferida uma vez; sem IA nada é descartado', () => {
  ia = (sis, d) => /outros nomes/.test(sis) ? null : { fora: d.lista.map((x, i) => /Lava/.test(x) ? i + 1 : 0).filter(Boolean) }; pedidos = []
  let c = cenario(10), h = apify({ cats: ['Salão de Beleza', 'Lava-rápido'] }); c.roda(h); assert.strictEqual(B.novosHoje(c.perfil(), t0), 3) // 0, 2 e 4 são salões
  assert.strictEqual(pedidos.filter((x) => /CLARAMENTE/.test(x[0])).length, 1)
  ia = null; c = cenario(10); c.roda(apify({ cats: ['Salão de Beleza', 'Lava-rápido'] })); assert.strictEqual(B.novosHoje(c.perfil(), t0), 5)
})
t('dono do vídeo só entra se o perfil combinar', () => {
  const o = { maps: 0, perfis: 2, videos: ['studio77', 'noticias88'], bios: { studio77: 'Salão em Cidade Teste', noticias88: 'Notícias da região' } }
  ia = null; let c = cenario(10, { instagram: true }, { temInsta: true }), h = apify(o); c.roda(h)
  const nomes = () => c.app.store.contatos.map((x) => JSON.parse(x.getString('dados')).usuario).join(' ')
  assert.deepStrictEqual(h.runs[1].e.usernames, ['perfil0', 'perfil1', 'studio77', 'noticias88']); assert.match(nomes(), /studio77/); assert.ok(!/noticias88/.test(nomes()))
  ia = (sis) => /vídeos/.test(sis) ? { dentro: [] } : null; c = cenario(10, { instagram: true }, { temInsta: true }); c.roda(apify(o)); assert.ok(!/studio77/.test(nomes())); assert.match(nomes(), /perfil1/); ia = null
})
t('o aviso de fim diz qual busca terminou e sai mesmo se algo falhar depois da entrega', () => {
  const c = cenario(3), h = apify(), pf = c.perfil(); pf.set('nome', 'Oficinas Teste'); pf.set('modo', 'manual'); c.app.save(pf); c.roda(h)
  assert.match(chat[0][0], /^A busca "Oficinas Teste" de hoje terminou: 3 leads novos, esperando a sua aprovação/); assert.strictEqual(chat[0][1], 'tela:buscaleads')
  const d = cenario(3), salva = d.app.save
  d.app.save = (r) => { if (/^mem/.test(r.getString('chave')) && d.app.store.busca_lotes) throw new Error('disco cheio'); return salva(r) }
  d.roda(apify()); assert.strictEqual(chat.length, 1); assert.match(chat[0][0], /terminou: 3 leads novos/)
})
t('país da pesquisa e perfis válidos', () => {
  assert.strictEqual(V.pais('Arujá'), 'br'); assert.strictEqual(V.pais('Belém, PA'), 'br'); assert.strictEqual(V.pais('Newark, NJ'), 'us')
  assert.deepStrictEqual(V.arrobas({ organicResults: [{ url: 'https://www.instagram.com/Studio.Um/?hl=pt' }, { url: 'https://www.instagram.com/p/abc/' }, { url: 'https://instagram.com/studio_dois/reel/x' }] }), ['studio.um', 'studio_dois'])
})
console.log(n + ' testes passaram')
