// Testes da busca diária de leads (infra/pocketbase/pb_hooks/busca_leads.js).
// Rodar: node tests/busca-leads/busca-leads.test.js
const path = require('path')
const assert = require('assert')
global.__hooks = path.resolve(__dirname, '../../infra/pocketbase/pb_hooks')
const ENV = { ABERTOCORE_PLACES_KEY: 'k', ABERTOCORE_APIFY_ACTOR: '', ABERTOCORE_APIFY_TOKEN: '' }
global.$os = { getenv: (k) => ENV[k] || '' }

class Record {
  constructor(col) { this.col = col && col.name; this.v = {}; this.id = 'id' + Math.random().toString(36).slice(2, 8) }
  set(k, x) { this.v[k] = (x && typeof x === 'object') ? JSON.stringify(x) : x }
  getString(k) { return this.v[k] == null ? '' : String(this.v[k]) }
  getInt(k) { return parseInt(this.v[k], 10) || 0 }
  getBool(k) { return !!this.v[k] }
}
global.Record = Record
function fakeApp(empresaPerfil) {
  const store = { contatos: [], busca_lotes: [], busca_perfis: [] }
  const emp = new Record({ name: 'empresas' }); emp.set('nome', 'Salão X'); emp.set('perfil', empresaPerfil || { leadsPlus: true, leadsTeto: 100 })
  return {
    store, emp,
    findRecordById: (c, id) => { if (c === 'empresas') return emp; throw new Error('nf') },
    findRecordsByFilter: (c, f, o, l, off, params) => store[c].filter((r) => c === 'busca_lotes' ? (r.getString('empresa') === params.e && r.getString('dia').indexOf(params.m || '') >= 0) : r.getString('empresa') === params.e),
    findFirstRecordByFilter: () => { throw new Error('nf') },
    findCollectionByNameOrId: (n) => ({ name: n }),
    save: (r) => { if (store[r.col] && store[r.col].indexOf(r) < 0) store[r.col].push(r) },
  }
}
function contato(app, o) {
  const r = new Record({ name: 'contatos' }); r.set('empresa', 'E1'); r.set('local_id', o.id); r.set('telefone', o.tel || '')
  r.set('dados', { id: o.id, nome: o.nome, negocio: o.nome, tel: o.tel || '', usuario: o.ig || '', lead: o.lead || {} }); app.store.contatos.push(r); return r
}
const B = require(path.join(global.__hooks, 'busca_leads.js'))
let n = 0
const t = (nome, f) => { f(); n++; console.log('ok -', nome) }

