// Provas sobre a sincronização do navegador com o servidor (core/nuvem.js), sem tela.
// Estes testes DESCREVEM O COMPORTAMENTO DE HOJE, inclusive dois pontos fracos encontrados na revisão
// de arquitetura de 30/12/2026. Quando um deles for corrigido, o teste correspondente deve falhar de propósito
// e ser trocado pelo comportamento novo (os nomes começam com "LACUNA:" para facilitar achar).
//   1. LACUNA: o navegador envia o contato inteiro (PATCH sem versão). Uma mensagem que o servidor gravou depois
//      da última leitura e que o navegador ainda não recebeu é apagada pela próxima gravação local.
//   2. LACUNA: se o navegador cria um contato com um local_id que o servidor acabou de usar para outra pessoa,
//      o envio falha com "erro" a cada tentativa, e o que vem depois na fila (como a configuração) não é enviado.
// Rodar: node tests/sincronizacao/provas-corrida.test.js
const assert = require('assert')
const { criaServidor, criaNavegador } = require('../_comum/navegador-falso.js')

const CHAVE = 'abertocore-demo-v1'
const login = { token: 'T', record: { id: 'u1', empresa: 'E', email: 'dono@x.com', papel: 'dono' } }
const msg = (txt, ts, wa) => ({ de: 'cli', txt, ts, wa })
const contatoSrv = (local, nome, msgs) => ({ id: 'c' + local, empresa: 'E', local_id: local, nome, dados: { id: local, nome, tipo: 'Lead', etapa: 'Novo contato', status: 'entrada', msgs: msgs || [] } })
async function entra(servidor) {
  const b = criaNavegador(servidor)
  await b.Nuvem.entrarComResposta(login); await b.espera()
  assert.strictEqual(b.Nuvem.estado(), 'ok')
  return b
}
function altera(b, fn) { const S = b.ler(CHAVE); fn(S); b.localStorage.setItem(CHAVE, JSON.stringify(S)) }

let n = 0, falhas = 0
async function t(nome, fn) { try { await fn(); n++; console.log('ok -', nome) } catch (e) { falhas++; console.log('FALHOU -', nome, '\n  ', e && e.stack ? e.stack.split('\n').slice(0, 12).join('\n   ') : e) } }

