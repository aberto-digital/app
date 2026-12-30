/// <reference path="../pb_data/types.d.ts" />
// Aviso do assistente com destino: "leads:<rodada>" abre só os leads daquela busca; "tela:<nome>" abre uma tela do app.
migrate((app) => {
  const c = app.findCollectionByNameOrId("ia_chat")
  c.fields.add(new TextField({ name: "alvo", max: 80 }))
  app.save(c)
}, (app) => {
  const c = app.findCollectionByNameOrId("ia_chat")
  c.fields.removeByName("alvo"); app.save(c)
})
