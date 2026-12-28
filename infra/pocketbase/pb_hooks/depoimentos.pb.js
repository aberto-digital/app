/// <reference path="../pb_data/types.d.ts" />
// AbertoCore: depoimentos de clientes no site (ex.: megahairmarcela.com.br)
//   POST /api/site/depoimento          cliente envia (formulário/QR Code): texto, nota, @ do Instagram, foto/vídeo opcional
//   GET  /api/site/depoimentos         site lista só os APROVADOS (?chave=)
//   GET  /api/abertocore/depoimentos   equipe lista (?status=pendente|aprovado|recusado|todos)
//   POST /api/abertocore/depoimentos/decide  { id, acao: aprovar | recusar | pendente }
// Todo depoimento entra "pendente" e só aparece no site depois que a empresa aprova.

routerAdd("POST", "/api/site/depoimento", (e) => {
  const S = require(`${__hooks}/site.js`)
  const D = require(`${__hooks}/depoimentos.js`)
  const b = e.requestInfo().body || {}
  if (b.site_url) return e.json(200, { ok: true }) // armadilha para robôs
  const c = S.canal($app, b.chave)
  S.limita($app, "dep|" + e.realIP(), 4, 3600000)

  const nome = S.limpa(b.nome, 80)
  const texto = S.limpa(b.texto, 1200)
  const nota = parseInt(b.nota, 10)
  const ig = D.arroba(b.instagram)
  if (!nome) throw new BadRequestError("Escreva seu nome.")
  if (!(nota >= 1 && nota <= 5)) throw new BadRequestError("Escolha uma nota de 1 a 5 estrelas.")
  if (texto.length < 10) throw new BadRequestError("Conte um pouco mais no seu depoimento.")
  if (!ig) throw new BadRequestError("Informe seu @ do Instagram (só letras, números, ponto e sublinhado).")
  const aut = String(b.autorizou) === "true" || b.autorizou === true || b.autorizou === "on"
  if (!aut) throw new BadRequestError("Marque a autorização para mostrar seu depoimento no site.")

  const empresaId = c.getString("empresa")
  const rec = new Record($app.findCollectionByNameOrId("depoimentos"))
  rec.set("empresa", empresaId)
  rec.set("nome", nome)
  rec.set("instagram", ig)
  rec.set("nota", nota)
  rec.set("texto", texto)
  rec.set("metodo", S.limpa(b.metodo, 60))
  rec.set("marcou", String(b.marcou) === "true" || b.marcou === true || b.marcou === "on")
  rec.set("autorizou", true)
  rec.set("status", "pendente")
  rec.set("origem", String(b.fonte || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40) || "site")

  let arquivos = []
  try { arquivos = e.findUploadedFiles("midia") } catch (err) { arquivos = [] }
  if (arquivos.length) {
    const f = arquivos[0]
    const DEP_LIMITE_MB = 400
    if (f.size > DEP_LIMITE_MB * 1024 * 1024) throw new BadRequestError("O arquivo passa de " + DEP_LIMITE_MB + " MB. Envie um menor.")
    const t = D.tipoMidia(f.name)
    if (!t) throw new BadRequestError("Envie uma foto (JPG, PNG, WebP) ou um vídeo (MP4, MOV, WebM).")
    rec.set("midia", f)
    rec.set("midia_tipo", t)
    if (t === "video") rec.set("processando", true)
  }
  $app.save(rec)
  // o vídeo é convertido pela fila abaixo (cron de 1 minuto)
  S.avisaEquipe($app, empresaId, "Novo depoimento para aprovar: " + nome + " (@" + ig + "), " + nota + " estrela" + (nota > 1 ? "s" : "") + ". Veja em Ajustes > Depoimentos.", 0)
  return e.json(200, { ok: true })
}, $apis.bodyLimit(410 * 1024 * 1024))

routerAdd("GET", "/api/site/depoimentos", (e) => {
  const S = require(`${__hooks}/site.js`)
  const D = require(`${__hooks}/depoimentos.js`)
  const c = S.canal($app, e.request.url.query().get("chave"))
  const empresaId = c.getString("empresa")
  const recs = $app.findRecordsByFilter("depoimentos", "empresa = {:e} && status = 'aprovado'", "-created", 200, 0, { e: empresaId })
  e.response.header().set("Cache-Control", "public, max-age=60")
  return e.json(200, D.publica(recs))
})

