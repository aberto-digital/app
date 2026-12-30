// Cadência de retorno do lead que respondeu e ficou sem resposta (infra/pocketbase/pb_hooks/atende.js:
// agendaRetornoSemResposta, diaUtilBR). 3, 4 e 7 dias úteis; na 4ª tentativa fica Esgotado e volta em 30 dias úteis.
// Também fixa um ponto que ainda precisa de decisão: o servidor conta como tentativa a mensagem da IA (de = "ia"),
// e a tela (envSemResposta, index.html) e o ramo do Instagram em meta.js contam só as da equipe (de = "eq").
// Rodar: node tests/entrada/cadencia-retorno.test.js
const assert = require('assert')
const { ambiente, diaUtil } = require('../_comum/app-falso.js')
ambiente()
const A = require(global.__hooks + '/atende.js')

let n = 0, falhas = 0
function t(nome, fn) { try { fn(); n++; console.log('ok -', nome) } catch (e) { falhas++; console.log('FALHOU -', nome, '\n  ', e && e.stack ? e.stack.split('\n').slice(0, 3).join('\n   ') : e) } }
const cli = (ts) => ({ de: 'cli', txt: 'oi', ts })
const eq = (ts, o) => Object.assign({ de: 'eq', txt: 'resp', ts }, o)
const lead = (msgs, o) => Object.assign({ tipo: 'Lead', status: 'esperando', msgs }, o)

t('dia útil pula sábado e domingo e bate com o cálculo independente', () => {
  for (const k of [1, 3, 4, 7, 30]) assert.strictEqual(A.diaUtilBR(k), diaUtil(k), 'k=' + k)
  assert.strictEqual(A.hojeBR(), new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10))
})

t('1ª, 2ª e 3ª tentativa sem resposta: 3, 4 e 7 dias úteis', () => {
  const um = lead([cli(1), eq(2)]), dois = lead([cli(1), eq(2), eq(3)]), tres = lead([cli(1), eq(2), eq(3), eq(4)])
  A.agendaRetornoSemResposta(um); A.agendaRetornoSemResposta(dois); A.agendaRetornoSemResposta(tres)
  assert.strictEqual(um.followup, diaUtil(3)); assert.strictEqual(dois.followup, diaUtil(4)); assert.strictEqual(tres.followup, diaUtil(7))
  assert.strictEqual(um.fuAuto, true); assert.strictEqual(um.esgotado, false)
})

t('4ª tentativa sem resposta: Esgotado, volta em 30 dias úteis', () => {
  const d = lead([cli(1), eq(2), eq(3), eq(4), eq(5)])
  A.agendaRetornoSemResposta(d)
  assert.strictEqual(d.esgotado, true); assert.strictEqual(d.followup, diaUtil(30))
})

t('não mexe em cliente, quem pediu para sair, ignorado, finalizado, retomar, nem em quem nunca respondeu', () => {
  for (const o of [{ tipo: 'Cliente' }, { optout: true }, { ignorado: true }, { status: 'finalizado' }, { retomar: true }]) {
    const d = lead([cli(1), eq(2)], o); A.agendaRetornoSemResposta(d); assert.strictEqual(d.followup, undefined, JSON.stringify(o))
  }
  const semResposta = lead([eq(1), eq(2)]); A.agendaRetornoSemResposta(semResposta); assert.strictEqual(semResposta.followup, undefined)
})

t('retorno futuro combinado pela equipe é mantido; o automático anterior é recalculado', () => {
  const combinado = lead([cli(1), eq(2)], { followup: diaUtil(20) }); A.agendaRetornoSemResposta(combinado)
  assert.strictEqual(combinado.followup, diaUtil(20))
  const auto = lead([cli(1), eq(2), eq(3)], { followup: diaUtil(20), fuAuto: true }); A.agendaRetornoSemResposta(auto)
  assert.strictEqual(auto.followup, diaUtil(4))
})

t('mensagem com erro e aviso do sistema não contam como tentativa', () => {
  const d = lead([cli(1), eq(2), eq(3, { erro: 'falhou' }), { de: 'sis', txt: 'aviso', ts: 4 }])
  A.agendaRetornoSemResposta(d)
  assert.strictEqual(d.followup, diaUtil(3))
})

t('PENDENTE DE DECISÃO: a mensagem da IA conta como tentativa no servidor (a tela e o Instagram só contam as da equipe)', () => {
  const d = lead([cli(1), eq(2), { de: 'ia', txt: 'resp da IA', ts: 3 }])
  A.agendaRetornoSemResposta(d)
  assert.strictEqual(d.followup, diaUtil(4)) // 2 tentativas: uma da equipe e uma da IA
})

console.log('\n' + n + ' testes passaram' + (falhas ? ', ' + falhas + ' falharam' : ''))
if (falhas) process.exitCode = 1
