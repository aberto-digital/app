/// <reference path="../pb_data/types.d.ts" />
// Depoimentos: vídeos grandes. O celular grava vídeos de 100 MB ou mais, então o envio aceita até 400 MB
// e o servidor converte para um MP4 leve (depoimentos.js, comprimeVideo). "processando" fica ligado
// enquanto a conversão roda; nesse tempo o depoimento não pode ser aprovado.
migrate((app) => {
  const c = app.findCollectionByNameOrId("depoimentos")
  c.fields.getByName("midia").maxSize = 400 * 1024 * 1024
  c.fields.add(new BoolField({ name: "processando" }))
  app.save(c)
}, (app) => {
  const c = app.findCollectionByNameOrId("depoimentos")
  c.fields.getByName("midia").maxSize = 60 * 1024 * 1024
  c.fields.removeByName("processando")
  app.save(c)
})
