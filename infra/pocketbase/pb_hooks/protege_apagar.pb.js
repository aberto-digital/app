/// <reference path="../pb_data/types.d.ts" />
// AbertoCore: o servidor é a base. Um aparelho com cópia local incompleta não pode apagar contatos em massa.
// Em 31/12/2026 um iPad mandou 127 pedidos de apagar contato de uma vez (cópia local sem os leads mais novos) e o
// servidor aceitou todos. Apagar de verdade é um de cada vez (a pessoa exclui um contato, um evento ou um produto);
// mais de LIMITE apagamentos da mesma pessoa em JANELA_MS é recusado, e o aparelho recarrega do servidor.
// (As rotas do servidor, como juntar contatos, apagam por dentro e não passam por aqui.)
onRecordDeleteRequest((e) => {
  const LIMITE = 5, JANELA_MS = 10 * 60 * 1000
  const quem = e.auth ? e.auth.id : "anonimo"
  const agora = Date.now()
  let lista = []
  try { lista = ($app.store().get("apagados:" + quem) || []).filter((t) => agora - t < JANELA_MS) } catch (x) { lista = [] }
  if (lista.length >= LIMITE) {
    try { console.log("apagar recusado: " + quem + " tentou apagar " + e.collection.name + " pela " + (lista.length + 1) + "a vez em 10 min") } catch (x) {}
    throw new ForbiddenError("Muitos itens apagados de uma vez. Por segurança o servidor recusou: o aparelho vai recarregar os dados do servidor.")
  }
  lista.push(agora)
  $app.store().set("apagados:" + quem, lista)
  e.next()
}, "contatos", "eventos", "produtos")
