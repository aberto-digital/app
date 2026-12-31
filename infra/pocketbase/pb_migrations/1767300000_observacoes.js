/// <reference path="../pb_data/types.d.ts" />
// Observação do atendimento: um registro por empresa com o período, os princípios do negócio e o que já foi lido. Sem regra de acesso: só o servidor lê.
migrate((app) => {
  const empresas = app.findCollectionByNameOrId("empresas")
  app.save(new Collection({
    type: "base", name: "observacoes",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { type: "relation", name: "empresa", required: true, collectionId: empresas.id, maxSelect: 1, cascadeDelete: true },
      { type: "json", name: "dados", maxSize: 500000 },
      { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_observacoes_empresa ON observacoes (empresa)"],
  }))
}, (app) => { app.delete(app.findCollectionByNameOrId("observacoes")) })