t('normalizaPerfil exige ramo e cidade', () => {
  assert.strictEqual(B.normalizaPerfil({ cidades: ['Arujá'] }).ok, false)
  assert.strictEqual(B.normalizaPerfil({ ramos: ['salão'] }).ok, false)
  assert.strictEqual(B.normalizaPerfil({ ramos: 'salão, barbearia', cidades: 'Arujá' }).perfil.ramos.length, 2)
})
t('normalizaPerfil limita a meta a 50 e usa 10 por padrão', () => {
  assert.strictEqual(B.normalizaPerfil({ ramos: ['a'], cidades: ['b'], meta: 500 }).perfil.meta, 50)
  assert.strictEqual(B.normalizaPerfil({ ramos: ['a'], cidades: ['b'] }).perfil.meta, 10)
})
const perfilRec = (rec, ult, ativo) => { const r = new Record({ name: 'busca_perfis' }); r.set('ativo', ativo !== false); r.set('perfil', rec); r.set('ultima_exec', ult || ''); return r }
// 2026-12-23 11:00 UTC = 08:00 em Brasília (quarta-feira)
const quarta8h = new Date('2026-12-23T11:00:00Z')
t('devido: diária na hora combinada, e não duas vezes no mesmo dia', () => {
  const p = { recorr: { tipo: 'diaria', hora: 7 } }
  assert.strictEqual(B.devido(perfilRec(p), quarta8h), true)
  assert.strictEqual(B.devido(perfilRec(p, '2026-12-23'), quarta8h), false)
  assert.strictEqual(B.devido(perfilRec({ recorr: { tipo: 'diaria', hora: 9 } }), quarta8h), false)
  assert.strictEqual(B.devido(perfilRec(p, '', false), quarta8h), false)
})
t('devido: dias da semana e a cada N dias', () => {
  assert.strictEqual(B.devido(perfilRec({ recorr: { tipo: 'dias', dias: [1, 2, 4], hora: 7 } }), quarta8h), false) // quarta = 3
  assert.strictEqual(B.devido(perfilRec({ recorr: { tipo: 'dias', dias: [3], hora: 7 } }), quarta8h), true)
  assert.strictEqual(B.devido(perfilRec({ recorr: { tipo: 'cada', cada: 3, hora: 7 } }, '2026-12-21'), quarta8h), false)
  assert.strictEqual(B.devido(perfilRec({ recorr: { tipo: 'cada', cada: 3, hora: 7 } }, '2026-12-20'), quarta8h), true)
})
t('classifica: novo, existente, atualização e duplicata interna', () => {
  const app = fakeApp(); contato(app, { id: 1, nome: 'Studio Ana', tel: '(11) 99123-3627' }); contato(app, { id: 2, nome: 'Barbearia Zé', tel: '(11) 98888-1111', lead: { site: 'x.com' } })
  const ind = B.criaIndice(app, 'E1')
  const r = B.classifica(ind, [
    { empresa: 'Studio Ana', tel: '+55 11 99123-3627' },
    { empresa: 'Barbearia Zé', tel: '11988881111', site: 'x.com' },
    { empresa: 'Barbearia Zé', tel: '11988881111', email: 'ze@x.com' },
    { empresa: 'Lari Hair', tel: '11 97777-0000' },
    { empresa: 'Lari Hair', tel: '11 97777-0000' },
  ])
  assert.deepStrictEqual(r.map((x) => x.situacao), ['existente', 'atualizacao', 'novo'])
  assert.deepStrictEqual(r[1].mudou, ['email'])
})
t('aprovaItens: cria, atualiza só campos vazios e não duplica ao repetir', () => {
  const app = fakeApp(); const ex = contato(app, { id: 5, nome: 'Barbearia Zé', tel: '', lead: { site: 'antigo.com' } })
  const itens = [{ empresa: 'Barbearia Zé', tel: '(11) 98888-1111', site: 'novo.com', email: 'ze@x.com' }, { empresa: 'Lari Hair', tel: '(11) 97777-0000', ig: '@larihair', cidade: 'Arujá' }]
  assert.deepStrictEqual(B.aprovaItens(app, 'E1', itens), { criados: 1, atualizados: 1 })
  const d = JSON.parse(ex.getString('dados'))
  assert.strictEqual(d.tel, '(11) 98888-1111'); assert.strictEqual(d.lead.site, 'antigo.com'); assert.strictEqual(d.lead.email, 'ze@x.com')
  assert.strictEqual(app.store.contatos.length, 2)
  const novo = JSON.parse(app.store.contatos[1].getString('dados'))
  assert.strictEqual(novo.etapa, 'Novo contato'); assert.strictEqual(novo.usuario, 'larihair'); assert.strictEqual(novo.id, 6)
  assert.deepStrictEqual(B.aprovaItens(app, 'E1', itens), { criados: 0, atualizados: 0 })
  assert.strictEqual(app.store.contatos.length, 2)
})

// ---------- execução ----------
function lugares(ini, qtd, extra) { return Array.from({ length: qtd }, (_, i) => Object.assign({ id: 'p' + (ini + i), displayName: { text: 'Negócio ' + (ini + i) }, nationalPhoneNumber: '(11) 9' + String(1000 + ini + i).padStart(4, '0') + '-0000', formattedAddress: 'Rua A, 1 - Centro, Arujá - SP', rating: 4.5, userRatingCount: 10 }, extra || {})) }
function httpPlaces(paginas, log) {
  let i = 0
  return { send: (o) => {
    log && log.push(o.url)
    if (/places\.googleapis/.test(o.url)) { const pg = paginas[i++]; if (!pg) return { status: 200, json: {} }; if (pg === 'erro') return { status: 500, json: { error: { message: 'falhou' } } }; return { status: 200, json: { places: pg, nextPageToken: i < paginas.length ? 'tok' + i : undefined } } }
    return { status: 200, texto: '<a href="https://instagram.com/larihair">ig</a> contato@lari.com.br' }
  } }
}
const perfilBusca = (o) => Object.assign({ ramos: ['salão'], cidades: ['Arujá'], filtros: {}, meta: 25, recorr: { tipo: 'diaria', hora: 7 }, fontes: { places: true, apify: false } }, o || {})
const recPerfil = (app, p, modo) => { const r = perfilRec(p); r.set('empresa', 'E1'); r.set('modo', modo || 'manual'); r.id = 'perf1'; app.store.busca_perfis.push(r); return r }