;(async () => {
  await t('abrir o app baixa os contatos do servidor e não envia nada de volta', async () => {
    const s = criaServidor({ contatos: [contatoSrv(1, 'Ana', [msg('oi', 1, 'a')])] })
    const b = await entra(s)
    assert.strictEqual(b.ler(CHAVE).contatos.length, 1)
    assert.deepStrictEqual(s.chamadas.filter((c) => /^(POST|PATCH|DELETE)/.test(c)), [])
  })

  await t('uma edição local envia só o contato que mudou', async () => {
    const s = criaServidor({ contatos: [contatoSrv(1, 'Ana'), contatoSrv(2, 'Bia')], configuracoes: [{ id: 'cfg1', empresa: 'E', dados: { msgsCanal: {}, prox: { c: 3 } } }] })
    const b = await entra(s)
    altera(b, (S) => { S.contatos[1].nota = 'ligar amanhã' })
    await b.rodaTimers()
    const escritas = s.chamadas.filter((c) => /^(POST|PATCH|DELETE)/.test(c))
    assert.deepStrictEqual(escritas, ['PATCH /api/collections/contatos/records/c2'])
    assert.strictEqual(s.col.contatos[1].dados.nota, 'ligar amanhã')
  })

  await t('LACUNA: mensagem gravada no servidor e ainda não recebida some quando o navegador grava o mesmo contato', async () => {
    const s = criaServidor({ contatos: [contatoSrv(1, 'Ana', [msg('oi', 1, 'a')])] })
    const b = await entra(s)
    s.col.contatos[0].dados.msgs.push(msg('chegou pelo webhook', 2, 'b')) // tempo real caiu: o navegador não soube
    altera(b, (S) => { S.contatos[0].nota = 'editei aqui' })
    await b.rodaTimers()
    assert.strictEqual(s.col.contatos[0].dados.nota, 'editei aqui')
    assert.deepStrictEqual(s.col.contatos[0].dados.msgs.map((m) => m.wa), ['a']) // a mensagem "b" foi perdida
  })

  await t('controle: se o navegador atualizou antes de editar, a mensagem do servidor é mantida', async () => {
    const s = criaServidor({ contatos: [contatoSrv(1, 'Ana', [msg('oi', 1, 'a')])] })
    const b = await entra(s)
    s.col.contatos[0].dados.msgs.push(msg('chegou pelo webhook', 2, 'b'))
    await b.Nuvem.atualizar(); await b.espera()
    altera(b, (S) => { S.contatos[0].nota = 'editei aqui' })
    await b.rodaTimers()
    assert.deepStrictEqual(s.col.contatos[0].dados.msgs.map((m) => m.wa), ['a', 'b'])
    assert.strictEqual(s.col.contatos[0].dados.nota, 'editei aqui')
  })

  await t('LACUNA: contato novo do navegador com o mesmo local_id de outra pessoa criada no servidor trava o envio', async () => {
    const s = criaServidor({ contatos: [contatoSrv(1, 'Ana')], configuracoes: [{ id: 'cfg1', empresa: 'E', dados: { ia: { nome: 'Assistente' }, msgsCanal: {}, prox: { c: 2 } } }] })
    const b = await entra(s)
    altera(b, (S) => { S.contatos.push({ id: 2, nome: 'Cliente criado no navegador', tipo: 'Lead', etapa: 'Novo contato', status: 'entrada', msgs: [] }); S.prox.c = 3 })
    s.col.contatos.push(contatoSrv(2, 'Outra pessoa criada pelo servidor')) // o servidor usou o id 2 primeiro
    await b.rodaTimers()
    assert.strictEqual(b.Nuvem.estado(), 'erro')
    assert.strictEqual(s.col.contatos.length, 2); assert.strictEqual(s.col.contatos[1].nome, 'Outra pessoa criada pelo servidor') // nada foi sobrescrito
    // tentar de novo dá o mesmo erro; o contato do navegador nunca ganha outro id
    await b.Nuvem.enviar(); await b.espera()
    assert.strictEqual(b.Nuvem.estado(), 'erro')
    assert.strictEqual(b.ler(CHAVE).contatos.find((c) => c.nome === 'Cliente criado no navegador').id, 2)
  })

  await t('LACUNA: o envio é em lotes de 4; se o contato travado fecha um lote, o que vem depois (a configuração) não é enviado', async () => {
    const lista = [1, 2, 3].map((i) => contatoSrv(i, 'C' + i))
    const s = criaServidor({ contatos: lista, configuracoes: [{ id: 'cfg1', empresa: 'E', dados: { ia: { nome: 'Assistente', tom: 'Próximo' }, msgsCanal: {}, prox: { c: 4 } } }] })
    const b = await entra(s)
    altera(b, (S) => {
      S.contatos.forEach((c) => { c.nota = 'ajustado' })
      S.contatos.push({ id: 4, nome: 'Novo no navegador', tipo: 'Lead', etapa: 'Novo contato', status: 'entrada', msgs: [] }); S.prox.c = 5
      S.ia.nome = 'Assistente da Ana'
    })
    s.col.contatos.push(contatoSrv(4, 'Outra pessoa no id 4'))
    await b.rodaTimers()
    // fila: 3 PATCH + 1 POST (lote 1, o POST falha) e depois a configuração (lote 2, nunca começa)
    assert.strictEqual(b.Nuvem.estado(), 'erro')
    assert.strictEqual(s.col.contatos.slice(0, 3).every((c) => c.dados.nota === 'ajustado'), true)
    assert.strictEqual(s.col.configuracoes[0].dados.ia.nome, 'Assistente') // a configuração ficou para trás
  })

  await t('controle: com o travado no meio de um lote, a configuração ainda é enviada (depende da posição na fila)', async () => {
    const lista = [1, 2].map((i) => contatoSrv(i, 'C' + i))
    const s = criaServidor({ contatos: lista, configuracoes: [{ id: 'cfg1', empresa: 'E', dados: { ia: { nome: 'Assistente' }, msgsCanal: {}, prox: { c: 3 } } }] })
    const b = await entra(s)
    altera(b, (S) => { S.contatos.push({ id: 3, nome: 'Novo', tipo: 'Lead', etapa: 'Novo contato', status: 'entrada', msgs: [] }); S.prox.c = 4; S.ia.nome = 'Nova' })
    s.col.contatos.push(contatoSrv(3, 'Outra pessoa no id 3'))
    await b.rodaTimers()
    assert.strictEqual(b.Nuvem.estado(), 'erro')
    assert.strictEqual(s.col.configuracoes[0].dados.ia.nome, 'Nova')
  })

  console.log('\n' + n + ' testes passaram' + (falhas ? ', ' + falhas + ' falharam' : ''))
  if (falhas) process.exitCode = 1
})()
