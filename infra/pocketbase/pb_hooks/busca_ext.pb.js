/// <reference path="../pb_data/types.d.ts" />
// AbertoCore: rotas da extensão do Chrome (busca de leads pelo navegador do cliente).
// Do app (login, plus, só o dono da conta):
//   POST /api/abertocore/busca/extensao/codigo         gera o código de pareamento (10 minutos, uso único)
//   GET  /api/abertocore/busca/extensao/estado         extensões conectadas e tarefas recentes
//   POST /api/abertocore/busca/extensao/desconectar    { id }
// Da agência (abertodigital):
//   GET  /api/abertocore/busca/receitas/pendentes      receitas candidatas, com a ativa para comparar
//   POST /api/abertocore/busca/receitas/aprovar|recusar  { id }
// Da extensão (cabeçalho X-Ext-Token):
//   POST /api/abertocore/busca/extensao/parear         { codigo, nome, aceite:{versao} } troca o código pelo token
//   GET  /api/abertocore/busca/extensao/tarefa         próxima tarefa ou null
//   POST /api/abertocore/busca/extensao/resultado      { tarefa, candidatos[] } ou { tarefa, erro:{tipo,msg} }
//   GET  /api/abertocore/busca/extensao/receitas       receitas ativas
//   POST /api/abertocore/busca/extensao/relatorio      { site, passo, esboco, faltando[] } uma receita quebrou

routerAdd("POST", "/api/abertocore/busca/extensao/codigo", (e) => {
  const R = require(`${__hooks}/busca_rotas.js`)
  const emp = R.donoComPlus(e)
  try {
    const X = require(`${__hooks}/busca_ext.js`)
    return e.json(200, X.criaCodigo($app, emp))
  } catch (er) { throw new BadRequestError("Não consegui gerar o código: " + String(er)) }
}, $apis.requireAuth("users"))

routerAdd("GET", "/api/abertocore/busca/extensao/estado", (e) => {
  const R = require(`${__hooks}/busca_rotas.js`)
  const emp = R.donoComPlus(e)
  const exts = $app.findRecordsByFilter("busca_extensoes", "empresa = {:e} && ativo = true", "-created", 20, 0, { e: emp }).map((r) => ({ id: r.id, nome: r.getString("nome"), ultimo_uso: r.getString("ultimo_uso") }))
  const tarefas = $app.findRecordsByFilter("busca_tarefas", "empresa = {:e}", "-created", 10, 0, { e: emp }).map((r) => ({ id: r.id, perfil_id: r.getString("perfil_id"), dia: r.getString("dia"), estado: r.getString("estado"), onde: (R.lerJson(r, "passos", {}) || {}).onde || "navegador", por: (R.lerJson(r, "passos", {}) || {}).por || null, alvo: (R.lerJson(r, "passos", {}) || {}).alvo || 0, passou: (R.lerJson(r, "passos", {}) || {}).passou || "", motivo: r.getString("motivo"), progresso: R.lerJson(r, "progresso", null), iniciada: r.getString("iniciada"), resultado: (R.lerJson(r, "passos", {}) || {}).resultado || null, depois: (R.lerJson(r, "passos", {}) || {}).depois || "" }))
  return e.json(200, { extensoes: exts, tarefas: tarefas, totais: require(`${__hooks}/busca_ext.js`).totaisPorTipo($app, emp) })
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/busca/extensao/desconectar", (e) => {
  const R = require(`${__hooks}/busca_rotas.js`)
  const emp = R.donoComPlus(e)
  const r = $app.findRecordById("busca_extensoes", String((e.requestInfo().body || {}).id || ""))
  if (r.getString("empresa") !== emp) throw new NotFoundError()
  r.set("ativo", false); $app.save(r)
  return e.json(200, { ok: true })
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/busca/extensao/parear", (e) => {
  const X = require(`${__hooks}/busca_ext.js`)
  const b = e.requestInfo().body || {}
  try { return e.json(200, X.parear($app, b.codigo, b.nome, b.aceite)) } catch (er) { throw new BadRequestError(String((er && er.message) || er)) }
})

routerAdd("GET", "/api/abertocore/busca/extensao/tarefa", (e) => {
  const R = require(`${__hooks}/busca_rotas.js`)
  const X = require(`${__hooks}/busca_ext.js`)
  return e.json(200, { tarefa: X.proximaTarefa($app, R.daExtensao(e)) })
})

routerAdd("POST", "/api/abertocore/busca/extensao/resultado", (e) => {
  const R = require(`${__hooks}/busca_rotas.js`)
  const X = require(`${__hooks}/busca_ext.js`)
  const b = e.requestInfo().body || {}
  const ext = R.daExtensao(e)
  let r
  try { r = X.recebeResultado($app, ext, b.tarefa, b) } catch (er) { if (er && er.status) throw er; throw new BadRequestError(String((er && er.message) || er)) }
  const n = r.stats ? r.stats.novos + r.stats.atualizados : 0
  const final = r.falhou || (!r.continua && !r.duplicado) // terminou por hoje (ou parou): sempre avisa, mesmo sem leads novos
  if (final || n > 0) { // avisa no app (e no celular, pelo push) o que chegou
    try {
      const emp = ext.getString("empresa")
      let txt
      if (final) txt = X.resumoFinal(r.total, r.auto, r.falhou ? ((b.erro && (b.erro.msg || b.erro.tipo)) || "motivo não informado.") : "")
      else txt = r.auto ? n + (n === 1 ? " lead da busca entrou" : " leads da busca entraram") + " em Conversas > Leads." : n + (n === 1 ? " lead da extensão espera" : " leads da extensão esperam") + " em Buscar leads."
      require(`${__hooks}/ia.js`).postaChat($app, emp, "ia", "aviso", txt, "", null, r.rodada && !r.falhou ? "leads:" + (final ? r.rodada.replace(/\d+$/, "") : r.rodada) : "tela:buscaleads") // o push sai junto (push.pb.js)
    } catch (er) {}
  }
  return e.json(200, r)
})

