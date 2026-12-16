/// <reference path="../pb_data/types.d.ts" />
// AbertoCore: id da propriedade do Google Analytics 4 (só números) para o cartão do site no Dashboard.
migrate((app) => {
  const c = app.findCollectionByNameOrId("site_google")
  c.fields.add(new TextField({ name: "ga_propriedade", max: 30 }))
  app.save(c)
}, (app) => {
  const c = app.findCollectionByNameOrId("site_google")
  c.fields.removeByName("ga_propriedade")
  app.save(c)
})
