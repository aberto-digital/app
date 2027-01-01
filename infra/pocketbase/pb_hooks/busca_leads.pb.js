/// <reference path="../pb_data/types.d.ts" />
// AbertoCore: busca diária de leads (plus). Tudo exige login; só o dono da conta altera.
//   GET  /api/abertocore/busca                    estado: plus, uso do mês, buscas salvas e lotes para aprovar
//   POST /api/abertocore/busca/conversa           { historico, texto }  a IA monta o perfil da busca (não salva)
//   POST /api/abertocore/busca/amostra            { perfil }  roda uma amostra de 5 leads (não salva lote nem gasta a meta do dia)
//   POST /api/abertocore/busca/perfil             { id?, nome, perfil, modo, ativo }  salva ou altera
//   POST /api/abertocore/busca/perfil/apagar      { id }
//   POST /api/abertocore/busca/rodar              { id }  roda agora
//   POST /api/abertocore/busca/lote/aprovar       { id, itens? }  aprova o lote todo ou só os ids enviados
//   POST /api/abertocore/busca/lote/descartar     { id }
// Cron "busca-leads" (a cada hora, minuto 5): roda os perfis ativos que estão na hora.
// Cron "busca-leads-preparo" (a cada 5 minutos): oportunidade e primeira mensagem dos leads que acabaram de entrar.
// Chaves (variáveis de ambiente do servidor): ABERTOCORE_PLACES_KEY e, para o extra Instagram, ABERTOCORE_APIFY_ACTOR e ABERTOCORE_APIFY_TOKEN.

