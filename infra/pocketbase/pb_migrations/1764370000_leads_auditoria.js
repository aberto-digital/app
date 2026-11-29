/// <reference path="../pb_data/types.d.ts" />
// AbertoCore: dados de auditoria dos leads, lidos da planilha Leads (aba Leads) uma vez por dia.
// Só a equipe da abertodigital usa. Sem regras de API: só o servidor lê e escreve, pelas rotas
// de pb_hooks/leads_auditoria.pb.js. O repositório é público: aqui não entra nenhum dado de lead.
migrate((app) => {
  const c = new Collection({
    type: "base",
    name: "leads_auditoria",
    listRule: null,
    viewRule: null,
    createRule: null,
    updateRule: null,
    deleteRule: null,
    fields: [
      { type: "text", name: "lead_id", required: true, max: 40 },
      { type: "text", name: "empresa", max: 200 },
      { type: "text", name: "tel", max: 20 },
      { type: "text", name: "ig", max: 80 },
      { type: "json", name: "dados", maxSize: 200000 },
      { type: "autodate", name: "created", onCreate: true },
      { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
    ],
    indexes: [
      "CREATE UNIQUE INDEX idx_leads_auditoria_id ON leads_auditoria (lead_id)",
      "CREATE INDEX idx_leads_auditoria_tel ON leads_auditoria (tel)",
      "CREATE INDEX idx_leads_auditoria_ig ON leads_auditoria (ig)",
    ],
  })
  app.save(c)

  // chave que a planilha usa para enviar os dados (criada à mão no painel do PocketBase: um registro com o campo "chave")
  const cfg = new Collection({
    type: "base",
    name: "leads_sync",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [{ type: "text", name: "chave", max: 200 }],
  })
  app.save(cfg)
}, (app) => {
  app.delete(app.findCollectionByNameOrId("leads_sync"))
  app.delete(app.findCollectionByNameOrId("leads_auditoria"))
})
