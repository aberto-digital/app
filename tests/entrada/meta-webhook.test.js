// Testes de caracterização da entrada do Instagram e do Messenger
// (infra/pocketbase/pb_hooks/meta.js: processaWebhook). Fixam o comportamento de hoje, inclusive a
// cadência de retorno de 3, 4 e 7 dias úteis para DM mandada direto no app do Instagram.
// Rodar: node tests/entrada/meta-webhook.test.js
const assert = require('assert')
const { Rec, criaApp, ambiente, diaUtil } = require('../_comum/app-falso.js')
ambiente()
const hooks = global.__hooks
const M = require(hooks + '/meta.js')
const A = require(hooks + '/atende.js')
const F = require(hooks + '/fotos.js')
const iaChamadas = []
A.aguardaRajada = (app, emp, rec) => rec
A.decide = (app, emp, rec, canal) => { iaChamadas.push({ emp, id: rec.id, canal }); return null }
F.atualiza = () => {}

const PAGINA = 'IGPAGE', P1 = 'U10001', P2 = 'U20002'
let n = 0, falhas = 0, seq = 0
function t(nome, fn) { try { fn(); n++; console.log('ok -', nome) } catch (e) { falhas++; console.log('FALHOU -', nome, '\n  ', e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n   ') : e) } }

function novoApp(contatos) {
  iaChamadas.length = 0
  return criaApp({
    canais: [{ id: 'cn1', empresa: 'E', tipo: 'instagram', ig_id: PAGINA, page_id: 'PG', ativo: true, access_token: 'tok' }],
    contatos: contatos || [], configuracoes: [], automacoes: [],
  })
}
const dadosDe = (rec) => JSON.parse(rec.getString('dados'))
const ev = (de, quem, msg, extra) => Object.assign({ sender: { id: de }, recipient: { id: quem }, timestamp: Date.now() + (++seq), message: msg }, extra || {})
const entrada = (...evs) => ({ object: 'instagram', entry: [{ id: PAGINA, messaging: evs }] })
const doCliente = (pessoa, msg) => ev(pessoa, PAGINA, msg)
const nosso = (pessoa, msg) => ev(PAGINA, pessoa, Object.assign({ is_echo: true }, msg))
const contatoExistente = (o) => new Rec({ empresa: 'E', local_id: o.local_id || 1, social_id: 'ig:' + o.pessoa, nome: 'Studio X', dados: JSON.stringify(Object.assign({ id: o.local_id || 1, nome: 'Studio X', tipo: 'Lead', etapa: 'Novo contato', status: 'prospeccao', canal: 'Instagram', naoLidas: 0, msgs: [], social: 'ig:' + o.pessoa, usuario: 'studiox' }, o.dados || {})) }, 'contatos')

t('objeto desconhecido e conta sem canal não gravam nada', () => {
  const app = novoApp()
  assert.strictEqual(M.processaWebhook(app, { object: 'whatsapp_business_account', entry: [] }), 0)
  assert.strictEqual(M.processaWebhook(app, { object: 'instagram', entry: [{ id: 'OUTRA', messaging: [doCliente(P1, { mid: 'a1', text: 'oi' })] }] }), 0)
  assert.strictEqual(app.cols.contatos.length, 0)
  assert.ok(app.logs.some((l) => l[0] === 'warn'))
})

t('DM de uma pessoa nova cria o contato como Lead, com a mensagem e uma não lida', () => {
  const app = novoApp()
  assert.strictEqual(M.processaWebhook(app, entrada(doCliente(P1, { mid: 'm1', text: 'Oi, quanto custa?' }))), 1)
  assert.strictEqual(app.cols.contatos.length, 1)
  const rec = app.cols.contatos[0], d = dadosDe(rec)
  assert.strictEqual(rec.getInt('local_id'), 1)
  assert.strictEqual(rec.getString('social_id'), 'ig:' + P1)
  assert.strictEqual(rec.getString('empresa'), 'E')
  assert.strictEqual(d.tipo, 'Lead'); assert.strictEqual(d.etapa, 'Novo contato'); assert.strictEqual(d.canal, 'Instagram')
  assert.strictEqual(d.status, 'entrada'); assert.strictEqual(d.naoLidas, 1)
  assert.strictEqual(d.nome, 'Instagram 0001')
  assert.strictEqual(d.msgs.length, 1); assert.strictEqual(d.msgs[0].de, 'cli'); assert.strictEqual(d.msgs[0].txt, 'Oi, quanto custa?'); assert.strictEqual(d.msgs[0].wa, 'm1')
  assert.strictEqual(iaChamadas.length, 1); assert.strictEqual(iaChamadas[0].canal, 'Instagram')
})

t('o mesmo webhook entregue duas vezes não duplica a mensagem', () => {
  const app = novoApp()
  const corpo = entrada(doCliente(P1, { mid: 'm1', text: 'oi' }))
  assert.strictEqual(M.processaWebhook(app, corpo), 1)
  assert.strictEqual(M.processaWebhook(app, corpo), 0)
  assert.strictEqual(dadosDe(app.cols.contatos[0]).msgs.length, 1)
  assert.strictEqual(dadosDe(app.cols.contatos[0]).naoLidas, 1)
})

t('segunda mensagem soma não lidas; outra pessoa vira o próximo local_id', () => {
  const app = novoApp()
  M.processaWebhook(app, entrada(doCliente(P1, { mid: 'm1', text: 'oi' })))
  M.processaWebhook(app, entrada(doCliente(P1, { mid: 'm2', text: 'tem horário?' })))
  M.processaWebhook(app, entrada(doCliente(P2, { mid: 'm3', text: 'olá' })))
  assert.strictEqual(app.cols.contatos.length, 2)
  assert.strictEqual(dadosDe(app.cols.contatos[0]).naoLidas, 2)
  assert.strictEqual(dadosDe(app.cols.contatos[0]).msgs.length, 2)
  assert.deepStrictEqual(app.cols.contatos.map((r) => r.getInt('local_id')), [1, 2])
})

t('mensagem nossa feita direto no app do Instagram, para quem nunca escreveu, marca prospecção e não chama a IA', () => {
  const app = novoApp()
  assert.strictEqual(M.processaWebhook(app, entrada(nosso(P1, { mid: 'e1', text: 'Oi, vi seu perfil!' }))), 0)
  const d = dadosDe(app.cols.contatos[0])
  assert.strictEqual(d.prospeccao, true); assert.strictEqual(d.status, 'prospeccao')
  assert.strictEqual(d.msgs[0].de, 'eq'); assert.strictEqual(iaChamadas.length, 0)
})

t('eco de algo que o AbertoCore enviou é ignorado', () => {
  const app = novoApp([contatoExistente({ pessoa: P1 })])
  app.store().set('meta_out:e9', Date.now())
  M.processaWebhook(app, entrada(nosso(P1, { mid: 'e9', text: 'resposta da central' })))
  assert.strictEqual(dadosDe(app.cols.contatos[0]).msgs.length, 0)
})

t('cadência do lead de prospecção: DMs nossas agendam o retorno em 3, 4 e 7 dias úteis e depois limpam', () => {
  const lead = { lead: { insta: 'studiox' } }
  const app = novoApp([contatoExistente({ pessoa: P1, dados: lead })])
  const rec = app.cols.contatos[0]
  const manda = (mid, txt) => { const d = dadosDe(rec); d.followup = '2000-01-01'; rec.set('dados', d); M.processaWebhook(app, entrada(nosso(P1, { mid, text: txt }))); return dadosDe(rec) }
  assert.strictEqual(manda('e1', 'primeira DM').followup, diaUtil(3))
  assert.strictEqual(manda('e2', 'segunda DM').followup, diaUtil(4))
  assert.strictEqual(manda('e3', 'terceira DM').followup, diaUtil(7))
  assert.strictEqual(manda('e4', 'quarta DM').followup, null)
})

t('retorno futuro já combinado não é trocado pela DM nossa', () => {
  const futuro = diaUtil(10)
  const app = novoApp([contatoExistente({ pessoa: P1, dados: { lead: {}, followup: futuro } })])
  M.processaWebhook(app, entrada(nosso(P1, { mid: 'e1', text: 'oi' })))
  assert.strictEqual(dadosDe(app.cols.contatos[0]).followup, futuro)
})

t('quem optou por sair não ganha retorno agendado', () => {
  const app = novoApp([contatoExistente({ pessoa: P1, dados: { lead: {}, optout: true } })])
  M.processaWebhook(app, entrada(nosso(P1, { mid: 'e1', text: 'oi' })))
  assert.ok(!dadosDe(app.cols.contatos[0]).followup)
})

t('resposta do cliente tira o contato de esperando/prospecção e volta para a Entrada', () => {
  for (const status of ['esperando', 'prospeccao', 'finalizado']) {
    const app = novoApp([contatoExistente({ pessoa: P1, dados: { status } })])
    M.processaWebhook(app, entrada(doCliente(P1, { mid: 'c-' + status, text: 'quero sim' })))
    assert.strictEqual(dadosDe(app.cols.contatos[0]).status, 'entrada', status)
  }
})

t('telefone escrito na conversa fica salvo no contato, com aviso do sistema', () => {
  const app = novoApp([contatoExistente({ pessoa: P1 })])
  M.processaWebhook(app, entrada(doCliente(P1, { mid: 'c1', text: 'meu zap é (11) 98765-4321' })))
  const rec = app.cols.contatos[0], d = dadosDe(rec)
  assert.strictEqual(d.tel, '(11) 98765-4321'); assert.strictEqual(rec.getString('telefone'), '(11) 98765-4321')
  assert.ok(d.msgs.some((m) => m.de === 'sis' && /WhatsApp informado/.test(m.txt)))
})

t('anexos viram texto legível; sem mid ou apagada não entra', () => {
  const app = novoApp()
  M.processaWebhook(app, entrada(
    doCliente(P1, { mid: 'a1', attachments: [{ type: 'image', payload: { url: 'https://x/y.jpg' } }] }),
    doCliente(P1, { mid: 'a2', attachments: [{ type: 'story_mention', payload: {} }] }),
    doCliente(P1, { text: 'sem mid' }),
    doCliente(P1, { mid: 'a3', is_deleted: true })))
  const txt = dadosDe(app.cols.contatos[0]).msgs.map((m) => m.txt)
  assert.deepStrictEqual(txt, ['📷 Foto', 'Mencionou você no story'])
})

t('áudio guarda o link do arquivo na mensagem', () => {
  const app = novoApp()
  M.processaWebhook(app, entrada(doCliente(P1, { mid: 'au1', attachments: [{ type: 'audio', payload: { url: 'https://x/a.mp4' } }] })))
  const m = dadosDe(app.cols.contatos[0]).msgs[0]
  assert.strictEqual(m.txt, '🎤 Áudio'); assert.strictEqual(m.audio.url, 'https://x/a.mp4')
})

t('leitura marca como lidas as nossas mensagens até aquele horário', () => {
  const agora = Date.now()
  const msgs = [{ de: 'eq', txt: 'a', ts: agora - 5000, wa: 'x1', st: 'sent' }, { de: 'eq', txt: 'b', ts: agora + 5000, wa: 'x2', st: 'sent' }, { de: 'cli', txt: 'c', ts: agora - 4000, wa: 'x3' }]
  const app = novoApp([contatoExistente({ pessoa: P1, dados: { msgs } })])
  M.processaWebhook(app, entrada(ev(P1, PAGINA, undefined, { timestamp: agora, read: { watermark: agora } })))
  const r = dadosDe(app.cols.contatos[0]).msgs
  assert.strictEqual(r[0].st, 'read'); assert.strictEqual(r[1].st, 'sent'); assert.strictEqual(r[2].st, undefined)
})

t('reação do cliente fica na mensagem e some quando desfeita', () => {
  const app = novoApp([contatoExistente({ pessoa: P1, dados: { msgs: [{ de: 'eq', txt: 'a', ts: 1, wa: 'x1' }] } })])
  M.processaWebhook(app, entrada(ev(P1, PAGINA, undefined, { reaction: { mid: 'x1', action: 'react', emoji: '😍' } })))
  assert.strictEqual(dadosDe(app.cols.contatos[0]).msgs[0].reacaoCli, '😍')
  M.processaWebhook(app, entrada(ev(P1, PAGINA, undefined, { reaction: { mid: 'x1', action: 'unreact' } })))
  assert.strictEqual(dadosDe(app.cols.contatos[0]).msgs[0].reacaoCli, undefined)
})

t('o @ já existente em outro contato recebe a conversa, sem criar um segundo', () => {
  const existente = new Rec({ empresa: 'E', local_id: 7, nome: 'Studio X', dados: JSON.stringify({ id: 7, nome: 'Studio X', tipo: 'Lead', status: 'prospeccao', msgs: [], usuario: 'studiox' }) }, 'contatos')
  const app = novoApp([existente])
  // o perfil do Instagram revela o @ studiox
  global.$http.send = () => ({ statusCode: 200, json: { name: 'Studio X', username: 'studiox' } })
  try { M.processaWebhook(app, entrada(doCliente(P1, { mid: 'm1', text: 'oi' }))) } finally { global.$http.send = () => { throw new Error('$http.send não esperado neste teste') } }
  assert.strictEqual(app.cols.contatos.length, 1)
  assert.strictEqual(existente.getString('social_id'), 'ig:' + P1)
  assert.strictEqual(dadosDe(existente).msgs.length, 1)
})

console.log('\n' + n + ' testes passaram' + (falhas ? ', ' + falhas + ' falharam' : ''))
if (falhas) process.exitCode = 1
