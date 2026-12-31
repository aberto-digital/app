/// <reference path="../pb_data/types.d.ts" />
// AbertoCore: equipe da empresa e franquia de IA
//   GET  /api/abertocore/equipe          pessoas da empresa (para escolher o responsável pela conversa)
//   GET  /api/abertocore/admin/ia-uso    agência: uso de IA do mês e franquia de cada empresa
//   POST /api/abertocore/admin/franquia  agência: muda a franquia mensal de IA de uma empresa { empresa, franquia }
//   GET  /api/abertocore/admin/leads-uso    agência: Novos Leads do mês de cada empresa (pacote, módulo, franquia, extras, uso)
//   POST /api/abertocore/admin/leads-config { empresa, modulo?, franquia? }  agência: liga o módulo (Completo) e muda a franquia mensal
//   POST /api/abertocore/admin/leads-extra  { empresa, leads }  agência: soma leads extras no mês (leads 0 zera o mês)
//   POST /api/abertocore/admin/ia-extra   agência: soma um pacote extra de ações no mês { empresa, acoes } (acoes 0 zera o mês)

routerAdd("GET", "/api/abertocore/equipe", (e) => {
  const empresaId = e.auth.getString("empresa")
  if (!empresaId) throw new BadRequestError("Usuário sem empresa.")
  const us = e.app.findRecordsByFilter("users", "empresa = {:e}", "email", 100, 0, { e: empresaId })
  return e.json(200, {
    eu: e.auth.id,
    equipe: us.map((u) => {
      const email = u.getString("email")
      return { id: u.id, nome: u.getString("name") || email.split("@")[0], papel: u.getString("papel") }
    }),
  })
}, $apis.requireAuth("users"))

routerAdd("GET", "/api/abertocore/admin/ia-uso", (e) => {
  const { ehAgencia } = require(`${__hooks}/acesso.js`)
  if (!ehAgencia(e.app, e.auth)) throw new ForbiddenError("Só a equipe da abertodigital.")
  const I = require(`${__hooks}/ia.js`)
  const out = {}
  e.app.findRecordsByFilter("empresas", "id != ''", "nome", 200, 0).forEach((r) => {
    out[r.id] = { uso: I.usoDoMes(e.app, r.id), franquia: I.franquia(e.app, r.id), det: I.franquiaDetalhe(e.app, r.id), pausada: !!I.iaPausada(e.app, r.id) }
  })
  return e.json(200, { empresas: out })
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/admin/franquia", (e) => {
  const { ehAgencia } = require(`${__hooks}/acesso.js`)
  if (!ehAgencia(e.app, e.auth)) throw new ForbiddenError("Só a equipe da abertodigital.")
  const I = require(`${__hooks}/ia.js`)
  const b = e.requestInfo().body || {}
  let emp
  try { emp = e.app.findRecordById("empresas", String(b.empresa || "")) } catch (er) { throw new NotFoundError("Empresa não encontrada.") }
  let perfil = {}
  try { perfil = JSON.parse(emp.getString("perfil") || "{}") || {} } catch (er) {}
  if (b.franquia === null || b.franquia === "") delete perfil.iaFranquia
  else {
    const n = parseInt(b.franquia, 10)
    if (!(n >= 0) || n > 1000000) throw new BadRequestError("Informe um número de 0 (sem limite) a 1.000.000.")
    perfil.iaFranquia = n
  }
  emp.set("perfil", perfil)
  e.app.save(emp)
  return e.json(200, { franquia: I.franquia(e.app, emp.id) })
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/admin/ia-extra", (e) => {
  const { ehAgencia } = require(`${__hooks}/acesso.js`)
  if (!ehAgencia(e.app, e.auth)) throw new ForbiddenError("Só a equipe da abertodigital.")
  const I = require(`${__hooks}/ia.js`)
  const b = e.requestInfo().body || {}
  let emp
  try { emp = e.app.findRecordById("empresas", String(b.empresa || "")) } catch (er) { throw new NotFoundError("Empresa não encontrada.") }
  const n = parseInt(b.acoes, 10)
  if (!(n >= 0) || n > 100000) throw new BadRequestError("Pacote inválido.")
  let perfil = {}
  try { perfil = JSON.parse(emp.getString("perfil") || "{}") || {} } catch (er) {}
  const mes = I.mesBR(), ex = perfil.iaExtra || {}
  ex[mes] = n ? (parseInt(ex[mes], 10) || 0) + n : 0
  perfil.iaExtra = ex
  // libera de novo os avisos do mês acima do novo total
  if (perfil.iaAvisos) delete perfil.iaAvisos[mes]
  emp.set("perfil", perfil)
  e.app.save(emp)
  return e.json(200, { det: I.franquiaDetalhe(e.app, emp.id), pausada: !!I.iaPausada(e.app, emp.id) })
}, $apis.requireAuth("users"))

