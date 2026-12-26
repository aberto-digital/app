/// <reference path="../pb_data/types.d.ts" />
// AbertoCore: Instagram Direct, Facebook Messenger e a tela Canais
//   GET  /api/meta/webhook                 verificação do webhook (Instagram e Página)
//   POST /api/meta/webhook                 mensagens do Direct e do Messenger (assinatura conferida)
//   GET  /api/abertocore/canais            canais ligados à empresa (sem tokens) + ids públicos do app da Meta
//   POST /api/abertocore/canais/meta       liga canais pelo Login do Facebook (code do SDK)
//   POST /api/abertocore/canais/desligar   desliga um canal
//   POST /api/abertocore/social/enviar     a equipe responde pelo Instagram ou Messenger

routerAdd("GET", "/api/meta/webhook", (e) => {
  const W = require(`${__hooks}/wa.js`)
  const q = e.request.url.query()
  const m = W.metaApp($app)
  const esperado = m && m.getString("verify_token")
  // O verify token só prova à Meta que a URL é nossa; quem protege os eventos é a
  // assinatura X-Hub-Signature-256 (app_secret). Por isso aceitamos também um valor
  // público fixo, que pode ser digitado no painel da Meta sem manusear segredo.
  const PUBLICO = "abertocore-webhook-meta"
  const t = q.get("hub.verify_token")
  if (q.get("hub.mode") === "subscribe" && ((esperado && t === esperado) || t === PUBLICO)) return e.string(200, q.get("hub.challenge"))
  return e.string(403, "forbidden")
})

routerAdd("POST", "/api/meta/webhook", (e) => {
  const W = require(`${__hooks}/wa.js`)
  const M = require(`${__hooks}/meta.js`)
  const bruto = toString(e.request.body)
  const m = W.metaApp($app)
  const segredo = m && m.getString("app_secret")
  const assinatura = e.request.header.get("X-Hub-Signature-256") || ""
  if (!segredo || assinatura !== "sha256=" + $security.hs256(bruto, segredo)) {
    $app.logger().warn("meta: assinatura inválida no webhook")
    return e.string(401, "invalid signature")
  }
  let corpo
  try { corpo = JSON.parse(bruto) } catch (err) { return e.string(400, "bad json") }
  try {
    const n = M.processaWebhook($app, corpo)
    if (n) $app.logger().info("meta: mensagens recebidas", "n", n, "objeto", corpo.object)
    // webhook que não gravou nenhuma mensagem: registra só o formato (tipos de evento), sem o texto, para descobrir por que uma resposta não entrou
    else {
      const forma = (corpo.entry || []).map((en) => ((en.messaging || []).concat(en.standby || []).map((ev) =>
        ev.read ? "read" : ev.delivery ? "delivery" : ev.message ? ("message" + (ev.message.is_echo ? ":eco" : "") + (ev.message.mid ? "" : ":sem_mid") + (ev.message.text ? ":texto" : "") + ((ev.message.attachments || [])[0] ? ":" + ev.message.attachments[0].type : "") + (ev.message.is_deleted ? ":apagada" : "")) : "outro:" + Object.keys(ev).join("+")
      ).concat((en.changes || []).map((ch) => "change:" + ch.field))).join(",")).join(" | ")
      $app.logger().info("meta: webhook sem mensagem nova", "objeto", String(corpo.object), "forma", forma)
    }
  } catch (err) { $app.logger().error("meta: erro ao processar webhook", "erro", String(err)) }
  return e.string(200, "ok")
})

