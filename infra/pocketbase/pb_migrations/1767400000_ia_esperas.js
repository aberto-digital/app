/// <reference path="../pb_data/types.d.ts" />
// Espera longa da IA (mais de 20 s): um registro por contato com a hora de responder. Sem regra de acesso: só o servidor lê.
migrate((app) => {
  const empresas = app.findCollectionByNameOrId("empresas"), contatos = app.findCollectionByNameOrId("contatos")
  app.save(new Collection({
    type: "base", name: "ia_esperas",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { type: "relation", name: "empresa", required: true, collectionId: empresas.id, maxSelect: 1, cascadeDelete: true },
      { type: "relation", name: "contato", required: true, collectionId: contatos.id, maxSelect: 1, cascadeDelete: true },
      { type: "number", name: "ate" },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_ia_esperas_contato ON ia_esperas (contato)", "CREATE INDEX idx_ia_esperas_ate ON ia_esperas (ate)"],
  }))
}, (app) => { app.delete(app.findCollectionByNameOrId("ia_esperas")) })
