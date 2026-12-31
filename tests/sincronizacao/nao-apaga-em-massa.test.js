// Um aparelho com cópia local incompleta não apaga contatos do servidor (incidente de 31/12/2026: um iPad apagou 127).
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

;(async () => {
  await t('apagar um contato de propósito apaga no servidor', async () => {
    const s = criaServidor({ contatos: lista(10) })
    const b = await entra(s)
    altera(b, (S) => { S.contatos = S.contatos.filter((c) => c.id !== 4) })
    await b.rodaTimers()
    assert.deepStrictEqual(s.chamadas.filter((c) => c.indexOf('DELETE') === 0), ['DELETE /api/collections/contatos/records/c4'])
    assert.strictEqual(s.col.contatos.length, 9)
  })

  await t('cópia local sem vários contatos (cortada) não apaga nada no servidor e recupera o que falta', async () => {
    const s = criaServidor({ contatos: lista(30) })
    const b = await entra(s)
    altera(b, (S) => { S.contatos = S.contatos.filter((c) => c.id <= 10) }) // perdeu 20 de uma vez
    await b.rodaTimers(); await b.rodaTimers()
    assert.deepStrictEqual(s.chamadas.filter((c) => c.indexOf('DELETE') === 0), [])
    assert.strictEqual(s.col.contatos.length, 30)
    assert.strictEqual(b.ler(CHAVE).contatos.length, 30) // o aparelho puxou de volta
    assert.ok(b.eventos.some((e) => e.type === 'nuvem:cargaIncompleta'))
  })

  console.log(`\n${n} ok, ${falhas} falharam`); process.exit(falhas ? 1 : 0)
})()
