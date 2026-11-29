/// <reference path="../pb_data/types.d.ts" />
// AbertoCore: dados de auditoria dos leads (vindos da planilha Leads da abertodigital)
//   POST /api/abertocore/leads-auditoria/sync   a planilha envia as linhas (1x por dia). Chave no cabeçalho X-Sync-Key.
//   GET  /api/abertocore/leads-status           a planilha busca a situação das conversas (script das 8h). Mesma chave.
//   GET  /api/abertocore/leads-auditoria        equipe da abertodigital: dados do lead de um contato (?tel=&ig=&nome=)
// A chave fica na coleção leads_sync (painel do PocketBase), nunca neste repositório.

routerAdd("POST", "/api/abertocore/leads-auditoria/sync", (e) => {
  let chave = ""
  try { chave = e.app.findRecordsByFilter("leads_sync", "chave != ''", "", 1, 0)[0].getString("chave") } catch (er) { chave = "" }
  const enviada = e.request.header.get("X-Sync-Key") || ""
  if (!chave || chave.length < 24 || !$security.equal(chave, enviada)) throw new ForbiddenError("Chave inválida.")
  const b = e.requestInfo().body || {}
  const linhas = Array.isArray(b.linhas) ? b.linhas : []
  if (linhas.length > 1000) throw new BadRequestError("Máximo de 1000 linhas por envio.")
  const L = require(`${__hooks}/leads_auditoria.js`)
  const r = L.grava(e.app, linhas)
  return e.json(200, { ok: true, recebidas: linhas.length, novos: r.novos, atualizados: r.atualizados })
})

routerAdd("GET", "/api/abertocore/leads-auditoria", (e) => {
  function agencia(app, auth) {
    if (!auth || auth.getString("papel") === "equipe") return false
    try { return app.findRecordById("empresas", auth.getString("empresa")).getString("nome") === "abertodigital" } catch (er) { return false }
  }
  if (!agencia(e.app, e.auth)) throw new ForbiddenError("Só a equipe da abertodigital.")
  const L = require(`${__hooks}/leads_auditoria.js`)
  const q = e.request.url.query()
  const r = L.acha(e.app, { tel: q.get("tel"), ig: q.get("ig"), nome: q.get("nome") })
  if (!r) return e.json(200, { lead: null })
  return e.json(200, { lead: { id: r.rec.getString("lead_id"), empresa: r.rec.getString("empresa"), por: r.por, atualizado: r.rec.getString("updated"), dados: r.rec.get("dados") } })
}, $apis.requireAuth("users"))

routerAdd("GET", "/api/abertocore/leads-status", (e) => {
  let chave = ""
  try { chave = e.app.findRecordsByFilter("leads_sync", "chave != ''", "", 1, 0)[0].getString("chave") } catch (er) { chave = "" }
  const enviada = e.request.header.get("X-Sync-Key") || ""
  if (!chave || chave.length < 24 || !$security.equal(chave, enviada)) throw new ForbiddenError("Chave inválida.")
  const L = require(`${__hooks}/leads_auditoria.js`)
  return e.json(200, { ok: true, contatos: L.statusContatos(e.app) })
})
