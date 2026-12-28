// AbertoCore: funções da caixa de comentários do Instagram (carregadas com require por comentarios.pb.js)

function canalIG(app, e) {
  const M = require(`${__hooks}/meta.js`)
  const canal = M.canalDaEmpresaTipo(app, e.auth.getString("empresa"), "instagram")
  if (!canal) throw new BadRequestError("Ligue o Instagram em Configurações → Canais.")
  return canal
}

function idValido(id) {
  const s = String(id || "")
  if (!/^\d{5,30}$/.test(s)) throw new BadRequestError("Comentário inválido.")
  return s
}

function falha(err, acao) {
  const m = String((err && err.message) || err)
  throw new BadRequestError("Não consegui " + acao + ": " + m)
}

// Lê os comentários recentes dos últimos posts e devolve uma lista plana, do mais novo para o mais antigo.
function lista(app, canal) {
  const M = require(`${__hooks}/meta.js`)
  const eu = String(canal.getString("nome") || "").replace(/^@/, "").toLowerCase()
  const j = M.graphGet(app, canal.getString("ig_id") + "/media", canal.getString("access_token"), {
    fields: "id,caption,permalink,media_url,thumbnail_url,timestamp," +
      "comments.limit(30){id,text,username,timestamp,hidden,like_count,replies.limit(20){id,text,username,timestamp}}",
    limit: "12",
  })
  const out = []
  ;(j.data || []).forEach((p) => {
    const post = { id: p.id, legenda: String(p.caption || "").slice(0, 120), img: p.thumbnail_url || p.media_url || "", link: p.permalink || "" }
    ;((p.comments || {}).data || []).forEach((c) => {
      const resp = ((c.replies || {}).data || []).map((r) => ({
        id: r.id, texto: String(r.text || ""), usuario: r.username || "", ts: r.timestamp || "",
        propria: !!eu && String(r.username || "").toLowerCase() === eu,
      }))
      out.push({
        id: c.id, texto: String(c.text || ""), usuario: c.username || "", ts: c.timestamp || "",
        oculto: !!c.hidden, curtidas: +c.like_count || 0, post: post, respostas: resp,
        respondido: resp.some((r) => r.propria),
      })
    })
  })
  // ocultos guardados que a Meta não devolveu na lista (ou que voltaram a ficar visíveis)
  const vistos = {}; out.forEach((c) => { vistos[c.id] = true })
  const guard = Array.isArray(ext(canal).ocultos) ? ext(canal).ocultos : []
  guard.forEach((o) => { if (!vistos[o.id]) out.push(o) })
  out.sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0))
  return out
}

// Comentários ocultados ficam guardados no canal (extra.ocultos): a Meta não devolve os ocultos na lista dos posts,
// e sem isso o app não teria como mostrar de novo.
function ext(canal) { try { return JSON.parse(canal.getString("extra") || "{}") || {} } catch (e) { return {} } }
function gravaOcultos(app, canal, fn) {
  const fr = app.findRecordById("canais", canal.id)
  const x = ext(fr)
  x.ocultos = fn(Array.isArray(x.ocultos) ? x.ocultos : []).slice(0, 25)
  fr.set("extra", x)
  app.save(fr)
}
function guardaOculto(app, canal, id) {
  const M = require(`${__hooks}/meta.js`)
  let c = null
  try { c = M.graphGet(app, id, canal.getString("access_token"), { fields: "id,text,username,timestamp,like_count,media{id,caption,permalink,media_url,thumbnail_url}" }) } catch (e) {}
  if (!c || !c.id) return
  const m = c.media || {}
  const item = { id: c.id, texto: String(c.text || "").slice(0, 300), usuario: c.username || "", ts: c.timestamp || "", oculto: true, curtidas: +c.like_count || 0, respostas: [], respondido: false,
    post: { id: m.id || "", legenda: String(m.caption || "").slice(0, 120), img: m.thumbnail_url || m.media_url || "", link: m.permalink || "" } }
  gravaOcultos(app, canal, (l) => [item].concat(l.filter((o) => o.id !== c.id)))
}
function tiraOculto(app, canal, id) { gravaOcultos(app, canal, (l) => l.filter((o) => o.id !== id)) }

module.exports = { canalIG, idValido, falha, lista, guardaOculto, tiraOculto }
