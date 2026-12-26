// AbertoCore: desempenho do site abertodigital.com no Dashboard.
// Busca no Search Console (cliques, impressões, posição) e no PageSpeed (notas e Core Web Vitals)
// e guarda o último resultado em site_metricas. As chaves ficam em site_google (só no servidor).

const GSC = () => $os.getenv("ABERTOCORE_GSC_BASE") || "https://searchconsole.googleapis.com"
const TOKEN = () => $os.getenv("ABERTOCORE_GOOGLE_TOKEN_URL") || "https://oauth2.googleapis.com/token"
const GA = () => $os.getenv("ABERTOCORE_GA_BASE") || "https://analyticsdata.googleapis.com"
const PSI = () => $os.getenv("ABERTOCORE_PSI_BASE") || "https://www.googleapis.com"

function cfgDaEmpresa(app, empresaId) {
  try { return app.findFirstRecordByFilter("site_google", "empresa = {:e}", { e: empresaId }) } catch (e) { return null }
}

function iso(d) { return d.toISOString().slice(0, 10) }
function diasAtras(n) { return iso(new Date(Date.now() - n * 86400000)) }

function tokenGoogle(cfg) {
  const corpo = "client_id=" + encodeURIComponent(cfg.getString("client_id")) +
    "&client_secret=" + encodeURIComponent(cfg.getString("client_secret")) +
    "&refresh_token=" + encodeURIComponent(cfg.getString("refresh_token")) + "&grant_type=refresh_token"
  const r = $http.send({ url: TOKEN(), method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: corpo, timeout: 20 })
  if (r.statusCode >= 300 || !(r.json && r.json.access_token)) throw new Error("Google recusou o acesso (" + r.statusCode + "). Gere um novo refresh token.")
  return r.json.access_token
}

function consultaGsc(token, prop, corpo) {
  const r = $http.send({
    url: GSC() + "/webmasters/v3/sites/" + encodeURIComponent(prop) + "/searchAnalytics/query", method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify(corpo), timeout: 30,
  })
  if (r.statusCode >= 300) throw new Error("Search Console: " + ((r.json && r.json.error && r.json.error.message) || r.statusCode))
  return (r.json && r.json.rows) || []
}

const arred = (n, c) => { const f = Math.pow(10, c || 0); return Math.round((n || 0) * f) / f }

// Search Console tem 2 a 3 dias de atraso: pede 95 dias e o painel mostra até onde houver dado.
function buscaGsc(cfg) {
  const prop = cfg.getString("propriedade")
  if (!prop) throw new Error("Falta a propriedade do Search Console.")
  const token = tokenGoogle(cfg), ini = diasAtras(95), fim = diasAtras(1)
  const dias = consultaGsc(token, prop, { startDate: ini, endDate: fim, dimensions: ["date"], rowLimit: 200 })
    .map((r) => ({ d: r.keys[0], c: r.clicks, i: r.impressions, p: arred(r.position, 1) }))
  const top = (dim) => consultaGsc(token, prop, { startDate: diasAtras(28), endDate: fim, dimensions: [dim], rowLimit: 8 })
    .map((r) => ({ k: r.keys[0], c: r.clicks, i: r.impressions, p: arred(r.position, 1) }))
  return { dias, consultas: top("query"), paginas: top("page") }
}

// Google Analytics 4 (Data API): visitas, sessões e de onde vêm, nos últimos 90 dias. O refresh token
// precisa do escopo analytics.readonly além do webmasters.readonly.
function relatorioGa(token, prop, corpo) {
  const r = $http.send({
    url: GA() + "/v1beta/properties/" + encodeURIComponent(prop) + ":runReport", method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify(corpo), timeout: 30,
  })
  if (r.statusCode >= 300) throw new Error("Analytics: " + ((r.json && r.json.error && r.json.error.message) || r.statusCode))
  return (r.json && r.json.rows) || []
}

