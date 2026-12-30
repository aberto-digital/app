// Testes de caracterização da entrada do WhatsApp (infra/pocketbase/pb_hooks/wa.js):
// processaWebhook, contatoPorNumero (via webhook) e os auxiliares de número e de mensagens.
// Rodar: node tests/entrada/whatsapp-webhook.test.js
const assert = require('assert')
const { Rec, criaApp, ambiente } = require('../_comum/app-falso.js')
ambiente()
const W = require(global.__hooks + '/wa.js')

let n = 0, falhas = 0, seq = 0
function t(nome, fn) { try { fn(); n++; console.log('ok -', nome) } catch (e) { falhas++; console.log('FALHOU -', nome, '\n  ', e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n   ') : e) } }

const PHONE = 'PN1'
function novoApp(contatos) {
  return criaApp({
    canais: [{ id: 'cn1', empresa: 'E', tipo: 'whatsapp', phone_number_id: PHONE, ativo: true, access_token: 'tok' }],
    contatos: contatos || [], configuracoes: [],
  })
}
const dadosDe = (rec) => JSON.parse(rec.getString('dados'))
const agoraS = () => String(Math.floor(Date.now() / 1000) + (++seq))
const corpo = (valor) => ({ object: 'whatsapp_business_account', entry: [{ changes: [{ value: Object.assign({ metadata: { phone_number_id: PHONE } }, valor) }] }] })
const msgTxt = (from, id, texto, extra) => Object.assign({ from, id, timestamp: agoraS(), type: 'text', text: { body: texto } }, extra || {})
const existente = (o) => new Rec({ empresa: 'E', local_id: o.local_id || 1, nome: o.nome || 'Maria', telefone: o.telefone || '', wa_id: o.wa_id || '', dados: JSON.stringify(Object.assign({ id: o.local_id || 1, nome: o.nome || 'Maria', tipo: 'Lead', etapa: 'Novo contato', status: 'finalizado', canal: 'WhatsApp', naoLidas: 0, msgs: [] }, o.dados || {})) }, 'contatos')

t('auxiliares de número: telBonito, mesmoNumero e digitos', () => {
  assert.strictEqual(W.telBonito('5511991233627'), '(11) 99123-3627')
  assert.strictEqual(W.telBonito('551133334444'), '(11) 3333-4444')
  assert.strictEqual(W.telBonito('17866229134'), '+17866229134')
  assert.strictEqual(W.digitos('+55 (11) 99123-3627'), '5511991233627')
  assert.ok(W.mesmoNumero('5511991233627', '(11) 99123-3627'))
  assert.ok(W.mesmoNumero('551191233627', '5511991233627')) // sem o 9º dígito, mesmos 8 finais
  assert.ok(!W.mesmoNumero('5511991233627', '5511991233628'))
  assert.ok(!W.mesmoNumero('5511991233627', '5511981233627')) // difere só no 8º dígito do fim
  assert.ok(!W.mesmoNumero('123', '123'))
})

t('unirMsgs: sem repetir, em ordem, e a versão do servidor vence a otimista', () => {
  const r = W.unirMsgs([{ de: 'eq', txt: 'oi', ts: 10, k: 'k1', pend: true }, { de: 'cli', txt: 'b', ts: 30, wa: 'w2' }], [{ de: 'eq', txt: 'oi', ts: 11, k: 'k1', wa: 'w1', st: 'sent' }, { de: 'cli', txt: 'a', ts: 20, wa: 'w3' }])
  assert.deepStrictEqual(r.map((m) => m.txt), ['oi', 'a', 'b'])
  assert.strictEqual(r[0].wa, 'w1'); assert.strictEqual(r[0].st, 'sent'); assert.strictEqual(r[0].pend, undefined)
})

t('unirMsgs: a mesma fala nossa lida de volta com outro id e quase o mesmo horário conta uma vez', () => {
  const r = W.unirMsgs([{ de: 'eq', txt: 'Olá, tudo bem?', ts: 1000, k: 'a' }], [{ de: 'eq', txt: 'Olá,  tudo bem?', ts: 3000, wa: 'zz' }])
  assert.strictEqual(r.length, 1)
})

t('mensagem de número novo cria o contato Lead do WhatsApp com o nome do perfil', () => {
  const app = novoApp()
  const g = W.processaWebhook(app, corpo({ contacts: [{ wa_id: '5511991233627', profile: { name: 'Carla' } }], messages: [msgTxt('5511991233627', 'w1', 'Oi, tudo bem?')] }))
  assert.strictEqual(g, 1)
  assert.strictEqual(app.cols.contatos.length, 1)
  const rec = app.cols.contatos[0], d = dadosDe(rec)
  assert.strictEqual(rec.getInt('local_id'), 1); assert.strictEqual(rec.getString('wa_id'), '5511991233627'); assert.strictEqual(rec.getString('empresa'), 'E')
  assert.strictEqual(rec.getString('telefone'), '(11) 99123-3627')
  assert.strictEqual(d.nome, 'Carla'); assert.strictEqual(d.canal, 'WhatsApp'); assert.strictEqual(d.tipo, 'Lead'); assert.strictEqual(d.etapa, 'Novo contato')
  assert.strictEqual(d.status, 'entrada'); assert.strictEqual(d.naoLidas, 1); assert.strictEqual(d.wa, '5511991233627')
  assert.deepStrictEqual(d.msgs.map((m) => [m.de, m.txt, m.wa]), [['cli', 'Oi, tudo bem?', 'w1']])
})

t('sem nome no perfil, o nome é o telefone formatado', () => {
  const app = novoApp()
  W.processaWebhook(app, corpo({ messages: [msgTxt('5511991233627', 'w1', 'oi')] }))
  assert.strictEqual(dadosDe(app.cols.contatos[0]).nome, '(11) 99123-3627')
})

t('a Meta reenviando a mesma mensagem não duplica nem soma não lidas', () => {
  const app = novoApp()
  const c = corpo({ messages: [msgTxt('5511991233627', 'w1', 'oi')] })
  assert.strictEqual(W.processaWebhook(app, c), 1)
  assert.strictEqual(W.processaWebhook(app, c), 0)
  const d = dadosDe(app.cols.contatos[0])
  assert.strictEqual(d.msgs.length, 1); assert.strictEqual(d.naoLidas, 1)
})

t('número que já é de um contato (cadastrado com ou sem o 9º dígito) recebe a conversa, sem criar outro', () => {
  const app = novoApp([existente({ telefone: '(11) 9123-3627', nome: 'Maria' })])
  W.processaWebhook(app, corpo({ messages: [msgTxt('5511991233627', 'w1', 'voltei')] }))
  assert.strictEqual(app.cols.contatos.length, 1)
  const rec = app.cols.contatos[0], d = dadosDe(rec)
  assert.strictEqual(rec.getString('wa_id'), '5511991233627'); assert.strictEqual(d.status, 'entrada'); assert.strictEqual(d.msgs.length, 1)
})

t('número novo recebe o próximo local_id, olhando o maior id e o contador da configuração', () => {
  const app = novoApp([existente({ local_id: 5, wa_id: '5511911111111', telefone: '(11) 91111-1111' })])
  app.cols.configuracoes.push(new Rec({ empresa: 'E', dados: JSON.stringify({ prox: { c: 9 } }) }, 'configuracoes'))
  W.processaWebhook(app, corpo({ messages: [msgTxt('5511922222222', 'w1', 'oi')] }))
  assert.strictEqual(app.cols.contatos.length, 2)
  assert.strictEqual(app.cols.contatos[1].getInt('local_id'), 9)
  assert.strictEqual(dadosDe(app.cols.contatos[1]).id, 9)
})

t('resposta de quem estava esperando, em prospecção ou finalizado volta para a Entrada', () => {
  for (const status of ['esperando', 'prospeccao', 'finalizado']) {
    const app = novoApp([existente({ wa_id: '5511991233627', dados: { status } })])
    W.processaWebhook(app, corpo({ messages: [msgTxt('5511991233627', 'w-' + status, 'quero')] }))
    assert.strictEqual(dadosDe(app.cols.contatos[0]).status, 'entrada', status)
  }
})

t('tipos de mensagem viram texto legível; reação não vira mensagem', () => {
  const app = novoApp()
  const f = '5511991233627'
  W.processaWebhook(app, corpo({ messages: [
    { from: f, id: 'a', timestamp: agoraS(), type: 'image', image: { caption: 'meu cabelo' } },
    { from: f, id: 'b', timestamp: agoraS(), type: 'audio', audio: { id: 'media9', mime_type: 'audio/ogg' } },
    { from: f, id: 'c', timestamp: agoraS(), type: 'interactive', interactive: { button_reply: { id: 'x', title: 'Quero agendar' } } },
    { from: f, id: 'd', timestamp: agoraS(), type: 'document', document: { filename: 'foto.pdf' } },
    { from: f, id: 'e', timestamp: agoraS(), type: 'reaction', reaction: { emoji: '👍' } },
    { from: f, id: 'f', timestamp: agoraS(), type: 'unsupported' },
  ] }))
  const ms = dadosDe(app.cols.contatos[0]).msgs
  assert.deepStrictEqual(ms.map((m) => m.txt), ['📷 Foto: meu cabelo', '🎤 Áudio', 'Quero agendar', '📄 Documento: foto.pdf', '[unsupported]'])
  assert.deepStrictEqual(ms[1].audio, { id: 'media9', mime: 'audio/ogg' })
})

t('número sem canal ligado não grava nada', () => {
  const app = novoApp()
  const c = corpo({ messages: [msgTxt('5511991233627', 'w1', 'oi')] }); c.entry[0].changes[0].value.metadata.phone_number_id = 'OUTRO'
  assert.strictEqual(W.processaWebhook(app, c), 0)
  assert.strictEqual(app.cols.contatos.length, 0)
})

t('mensagem mandada pelo celular (coexistência) entra como nossa, em prospecção se o lead nunca falou', () => {
  const app = novoApp()
  const g = W.processaWebhook(app, corpo({ message_echoes: [{ to: '5511991233627', id: 'e1', timestamp: agoraS(), type: 'text', text: { body: 'Oi! Vi seu perfil' } }] }))
  assert.strictEqual(g, 1)
  const d = dadosDe(app.cols.contatos[0])
  assert.strictEqual(d.prospeccao, true); assert.strictEqual(d.status, 'esperando'); assert.strictEqual(d.naoLidas, 0)
  assert.deepStrictEqual([d.msgs[0].de, d.msgs[0].app, d.msgs[0].st], ['eq', true, 'sent'])
})

t('resposta pelo celular a quem já falou pausa a IA e o robô (12 h, ou 30 min em prospecção)', () => {
  const ja = [{ de: 'cli', txt: 'oi', ts: Date.now() - 60000, wa: 'c1' }]
  for (const [prosp, ms] of [[false, 12 * 3600000], [true, 30 * 60000]]) {
    const app = novoApp([existente({ wa_id: '5511991233627', dados: { msgs: ja, prospeccao: prosp, status: 'entrada' } })])
    W.processaWebhook(app, corpo({ message_echoes: [{ to: '5511991233627', id: 'e1', timestamp: agoraS(), type: 'text', text: { body: 'já te respondo' } }] }))
    const d = dadosDe(app.cols.contatos[0])
    assert.strictEqual(d.bot.modo, 'humano')
    assert.ok(Math.abs(d.bot.ate - Date.now() - ms) < 5000, 'pausa ' + ms)
    assert.strictEqual(d.status, 'esperando')
  }
})

t('histórico do app, em contato vazio, entra finalizado e sem não lidas', () => {
  const app = novoApp()
  const t0 = Math.floor(Date.now() / 1000) - 86400
  const g = W.processaWebhook(app, corpo({ history: [{ threads: [{ id: '5511991233627', messages: [
    { from: '5511991233627', id: 'h1', timestamp: String(t0), type: 'text', text: { body: 'oi antigo' } },
    { from: 'EMPRESA', id: 'h2', timestamp: String(t0 + 60), type: 'text', text: { body: 'resposta antiga' } },
  ] }] }] }))
  assert.strictEqual(g, 2)
  const d = dadosDe(app.cols.contatos[0])
  assert.strictEqual(d.status, 'finalizado'); assert.strictEqual(d.naoLidas, 0)
  assert.deepStrictEqual(d.msgs.map((m) => [m.de, m.hist]), [['cli', true], ['eq', true]])
})

t('contato salvo no celular corrige só o nome de quem está no AbertoCore sem nome', () => {
  const app = novoApp([existente({ wa_id: '5511991233627', nome: '(11) 99123-3627' }), existente({ local_id: 2, wa_id: '5511922222222', nome: 'Ana Souza' })])
  W.processaWebhook(app, corpo({ state_sync: [
    { action: 'add', contact: { phone_number: '5511991233627', full_name: 'Carla Dias' } },
    { action: 'add', contact: { phone_number: '5511922222222', full_name: 'Outro Nome' } },
  ] }))
  assert.strictEqual(app.cols.contatos[0].getString('nome'), 'Carla Dias')
  assert.strictEqual(app.cols.contatos[1].getString('nome'), 'Ana Souza')
})

console.log('\n' + n + ' testes passaram' + (falhas ? ', ' + falhas + ' falharam' : ''))
if (falhas) process.exitCode = 1
