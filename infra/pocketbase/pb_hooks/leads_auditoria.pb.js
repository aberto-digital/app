/// <reference path="../pb_data/types.d.ts" />
// AbertoCore: dados de auditoria dos leads (vindos da planilha Leads da abertodigital)
//   POST /api/abertocore/leads-auditoria/sync   a planilha envia as linhas (1x por dia). Chave no cabeçalho X-Sync-Key.
//   POST /api/abertocore/leads-importar         a planilha envia leads novos para virarem contatos da Prospecção (script das 8h). Mesma chave.
//   POST /api/abertocore/leads-fila             a planilha envia a Fila do dia (texto de copiar e colar) para contatos que já existem. Mesma chave.
//   GET  /api/abertocore/leads-status           a planilha busca a situação das conversas (script das 8h). Mesma chave.
//   GET  /api/abertocore/leads-auditoria        equipe da abertodigital: dados do lead de um contato (?tel=&ig=&nome=)
//   POST /api/abertocore/leads-auditoria/editar equipe da abertodigital: edita dados do lead (volta para a planilha às 8h/10h)
//   GET  /api/abertocore/leads-edicoes          a planilha busca as edições pendentes. Mesma chave.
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

routerAdd("POST", "/api/abertocore/leads-importar", (e) => {
  let chave = ""
  try { chave = e.app.findRecordsByFilter("leads_sync", "chave != ''", "", 1, 0)[0].getString("chave") } catch (er) { chave = "" }
  const enviada = e.request.header.get("X-Sync-Key") || ""
  if (!chave || chave.length < 24 || !$security.equal(chave, enviada)) throw new ForbiddenError("Chave inválida.")
  const b = e.requestInfo().body || {}
  const leads = Array.isArray(b.leads) ? b.leads : []
  if (leads.length > 300) throw new BadRequestError("Máximo de 300 leads por envio.")
  const L = require(`${__hooks}/leads_auditoria.js`)
  const r = L.importaLeads(e.app, leads)
  if (r.criados > 0) { // avisa no app (push e conversa do Assistente) quantos leads novos entraram
    try {
      const emp = e.app.findFirstRecordByData("empresas", "nome", "abertodigital")
      const txt = r.criados + (r.criados === 1 ? " lead novo entrou" : " leads novos entraram") + " na Prospecção."
      require(`${__hooks}/ia.js`).postaChat(e.app, emp.id, "ia", "aviso", txt, "")
      require(`${__hooks}/push.js`).notifica(e.app, emp.id, "ia", { titulo: "Leads novos", corpo: txt, url: "/#mensagens", tag: "leads-novos" })
    } catch (er) {}
  }
  return e.json(200, { ok: true, criados: r.criados, atualizados: r.atualizados, ignorados: r.ignorados, ids: r.ids })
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
  return e.json(200, { lead: { id: r.rec.getString("lead_id"), empresa: r.rec.getString("empresa"), por: r.por, atualizado: r.rec.getString("updated"), dados: L.comEdicoes(L.lerDados(r.rec)) } })
}, $apis.requireAuth("users"))

routerAdd("GET", "/api/abertocore/leads-status", (e) => {
  let chave = ""
  try { chave = e.app.findRecordsByFilter("leads_sync", "chave != ''", "", 1, 0)[0].getString("chave") } catch (er) { chave = "" }
  const enviada = e.request.header.get("X-Sync-Key") || ""
  if (!chave || chave.length < 24 || !$security.equal(chave, enviada)) throw new ForbiddenError("Chave inválida.")
  const L = require(`${__hooks}/leads_auditoria.js`)
  return e.json(200, { ok: true, contatos: L.statusContatos(e.app) })
})

routerAdd("POST", "/api/abertocore/leads-auditoria/editar", (e) => {
  function agencia(app, auth) {
    if (!auth || auth.getString("papel") === "equipe") return false
    try { return app.findRecordById("empresas", auth.getString("empresa")).getString("nome") === "abertodigital" } catch (er) { return false }
  }
  if (!agencia(e.app, e.auth)) throw new ForbiddenError("Só a equipe da abertodigital.")
  const b = e.requestInfo().body || {}
  const L = require(`${__hooks}/leads_auditoria.js`)
  const d = L.edita(e.app, b.lead_id, b.edicoes && typeof b.edicoes === "object" ? b.edicoes : {})
  if (!d) throw new NotFoundError("Lead não encontrado.")
  return e.json(200, { ok: true, dados: d })
}, $apis.requireAuth("users"))

routerAdd("GET", "/api/abertocore/leads-edicoes", (e) => {
  let chave = ""
  try { chave = e.app.findRecordsByFilter("leads_sync", "chave != ''", "", 1, 0)[0].getString("chave") } catch (er) { chave = "" }
  const enviada = e.request.header.get("X-Sync-Key") || ""
  if (!chave || chave.length < 24 || !$security.equal(chave, enviada)) throw new ForbiddenError("Chave inválida.")
  const L = require(`${__hooks}/leads_auditoria.js`)
  return e.json(200, { ok: true, edicoes: L.edicoesPendentes(e.app) })
})

routerAdd("POST", "/api/abertocore/leads-fila", (e) => {
  let chave = ""
  try { chave = e.app.findRecordsByFilter("leads_sync", "chave != ''", "", 1, 0)[0].getString("chave") } catch (er) { chave = "" }
  const enviada = e.request.header.get("X-Sync-Key") || ""
  if (!chave || chave.length < 24 || !$security.equal(chave, enviada)) throw new ForbiddenError("Chave inválida.")
  const b = e.requestInfo().body || {}
  const itens = Array.isArray(b.itens) ? b.itens : []
  if (itens.length > 300) throw new BadRequestError("Máximo de 300 itens por envio.")
  const L = require(`${__hooks}/leads_auditoria.js`)
  const r = L.aplicaFila(e.app, itens)
  return e.json(200, { ok: true, aplicados: r.aplicados, naoAchou: r.naoAchou, pulados: r.pulados })
})
