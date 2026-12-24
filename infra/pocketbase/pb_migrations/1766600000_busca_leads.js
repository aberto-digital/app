/// <reference path="../pb_data/types.d.ts" />
// AbertoCore: busca diária de leads (plus).
// - busca_perfis: cada busca salva da empresa (critérios, meta, recorrência, modo de aprovação e números).
// - busca_lotes: o resultado de cada varredura (itens para aprovar, números e erros das fontes).
// O app só lê o que é da própria empresa; quem grava é o servidor (rotas e cron de busca_leads.pb.js).
migrate((app) => {
  const empresas = app.findCollectionByNameOrId("empresas")
  const regra = "@request.auth.id != '' && empresa = @request.auth.empresa"
  app.save(new Collection({
    type: "base", name: "busca_perfis",
    listRule: regra, viewRule: regra, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { type: "relation", name: "empresa", required: true, collectionId: empresas.id, maxSelect: 1, cascadeDelete: true },
      { type: "text", name: "nome", max: 80 },
      { type: "json", name: "perfil", maxSize: 20000 },
      { type: "bool", name: "ativo" },
      { type: "select", name: "modo", values: ["manual", "auto"], maxSelect: 1 },
      { type: "text", name: "ultima_exec", max: 10 },
      { type: "json", name: "stats", maxSize: 20000 },
      { type: "autodate", name: "created", onCreate: true },
      { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE INDEX idx_busca_perfis_empresa ON busca_perfis (empresa)"],
  }))
  app.save(new Collection({
    type: "base", name: "busca_lotes",
    listRule: regra, viewRule: regra, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { type: "relation", name: "empresa", required: true, collectionId: empresas.id, maxSelect: 1, cascadeDelete: true },
      { type: "text", name: "perfil_id", max: 30 },
      { type: "text", name: "dia", max: 10 },
      { type: "select", name: "status", values: ["pendente", "aprovado", "descartado"], maxSelect: 1 },
      { type: "json", name: "itens", maxSize: 2000000 },
      { type: "json", name: "stats", maxSize: 20000 },
      { type: "json", name: "erros", maxSize: 20000 },
      { type: "autodate", name: "created", onCreate: true },
    ],
    indexes: ["CREATE INDEX idx_busca_lotes_empresa ON busca_lotes (empresa, dia)"],
  }))
}, (app) => {
  app.delete(app.findCollectionByNameOrId("busca_lotes"))
  app.delete(app.findCollectionByNameOrId("busca_perfis"))
})
