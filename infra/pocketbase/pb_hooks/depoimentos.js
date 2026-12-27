// AbertoCore: funções dos depoimentos do site (usadas por depoimentos.pb.js)

// "@ana.exemplo", "ana.exemplo" ou link do perfil -> "ana.exemplo" (vazio se inválido)
function arroba(t) {
  let s = String(t == null ? "" : t).trim()
  const m = s.match(/instagram\.com\/([A-Za-z0-9._]+)/i)
  if (m) s = m[1]
  s = s.replace(/^@+/, "")
  return /^[A-Za-z0-9._]{1,30}$/.test(s) ? s : ""
}

// só aceita link do Instagram (post, reel, perfil)
function linkInstagram(t) {
  const s = String(t == null ? "" : t).trim().slice(0, 300)
  const m = s.match(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\/[A-Za-z0-9._\/?=&%-]+$/i)
  if (!m) return ""
  return /^https?:\/\//i.test(s) ? s : "https://" + s
}

function tipoMidia(nome) {
  const ext = String(nome || "").split(".").pop().toLowerCase()
  if (/^(jpe?g|png|webp)$/.test(ext)) return "foto"
  if (/^(mp4|mov|webm)$/.test(ext)) return "video"
  return ""
}

function urlMidia(r) {
  const f = r.getString("midia")
  // caminho relativo à API: o site junta com o endereço da API (local ou produção)
  return f ? "/api/files/depoimentos/" + r.id + "/" + encodeURIComponent(f) : ""
}

function interna(r) {
  return {
    id: r.id, nome: r.getString("nome"), instagram: r.getString("instagram"), nota: r.getInt("nota"), texto: r.getString("texto"),
    metodo: r.getString("metodo"), link_post: r.getString("link_post"), marcou: r.getBool("marcou"), status: r.getString("status"),
    midia: urlMidia(r), midia_tipo: r.getString("midia_tipo"), origem: r.getString("origem"),
    ts: new Date(r.getString("created").replace(" ", "T")).getTime() || 0,
  }
}

// o que o site público recebe: só aprovados, sem dados internos
function publica(recs) {
  const itens = recs.map((r) => {
    const i = interna(r)
    return { id: i.id, nome: i.nome, instagram: i.instagram, nota: i.nota, texto: i.texto, metodo: i.metodo, link_post: i.link_post, midia: i.midia, midia_tipo: i.midia_tipo, ts: i.ts }
  })
  const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
  let soma = 0
  itens.forEach((i) => { dist[i.nota]++; soma += i.nota })
  return { total: itens.length, media: itens.length ? Math.round((soma / itens.length) * 10) / 10 : 0, dist: dist, itens: itens }
}

module.exports = { arroba, linkInstagram, tipoMidia, urlMidia, interna, publica }