routerAdd("GET", "/api/abertocore/canais", (e) => {
  const W = require(`${__hooks}/wa.js`)
  const M = require(`${__hooks}/meta.js`)
  const empresaId = e.auth.getString("empresa")
  const lista = M.canaisDaEmpresa($app, empresaId).map((c) => ({
    id: c.id, tipo: c.getString("tipo"), nome: c.getString("nome"), conta: c.getString("conta") || c.getString("numero"),
    numero: c.getString("numero"), desde: c.getString("created"),
  }))
  const m = W.metaApp($app)
  return e.json(200, {
    canais: lista,
    meta: m ? { app_id: m.getString("app_id"), versao: m.getString("versao_api") || "v25.0",
      config_whatsapp: m.getString("config_whatsapp"), config_social: m.getString("config_social") } : null,
    pode: e.auth.getString("papel") !== "equipe",
  })
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/canais/meta", (e) => {
  const M = require(`${__hooks}/meta.js`)
  if (e.auth.getString("papel") === "equipe") throw new ForbiddenError("Só o dono ou o administrador conecta canais.")
  const empresaId = e.auth.getString("empresa")
  const b = e.requestInfo().body || {}
  const st = $app.store()
  const chave = "metaTok:" + e.auth.id
  try {
    if (b.tipo === "whatsapp") {
      const lig = M.ligaWhatsApp($app, empresaId, String(b.code || ""), String(b.waba_id || ""), String(b.phone_number_id || ""))
      return e.json(200, { ok: true, ligados: [lig] })
    }
    // Instagram + Messenger: 1º passo troca o code e lista as Páginas; 2º passo (page_id) liga a escolhida
    let tok = null, paginas = null
    if (b.code) {
      tok = M.trocaCodigo($app, String(b.code))
      paginas = M.paginasDoToken($app, tok)
      st.set(chave, { tok: tok, ts: Date.now() })
    } else {
      const v = st.get(chave)
      if (!v || Date.now() - v.ts > 15 * 60000) throw new Error("A autorização expirou. Clique em Conectar de novo.")
      tok = v.tok
      paginas = M.paginasDoToken($app, tok)
    }
    if (!paginas.length) throw new Error("Nenhuma Página do Facebook foi autorizada. Na janela da Meta, marque a Página (e o Instagram ligado a ela).")
    const escolhida = b.page_id ? paginas.filter((p) => p.id === String(b.page_id))[0] : (paginas.length === 1 ? paginas[0] : null)
    if (!escolhida) {
      return e.json(200, { ok: true, escolher: paginas.map((p) => ({ id: p.id, nome: p.name, instagram: p.instagram_business_account ? (p.instagram_business_account.username || "sim") : "" })) })
    }
    const ligados = M.ligaPagina($app, empresaId, escolhida)
    st.remove(chave)
    return e.json(200, { ok: true, ligados: ligados })
  } catch (err) {
    $app.logger().warn("canais: falha ao conectar", "erro", String(err.message || err))
    throw new BadRequestError(String(err.message || err))
  }
}, $apis.requireAuth("users"))

// Número de teste da Meta (painel do app > WhatsApp > Etapa 1): liga pelo ID do número, ID da conta e token
routerAdd("POST", "/api/abertocore/canais/whatsapp-teste", (e) => {
  const M = require(`${__hooks}/meta.js`)
  if (e.auth.getString("papel") === "equipe") throw new ForbiddenError("Só o dono ou o administrador conecta canais.")
  const b = e.requestInfo().body || {}
  const tok = String(b.token || "").trim()
  if (!tok) throw new BadRequestError("Cole o token de acesso do painel da Meta.")
  try {
    const lig = M.ligaWhatsAppComToken($app, e.auth.getString("empresa"), tok, String(b.waba_id || "").trim(), String(b.phone_number_id || "").trim())
    return e.json(200, { ok: true, ligados: [lig] })
  } catch (err) {
    $app.logger().warn("canais: falha ao ligar número de teste", "erro", String(err.message || err))
    throw new BadRequestError(String(err.message || err))
  }
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/canais/desligar", (e) => {
  if (e.auth.getString("papel") === "equipe") throw new ForbiddenError("Só o dono ou o administrador desliga canais.")
  const b = e.requestInfo().body || {}
  let c
  try { c = $app.findRecordById("canais", String(b.id || "")) } catch (err) { throw new NotFoundError("Canal não encontrado.") }
  if (c.getString("empresa") !== e.auth.getString("empresa")) throw new NotFoundError("Canal não encontrado.")
  c.set("ativo", false)
  $app.save(c)
  return e.json(200, { ok: true })
}, $apis.requireAuth("users"))

