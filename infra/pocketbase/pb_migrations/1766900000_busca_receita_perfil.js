/// <reference path="../pb_data/types.d.ts" />
// Busca de leads: a leitura do perfil do Instagram passa a trazer também a bio, o link e os posts recentes (sustentam o score e a oportunidade).
// Conferido em um perfil real em 28/12/2026. "todos" junta os valores de vários elementos e "aguarda" espera a grade de posts carregar.
migrate((app) => {
  app.findRecordsByFilter("busca_receitas", "site = 'instagram' && passo = 'perfil' && estado = 'ativa'", "", 5, 0).forEach((r) => {
    const j = JSON.parse(r.getString("json") || "{}")
    if (!j.campos) return
    j.campos.bio = j.campos.bio || { sel: "meta[name=\"description\"]", attr: "content", regex: "Instagram:\\s*[\"“](.*)[\"”]\\s*$" }
    j.campos.link = j.campos.link || { sel: "header a[href*=\"l.instagram.com\"]", attr: "href" }
    j.campos.posts = j.campos.posts || { sel: "a[href*=\"/p/\"], a[href*=\"/reel/\"]", attr: "href", regex: "/(?:p|reel)/([A-Za-z0-9_-]{10,})", todos: 12 }
    j.aguarda = ["posts"]
    r.set("json", j); app.save(r)
  })
}, () => {})