function buscaGa(cfg) {
  const prop = cfg.getString("ga_propriedade").replace(/\D/g, "")
  if (!prop) throw new Error("Falta o id da propriedade do Analytics.")
  const token = tokenGoogle(cfg), datas = [{ startDate: "90daysAgo", endDate: "today" }]
  const n = (v) => Number((v && v.value) || 0)
  const dias = relatorioGa(token, prop, { dateRanges: datas, dimensions: [{ name: "date" }], metrics: [{ name: "activeUsers" }, { name: "sessions" }, { name: "screenPageViews" }], orderBys: [{ dimension: { dimensionName: "date" } }], limit: 100 })
    .map((r) => { const d = r.dimensionValues[0].value; return { d: d.slice(0, 4) + "-" + d.slice(4, 6) + "-" + d.slice(6, 8), u: n(r.metricValues[0]), s: n(r.metricValues[1]), v: n(r.metricValues[2]) } })
  const canais = relatorioGa(token, prop, { dateRanges: [{ startDate: "28daysAgo", endDate: "today" }], dimensions: [{ name: "sessionDefaultChannelGroup" }], metrics: [{ name: "sessions" }], orderBys: [{ metric: { metricName: "sessions" }, desc: true }], limit: 8 })
    .map((r) => ({ k: r.dimensionValues[0].value, s: n(r.metricValues[0]) }))
  const paginas = relatorioGa(token, prop, { dateRanges: [{ startDate: "28daysAgo", endDate: "today" }], dimensions: [{ name: "pagePath" }], metrics: [{ name: "screenPageViews" }], orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }], limit: 8 })
    .map((r) => ({ k: r.dimensionValues[0].value, v: n(r.metricValues[0]) }))
  return { dias, canais, paginas }
}

function nota(c, n) { const x = c && c[n]; return x && x.score != null ? Math.round(x.score * 100) : null }

function rodaPsi(cfg, url, estrategia) {
  const chave = cfg.getString("psi_chave")
  const q = "url=" + encodeURIComponent(url) + "&strategy=" + estrategia + "&locale=pt_BR" +
    ["performance", "seo", "accessibility", "best-practices"].map((c) => "&category=" + c).join("") + (chave ? "&key=" + encodeURIComponent(chave) : "")
  const r = $http.send({ url: PSI() + "/pagespeedonline/v5/runPagespeed?" + q, method: "GET", timeout: 90 })
  if (r.statusCode >= 300) throw new Error("PageSpeed: " + ((r.json && r.json.error && r.json.error.message) || r.statusCode))
  const L = (r.json && r.json.lighthouseResult) || {}, c = L.categories || {}, a = L.audits || {}
  const v = (id) => (a[id] && a[id].numericValue != null ? a[id].numericValue : null)
  return {
    desempenho: nota(c, "performance"), seo: nota(c, "seo"), acessibilidade: nota(c, "accessibility"), boasPraticas: nota(c, "best-practices"),
    lcp: v("largest-contentful-paint") != null ? arred(v("largest-contentful-paint") / 1000, 1) : null,
    cls: v("cumulative-layout-shift") != null ? arred(v("cumulative-layout-shift"), 3) : null,
    tbt: v("total-blocking-time") != null ? Math.round(v("total-blocking-time")) : null,
  }
}

