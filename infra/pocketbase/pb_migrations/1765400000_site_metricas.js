/// <reference path="../pb_data/types.d.ts" />
// AbertoCore: desempenho do site (Search Console e PageSpeed), lido uma vez por dia.
// - site_google: credenciais e o que acompanhar. Criada à mão no painel do PocketBase (um registro por empresa).
//   O repositório é público: aqui não entra nenhuma chave.
// - site_metricas: o último resultado de cada fonte ("gsc", "psi"). Só o servidor lê e escreve.
migrate((app) => {
  app.save(new Collection({
    type: "base", name: "site_google",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { type: "text", name: "empresa", required: true, max: 40 },
      { type: "text", name: "propriedade", max: 200 },     // ex.: sc-domain:abertodigital.com
      { type: "text", name: "client_id", max: 300 },
      { type: "text", name: "client_secret", max: 300 },
      { type: "text", name: "refresh_token", max: 600 },   // da conta dona do Search Console
      { type: "text", name: "psi_chave", max: 200 },       // chave da API do PageSpeed (opcional)
      { type: "text", name: "paginas", max: 2000 },        // URLs para o PageSpeed, uma por linha
    ],
    indexes: ["CREATE UNIQUE INDEX idx_site_google_empresa ON site_google (empresa)"],
  }))
  app.save(new Collection({
    type: "base", name: "site_metricas",
    listRule: null, viewRule: null, createRule: null, updateRule: null, deleteRule: null,
    fields: [
      { type: "text", name: "empresa", required: true, max: 40 },
      { type: "text", name: "fonte", required: true, max: 10 },
      { type: "json", name: "dados", maxSize: 300000 },
      { type: "text", name: "erro", max: 500 },
      { type: "autodate", name: "created", onCreate: true },
      { type: "autodate", name: "updated", onCreate: true, onUpdate: true },
    ],
    indexes: ["CREATE UNIQUE INDEX idx_site_metricas_fonte ON site_metricas (empresa, fonte)"],
  }))
}, (app) => {
  app.delete(app.findCollectionByNameOrId("site_metricas"))
  app.delete(app.findCollectionByNameOrId("site_google"))
})