t('rodaPerfil: pagina até bater a meta e grava um lote pendente', () => {
  const app = fakeApp(); const log = []
  const r = B.rodaPerfil(app, recPerfil(app, perfilBusca()), { http: httpPlaces([lugares(0, 20), lugares(20, 20), lugares(40, 20)], log) })
  assert.strictEqual(r.stats.novos, 25); assert.strictEqual(log.length, 2)
  assert.strictEqual(r.lote.getString('status'), 'pendente'); assert.strictEqual(app.store.contatos.length, 0)
})
t('rodaPerfil: filtros semSite e nota mínima', () => {
  const app = fakeApp()
  const p = lugares(0, 3, { websiteUri: 'https://x.com' }).concat(lugares(3, 2, { rating: 3.0 }), lugares(5, 2))
  const r = B.rodaPerfil(app, recPerfil(app, perfilBusca({ filtros: { semSite: true, notaMin: 4 } })), { http: httpPlaces([p]) })
  assert.strictEqual(r.stats.novos, 2)
})
t('rodaPerfil: erro de fonte não derruba e fica no lote', () => {
  const app = fakeApp()
  const r = B.rodaPerfil(app, recPerfil(app, perfilBusca()), { http: httpPlaces(['erro']) })
  assert.strictEqual(r.stats.novos, 0); assert.ok(/respondeu 500/.test(r.erros.join()))
})
t('rodaPerfil: sem chave do Places avisa', () => {
  const app = fakeApp()
  const r = B.rodaPerfil(app, recPerfil(app, perfilBusca()), { http: httpPlaces([]), chavePlaces: '' })
  assert.ok(/não está configurado/.test(r.erros.join()))
})
t('rodaPerfil: teto mensal reduz a meta', () => {
  const app = fakeApp({ leadsPlus: true, leadsTeto: 5 })
  const r = B.rodaPerfil(app, recPerfil(app, perfilBusca()), { http: httpPlaces([lugares(0, 20)]) })
  assert.strictEqual(r.stats.novos, 5); assert.ok(/reduzida para 5/.test(r.erros.join()))
  const r2 = B.rodaPerfil(app, recPerfil(app, perfilBusca()), { http: httpPlaces([lugares(30, 20)]) })
  assert.strictEqual(r2.stats.novos, 0); assert.ok(/teto/.test(r2.erros.join()))
})
t('rodaPerfil: modo auto entra direto na Prospecção; existentes e atualizações não duplicam', () => {
  const app = fakeApp(); contato(app, { id: 1, nome: 'Negócio 0', tel: '(11) 91000-0000' })
  const r = B.rodaPerfil(app, recPerfil(app, perfilBusca({ meta: 3 }), 'auto'), { http: httpPlaces([lugares(0, 4)]) })
  assert.strictEqual(r.lote.getString('status'), 'aprovado'); assert.strictEqual(r.stats.atualizados, 1)
  assert.strictEqual(app.store.contatos.length, 1 + 3)
})
t('aprovaLote: aprova alguns, e aprovar de novo não faz nada', () => {
  const app = fakeApp()
  const r = B.rodaPerfil(app, recPerfil(app, perfilBusca({ meta: 3 })), { http: httpPlaces([lugares(0, 3)]) })
  const ids = JSON.parse(r.lote.getString('itens')).map((c) => c.id)
  const a1 = B.aprovaLote(app, r.lote, [ids[0]]); assert.strictEqual(a1.criados, 1); assert.strictEqual(a1.atualizados, 0)
  assert.strictEqual(JSON.parse(app.store.contatos[0].getString('dados')).lead.rodada, a1.rodada) // o aviso de aprovação abre só estes
  assert.deepStrictEqual(B.aprovaLote(app, r.lote, ids), { criados: 0, atualizados: 0 })
  assert.strictEqual(app.store.contatos.length, 1)
})
t('enriquece: acha @ do Instagram e e-mail no site', () => {
  const c = B.enriquece({ empresa: 'Lari', site: 'https://lari.com.br' }, httpPlaces([]))
  assert.strictEqual(c.ig, 'larihair'); assert.strictEqual(c.email, 'contato@lari.com.br')
})
t('conversa: devolve perfil só quando ramo e cidade estão presentes', () => {
  const chama = (a, c, tipo, sis, txt) => ({ resposta: 'Montei.', perfil: { ramos: ['barbearia'], cidades: ['Arujá'], meta: 8, nome: 'Barbearias' } })
  const r = B.conversa(null, {}, [], 'quero barbearias em Arujá', chama)
  assert.strictEqual(r.perfil.meta, 8); assert.strictEqual(r.perfil.nome, 'Barbearias')
  const r2 = B.conversa(null, {}, [], 'oi', () => ({ resposta: 'Qual ramo?', perfil: null }))
  assert.strictEqual(r2.perfil, null); assert.strictEqual(r2.resposta, 'Qual ramo?')
  const r3 = B.conversa(null, {}, [], 'x', () => ({ resposta: 'ok', perfil: { ramos: ['a'] } }))
  assert.strictEqual(r3.perfil, null); assert.ok(/cidade/.test(r3.resposta))
})
t('amostra: devolve itens sem gravar lote nem marcar a execução', () => {
  const app = fakeApp(); const rec = recPerfil(app, perfilBusca({ meta: 5 }))
  const r = B.amostra(app, rec, httpPlaces([lugares(0, 20)]))
  assert.strictEqual(r.itens.length, 5); assert.strictEqual(app.store.busca_lotes.length, 0); assert.strictEqual(rec.getString('ultima_exec'), '')
})
console.log(n + ' testes passaram')