routerAdd("POST", "/api/abertocore/busca/extensao/progresso", (e) => {
  const R = require(`${__hooks}/busca_rotas.js`)
  const X = require(`${__hooks}/busca_ext.js`)
  const b = e.requestInfo().body || {}
  const ext = R.daExtensao(e)
  try { return e.json(200, X.registraProgresso($app, ext, b.tarefa, b)) } catch (er) { if (er && er.status) throw er; throw new BadRequestError(String((er && er.message) || er)) }
})

routerAdd("GET", "/api/abertocore/busca/extensao/receitas", (e) => {
  const R = require(`${__hooks}/busca_rotas.js`)
  const X = require(`${__hooks}/busca_ext.js`)
  R.daExtensao(e)
  return e.json(200, { receitas: X.receitasAtivas($app) })
})

routerAdd("POST", "/api/abertocore/busca/extensao/relatorio", (e) => {
  const R = require(`${__hooks}/busca_rotas.js`)
  const X = require(`${__hooks}/busca_ext.js`), I = require(`${__hooks}/ia.js`)
  const ext = R.daExtensao(e)
  let r
  try { r = X.recebeRelatorio($app, ext, e.requestInfo().body || {}) } catch (er) { throw new BadRequestError(String((er && er.message) || er)) }
  if (r.id) { // receita quebrou: a IA da abertodigital propõe a nova e o Julio é avisado para aprovar
    try {
      const ag = $app.findFirstRecordByData("empresas", "nome", "abertodigital")
      const cfg = I.cfgDaEmpresa($app, ag.id)
      const rel = $app.findRecordById("busca_relatorios", r.id)
      const c = cfg && cfg.getString("api_key") ? X.consertaReceita($app, cfg, rel, I.chama) : { candidata: null, motivo: "A IA da abertodigital não está configurada." }
      const txt = c.candidata ? "Uma receita da busca de leads quebrou (" + rel.getString("site") + "/" + rel.getString("passo") + ") e a IA propôs a correção. Aprove em Buscar leads." : "Uma receita da busca de leads quebrou (" + rel.getString("site") + "/" + rel.getString("passo") + ") e a IA não conseguiu corrigir sozinha: " + c.motivo
      I.postaChat($app, ag.id, "ia", "aviso", txt, "")
      require(`${__hooks}/push.js`).notifica($app, ag.id, "ia", { titulo: "Receita da busca quebrou", corpo: txt, url: "/#buscaleads", tag: "busca-receita", alvo: { v: "buscaleads" } })
    } catch (er) { console.log("busca-receita: " + er) }
  }
  return e.json(200, { ok: true, voltou: !!r.voltou })
})

routerAdd("GET", "/api/abertocore/busca/receitas/pendentes", (e) => {
  const R = require(`${__hooks}/busca_rotas.js`)
  if (!R.agencia(e)) throw new ForbiddenError("Só a equipe da abertodigital.")
  const out = $app.findRecordsByFilter("busca_receitas", "estado = 'candidata'", "-created", 20, 0).map((c) => {
    let ativa = null
    try { ativa = $app.findFirstRecordByFilter("busca_receitas", "site = {:s} && passo = {:p} && estado = 'ativa'", { s: c.getString("site"), p: c.getString("passo") }) } catch (er) {}
    return { id: c.id, site: c.getString("site"), passo: c.getString("passo"), versao: c.getInt("versao"), motivo: c.getString("motivo"), nova: JSON.parse(c.getString("json") || "{}"), ativa: ativa ? JSON.parse(ativa.getString("json") || "{}") : null }
  })
  return e.json(200, { receitas: out })
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/busca/receitas/aprovar", (e) => {
  const R = require(`${__hooks}/busca_rotas.js`)
  if (!R.agencia(e)) throw new ForbiddenError("Só a equipe da abertodigital.")
  try { require(`${__hooks}/busca_ext.js`).aprovaReceita($app, String((e.requestInfo().body || {}).id || "")) } catch (er) { throw new BadRequestError(String((er && er.message) || er)) }
  return e.json(200, { ok: true })
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/busca/receitas/recusar", (e) => {
  const R = require(`${__hooks}/busca_rotas.js`)
  if (!R.agencia(e)) throw new ForbiddenError("Só a equipe da abertodigital.")
  require(`${__hooks}/busca_ext.js`).recusaReceita($app, String((e.requestInfo().body || {}).id || ""))
  return e.json(200, { ok: true })
}, $apis.requireAuth("users"))

cronAdd("busca-relatorios-limpeza", "30 3 * * *", () => { require(`${__hooks}/busca_ext.js`).limpaRelatorios($app) })