routerAdd("POST", "/api/abertocore/social/enviar", (e) => {
  const W = require(`${__hooks}/wa.js`)
  const M = require(`${__hooks}/meta.js`)
  const empresaId = e.auth.getString("empresa")
  const b = e.requestInfo().body || {}
  const texto = String(b.texto || "").trim()
  const localId = parseInt(b.contato, 10)
  if (!texto || !localId) throw new BadRequestError("Mensagem vazia.")
  if (texto.length > 1000) throw new BadRequestError("Mensagem muito longa (máximo 1000 caracteres no Instagram e no Messenger).")
  let rec
  try { rec = $app.findFirstRecordByFilter("contatos", "empresa = {:e} && local_id = {:l}", { e: empresaId, l: localId }) }
  catch (err) { throw new NotFoundError("Contato não encontrado no servidor. Aguarde salvar e tente de novo.") }
  // contato juntado: a identidade escolhida (ig/fb) pode estar nos apelidos
  const todos = [rec.getString("social_id")].concat((rec.getString("aliases") || "").split(" ")).filter(Boolean)
  const pref = b.via === "fb" ? "fb:" : b.via === "ig" ? "ig:" : null
  const sid = todos.find((x) => pref ? x.indexOf(pref) === 0 : (x.indexOf("ig:") === 0 || x.indexOf("fb:") === 0)) || ""
  const tipo = sid.indexOf("ig:") === 0 ? "instagram" : sid.indexOf("fb:") === 0 ? "messenger" : null
  if (!tipo) throw new BadRequestError("Este contato não veio do Instagram nem do Messenger.")
  const canal = M.canalDaEmpresaTipo($app, empresaId, tipo)
  if (!canal) throw new BadRequestError((tipo === "instagram" ? "O Instagram" : "O Messenger") + " desta empresa não está conectado.")
  let mid
  try { mid = M.enviaSocial($app, canal, sid.slice(3), texto) }
  catch (err) {
    const msg = String(err.message || err)
    if (/outside of allowed window|\(#10\)|2018278|fora do período|fora da janela|24 ?h/i.test(msg)) throw new BadRequestError("Passaram 24 horas desde a última mensagem do cliente. A Meta só permite responder livremente dentro desse prazo.")
    throw new BadRequestError("A Meta recusou a mensagem: " + msg)
  }
  const d = W.lerDados(rec)
  d.msgs = W.unirMsgs(d.msgs, [{ de: "eq", txt: texto, ts: Date.now(), wa: mid, k: b.k || undefined, st: "sent" }])
  d.status = "esperando"
  d.bot = Object.assign({}, d.bot || {}, { modo: "humano", ate: Date.now() + 12 * 3600000 })
  rec.set("dados", d)
  $app.save(rec)
  return e.json(200, { ok: true, mid: mid, dados: d })
}, $apis.requireAuth("users"))

// Acha o contato, a identidade (ig/fb) e o canal para uma ação social (reagir, marcar como visto).
function _alvoSocial(e, b) {
  const M = require(`${__hooks}/meta.js`)
  const empresaId = e.auth.getString("empresa")
  const localId = parseInt(b.contato, 10)
  if (!localId) throw new BadRequestError("Contato inválido.")
  let rec
  try { rec = $app.findFirstRecordByFilter("contatos", "empresa = {:e} && local_id = {:l}", { e: empresaId, l: localId }) }
  catch (err) { throw new NotFoundError("Contato não encontrado no servidor.") }
  const todos = [rec.getString("social_id")].concat((rec.getString("aliases") || "").split(" ")).filter(Boolean)
  const pref = b.via === "fb" ? "fb:" : b.via === "ig" ? "ig:" : null
  const sid = todos.find((x) => pref ? x.indexOf(pref) === 0 : (x.indexOf("ig:") === 0 || x.indexOf("fb:") === 0)) || ""
  const tipo = sid.indexOf("ig:") === 0 ? "instagram" : sid.indexOf("fb:") === 0 ? "messenger" : null
  if (!tipo) throw new BadRequestError("Este contato não veio do Instagram nem do Messenger.")
  const canal = M.canalDaEmpresaTipo($app, empresaId, tipo)
  if (!canal) throw new BadRequestError("O canal desta empresa não está conectado.")
  return { rec: rec, canal: canal, pessoa: sid.slice(3) }
}

// marca as mensagens do cliente como vistas (a pessoa vê "visto" na conversa)
routerAdd("POST", "/api/abertocore/social/visto", (e) => {
  const M = require(`${__hooks}/meta.js`)
  const a = _alvoSocial(e, e.requestInfo().body || {})
  try { M.acaoSocial($app, a.canal, a.pessoa, "mark_seen") } catch (err) { $app.logger().warn("meta: mark_seen falhou", "erro", String(err.message || err)) }
  return e.json(200, { ok: true })
}, $apis.requireAuth("users"))

// reage com coração a uma mensagem do cliente (ou tira a reação)
routerAdd("POST", "/api/abertocore/social/reagir", (e) => {
  const M = require(`${__hooks}/meta.js`)
  const W = require(`${__hooks}/wa.js`)
  const b = e.requestInfo().body || {}
  const mid = String(b.mid || "")
  if (!mid) throw new BadRequestError("Mensagem inválida.")
  const a = _alvoSocial(e, b)
  try {
    if (b.remover) M.acaoSocial($app, a.canal, a.pessoa, "unreact", { payload: { message_id: mid } })
    else M.acaoSocial($app, a.canal, a.pessoa, "react", { payload: { message_id: mid, reaction: "love" } })
  } catch (err) { throw new BadRequestError("A Meta recusou a reação: " + String(err.message || err)) }
  const d = W.lerDados(a.rec)
  const m = (d.msgs || []).find((x) => x.wa === mid)
  if (m) { if (b.remover) delete m.reacaoEq; else m.reacaoEq = true; a.rec.set("dados", d); $app.save(a.rec) }
  return e.json(200, { ok: true })
}, $apis.requireAuth("users"))

// Reassina as Páginas ligadas (garante os campos novos do webhook, como leitura e entrega).
cronAdd("meta-assina", "23 */6 * * *", () => {
  const M = require(`${__hooks}/meta.js`)
  try {
    $app.findRecordsByFilter("canais", "tipo = 'messenger' && ativo = true", "", 0, 0).forEach((c) => {
      try { M.assinaPagina($app, c.getString("page_id"), c.getString("access_token")) } catch (e) { $app.logger().warn("meta: reassinatura falhou", "erro", String(e)) }
    })
  } catch (e) {}
})

// Equipe ligou a chave da IA numa conversa (dados.iaRetoma): responde já a última mensagem do cliente, se ainda não foi respondida.
cronAdd("ia-retoma", "* * * * *", () => {
  const M = require(`${__hooks}/meta.js`), W = require(`${__hooks}/wa.js`)
  let recs = []
  try { recs = $app.findRecordsByFilter("contatos", "dados ~ '\"iaRetoma\":'", "-updated", 5, 0) } catch (e) { return }
  recs.forEach((rec) => {
    try {
      const d = JSON.parse(rec.getString("dados") || "{}")
      if (!d.iaRetoma) return
      const ts = d.iaRetoma
      delete d.iaRetoma
      rec.set("dados", d); $app.save(rec)
      const ult = (d.msgs || []).filter((m) => m.de !== "sis").pop()
      if (!ult || ult.de !== "cli" || d.ignorado || d.iaModo !== "on" || Date.now() - ts > 6 * 3600000) return
      const sid = rec.getString("social_id"), pre = sid.slice(0, 3), emp = rec.getString("empresa")
      if (pre === "ig:" || pre === "fb:") {
        const tipo = pre === "ig:" ? "instagram" : "messenger"
        const canal = M.canalDaEmpresaTipo($app, emp, tipo)
        if (canal) M.iaSocial($app, canal, tipo, rec, true)
      } else if (rec.getString("wa_id")) {
        const canal = W.canalDaEmpresa($app, emp)
        if (canal) W.iaWhatsApp($app, canal, rec, true)
      }
    } catch (e) { $app.logger().warn("ia-retoma: falhou", "erro", String(e)) }
  })
})

// A IA deu erro (Gemini sobrecarregado ou lento): tenta responder de novo no Instagram/Messenger,
// até 3 vezes, se a última mensagem ainda for do cliente e tiver menos de 2 horas.
cronAdd("ia-retenta", "*/4 * * * *", () => {
  const M = require(`${__hooks}/meta.js`)
  let recs = []
  try { recs = $app.findRecordsByFilter("contatos", "dados ~ '\"tentar\":' && (social_id ~ 'ig:%' || social_id ~ 'fb:%')", "-updated", 5, 0) } catch (e) { return }
  recs.forEach((rec) => {
    try {
      const d = JSON.parse(rec.getString("dados") || "{}")
      const q = d.iaQuieta || {}
      if (!q.tentar || q.tentar > 3 || Date.now() - (q.ts || 0) < 3 * 60000) return
      const ult = (d.msgs || []).filter((m) => m.de !== "sis").pop()
      if (!ult || ult.de !== "cli" || Date.now() - (ult.ts || 0) > 2 * 3600000 || d.ignorado) return
      const tipo = rec.getString("social_id").slice(0, 3) === "ig:" ? "instagram" : "messenger"
      const canal = M.canalDaEmpresaTipo($app, rec.getString("empresa"), tipo)
      if (canal) M.iaSocial($app, canal, tipo, rec, true)
    } catch (e) { $app.logger().warn("ia-retenta: falhou", "erro", String(e)) }
  })
})