// ---------- Novos Leads (busca automática de leads): módulo, franquia e extras por empresa ----------
routerAdd("GET", "/api/abertocore/admin/leads-uso", (e) => {
  const { ehAgencia } = require(`${__hooks}/acesso.js`)
  if (!ehAgencia(e.app, e.auth)) throw new ForbiddenError("Só a equipe da abertodigital.")
  const B = require(`${__hooks}/busca_leads.js`)
  const out = {}
  e.app.findRecordsByFilter("empresas", "id != ''", "nome", 200, 0).forEach((r) => { out[r.id] = B.linhaAdmin(e.app, r) })
  return e.json(200, { empresas: out })
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/admin/leads-config", (e) => {
  const { ehAgencia } = require(`${__hooks}/acesso.js`)
  if (!ehAgencia(e.app, e.auth)) throw new ForbiddenError("Só a equipe da abertodigital.")
  const B = require(`${__hooks}/busca_leads.js`)
  const b = e.requestInfo().body || {}
  let emp
  try { emp = e.app.findRecordById("empresas", String(b.empresa || "")) } catch (er) { throw new NotFoundError("Empresa não encontrada.") }
  const perfil = B.perfilEmp(emp)
  if (b.modulo != null) {
    if (b.modulo && emp.getString("plano") !== "Presença") throw new BadRequestError("O módulo Novos Leads é do Completo. O Personalizado já tem incluso e o Start não tem.")
    if (b.modulo) perfil.leadsNovos = true; else delete perfil.leadsNovos
  }
  if (b.franquia !== undefined) {
    if (b.franquia === null || b.franquia === "") delete perfil.leadsFranquia
    else {
      const n = parseInt(b.franquia, 10)
      if (!(n >= 1) || n > 100000) throw new BadRequestError("Informe uma franquia de 1 a 100.000 leads.")
      perfil.leadsFranquia = n
    }
  }
  emp.set("perfil", perfil)
  e.app.save(emp)
  return e.json(200, B.linhaAdmin(e.app, emp))
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/admin/leads-extra", (e) => {
  const { ehAgencia } = require(`${__hooks}/acesso.js`)
  if (!ehAgencia(e.app, e.auth)) throw new ForbiddenError("Só a equipe da abertodigital.")
  const B = require(`${__hooks}/busca_leads.js`)
  const b = e.requestInfo().body || {}
  let emp
  try { emp = e.app.findRecordById("empresas", String(b.empresa || "")) } catch (er) { throw new NotFoundError("Empresa não encontrada.") }
  if (!B.planoLeads(e.app, emp.id).franquia) throw new BadRequestError("Esta empresa não tem Novos Leads com franquia.")
  const n = parseInt(b.leads, 10)
  if (!(n >= 0) || n > 10000) throw new BadRequestError("Pacote inválido.")
  const perfil = B.perfilEmp(emp), mes = B.mesBR(new Date()), ex = perfil.leadsExtra || {}
  ex[mes] = n ? (parseInt(ex[mes], 10) || 0) + n : 0
  perfil.leadsExtra = ex
  if (perfil.leadsAvisos) delete perfil.leadsAvisos[mes] // libera de novo os avisos do mês acima do novo total
  emp.set("perfil", perfil)
  e.app.save(emp)
  return e.json(200, B.linhaAdmin(e.app, emp))
}, $apis.requireAuth("users"))
