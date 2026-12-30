/// <reference path="../pb_data/types.d.ts" />
// Busca de leads pelo servidor (Apify): chave da conta, cota do mês e o que cada busca já leu. Sem regra de acesso: só o servidor lê.
migrate((app) => {
  app.save(new Collection({
    type: "base", name: "busca_servidor",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { type: "text", name: "chave", required: true, max: 60 }, // "config" ou "mem:<id da busca>"
      { type: "json", name: "dados", maxSize: 2000000 },
      { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_busca_servidor_chave ON busca_servidor (chave)"],
  }))
}, (app) => { app.delete(app.findCollectionByNameOrId("busca_servidor")) })
