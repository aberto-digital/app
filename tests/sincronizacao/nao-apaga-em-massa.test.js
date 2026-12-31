// O servidor é a base: um aparelho com cópia local incompleta ou defasada não apaga nada lá
// (incidente de 31/12/2026: um iPad apagou 127 contatos). Só some do servidor o que a pessoa apagou de propósito (Nuvem.apagou).
// Rodar: node tests/sincronizacao/nao-apaga-em-massa.test.js
const assert = require('assert')
const { criaServidor, criaNavegador } = require('../_comum/navegador-falso.js')
const CHAVE = 'abertocore-demo-v1'
const login = { token: 'T', record: { id: 'u1', empresa: 'E', email: 'dono@x.com', papel: 'dono' } }
const contatoSrv = (local) => ({ id: 'c' + local, empresa: 'E', local_id: local, nome: 'Lead ' + local, dados: { id: local, nome: 'Lead ' + local, tipo: 'Lead', etapa: 'Novo contato', status: 'prospeccao', msgs: [] } })
async function entra(s) { const b = criaNavegador(s); await b.Nuvem.entrarComResposta(login); await b.espera(); return b }
function altera(b, fn) { const S = b.ler(CHAVE); fn(S); b.localStorage.setItem(CHAVE, JSON.stringify(S)) }
let n = 0, falhas = 0
async function t(nome, fn) { try { await fn(); n++; console.log('ok -', nome) } catch (e) { falhas++; console.log('FALHOU -', nome, '\n  ', e && e.stack ? e.stack.split('\n').slice(0, 8).join('\n   ') : e) } }
const lista = (k) => Array.from({ length: k }, (_, i) => contatoSrv(i + 1))
const deletes = (s) => s.chamadas.filter((c) => c.indexOf('DELETE') === 0)

;(async () => {
  await t('apagar um contato de propósito (Nuvem.apagou) apaga no servidor', async () => {
    const s = criaServidor({ contatos: lista(10) })
    const b = await entra(s)
    b.Nuvem.apagou('contatos', 4)
    altera(b, (S) => { S.contatos = S.contatos.filter((c) => c.id !== 4) })
    await b.rodaTimers()
    assert.deepStrictEqual(deletes(s), ['DELETE /api/collections/contatos/records/c4'])
    assert.strictEqual(s.col.contatos.length, 9)
  })

  await t('apagar vários de propósito, um a um, apaga todos', async () => {
    const s = criaServidor({ contatos: lista(10) })
    const b = await entra(s)
    ;[1, 2, 3, 4, 5].forEach((i) => b.Nuvem.apagou('contatos', i))
    altera(b, (S) => { S.contatos = S.contatos.filter((c) => c.id > 5) })
    await b.rodaTimers()
    assert.strictEqual(deletes(s).length, 5)
    assert.strictEqual(s.col.contatos.length, 5)
  })

  await t('cópia local sem vários contatos (cortada) não apaga nada no servidor e recupera o que falta', async () => {
    const s = criaServidor({ contatos: lista(30) })
    const b = await entra(s)
    altera(b, (S) => { S.contatos = S.contatos.filter((c) => c.id <= 10) })
    await b.rodaTimers(); await b.rodaTimers()
    assert.deepStrictEqual(deletes(s), [])
    assert.strictEqual(s.col.contatos.length, 30)
    assert.strictEqual(b.ler(CHAVE).contatos.length, 30)
    assert.ok(b.eventos.some((e) => e.type === 'nuvem:cargaIncompleta'))
  })

  await t('um só contato que sumiu daqui sem ninguém apagar também não é apagado no servidor', async () => {
    const s = criaServidor({ contatos: lista(5) })
    const b = await entra(s)
    altera(b, (S) => { S.contatos = S.contatos.filter((c) => c.id !== 3) })
    await b.rodaTimers(); await b.rodaTimers()
    assert.deepStrictEqual(deletes(s), [])
    assert.strictEqual(s.col.contatos.length, 5)
    assert.strictEqual(b.ler(CHAVE).contatos.length, 5)
  })

  await t('apagado de propósito e ainda não enviado não volta do servidor ao reabrir', async () => {
    const s = criaServidor({ contatos: lista(5) })
    const b = await entra(s)
    b.Nuvem.apagou('contatos', 2)
    altera(b, (S) => { S.contatos = S.contatos.filter((c) => c.id !== 2) }) // página congelou antes de enviar
    const copia = b.copia()
    const b2 = criaNavegador(s, { antes: (ls) => copia.forEach(([k, v]) => ls.setItem(k, v)) })
    await b2.Nuvem._abre(); await b2.rodaTimers()
    assert.ok(!b2.ler(CHAVE).contatos.some((c) => c.id === 2))
    assert.strictEqual(s.col.contatos.length, 4)
  })

  await t('memória do aparelho cheia (gravação local falhou): nada é enviado', async () => {
    const s = criaServidor({ contatos: lista(3) })
    const b = await entra(s)
    altera(b, (S) => { S.contatos[0].nota = 'x' })
    b.ctx.window.__salvaFalhou = Date.now()
    await b.rodaTimers()
    assert.deepStrictEqual(s.chamadas.filter((c) => /^(POST|PATCH|DELETE)/.test(c)), [])
    assert.strictEqual(b.Nuvem.estado(), 'erro')
  })

  console.log(`\n${n} ok, ${falhas} falharam`); process.exit(falhas ? 1 : 0)
})()
