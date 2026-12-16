/// <reference path="../pb_data/types.d.ts" />
// AbertoCore: desempenho do site no Dashboard (Search Console e PageSpeed)
//   GET  /api/abertocore/site-metricas             último resultado guardado (vazio se a empresa não tem site_google)
//   POST /api/abertocore/site-metricas/atualizar   busca de novo agora (só o dono da conta)
//   GET/POST /api/abertocore/admin/site   configuração por empresa (só agência; copia as credenciais da abertodigital)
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

// Só a agência (dono ou admin da abertodigital). Nenhuma rota devolve segredo.
routerAdd("GET", "/api/abertocore/admin/site", (e) => {
  const S = require(`${__hooks}/site_metricas.js`)
  if (!S.ehAgencia($app, e.auth)) throw new ForbiddenError("Só a equipe da abertodigital.")
  const empresa = e.request.url.query().get("empresa")
  if (!empresa) throw new BadRequestError("Informe a empresa.")
  return e.json(200, S.configPublica($app, empresa))
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/admin/site", (e) => {
  const S = require(`${__hooks}/site_metricas.js`)
  if (!S.ehAgencia($app, e.auth)) throw new ForbiddenError("Só a equipe da abertodigital.")
  const b = e.requestInfo().body || {}
  if (!b.empresa) throw new BadRequestError("Informe a empresa.")
  try { $app.findRecordById("empresas", String(b.empresa)) } catch (x) { throw new BadRequestError("Empresa não encontrada.") }
  try { S.salvaConfig($app, String(b.empresa), b) } catch (x) { throw new BadRequestError(String(x.message || x)) }
  if (b.atualizar !== false) { try { S.atualiza($app, String(b.empresa)) } catch (x) { $app.logger().error("site_metricas", "erro", String(x)) } }
  return e.json(200, S.configPublica($app, String(b.empresa)))
}, $apis.requireAuth("users"))

cronAdd("site-metricas", "0 9 * * *", () => {
  const S = require(`${__hooks}/site_metricas.js`)
  const n = S.atualizaTodas($app)
  if (n) $app.logger().info("site: métricas atualizadas", "empresas", n)
})
