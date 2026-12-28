// Score, fatos e preparo (oportunidade + primeira mensagem) dos leads da busca. Dados inventados; IA e banco falsos.
// Rodar: node tests/busca-leads/score.test.js
const path = require('path'), assert = require('assert')
global.__hooks = path.resolve(__dirname, '../../infra/pocketbase/pb_hooks')
global.$os = { getenv: () => '' }
const S = require(path.join(__hooks, 'busca_score.js')), P = require(path.join(__hooks, 'busca_preparo.js'))
const agora = new Date('2026-12-28T15:00:00Z')
const t = (nome, f) => { f(); console.log('ok -', nome) }
const nota = (c) => S.pontua(S.completa(c, agora), agora)

t('links: desembrulha o do Instagram e separa site de mensagem, agenda e terceiros', () => {
  assert.strictEqual(S.limpaLink('https://l.instagram.com/?u=http%3A%2F%2Fexemplo.test%2Fpagina%3Futm_source%3Dig%26fbclid%3DAAA&e=BBB'), 'http://exemplo.test/pagina')
  assert.strictEqual(S.tipoLink('https://l.instagram.com/?u=https%3A%2F%2Fwa.me%2F5511900000001'), 'mensagem')
  assert.strictEqual(S.tipoLink('https://linktr.ee/teste'), 'terceiro'); assert.strictEqual(S.tipoLink('https://booksy.com/teste'), 'agenda')
  assert.strictEqual(S.tipoLink('https://salaoteste.test'), 'site'); assert.strictEqual(S.tipoLink(''), '')
})
t('completa: telefone sai do link do WhatsApp ou da bio; link de terceiros não vira site', () => {
  const c = S.completa({ empresa: 'X', whats: 'https://l.instagram.com/?u=https%3A%2F%2Fwa.me%2F5511900000001', link: 'https://linktr.ee/x' }, agora)
  assert.strictEqual(c.tel, '11900000001'); assert.ok(!c.site); assert.strictEqual(c.link, 'https://linktr.ee/x')
  assert.strictEqual(S.completa({ bio: 'Agende: (11) 90000-0002 Centro' }, agora).tel, '(11) 90000-0002')
  assert.strictEqual(S.completa({ site: 'https://www.instagram.com/salaox/' }, agora).ig, 'salaox')
})
t('data do post sai do código; fixado antigo não esconde o recente', () => {
  assert.strictEqual(S.ultimoPost('Dg_SXYsNZJ_ Dhfs3UKpSx3 DhT0n6HyBaj', agora), '2026-12-28')
  assert.strictEqual(S.ultimoPost('lixo ???????????', agora), '')
})
t('score: regras combinadas, com o motivo', () => {
  const r = nota({ fonte: 'Instagram (navegador)', bio: 'Unhas em gel. Agendamento por direct', seguidores: '900', posts: 'Dhfs3UKpSx3', link: 'https://wa.me/5511900000001' })
  assert.strictEqual(r.score, 8); assert.ok(/sem site próprio/.test(r.motivo) && /30 dias/.test(r.motivo) && /telefone/.test(r.motivo))
  assert.strictEqual(nota({ fonte: 'Google Maps (navegador)', nota: '4,8', avaliacoes: '120', tel: '(11) 90000-0001' }).score, 6)
  assert.strictEqual(nota({ fonte: 'Google Maps (navegador)', nota: '4,8', avaliacoes: '1.200', site: 'https://salao.test' }).score, 2)
  assert.strictEqual(nota({ fonte: 'Google Maps (navegador)', nota: '5,0', avaliacoes: '3', site: 'https://salao.test' }).score, 0)
})
t('score: o que não foi lido não conta como ausência', () => {
  assert.strictEqual(nota({ fonte: 'Instagram (navegador)', empresa: 'X' }).score, null)
})
t('oportunidade com número que não está nos fatos é descartada', () => {
  assert.ok(P.numerosConferem('4,8 no Google com 120 avaliações', 'Nota no Google: 4,8 com 120 avaliações'))
  assert.ok(!P.numerosConferem('5,0 no Google', 'Nota no Google: 4,8 com 120 avaliações'))
})

