/// <reference path="../pb_data/types.d.ts" />
// AbertoCore: observação do atendimento (a IA aprende com as conversas respondidas por pessoas)
//   GET  /api/abertocore/observacao   situação do período
//   POST /api/abertocore/observacao   { acao: "comecar" (dias, foco, nunca, trato) | "ler" | "continuar" (mais 7 dias) | "encerrar" }
// A leitura roda no cron: o pedido volta na hora e o aviso chega quando termina.

routerAdd("GET", "/api/abertocore/observacao", (e) => {
  const O = require(`${__hooks}/observacao.js`)
  return e.json(200, { obs: O.publica(O.situacao($app, e.auth.getString("empresa"))) })
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/observacao", (e) => {
  const I = require(`${__hooks}/ia.js`), O = require(`${__hooks}/observacao.js`)
  if (!I.podeConfigurar(e.auth)) throw new ForbiddenError("Só o dono da conta controla a observação.")
  const emp = e.auth.getString("empresa"), b = e.requestInfo().body || {}, acao = String(b.acao || "")
  if (!emp) throw new BadRequestError("Usuário sem empresa.")
  const atual = O.situacao($app, emp), viva = atual && atual.estado !== "encerrada"
  if (acao === "comecar") {
    I.precisaCfg(emp)
    if (viva) throw new BadRequestError("Já existe uma observação em andamento.")
    if (!O.principios(b).foco) throw new BadRequestError("Conte o que mais importa no seu negócio.")
    return e.json(200, { obs: O.publica(O.comeca($app, emp, b)) })
  }
  if (!viva) throw new BadRequestError("Não há observação em andamento.")
  let o
  if (acao === "ler") {
    I.precisaCfg(emp)
    if (atual.estado !== "ativa") throw new BadRequestError("O período de observação já terminou.")
    o = O.mexe($app, emp, (x) => { x.pedido = Date.now() })
  } else if (acao === "continuar") {
    o = O.mexe($app, emp, (x) => { const base = Math.max(Date.now(), x.ate); x.ate = base + 7 * 86400000; x.dias = Math.round((x.ate - x.de) / 86400000); x.estado = "ativa"; x.resumo = null })
  } else if (acao === "encerrar") {
    o = O.mexe($app, emp, (x) => { x.estado = "encerrada"; x.pedido = 0; x.fim = Date.now() })
  } else throw new BadRequestError("Ação desconhecida.")
  return e.json(200, { obs: O.publica(o) })
}, $apis.requireAuth("users"))

// 22h10 de Brasília: lê as conversas do dia
cronAdd("observacao-noite", "10 1 * * *", () => { require(`${__hooks}/observacao.js`).roda($app, true) })
// a cada minuto: pedidos do botão "Ler agora" e períodos que chegaram ao fim
cronAdd("observacao-pedidos", "* * * * *", () => { require(`${__hooks}/observacao.js`).roda($app, false) })