routerAdd("GET", "/api/abertocore/busca", (e) => {
  const R = require(`${__hooks}/busca_rotas.js`)
  const B = require(`${__hooks}/busca_leads.js`)
  const emp = e.auth.getString("empresa")
  const plano = B.planoLeads($app, emp)
  if (!plano.plus) return e.json(200, { plus: false })
  const perfis = $app.findRecordsByFilter("busca_perfis", "empresa = {:e}", "-created", 100, 0, { e: emp }).map((r) => ({
    id: r.id, nome: r.getString("nome"), perfil: R.lerJson(r, "perfil", {}), ativo: r.getBool("ativo"), modo: r.getString("modo") || "manual", ultima_exec: r.getString("ultima_exec"), stats: R.lerJson(r, "stats", {}),
    lista: plano.servidor ? require(`${__hooks}/busca_servidor.js`).lista($app, r.id, R.lerJson(r, "perfil", {})) : null,
  }))
  const lotes = $app.findRecordsByFilter("busca_lotes", "empresa = {:e} && status = 'pendente'", "-created", 20, 0, { e: emp }).map((r) => ({
    id: r.id, perfil_id: r.getString("perfil_id"), dia: r.getString("dia"), itens: R.lerJson(r, "itens", []), stats: R.lerJson(r, "stats", {}), erros: R.lerJson(r, "erros", []),
  }))
  // buscas na fila ou rodando agora (o app mostra "buscando..." mesmo em outra tela e no celular)
  const parada = Date.now() - 30 * 60000
  const rodando = $app.findRecordsByFilter("busca_tarefas", "empresa = {:e} && (estado = 'pendente' || estado = 'em_andamento')", "created", 10, 0, { e: emp }).filter((t) => t.getString("estado") === "pendente" || Date.parse(t.getString("iniciada") || "0") > parada).map((t) => {
    const p = R.lerJson(t, "passos", {}) || {}
    return { perfil_id: t.getString("perfil_id"), estado: t.getString("estado"), iniciada: t.getString("iniciada"), progresso: R.lerJson(t, "progresso", null), depois: p.depois || "", passou: p.passou || "" }
  })
  const agencia = require(`${__hooks}/acesso.js`).ehAgencia($app, e.auth)
  return e.json(200, { plus: true, agencia: agencia, apify: plano.apify, servidor: plano.servidor ? require(`${__hooks}/busca_servidor.js`).estado($app) : null, teto: plano.teto, franquia: plano.franquia, extra: plano.extra, usado: B.usadoNoMes($app, emp), perfis: perfis, lotes: lotes, rodando: rodando, dia: B.diaBR() })
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/busca/conversa", (e) => {
  const R = require(`${__hooks}/busca_rotas.js`)
  const B = require(`${__hooks}/busca_leads.js`), I = require(`${__hooks}/ia.js`)
  const { emp } = R.exigePlus(e, B, true)
  const b = e.requestInfo().body || {}
  const cfg = I.cfgDaEmpresa($app, emp)
  if (!cfg || !cfg.getString("api_key")) throw new BadRequestError("Conecte a IA em Atendimento da IA para conversar com a busca.")
  if (I.iaPausada($app, emp)) throw new BadRequestError("A franquia de ações de IA do mês acabou.")
  let r
  try { r = B.conversa($app, cfg, b.historico, b.texto, I.chama) } catch (er) { throw new BadRequestError(String((er && er.message) || er)) }
  return e.json(200, r)
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/busca/amostra", (e) => {
  const R = require(`${__hooks}/busca_rotas.js`)
  const B = require(`${__hooks}/busca_leads.js`)
  const { emp, plano } = R.exigePlus(e, B, true)
  const n = B.normalizaPerfil((e.requestInfo().body || {}).perfil)
  if (!n.ok) throw new BadRequestError(n.erro)
  const col = $app.findCollectionByNameOrId("busca_perfis")
  const tmp = new Record(col) // perfil de mentira, nunca salvo: a amostra não gasta a meta do dia nem cria lote
  tmp.set("empresa", emp); tmp.set("modo", "manual"); tmp.set("perfil", Object.assign({}, n.perfil, { meta: 5, fontes: { places: true, apify: false } }))
  const r = B.amostra($app, tmp)
  return e.json(200, { itens: r.itens, erros: r.erros })
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/busca/perfil", (e) => {
  const R = require(`${__hooks}/busca_rotas.js`)
  const B = require(`${__hooks}/busca_leads.js`)
  const { emp, plano } = R.exigePlus(e, B, true)
  const b = e.requestInfo().body || {}
  const n = B.normalizaPerfil(b.perfil)
  if (!n.ok) throw new BadRequestError(n.erro)
  if (n.perfil.fontes.apify && !plano.apify) n.perfil.fontes.apify = false
  if (n.perfil.fontes.servidor && !plano.servidor) throw new BadRequestError("A busca pelo servidor não está ligada para esta empresa.")
  let rec
  if (b.id) rec = R.doEmpresa($app.findRecordById("busca_perfis", String(b.id)), emp)
  else { rec = new Record($app.findCollectionByNameOrId("busca_perfis")); rec.set("empresa", emp) }
  const antes = b.id ? R.lerJson(rec, "perfil", {}) : null
  rec.set("nome", String(b.nome || (b.perfil && b.perfil.nome) || n.perfil.ramos.join(", ")).slice(0, 80))
  rec.set("perfil", n.perfil)
  rec.set("ativo", b.ativo !== false)
  rec.set("modo", b.modo === "auto" ? "auto" : "manual")
  $app.save(rec)
  if (antes) B.ajustaTarefa($app, rec, antes)
  return e.json(200, { ok: true, id: rec.id })
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/busca/perfil/apagar", (e) => {
  const R = require(`${__hooks}/busca_rotas.js`)
  const B = require(`${__hooks}/busca_leads.js`)
  const { emp } = R.exigePlus(e, B, true)
  const rec = R.doEmpresa($app.findRecordById("busca_perfis", String((e.requestInfo().body || {}).id || "")), emp), id = rec.id
  $app.delete(rec)
  try { $app.delete($app.findFirstRecordByFilter("busca_servidor", "chave = {:c}", { c: "mem:" + id })) } catch (er) {} // o que a busca pelo servidor guardou
  $app.findRecordsByFilter("busca_tarefas", "perfil_id = {:p} && (estado = 'pendente' || estado = 'em_andamento')", "", 5, 0, { p: id }).forEach((t) => { t.set("estado", "concluida"); $app.save(t) })
  return e.json(200, { ok: true })
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/busca/rodar", (e) => {
  const R = require(`${__hooks}/busca_rotas.js`)
  const B = require(`${__hooks}/busca_leads.js`)
  const { emp } = R.exigePlus(e, B, true)
  const rec = R.doEmpresa($app.findRecordById("busca_perfis", String((e.requestInfo().body || {}).id || "")), emp)
  const r = B.rodaPerfil($app, rec, { manual: true })
  return e.json(200, { ok: true, tarefa: !!r.tarefa || !!(R.lerJson(rec, "perfil", {}).fontes || {}).navegador, servidor: !!(R.lerJson(rec, "perfil", {}).fontes || {}).servidor, stats: r.stats, erros: r.erros })
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/busca/lote/aprovar", (e) => {
  const R = require(`${__hooks}/busca_rotas.js`)
  const B = require(`${__hooks}/busca_leads.js`)
  const { emp } = R.exigePlus(e, B, true)
  const b = e.requestInfo().body || {}
  const lote = R.doEmpresa($app.findRecordById("busca_lotes", String(b.id || "")), emp)
  const r = B.aprovaLote($app, lote, Array.isArray(b.itens) ? b.itens.map(String) : null)
  return e.json(200, { ok: true, criados: r.criados, atualizados: r.atualizados, rodada: r.rodada || "" })
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/busca/lote/descartar", (e) => {
  const R = require(`${__hooks}/busca_rotas.js`)
  const B = require(`${__hooks}/busca_leads.js`)
  const { emp } = R.exigePlus(e, B, true)
  const lote = R.doEmpresa($app.findRecordById("busca_lotes", String((e.requestInfo().body || {}).id || "")), emp)
  if (lote.getString("status") === "pendente") { lote.set("status", "descartado"); $app.save(lote) }
  return e.json(200, { ok: true })
}, $apis.requireAuth("users"))

