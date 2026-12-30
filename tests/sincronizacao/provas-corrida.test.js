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

  // ---- abrir o app de novo (o iPhone congela a página ao abrir o Instagram, e o envio de 1,2 s não acontece) ----
  const reabre = (b, s) => criaNavegador(s, { antes: (ls) => b.copia().forEach(([k, v]) => ls.setItem(k, v)) })
  const eq = (txt, ts) => ({ de: 'eq', txt, ts, fora: 'Instagram' })

  await t('reabrir o app não apaga a mensagem enviada por fora que ainda não tinha subido ao servidor', async () => {
    const s = criaServidor({ contatos: [contatoSrv(1, 'Ana'), contatoSrv(2, 'Bia')] })
    const b = await entra(s)
    altera(b, (S) => { S.contatos[1].msgs.push(eq('Olá, Bia!', 5)); S.contatos[1].status = 'esperando'; S.contatos[1].followup = '2027-01-05' })
    // a página congelou aqui: o envio agendado (1,2 s) nunca rodou
    const b2 = reabre(b, s)
    const x = await b2.Nuvem._abre(); await b2.espera()
    const bia = b2.ler(CHAVE).contatos[1]
    assert.deepStrictEqual(bia.msgs.map((m) => m.txt), ['Olá, Bia!'])
    assert.strictEqual(bia.status, 'esperando'); assert.strictEqual(bia.followup, '2027-01-05')
    assert.strictEqual(x.pend, true); assert.strictEqual(x.mudou, false, 'não deve recarregar a página: a cópia daqui já é a certa')
    await b2.rodaTimers()
    assert.deepStrictEqual(s.col.contatos[1].dados.msgs.map((m) => m.txt), ['Olá, Bia!'], 'a mensagem tem que chegar ao servidor')
    assert.strictEqual(s.col.contatos[1].dados.followup, '2027-01-05')
  })

  await t('reabrir junta a mensagem daqui com a que o servidor recebeu nesse meio-tempo', async () => {
    const s = criaServidor({ contatos: [contatoSrv(1, 'Ana', [msg('oi', 1, 'a')])] })
    const b = await entra(s)
    altera(b, (S) => { S.contatos[0].msgs.push(eq('mandei por fora', 5)); S.contatos[0].status = 'esperando' })
    s.col.contatos[0].dados.msgs.push(msg('respondeu logo', 6, 'b')) // chegou pelo webhook enquanto a página estava congelada
    const b2 = reabre(b, s)
    await b2.Nuvem._abre(); await b2.espera(); await b2.rodaTimers()
    const t1 = (L) => L.map((m) => m.txt).sort()
    assert.deepStrictEqual(t1(b2.ler(CHAVE).contatos[0].msgs), ['mandei por fora', 'oi', 'respondeu logo'])
    assert.deepStrictEqual(t1(s.col.contatos[0].dados.msgs), ['mandei por fora', 'oi', 'respondeu logo'])
  })

  await t('reabrir traz as mudanças do servidor quando nada ficou pendente aqui', async () => {
    const s = criaServidor({ contatos: [contatoSrv(1, 'Ana', [msg('oi', 1, 'a')])] })
    const b = await entra(s)
    s.col.contatos[0].dados.msgs.push(msg('nova', 2, 'b')); s.col.contatos.push(contatoSrv(2, 'Bia'))
    const b2 = reabre(b, s); s.chamadas.length = 0
    const x = await b2.Nuvem._abre(); await b2.espera(); await b2.rodaTimers()
    assert.strictEqual(x.pend, false); assert.strictEqual(x.mudou, true)
    assert.deepStrictEqual(b2.ler(CHAVE).contatos.map((c) => c.nome), ['Ana', 'Bia'])
    assert.strictEqual(b2.ler(CHAVE).contatos[0].msgs.length, 2)
    assert.deepStrictEqual(s.chamadas.filter((c) => /^(POST|PATCH|DELETE)/.test(c)), [])
  })

  await t('reabrir mantém o contato criado aqui que ainda não subiu, mas não passa por cima de outro com o mesmo número', async () => {
    const s = criaServidor({ contatos: [contatoSrv(1, 'Ana')] })
    const b = await entra(s)
    altera(b, (S) => { S.contatos.push({ id: 2, nome: 'Novo daqui', tipo: 'Lead', etapa: 'Novo contato', status: 'entrada', msgs: [] }); S.prox.c = 3 })
    const b2 = reabre(b, s)
    await b2.Nuvem._abre(); await b2.espera(); await b2.rodaTimers()
    assert.deepStrictEqual(b2.ler(CHAVE).contatos.map((c) => c.nome), ['Ana', 'Novo daqui'])
    assert.ok(s.col.contatos.some((c) => c.local_id === 2 && c.dados.nome === 'Novo daqui'))
    // outro aparelho já usou o número 3 para outra pessoa: o do servidor vale, o daqui não o sobrescreve
    const b3 = reabre(b2, s)
    altera(b3, (S) => { S.contatos.push({ id: 3, nome: 'Conflito daqui', tipo: 'Lead', status: 'entrada', msgs: [] }) })
    s.col.contatos.push(contatoSrv(3, 'Do servidor'))
    const b4 = reabre(b3, s)
    await b4.Nuvem._abre(); await b4.espera()
    assert.strictEqual(b4.ler(CHAVE).contatos.find((c) => c.id === 3).nome, 'Do servidor')
  })

  await t('reabrir não traz de volta o contato que outro aparelho apagou e que não foi mexido aqui', async () => {
    const s = criaServidor({ contatos: [contatoSrv(1, 'Ana'), contatoSrv(2, 'Bia')] })
    const b = await entra(s)
    s.col.contatos.splice(1, 1)
    const b2 = reabre(b, s)
    await b2.Nuvem._abre(); await b2.espera(); await b2.rodaTimers()
    assert.deepStrictEqual(b2.ler(CHAVE).contatos.map((c) => c.nome), ['Ana'])
    assert.deepStrictEqual(s.col.contatos.map((c) => c.local_id), [1])
  })

  console.log('\n' + n + ' testes passaram' + (falhas ? ', ' + falhas + ' falharam' : ''))
  if (falhas) process.exitCode = 1
})()
