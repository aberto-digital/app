/// <reference path="../pb_data/types.d.ts" />
// AbertoCore: notificações push.
//   GET  /api/abertocore/push/chave        chave pública VAPID para o navegador se inscrever
//   POST /api/abertocore/push/inscreve     { endpoint, keys:{p256dh,auth}, aparelho, prefs }
//   POST /api/abertocore/push/sai          { endpoint }
//   POST /api/abertocore/push/teste        manda uma notificação de teste para os aparelhos do usuário

routerAdd("GET", "/api/abertocore/push/chave", (e) => {
  const P = require(`${__hooks}/push.js`)
  try { return e.json(200, { publicKey: P.chavePublica() }) }
  catch (err) { throw new BadRequestError(String(err.message || err)) }
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/push/inscreve", (e) => {
  const b = e.requestInfo().body || {}
  const ep = String(b.endpoint || ""), k = b.keys || {}
  if (!/^https:\/\//.test(ep) || !k.p256dh || !k.auth) throw new BadRequestError("Inscrição inválida.")
  let r
  try { r = $app.findFirstRecordByFilter("push_inscricoes", "endpoint = {:p}", { p: ep }) }
  catch (err) { r = new Record($app.findCollectionByNameOrId("push_inscricoes")) }
  r.set("usuario", e.auth.id); r.set("empresa", e.auth.getString("empresa"))
  r.set("endpoint", ep); r.set("p256dh", String(k.p256dh)); r.set("auth", String(k.auth))
  r.set("aparelho", String(b.aparelho || "").slice(0, 200))
  r.set("prefs", Object.assign({ mensagem: true, ia: true }, b.prefs || {}))
  $app.save(r)
  return e.json(200, { ok: true, prefs: r.get("prefs") })
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/push/sai", (e) => {
  const b = e.requestInfo().body || {}
  try {
    const r = $app.findFirstRecordByFilter("push_inscricoes", "endpoint = {:p} && usuario = {:u}", { p: String(b.endpoint || ""), u: e.auth.id })
    $app.delete(r)
  } catch (err) {}
  return e.json(200, { ok: true })
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/push/teste", (e) => {
  const P = require(`${__hooks}/push.js`)
  const r = P.envia($app, e.auth.getString("empresa"), "teste", { titulo: "AbertoCore", corpo: "Notificações ligadas neste aparelho ✅", url: "/#mensagens", tag: "teste" })
  return e.json(200, r)
}, $apis.requireAuth("users"))

// cliente escreveu: notifica
onRecordAfterCreateSuccess((e) => {
  try { require(`${__hooks}/push.js`).avisaMensagemNova(e.app, e.record, null) } catch (err) { e.app.logger().warn("push: aviso falhou", "erro", String(err)) }
  e.next()
}, "contatos")
onRecordAfterUpdateSuccess((e) => {
  try { require(`${__hooks}/push.js`).avisaMensagemNova(e.app, e.record, e.record.original()) } catch (err) { e.app.logger().warn("push: aviso falhou", "erro", String(err)) }
  e.next()
}, "contatos")

// aviso do Assistente de IA: notifica
onRecordAfterCreateSuccess((e) => {
  try {
    const r = e.record
    if (r.getString("de") === "ia" && r.getString("tipo") === "aviso") {
      const t = r.getString("txt")
      // o que o clique abre: o app decide pela mesma regra do sino (abreAlvo no index.html); o texto vai junto no corpo
      const ir = { ia: r.id, ts: r.getInt("ts") }
      if (r.getString("alvo")) ir.al = r.getString("alvo")
      if (r.getInt("contato")) ir.c = r.getInt("contato")
      // o aviso de depoimento novo (feito pelo formulário do site) tem interruptor e destino próprios
      const dep = /^Novo depoimento/.test(t)
      const alvo = r.getString("alvo") // aviso com destino (busca de leads): abre os leads daquela busca ou a tela
      if (alvo) {
        const leads = alvo.indexOf("leads:") === 0 ? alvo.slice(6) : ""
        require(`${__hooks}/push.js`).notifica(e.app, r.getString("empresa"), "ia", {
          titulo: leads === "prontas" ? "Mensagens prontas" : "Busca de leads", corpo: t, tag: leads === "prontas" ? "rascunhos-noite" : "busca-" + r.id, // uma por aviso: com a mesma etiqueta o iPhone troca a antiga sem tocar
           url: leads ? "/?busca=" + encodeURIComponent(leads) + "#mensagens" : "/#" + alvo.replace(/^tela:/, ""), alvo: ir,
        })
        e.next(); return
      }
      require(`${__hooks}/push.js`).notifica(e.app, r.getString("empresa"), dep ? "depoimento" : "ia", dep ? {
        titulo: "Novo depoimento", corpo: t.length > 180 ? t.slice(0, 177) + "…" : t, url: "/#depoimentos", tag: "depoimento", alvo: ir,
      } : {
        titulo: "Assistente AbertoCore", corpo: t.length > 180 ? t.slice(0, 177) + "…" : t, url: "/#mensagens", tag: "ia", ia: true,
        contato: r.getInt("contato") || null, alvo: ir,
      })
    }
  } catch (err) { e.app.logger().warn("push: aviso IA falhou", "erro", String(err)) }
  e.next()
}, "ia_chat")