// Chave do Apify (só a abertodigital). Entra, é conferida na hora e nunca volta para o app.
routerAdd("POST", "/api/abertocore/busca/servidor/chave", (e) => {
  const R = require(`${__hooks}/busca_rotas.js`)
  if (!R.agencia(e)) throw new ForbiddenError("Só a equipe da abertodigital.")
  const V = require(`${__hooks}/busca_servidor.js`), b = e.requestInfo().body || {}
  try { return e.json(200, b.apagar ? V.apagaChave($app) : V.salvaChave($app, b.token)) } catch (er) { throw new BadRequestError(String((er && er.message) || er).replace(/^Error:\s*/, "")) }
}, $apis.requireAuth("users"))

// Busca pelo servidor: um passo por minuto. Se um passo demorar, o próximo minuto espera.
cronAdd("busca-servidor", "* * * * *", () => {
  const s = $app.store(), ocupado = Number(s.get("busca-servidor")) || 0
  if (Date.now() - ocupado < 5 * 60000) return
  s.set("busca-servidor", Date.now())
  try { require(`${__hooks}/busca_servidor.js`).trabalha($app) } finally { s.set("busca-servidor", 0) }
})

cronAdd("busca-leads-preparo", "*/5 * * * *", () => {
  const r = require(`${__hooks}/busca_preparo.js`).prepara($app)
  if (r.oportunidades || r.mensagens) $app.logger().info("busca-preparo", "oportunidades", r.oportunidades, "mensagens", r.mensagens)
})

cronAdd("busca-leads-aviso", "20 * * * *", () => { require(`${__hooks}/busca_leads.js`).avisaLeads($app) })

cronAdd("busca-leads", "5 * * * *", () => {
  const B = require(`${__hooks}/busca_leads.js`)
  const agora = new Date()
  const porEmpresa = {}
  $app.findRecordsByFilter("busca_perfis", "ativo = true", "", 500, 0).forEach((rec) => {
    const emp = rec.getString("empresa")
    try {
      if (!B.planoLeads($app, emp).plus || !B.devido(rec, agora)) return
      const r = B.rodaPerfil($app, rec, { agora: agora })
      const a = porEmpresa[emp] || (porEmpresa[emp] = { pend: 0, auto: 0, rodadas: [] })
      const n = r.stats.novos + r.stats.atualizados
      if (rec.getString("modo") === "auto") { a.auto += n; if (n) a.rodadas.push(r.rodada) } else a.pend += n
    } catch (er) { console.log("busca-leads: " + rec.id + ": " + er) }
  })
  Object.keys(porEmpresa).forEach((emp) => {
    const a = porEmpresa[emp]
    const txt = a.pend > 0 ? a.pend + (a.pend === 1 ? " lead novo espera" : " leads novos esperam") + " sua aprovação em Buscar leads." : (a.auto > 0 ? a.auto + (a.auto === 1 ? " lead novo entrou" : " leads novos entraram") + " na Prospecção." : "")
    if (!txt) return
    try {
      require(`${__hooks}/ia.js`).postaChat($app, emp, "ia", "aviso", txt, "", null, a.pend > 0 ? "tela:buscaleads" : "leads:" + (a.rodadas.length === 1 ? a.rodadas[0] : B.diaBR(agora) + "-")) // o push sai junto (push.pb.js)
    } catch (er) {}
  })
})
