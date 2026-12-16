/// <reference path="../pb_data/types.d.ts" />
// AbertoCore: desempenho do site no Dashboard (Search Console e PageSpeed)
//   GET  /api/abertocore/site-metricas             último resultado guardado (vazio se a empresa não tem site_google)
//   POST /api/abertocore/site-metricas/atualizar   busca de novo agora (só o dono da conta)
// Rotina: "site-metricas" todo dia às 09:00 UTC (06:00 Brasília). Chaves em site_google, criada à mão no PocketBase.

routerAdd("GET", "/api/abertocore/site-metricas", (e) => {
  const S = require(`${__hooks}/site_metricas.js`)
  return e.json(200, S.leitura($app, e.auth.getString("empresa")))
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/site-metricas/atualizar", (e) => {
  const S = require(`${__hooks}/site_metricas.js`)
  if (e.auth.getString("papel") === "equipe") throw new ForbiddenError("Só o dono da conta atualiza.")
  const empresaId = e.auth.getString("empresa")
  if (!S.atualiza($app, empresaId)) throw new BadRequestError("O site ainda não foi configurado.")
  return e.json(200, S.leitura($app, empresaId))
}, $apis.requireAuth("users"))

cronAdd("site-metricas", "0 9 * * *", () => {
  const S = require(`${__hooks}/site_metricas.js`)
  const n = S.atualizaTodas($app)
  if (n) $app.logger().info("site: métricas atualizadas", "empresas", n)
})
