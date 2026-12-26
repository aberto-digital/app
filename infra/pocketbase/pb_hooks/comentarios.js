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
  out.sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0))
  return out
}

module.exports = { canalIG, idValido, falha, lista }
