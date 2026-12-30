/// <reference path="../pb_data/types.d.ts" />
// O que a extensão está fazendo agora (etapa, quantos lidos), para o app mostrar a busca ao vivo, inclusive no celular.
migrate((app) => {
  const c = app.findCollectionByNameOrId("busca_tarefas")
  c.fields.add(new JSONField({ name: "progresso", maxSize: 3000 }))
  app.save(c)
}, (app) => {
  const c = app.findCollectionByNameOrId("busca_tarefas")
  c.fields.removeByName("progresso"); app.save(c)
})
