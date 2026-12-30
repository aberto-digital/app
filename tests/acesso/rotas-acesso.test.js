// Quem pode chamar as rotas só da agência e quem passa na chave de sincronização
// (infra/pocketbase/pb_hooks: convites.pb.js, equipe.pb.js, leads_auditoria.pb.js, site_metricas.pb.js,
// busca_ext.pb.js, busca_leads.pb.js). Fixa a regra de hoje: agência = empresa de nome exatamente
// "abertodigital" e papel diferente de "equipe". Os handlers são capturados pelo routerAdd falso.
// Rodar: node tests/acesso/rotas-acesso.test.js
const assert = require('assert')
const path = require('path')
const { Rec, criaApp, ambiente } = require('../_comum/app-falso.js')
ambiente()
global.UnauthorizedError = class extends Error {}
global.$apis = { requireAuth: () => 'auth', bodyLimit: () => 'limite' }
const rotas = {}
global.cronAdd = () => {}; global.onRecordAfterUpdateSuccess = () => {}; global.onRecordAfterCreateSuccess = () => {}; global.onBootstrap = () => {}
global.routerAdd = (metodo, caminho, handler) => { rotas[metodo + ' ' + caminho] = handler }
;['convites', 'equipe', 'leads_auditoria', 'site_metricas', 'busca_ext', 'busca_leads'].forEach((m) => require(path.join(global.__hooks, m + '.pb.js')))

let n = 0, falhas = 0
function t(nome, fn) { try { fn(); n++; console.log('ok -', nome) } catch (e) { falhas++; console.log('FALHOU -', nome, '\n  ', e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n   ') : e) } }

const CHAVE = 'chave-de-sincronizacao-com-24+-caracteres'
const app = criaApp({
  empresas: [{ id: 'E1', nome: 'abertodigital' }, { id: 'E2', nome: 'Cliente X' }, { id: 'E3', nome: 'Abertodigital' }, { id: 'E4', nome: ' abertodigital ' }],
  leads_sync: [{ id: 'ls', chave: CHAVE }],
  busca_extensoes: [], contatos: [], configuracoes: [],
})
global.$app = app
const usuario = (empresa, papel) => new Rec({ id: 'u-' + empresa + papel, empresa, papel, email: 'x@y.z' })
const chamadores = {
  'dono da agência': [usuario('E1', 'dono'), true],
  'administrador da agência': [usuario('E1', 'admin'), true],
  'equipe da agência': [usuario('E1', 'equipe'), false],
  'dono de cliente': [usuario('E2', 'dono'), false],
  'dono de empresa "Abertodigital" (maiúscula)': [usuario('E3', 'dono'), false],
  'dono de empresa " abertodigital " (com espaços)': [usuario('E4', 'dono'), false],
  'dono de empresa que não existe mais': [usuario('E9', 'dono'), false],
}
function pedido(auth, extra) {
  const corpo = (extra && extra.corpo) || {}
  return Object.assign({
    auth, app,
    request: { url: { query: () => ({ get: () => '' }) }, header: { get: (k) => (extra && extra.cabecalhos && extra.cabecalhos[k]) || '' } },
    requestInfo: () => ({ body: corpo, query: {} }),
    json: (c, b) => ({ status: c, corpo: b }), string: (c, b) => ({ status: c, corpo: b }), realIP: () => '1.1.1.1',
  }, {})
}
// true = bloqueou com ForbiddenError; false = passou da porta (devolveu algo ou falhou adiante por outro motivo)
function bloqueou(rota, e) {
  try { rotas[rota](e); return false } catch (err) { return err instanceof ForbiddenError }
}

const SO_AGENCIA = [
  'GET /api/abertocore/admin/empresas', 'POST /api/abertocore/admin/empresa', 'POST /api/abertocore/admin/plano', 'POST /api/abertocore/admin/acesso',
  'GET /api/abertocore/admin/agenda-marca', 'POST /api/abertocore/admin/agenda-marca',
  'GET /api/abertocore/admin/ia-uso', 'POST /api/abertocore/admin/franquia', 'POST /api/abertocore/admin/ia-extra',
  'GET /api/abertocore/leads-auditoria', 'POST /api/abertocore/leads-auditoria/editar',
  'GET /api/abertocore/admin/site', 'POST /api/abertocore/admin/site',
  'GET /api/abertocore/busca/receitas/pendentes', 'POST /api/abertocore/busca/receitas/aprovar', 'POST /api/abertocore/busca/receitas/recusar',
  'POST /api/abertocore/busca/servidor/chave',
]

t('as 17 rotas só da agência existem', () => { SO_AGENCIA.forEach((r) => assert.strictEqual(typeof rotas[r], 'function', r)) })

Object.keys(chamadores).forEach((quem) => {
  t('rotas só da agência: ' + quem, () => {
    const [auth, passa] = chamadores[quem]
    SO_AGENCIA.forEach((r) => assert.strictEqual(bloqueou(r, pedido(auth)), !passa, r + ' para ' + quem))
  })
})

const COM_CHAVE = ['POST /api/abertocore/leads-auditoria/sync', 'POST /api/abertocore/leads-importar', 'GET /api/abertocore/leads-status', 'GET /api/abertocore/leads-edicoes', 'POST /api/abertocore/leads-fila']
t('as 5 rotas da planilha existem', () => { COM_CHAVE.forEach((r) => assert.strictEqual(typeof rotas[r], 'function', r)) })
t('rotas da planilha: sem a chave, chave errada ou chave com um caractere a mais são bloqueadas', () => {
  COM_CHAVE.forEach((r) => {
    assert.strictEqual(bloqueou(r, pedido(null)), true, r + ' sem chave')
    assert.strictEqual(bloqueou(r, pedido(null, { cabecalhos: { 'X-Sync-Key': 'outra-chave-qualquer-bem-comprida-123' } })), true, r + ' errada')
    assert.strictEqual(bloqueou(r, pedido(null, { cabecalhos: { 'X-Sync-Key': CHAVE + 'x' } })), true, r + ' quase certa')
  })
})
t('rotas da planilha: com a chave certa passam da porta', () => {
  COM_CHAVE.forEach((r) => assert.strictEqual(bloqueou(r, pedido(null, { cabecalhos: { 'X-Sync-Key': CHAVE } })), false, r))
})
t('rotas da planilha: chave curta (menos de 24 caracteres) cadastrada no servidor nunca vale', () => {
  const curta = criaApp({ leads_sync: [{ id: 'ls', chave: 'curta' }] })
  COM_CHAVE.forEach((r) => assert.strictEqual(bloqueou(r, Object.assign(pedido(null, { cabecalhos: { 'X-Sync-Key': 'curta' } }), { app: curta })), true, r))
})
t('rotas da planilha: servidor sem chave cadastrada bloqueia tudo', () => {
  const sem = criaApp({ leads_sync: [] })
  COM_CHAVE.forEach((r) => assert.strictEqual(bloqueou(r, Object.assign(pedido(null, { cabecalhos: { 'X-Sync-Key': CHAVE } }), { app: sem })), true, r))
})

console.log('\n' + n + ' testes passaram' + (falhas ? ', ' + falhas + ' falharam' : ''))
if (falhas) process.exitCode = 1
