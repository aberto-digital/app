// Testes da sincronização do navegador com o servidor (core/nuvem.js), sem tela.
// Nasceram como provas de duas lacunas achadas na revisão de arquitetura de 30/12/2026 e agora fixam as correções:
//   1. Mensagem que o servidor gravou e o navegador ainda não recebeu (tempo real caído) não é mais apagada:
//      antes de enviar um contato que já existe, o navegador confere o servidor e junta.
//   2. Um item que o servidor recusa (contato novo com local_id já usado por outra pessoa) continua dando "erro",
//      mas não segura mais o resto da fila (como a configuração).
//   Ainda aberto: o contato com local_id repetido não ganha outro id sozinho (renumerar mexe em eventos e avisos
//   que apontam para o id); fica em "erro" até alguém resolver.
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

  await t('mensagem gravada no servidor e ainda não recebida é mantida quando o navegador grava o mesmo contato', async () => {
    const s = criaServidor({ contatos: [contatoSrv(1, 'Ana', [msg('oi', 1, 'a')])] })
    const b = await entra(s)
    s.col.contatos[0].dados.msgs.push(msg('chegou pelo webhook', 2, 'b')) // tempo real caiu: o navegador não soube
    altera(b, (S) => { S.contatos[0].nota = 'editei aqui' })
    await b.rodaTimers()
    assert.strictEqual(s.col.contatos[0].dados.nota, 'editei aqui')
    assert.deepStrictEqual(s.col.contatos[0].dados.msgs.map((m) => m.wa), ['a', 'b'])
    assert.deepStrictEqual(b.ler(CHAVE).contatos[0].msgs.map((m) => m.wa), ['a', 'b']) // e aparece na tela
    assert.strictEqual(b.Nuvem.estado(), 'ok')
    assert.ok(b.eventos.some((e) => e.type === 'nuvem:atualizado')) // a tela é avisada para redesenhar
  })

  await t('o servidor mudou, mas o navegador já tinha tudo: o envio segue, sem ficar em laço', async () => {
    const s = criaServidor({ contatos: [contatoSrv(1, 'Ana', [msg('oi', 1, 'a')])] })
    const b = await entra(s)
    s.col.contatos[0].dados.etiquetas = ['Quente'] // só uma etiqueta nova no servidor
    altera(b, (S) => { S.contatos[0].nota = 'editei aqui' })
    await b.rodaTimers(); await b.rodaTimers()
    assert.strictEqual(s.col.contatos[0].dados.nota, 'editei aqui')
    assert.deepStrictEqual(s.col.contatos[0].dados.etiquetas, ['Quente'])
    assert.strictEqual(b.Nuvem.estado(), 'ok')
    assert.strictEqual(s.chamadas.filter((c) => c.indexOf('PATCH') === 0).length, 1)
  })

  await t('editar um contato custa uma leitura do servidor para esse contato, e as outras edições seguem em paralelo', async () => {
    const s = criaServidor({ contatos: [contatoSrv(1, 'Ana'), contatoSrv(2, 'Bia'), contatoSrv(3, 'Cris')] })
    const b = await entra(s)
    const antes = s.chamadas.length
    altera(b, (S) => { S.contatos[0].nota = 'a'; S.contatos[2].nota = 'c' })
    await b.rodaTimers()
    const novas = s.chamadas.slice(antes).filter((c) => /contatos\/records\/c\d/.test(c))
    assert.deepStrictEqual(novas.sort(), ['GET /api/collections/contatos/records/c1', 'GET /api/collections/contatos/records/c3', 'PATCH /api/collections/contatos/records/c1', 'PATCH /api/collections/contatos/records/c3'])
  })

  await t('se o navegador já tinha atualizado antes de editar, a mensagem do servidor também é mantida', async () => {
    const s = criaServidor({ contatos: [contatoSrv(1, 'Ana', [msg('oi', 1, 'a')])] })
    const b = await entra(s)
    s.col.contatos[0].dados.msgs.push(msg('chegou pelo webhook', 2, 'b'))
    await b.Nuvem.atualizar(); await b.espera()
    altera(b, (S) => { S.contatos[0].nota = 'editei aqui' })
    await b.rodaTimers()
    assert.deepStrictEqual(s.col.contatos[0].dados.msgs.map((m) => m.wa), ['a', 'b'])
    assert.strictEqual(s.col.contatos[0].dados.nota, 'editei aqui')
  })

  await t('contato novo do navegador com o mesmo local_id de outra pessoa criada no servidor dá erro e não sobrescreve ninguém', async () => {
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

  await t('envio de tudo (forçado) lê os contatos do servidor numa lista só, não um por um, e também junta a mensagem nova', async () => {
    const s = criaServidor({ contatos: [1, 2, 3, 4, 5].map((i) => contatoSrv(i, 'C' + i, [msg('oi', 1, 'a' + i)])) })
    const b = await entra(s)
    s.col.contatos[2].dados.msgs.push(msg('nova', 2, 'novaC3'))
    const antes = s.chamadas.length
    await b.Nuvem.enviar(); await b.espera()
    const novas = s.chamadas.slice(antes)
    assert.strictEqual(novas.filter((c) => c === 'GET /api/collections/contatos/records').length, 1)
    assert.strictEqual(novas.filter((c) => /^GET \/api\/collections\/contatos\/records\/c\d/.test(c)).length, 0)
    assert.deepStrictEqual(s.col.contatos[2].dados.msgs.map((m) => m.wa), ['a3', 'novaC3'])
    assert.strictEqual(b.Nuvem.estado(), 'ok')
  })

  await t('um contato recusado pelo servidor não segura o resto da fila: a configuração é enviada mesmo assim', async () => {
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
    // fila: 3 PATCH + 1 POST (lote 1, o POST falha) e depois a configuração (lote 2)
    assert.strictEqual(b.Nuvem.estado(), 'erro')
    assert.strictEqual(s.col.contatos.slice(0, 3).every((c) => c.dados.nota === 'ajustado'), true)
    assert.strictEqual(s.col.configuracoes[0].dados.ia.nome, 'Assistente da Ana')
  })

  await t('o mesmo vale quando o contato recusado está no meio de um lote', async () => {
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
