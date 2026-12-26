/// <reference path="../pb_data/types.d.ts" />
// AbertoCore: caixa de comentários do Instagram (permissão instagram_manage_comments)
//   GET  /api/abertocore/comentarios            comentários recentes dos últimos posts, com as respostas
//   POST /api/abertocore/comentarios/responder  { id, texto }   responde publicamente ao comentário
//   POST /api/abertocore/comentarios/ocultar    { id, oculto }  oculta ou volta a mostrar o comentário
//   POST /api/abertocore/comentarios/excluir    { id }          exclui o comentário

routerAdd("GET", "/api/abertocore/comentarios", (e) => {
  const C = require(`${__hooks}/comentarios.js`)
  const canal = C.canalIG($app, e)
  try { return e.json(200, { comentarios: C.lista($app, canal), conta: canal.getString("nome") }) }
  catch (err) { C.falha(err, "ler os comentários") }
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/comentarios/responder", (e) => {
  const C = require(`${__hooks}/comentarios.js`)
  const M = require(`${__hooks}/meta.js`)
  const canal = C.canalIG($app, e)
  const b = new DynamicModel({ id: "", texto: "" })
  e.bindBody(b)
  const id = C.idValido(b.id)
  const texto = String(b.texto || "").trim().slice(0, 2200)
  if (!texto) throw new BadRequestError("Escreva a resposta.")
  try {
    const r = M.graphPost($app, id + "/replies", canal.getString("access_token"), { message: texto })
    return e.json(200, { ok: true, id: r.id || "" })
  } catch (err) { C.falha(err, "responder") }
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/comentarios/ocultar", (e) => {
  const C = require(`${__hooks}/comentarios.js`)
  const M = require(`${__hooks}/meta.js`)
  const canal = C.canalIG($app, e)
  const b = new DynamicModel({ id: "", oculto: true })
  e.bindBody(b)
  const id = C.idValido(b.id)
  try {
    // a Meta documenta o hide como parâmetro de URL; depois confere se o comentário ficou mesmo no estado pedido
    M.graphPost($app, id + "?hide=" + (b.oculto ? "true" : "false"), canal.getString("access_token"), {})
    const conf = M.graphGet($app, id, canal.getString("access_token"), { fields: "hidden" })
    if (conf && typeof conf.hidden === "boolean" && conf.hidden !== !!b.oculto) throw new Error("a Meta respondeu que deu certo, mas o comentário continua " + (conf.hidden ? "oculto" : "visível"))
    if (b.oculto) C.guardaOculto($app, canal, id); else C.tiraOculto($app, canal, id)
    return e.json(200, { ok: true, oculto: !!b.oculto })
  } catch (err) { C.falha(err, b.oculto ? "ocultar" : "mostrar de novo") }
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/comentarios/excluir", (e) => {
  const C = require(`${__hooks}/comentarios.js`)
  const M = require(`${__hooks}/meta.js`)
  const canal = C.canalIG($app, e)
  const b = new DynamicModel({ id: "" })
  e.bindBody(b)
  const id = C.idValido(b.id)
  try {
    M.graphDelete($app, id, canal.getString("access_token"))
    try { C.tiraOculto($app, canal, id) } catch (x) {}
    return e.json(200, { ok: true })
  } catch (err) { C.falha(err, "excluir") }
}, $apis.requireAuth("users"))
