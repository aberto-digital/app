/// <reference path="../pb_data/types.d.ts" />
// AbertoCore: depoimentos de clientes enviados pelo site (formulário/QR Code).
// Só o servidor lê e grava (regras nulas): o site público usa as rotas de depoimentos.pb.js
// e a empresa aprova ou recusa pelo AbertoCore antes de o depoimento aparecer no site.
migrate((app) => {
  const empresas = app.findCollectionByNameOrId("empresas")
  const c = new Collection({
    type: "base",
    name: "depoimentos",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { type: "relation", name: "empresa", required: true, collectionId: empresas.id, maxSelect: 1, cascadeDelete: true },
      { type: "text", name: "nome", required: true, max: 80 },
      { type: "text", name: "instagram", required: true, max: 40 },
      { type: "number", name: "nota", required: true, onlyInt: true, min: 1, max: 5 },
      { type: "text", name: "texto", required: true, max: 1200 },
      { type: "text", name: "metodo", max: 60 },
      { type: "text", name: "link_post", max: 300 },
      { type: "bool", name: "marcou" },
      { type: "bool", name: "autorizou" },
      { type: "select", name: "status", required: true, maxSelect: 1, values: ["pendente", "aprovado", "recusado"] },
      { type: "select", name: "midia_tipo", maxSelect: 1, values: ["foto", "video"] },
      {
        // link impossível de adivinhar (id + nome com sufixo aleatório); só é divulgado quando aprovado
        type: "file", name: "midia", maxSelect: 1, maxSize: 60 * 1024 * 1024, protected: false,
        mimeTypes: ["image/jpeg", "image/png", "image/webp", "video/mp4", "video/quicktime", "video/webm"],
      },
      { type: "text", name: "origem", max: 40 },
      { type: "number", name: "ts_decisao", onlyInt: true },
      { type: "autodate", name: "created", onCreate: true },
      { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE INDEX idx_depoimentos_empresa ON depoimentos (empresa, status, created)"],
  })
  app.save(c)
}, (app) => {
  try { app.delete(app.findCollectionByNameOrId("depoimentos")) } catch (e) {}
})
