/// <reference path="../pb_data/types.d.ts" />
// Busca de leads: conferida no Google Maps real em 28/12/2026, a receita inicial lia tudo menos o número de avaliações,
// que hoje fica em um span com role="img" ("338 avaliações"), não em um botão.
migrate((app) => {
  const troca = (r) => {
    const j = JSON.parse(r.getString("json") || "{}")
    if (!j.campos || !j.campos.avaliacoes) return
    j.campos.avaliacoes.sel = "[role=\"img\"][aria-label*=\"avalia\"]"
    r.set("json", j); app.save(r)
  }
  app.findRecordsByFilter("busca_receitas", "site = 'maps' && passo = 'negocio' && estado = 'ativa' && versao = 1", "", 5, 0).forEach(troca)
}, () => {})