routerAdd("GET", "/api/abertocore/depoimentos", (e) => {
  const D = require(`${__hooks}/depoimentos.js`)
  const empresaId = e.auth.getString("empresa")
  const st = String(e.request.url.query().get("status") || "pendente")
  const filtro = st === "todos" ? "empresa = {:e}" : "empresa = {:e} && status = {:s}"
  const recs = $app.findRecordsByFilter("depoimentos", filtro, "-created", 200, 0, { e: empresaId, s: st })
  const cont = { pendente: 0, aprovado: 0, recusado: 0 }
  $app.findRecordsByFilter("depoimentos", "empresa = {:e}", "", 1000, 0, { e: empresaId }).forEach((r) => { cont[r.getString("status")] = (cont[r.getString("status")] || 0) + 1 })
  return e.json(200, { itens: recs.map((r) => D.interna(r)), contagem: cont })
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/depoimentos/decide", (e) => {
  const empresaId = e.auth.getString("empresa")
  const b = e.requestInfo().body || {}
  let rec
  try { rec = $app.findRecordById("depoimentos", String(b.id || "")) } catch (err) { throw new NotFoundError("Depoimento não encontrado.") }
  if (rec.getString("empresa") !== empresaId) throw new ForbiddenError("Depoimento de outra empresa.")
  const mapa = { aprovar: "aprovado", recusar: "recusado", pendente: "pendente" }
  const novo = mapa[String(b.acao)]
  if (!novo) throw new BadRequestError("Ação inválida.")
  if (novo === "aprovado" && rec.getBool("processando")) throw new BadRequestError("O vídeo ainda está sendo preparado. Tente de novo em alguns minutos.")
  rec.set("status", novo)
  rec.set("ts_decisao", Date.now())
  $app.save(rec)
  return e.json(200, { ok: true, status: novo })
}, $apis.requireAuth("users"))

// Fila de conversão de vídeo: a cada minuto pega 1 depoimento com "processando" e converte.
// O bloqueio (pasta temporária) impede duas conversões do mesmo vídeo se uma passar de 1 minuto.
cronAdd("depoimentos-video", "* * * * *", () => {
  require(`${__hooks}/depoimentos.js`).processaFila()
})

// Vídeo para story: o painel manda a camada de texto (PNG em base64); o servidor junta com o vídeo da cliente (ffmpeg).

routerAdd("POST", "/api/abertocore/depoimentos/story-video", (e) => {
  const D = require(`${__hooks}/depoimentos.js`)
  const b = e.requestInfo().body || {}
  const rec = D.recDaEmpresa(e.auth, b.id)
  if (rec.getString("midia_tipo") !== "video" || !rec.getString("midia")) throw new BadRequestError("Este depoimento não tem vídeo.")
  if (rec.getBool("processando")) throw new BadRequestError("O vídeo ainda está sendo preparado.")
  if (!b.overlay || String(b.overlay).length < 1000 || String(b.overlay).length > 12 * 1024 * 1024) throw new BadRequestError("Imagem do texto inválida.")
  D.pedeStory(rec.id, String(b.overlay))
  return e.json(200, { ok: true, estado: "fila" })
}, $apis.bodyLimit(16 * 1024 * 1024), $apis.requireAuth("users"))

routerAdd("GET", "/api/abertocore/depoimentos/story-video", (e) => {
  const D = require(`${__hooks}/depoimentos.js`)
  const q = e.request.url.query()
  const rec = D.recDaEmpresa(e.auth, q.get("id"))
  const estado = D.estadoStory(rec.id)
  if (q.get("baixar") !== "1") return e.json(200, { estado: estado })
  if (estado !== "pronto") throw new NotFoundError("O vídeo ainda não está pronto.")
  e.response.header().set("Content-Disposition", 'attachment; filename="depoimento-story.mp4"')
  return e.blob(200, "video/mp4", $os.readFile(D.dirStory() + "/" + rec.id + ".mp4"))
}, $apis.requireAuth("users"))

cronAdd("depoimentos-story", "* * * * *", () => {
  require(`${__hooks}/depoimentos.js`).processaStory()
})
