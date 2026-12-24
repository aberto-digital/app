/// <reference path="../pb_data/types.d.ts" />
// AbertoCore: extensão do Chrome para a busca de leads.
// - busca_pareamentos: códigos de uso único (guardados com hash) para conectar a extensão.
// - busca_extensoes: cada extensão conectada (token guardado com hash) e o aceite do aviso.
// - busca_tarefas: o que a extensão deve fazer (um perfil por dia).
// - busca_receitas: regras de leitura das páginas (JSON, nunca código). Estados: ativa, candidata, antiga, recusada.
// - busca_relatorios: esboço (sem dados pessoais) de páginas em que uma receita quebrou. Apagado em 7 dias.
// As receitas iniciais abaixo são um ponto de partida: os sites mudam, então o autoajuste (candidata aprovada pelo Julio) faz os ajustes.
// Só o servidor grava; o app e a extensão passam pelas rotas de busca_ext.pb.js.
migrate((app) => {
  const empresas = app.findCollectionByNameOrId("empresas")
  const rel = { type: "relation", name: "empresa", required: true, collectionId: empresas.id, maxSelect: 1, cascadeDelete: true }
  const auto = [{ type: "autodate", name: "created", onCreate: true }]
  const fechado = { listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null }
  app.save(new Collection(Object.assign({ type: "base", name: "busca_pareamentos", fields: [rel,
    { type: "text", name: "codigo_hash", max: 80 }, { type: "text", name: "expira", max: 30 }, { type: "bool", name: "usado" }].concat(auto),
    indexes: ["CREATE INDEX idx_busca_pareamentos_hash ON busca_pareamentos (codigo_hash)"] }, fechado)))
  app.save(new Collection(Object.assign({ type: "base", name: "busca_extensoes", fields: [rel,
    { type: "text", name: "token_hash", max: 80 }, { type: "text", name: "nome", max: 60 }, { type: "bool", name: "ativo" },
    { type: "json", name: "aceite", maxSize: 2000 }, { type: "text", name: "ultimo_uso", max: 30 }].concat(auto),
    indexes: ["CREATE INDEX idx_busca_extensoes_token ON busca_extensoes (token_hash)"] }, fechado)))
  app.save(new Collection(Object.assign({ type: "base", name: "busca_tarefas", fields: [rel,
    { type: "text", name: "perfil_id", max: 30 }, { type: "text", name: "dia", max: 10 },
    { type: "select", name: "estado", values: ["pendente", "em_andamento", "concluida", "falhou"], maxSelect: 1 },
    { type: "json", name: "passos", maxSize: 20000 }, { type: "text", name: "iniciada", max: 30 }, { type: "text", name: "motivo", max: 300 }].concat(auto),
    indexes: ["CREATE INDEX idx_busca_tarefas_empresa ON busca_tarefas (empresa, estado)"] }, fechado)))
  const receitas = new Collection(Object.assign({ type: "base", name: "busca_receitas", fields: [
    { type: "text", name: "site", max: 20 }, { type: "text", name: "passo", max: 30 }, { type: "number", name: "versao", onlyInt: true },
    { type: "select", name: "estado", values: ["ativa", "candidata", "antiga", "recusada"], maxSelect: 1 },
    { type: "json", name: "json", maxSize: 50000 }, { type: "text", name: "motivo", max: 400 },
    { type: "text", name: "anterior", max: 30 }, { type: "text", name: "ativada_em", max: 30 }].concat(auto),
    indexes: ["CREATE INDEX idx_busca_receitas_site ON busca_receitas (site, passo, estado)"] }, fechado))
  app.save(receitas)
  app.save(new Collection(Object.assign({ type: "base", name: "busca_relatorios", fields: [rel,
    { type: "text", name: "site", max: 20 }, { type: "text", name: "passo", max: 30 }, { type: "text", name: "dia", max: 10 },
    { type: "text", name: "esboco", max: 60000 }, { type: "json", name: "faltando", maxSize: 5000 }, { type: "bool", name: "tratado" }].concat(auto),
    indexes: ["CREATE INDEX idx_busca_relatorios_dia ON busca_relatorios (dia)"] }, fechado)))

  const iniciais = [
    ["maps", "lista", { lista: { sel: "a.hfpxzc", attr: "href", obrig: true }, rolagem: "div[role=\"feed\"]" }],
    ["maps", "negocio", { campos: {
      nome: { sel: "h1", obrig: true },
      endereco: { sel: "button[data-item-id=\"address\"]", attr: "aria-label", limpa: "^[^:]*:\\s*" },
      telefone: { sel: "button[data-item-id^=\"phone\"]", attr: "aria-label", limpa: "^[^:]*:\\s*" },
      site: { sel: "a[data-item-id=\"authority\"]", attr: "href" },
      nota: { sel: "div[role=\"img\"][aria-label*=\"estrela\"]", attr: "aria-label", regex: "([\\d,]+)" },
      avaliacoes: { sel: "button[aria-label*=\"avalia\"]", attr: "aria-label", regex: "([\\d.]+)\\s*avalia" } } }],
    ["google", "busca", { lista: { sel: "a[href*=\"instagram.com/\"]", attr: "href", regex: "instagram\\.com/([A-Za-z0-9._]{2,30})", obrig: true } }],
    ["instagram", "perfil", { campos: {
      nome: { sel: "meta[property=\"og:title\"]", attr: "content", regex: "^(.*?)\\s*\\(@", obrig: true },
      seguidores: { sel: "meta[property=\"og:description\"]", attr: "content", regex: "^([\\d.,KMkm]+)\\s*(?:Followers|seguidores)" },
      whatsapp: { sel: "a[href*=\"wa.me\"]", attr: "href" },
      ultima_postagem: { sel: "time[datetime]", attr: "datetime" } } }],
  ]
  iniciais.forEach((x) => {
    const r = new Record(receitas)
    r.set("site", x[0]); r.set("passo", x[1]); r.set("versao", 1); r.set("estado", "ativa"); r.set("json", x[2]); r.set("motivo", "Receita inicial (ainda não validada em páginas reais)")
    app.save(r)
  })
}, (app) => {
  ;["busca_relatorios", "busca_receitas", "busca_tarefas", "busca_extensoes", "busca_pareamentos"].forEach((n) => app.delete(app.findCollectionByNameOrId(n)))
})