function cenario(o) {
  o = o || {}
  const recs = (o.leads || []).map((d, i) => { const v = { empresa: 'E1', dados: JSON.stringify(Object.assign({ status: 'prospeccao', canal: 'Instagram', msgs: [{ de: 'sis', txt: 'x' }] }, d)) }; return { id: 'c' + i, getString: (k) => v[k] || '', set: (k, x) => { v[k] = JSON.stringify(x) }, d: () => JSON.parse(v.dados) } })
  const app = { findRecordsByFilter: () => recs.filter((r) => /"preparar":true/.test(r.getString('dados'))), findRecordById: (c, id) => recs.find((r) => r.id === id), save: () => {}, logger: () => ({ warn: () => {}, info: () => {} }) }
  const cham = []
  const dep = {
    ia: { cfgDaEmpresa: () => ({ getString: () => 'k' }), contextoEmpresa: () => ({ nome: 'Empresa Teste', base: 'Sites e agenda online' }), iaPausada: () => !!o.pausada, assistir: (a, c, r) => { if (o.erroMsg) throw new Error('x'); return 'Oi, ' + r.d().negocio }, chama: (a, c, tipo, sis, txt) => { cham.push(txt); if (o.erroIa) throw new Error('fora do ar'); return { itens: [{ n: 1, oportunidade: o.frase || '4,8 no Google com 120 avaliações, mas sem site.' }] } } },
    atende: { recursoLigado: () => true, cfgAtendimento: () => o.at || {} }, busca: { planoLeads: () => ({ plus: o.plus !== false }) },
  }
  return { recs, cham, roda: () => P.prepara(app, dep) }
}
const novo = (l, x) => Object.assign({ negocio: 'Salão Teste', lead: Object.assign({ preparar: true, score: 6, ramo: 'salão', cidade: 'Cidade Teste', fonte: 'Google Maps (navegador)', notaGoogle: '4,8', avalGoogle: '120' }, l) }, x)
t('preparo: escreve oportunidade e mensagem uma vez só', () => {
  const c = cenario({ leads: [novo()] }), r = c.roda(), d = c.recs[0].d()
  assert.deepStrictEqual(r, { oportunidades: 1, mensagens: 1 }); assert.ok(/120 avaliações/.test(d.lead.oportunidade)); assert.strictEqual(d.rascunho.txt, 'Oi, Salão Teste'); assert.strictEqual(d.rascunho.n, 0); assert.ok(!d.lead.preparar)
  assert.ok(/Não divulga nenhum site/.test(c.cham[0])); c.roda(); assert.strictEqual(c.cham.length, 1)
})
t('preparo: não escreve para quem já foi abordado, com mensagens desligadas ou abaixo do score mínimo', () => {
  const m = (at, x) => { const c = cenario({ leads: [novo({}, x)], at }); c.roda(); return c.recs[0].d() }
  assert.ok(!m({}, { msgs: [{ de: 'eq', txt: 'oi' }] }).rascunho); assert.ok(!m({}, { abordado: true }).rascunho); assert.ok(!m({ rascAuto: false }).rascunho); assert.ok(!m({ rascScore: 8 }).rascunho); assert.ok(m({ rascScore: 6 }).rascunho)
  assert.strictEqual(m({}, { rascunho: { txt: 'minha', n: 0, ts: 1 } }).rascunho.txt, 'minha')
})
t('preparo: IA fora do ar tenta de novo e desiste na terceira; sem plus ou com franquia esgotada nada é gasto', () => {
  const c = cenario({ leads: [novo()], erroIa: true }); c.roda(); c.roda(); assert.strictEqual(c.recs[0].d().lead.preparar, true); c.roda(); assert.ok(!c.recs[0].d().lead.preparar)
  const s = cenario({ leads: [novo()], plus: false }); s.roda(); assert.strictEqual(s.cham.length, 0); assert.ok(s.recs[0].d().lead.preparar)
  const p = cenario({ leads: [novo()], pausada: true }); p.roda(); assert.strictEqual(p.cham.length, 0); assert.ok(p.recs[0].d().lead.preparar)
})
t('preparo: frase com número inventado não é salva, e a mensagem sai mesmo assim', () => {
  const c = cenario({ leads: [novo()], frase: 'Nota 5,0 no Google.' }); c.roda(); assert.ok(!c.recs[0].d().lead.oportunidade); assert.ok(c.recs[0].d().rascunho)
})