function buscaPsi(cfg) {
  const urls = cfg.getString("paginas").split("\n").map((s) => s.trim()).filter((s) => /^https:\/\//.test(s)).slice(0, 5)
  if (!urls.length) throw new Error("Falta a lista de páginas do PageSpeed.")
  const paginas = []
  urls.forEach((u) => {
    const p = { url: u }
    try { p.celular = rodaPsi(cfg, u, "mobile") } catch (e) { p.erro = String(e.message || e) }
    try { p.desktop = rodaPsi(cfg, u, "desktop") } catch (e) { p.erro = p.erro || String(e.message || e) }
    paginas.push(p)
  })
  // se nada veio, guarda o erro e mantém o último resultado bom
  if (!paginas.some((p) => p.celular || p.desktop)) throw new Error(paginas[0].erro || "PageSpeed sem resposta.")
  return { paginas }
}

function guarda(app, empresaId, fonte, dados, erro) {
  let rec
  try { rec = app.findFirstRecordByFilter("site_metricas", "empresa = {:e} && fonte = {:f}", { e: empresaId, f: fonte }) } catch (e) {
    rec = new Record(app.findCollectionByNameOrId("site_metricas")); rec.set("empresa", empresaId); rec.set("fonte", fonte)
  }
  if (dados) { rec.set("dados", dados); rec.set("erro", "") } else rec.set("erro", String(erro).slice(0, 480))
  app.save(rec)
}

// Um erro de uma fonte não derruba a outra; o último dado bom fica e o erro aparece no painel.
function atualiza(app, empresaId) {
  const cfg = cfgDaEmpresa(app, empresaId)
  if (!cfg) return false
  if (cfg.getString("refresh_token")) { try { guarda(app, empresaId, "gsc", buscaGsc(cfg)) } catch (e) { guarda(app, empresaId, "gsc", null, e.message || e) } }
  if (cfg.getString("ga_propriedade") && cfg.getString("refresh_token")) { try { guarda(app, empresaId, "ga", buscaGa(cfg)) } catch (e) { guarda(app, empresaId, "ga", null, e.message || e) } }
  if (cfg.getString("paginas")) { try { guarda(app, empresaId, "psi", buscaPsi(cfg)) } catch (e) { guarda(app, empresaId, "psi", null, e.message || e) } }
  return true
}

function atualizaTodas(app) {
  let n = 0
  app.findAllRecords("site_google").forEach((c) => { try { if (atualiza(app, c.getString("empresa"))) n++ } catch (e) { app.logger().error("site_metricas", "erro", String(e)) } })
  return n
}

function leitura(app, empresaId) {
  const cfg = cfgDaEmpresa(app, empresaId)
  if (!cfg) return { ativo: false }
  const prop = cfg.getString("propriedade"), url = cfg.getString("paginas").split("\n")[0] || ""
  const dominio = prop.replace(/^sc-domain:/, "").replace(/^https?:\/\//, "").replace(/\/.*$/, "") || url.replace(/^https?:\/\//, "").replace(/\/.*$/, "")
  const out = { ativo: true, dominio: dominio, gsc: null, ga: null, psi: null, config: { gsc: !!cfg.getString("refresh_token"), psi: !!cfg.getString("paginas"), ga: !!cfg.getString("ga_propriedade") } }
  ;["gsc", "ga", "psi"].forEach((f) => {
    try {
      const r = app.findFirstRecordByFilter("site_metricas", "empresa = {:e} && fonte = {:f}", { e: empresaId, f })
      let d = null; try { d = JSON.parse(r.getString("dados") || "null") } catch (x) {}
      out[f] = { dados: d, erro: r.getString("erro"), atualizado: r.getString("updated") }
    } catch (e) {}
  })
  return out
}

// ---------- configuração por empresa (só a agência, pela tela Clientes) ----------
function ehAgencia(app, auth) {
  try { return auth.getString("papel") !== "equipe" && app.findRecordById("empresas", auth.getString("empresa")).getString("nome") === "abertodigital" } catch (e) { return false }
}

function agenciaCfg(app) {
  try {
    const emp = app.findFirstRecordByFilter("empresas", "nome = 'abertodigital'")
    return cfgDaEmpresa(app, emp.id)
  } catch (e) { return null }
}

// Nunca devolve segredo: só o que a tela precisa para preencher o formulário.
function configPublica(app, empresaId) {
  const cfg = cfgDaEmpresa(app, empresaId)
  if (!cfg) return { configurada: false }
  return { configurada: true, propriedade: cfg.getString("propriedade"), ga_propriedade: cfg.getString("ga_propriedade"), paginas: cfg.getString("paginas"), psi_chave_propria: !!cfg.getString("psi_chave") }
}

// Cria ou atualiza o registro da empresa. As credenciais do Google (cliente OAuth e refresh token) vêm do registro
// da própria abertodigital: um token só lê todos os sites aos quais a conta da agência tem acesso.
function salvaConfig(app, empresaId, b) {
  const prop = String(b.propriedade || "").trim()
  if (prop && !/^(sc-domain:[a-z0-9.-]+\.[a-z]{2,}|https:\/\/[^\s]+\/)$/i.test(prop)) throw new Error("Propriedade do Search Console inválida. Use sc-domain:dominio.com ou https://dominio.com/")
  const ga = String(b.ga_propriedade || "").replace(/\D/g, "")
  if (ga.length > 15) throw new Error("ID da propriedade do Analytics inválido (só números).")
  const paginas = String(b.paginas || "").split("\n").map((x) => x.trim()).filter(Boolean)
  if (paginas.some((u) => !/^https:\/\/[^\s]+$/.test(u))) throw new Error("As páginas do PageSpeed precisam começar com https://")
  if (paginas.length > 5) throw new Error("No máximo 5 páginas no PageSpeed.")
  let rec = cfgDaEmpresa(app, empresaId)
  if (!rec) {
    const base = agenciaCfg(app)
    if (!base) throw new Error("A conexão com o Google da abertodigital ainda não foi configurada.")
    rec = new Record(app.findCollectionByNameOrId("site_google"))
    rec.set("empresa", empresaId)
    ;["client_id", "client_secret", "refresh_token", "psi_chave"].forEach((k) => rec.set(k, base.getString(k)))
  }
  rec.set("propriedade", prop); rec.set("ga_propriedade", ga); rec.set("paginas", paginas.join("\n"))
  app.save(rec)
}

module.exports = { atualiza, atualizaTodas, leitura, cfgDaEmpresa, ehAgencia, configPublica, salvaConfig }
