// AbertoCore: Instagram Direct e Facebook Messenger (Graph API da Meta) e a conexão de canais
// pelo próprio app (Login do Facebook para Empresas / cadastro incorporado do WhatsApp).
// Funções compartilhadas, carregadas com require pelos handlers de meta.pb.js e wa.js.

const W = require(`${__hooks}/wa.js`)

function base() { return $os.getenv("ABERTOCORE_GRAPH_BASE") || "https://graph.facebook.com" }
function versao(app) { const m = W.metaApp(app); return (m && m.getString("versao_api")) || "v25.0" }
function url(app, caminho) { return base() + "/" + versao(app) + "/" + caminho }

function erroGraph(res) {
  const j = res.json || {}
  return (j.error && (j.error.error_user_msg || j.error.message)) || ("HTTP " + res.statusCode)
}

function graphGet(app, caminho, token, params) {
  const q = Object.keys(params || {}).map((k) => k + "=" + encodeURIComponent(params[k])).join("&")
  const res = $http.send({ url: url(app, caminho) + (q ? "?" + q : ""), method: "GET",
    headers: { "Authorization": "Bearer " + token }, timeout: 20 })
  if (res.statusCode >= 300) throw new Error(erroGraph(res))
  return res.json || {}
}

function graphPost(app, caminho, token, corpo) {
  const res = $http.send({ url: url(app, caminho), method: "POST",
    headers: { "Authorization": "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(corpo || {}), timeout: 20 })
  if (res.statusCode >= 300) throw new Error(erroGraph(res))
  return res.json || {}
}

function graphDelete(app, caminho, token) {
  const res = $http.send({ url: url(app, caminho), method: "DELETE",
    headers: { "Authorization": "Bearer " + token }, timeout: 20 })
  if (res.statusCode >= 300) throw new Error(erroGraph(res))
  return res.json || {}
}

// ---------- canais ----------
function canalSocial(app, tipo, contaId) {
  const campo = tipo === "instagram" ? "ig_id" : "page_id"
  try { return app.findFirstRecordByFilter("canais", campo + " = {:c} && tipo = {:t} && ativo = true", { c: contaId, t: tipo }) } catch (e) { return null }
}
function canaisDaEmpresa(app, empresaId) {
  return app.findRecordsByFilter("canais", "empresa = {:e} && ativo = true", "tipo", 0, 0, { e: empresaId })
}
function canalDaEmpresaTipo(app, empresaId, tipo) {
  try { return app.findFirstRecordByFilter("canais", "empresa = {:e} && tipo = {:t} && ativo = true", { e: empresaId, t: tipo }) } catch (e) { return null }
}

// ---------- contatos vindos do Instagram / Messenger ----------
const ROTULO = { instagram: "Instagram", messenger: "Facebook" }

function nomePerfil(app, canal, tipo, pessoaId) {
  try {
    if (tipo === "instagram") {
      const j = graphGet(app, pessoaId, canal.getString("access_token"), { fields: "name,username" })
      return { nome: j.name || (j.username ? "@" + j.username : ""), usuario: j.username || "" }
    }
    const j = graphGet(app, pessoaId, canal.getString("access_token"), { fields: "first_name,last_name,name" })
    return { nome: j.name || [j.first_name, j.last_name].filter(Boolean).join(" "), usuario: "" }
  } catch (e) { return { nome: "", usuario: "" } }
}

function normIg(v) { return String(v || "").trim().toLowerCase().replace(/^https?:\/\/(www\.)?instagram\.com\//, "").replace(/^@/, "").replace(/[\/?#].*$/, "") }

// contato da empresa que já tem este @ do Instagram (no campo usuário ou no @ do lead). Só vale se for um só.
function acharPorUsuario(app, empresaId, usuario) {
  const u = normIg(usuario)
  if (!u) return null
  let recs = []
  try { recs = app.findRecordsByFilter("contatos", "empresa = {:e} && dados ~ {:u}", "", 20, 0, { e: empresaId, u: u }) } catch (e) { return null }
  const certos = recs.filter((r) => { const d = W.lerDados(r); return normIg(d.usuario) === u || normIg(d.lead && d.lead.insta) === u })
  return certos.length === 1 ? certos[0] : null
}

// plano B quando o Instagram não revela o @: o nome do perfil bate com o nome do negócio de UM lead que ainda não tem conversa ligada
function normNome(v) { return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() }
function acharLeadPorNome(app, empresaId, nome) {
  const n = normNome(nome)
  if (n.length < 4) return null
  let recs = []
  try { recs = app.findRecordsByFilter("contatos", "empresa = {:e} && dados ~ {:l} && social_id = ''", "", 500, 0, { e: empresaId, l: '"lead"' }) } catch (e) { return null }
  const certos = recs.filter((r) => { const d = W.lerDados(r); const L = d.lead || {}; return normNome(d.negocio) === n || normNome(L.negocio) === n || normNome(r.getString("nome")) === n })
  return certos.length === 1 ? certos[0] : null
}

// liga uma identidade do Instagram a um contato que já existe (como o e-mail faz)
function ligaSocial(rec, sid, usuario) {
  if (rec.getString("social_id") !== sid && (rec.getString("aliases") || "").indexOf(" " + sid + " ") < 0) {
    if (!rec.getString("social_id")) rec.set("social_id", sid)
    else rec.set("aliases", " " + (rec.getString("aliases") || "").split(" ").filter(Boolean).concat([sid]).join(" ") + " ")
  }
  const d = W.lerDados(rec)
  const k = sid.slice(0, 2)
  d.ids = [].concat(d.ids || []).concat(d.ids && d.ids.indexOf(k) >= 0 ? [] : [k])
  if (!d.usuario && usuario) d.usuario = usuario
  d.social = d.social || sid
  rec.set("dados", d)
}

function contatoSocial(app, canal, tipo, pessoaId) {
  const empresaId = canal.getString("empresa")
  const sid = (tipo === "instagram" ? "ig:" : "fb:") + pessoaId
  try { return app.findFirstRecordByFilter("contatos", "empresa = {:e} && (social_id = {:s} || aliases ~ {:a})", { e: empresaId, s: sid, a: " " + sid + " " }) } catch (e) {}
  const S = require(`${__hooks}/site.js`)
  const p = nomePerfil(app, canal, tipo, pessoaId)
  const rotulo = ROTULO[tipo]
  // o mesmo @ já está em um contato (ex.: lead importado ou conversa do WhatsApp): a conversa cai nele em vez de criar outro
  if (tipo === "instagram" && p.usuario) {
    const ja = acharPorUsuario(app, empresaId, p.usuario)
    if (ja) { ligaSocial(ja, sid, p.usuario); return ja }
  }
  if (tipo === "instagram" && p.nome) {
    const ja = acharLeadPorNome(app, empresaId, p.nome)
    if (ja) { ligaSocial(ja, sid, p.usuario); return ja }
  }
  const rec = S.novoContato(app, empresaId, { nome: p.nome || (rotulo + " " + pessoaId.slice(-4)), canal: rotulo, origem: rotulo,
    nota: p.usuario ? "@" + p.usuario : "" })
  rec.set("social_id", sid)
  const d = W.lerDados(rec)
  d.social = sid
  if (p.usuario) d.usuario = p.usuario
  rec.set("dados", d)
  return rec
}

function textoMensagem(msg) {
  if (msg.text) return msg.text
  const a = (msg.attachments || [])[0]
  if (!a) return msg.is_deleted ? null : "[mensagem]"
  const t = a.type
  if (t === "image") return "📷 Foto"
  if (t === "video") return "🎬 Vídeo"
  if (t === "audio") return "🎤 Áudio"
  if (t === "file") return "📄 Arquivo"
  if (t === "share" || t === "story_mention") return t === "story_mention" ? "Mencionou você no story" : "🔗 Compartilhou uma publicação"
  if (t === "ig_reel" || t === "reel") return "🎬 Compartilhou um reel"
  if (t === "template" || t === "fallback") return textoCartao(a.payload || {}, a.title)
  return "[" + t + "]"
}

// cartões automáticos (ex.: "Número de telefone" com botões de WhatsApp) viram texto legível
function textoCartao(p, titulo) {
  const partes = []
  if (p.text) partes.push(p.text)
  if (titulo) partes.push(titulo)
  ;(p.elements || []).forEach((el) => { [el.title, el.subtitle].forEach((x) => { if (x) partes.push(x) }) })
  const botoes = (p.buttons || []).concat(...(p.elements || []).map((el) => el.buttons || []))
  botoes.forEach((b) => {
    const u = String(b.url || "")
    const wa = u.match(/(?:wa\.me|api\.whatsapp\.com\/send\?phone=)\/?(\d{10,13})/)
    if (wa) partes.push("WhatsApp " + wa[1])
    else if (u && /^https?:/.test(u)) partes.push((b.title ? b.title + ": " : "") + u)
    else if (b.payload && /^\+?\d{10,13}$/.test(String(b.payload))) partes.push("Telefone " + b.payload)
  })
  const unicas = partes.filter((v, i, a) => a.indexOf(v) === i)
  return "📇 " + (unicas.length ? unicas.join(" · ") : "Cartão de contato")
}

// telefone de WhatsApp que o contato mandou na conversa (ex.: resposta automática de empresa)
function telefoneNoTexto(txt) {
  const m = String(txt || "").match(/(?:\+?55\s?)?\(?(\d{2})\)?\s?(9\d{4})[-\s.]?(\d{4})/)
  if (m) return "(" + m[1] + ") " + m[2] + "-" + m[3]
  // número internacional escrito com + (ex.: +1 786 622-9134, +351 912 345 678)
  const i = String(txt || "").match(/\+\s?(\d{1,3})[\s.-]?\(?(\d{2,4})\)?[\s.-]?(\d{3,4})[\s.-]?(\d{3,4})(?!\d)/)
  if (i) { const dg = (i[1] + i[2] + i[3] + i[4]).length; if (dg >= 9 && dg <= 15) return i[0].replace(/\s+/g, " ").trim() }
  return ""
}

// Confirmação de entrega/leitura (Messenger: watermark; Instagram: mid da mensagem vista).
// Marca as nossas mensagens até aquele ponto como entregues/lidas (os dois tiques).
const NIVEL = { sent: 1, delivered: 2, read: 3 }
function marcaStatus(app, canal, tipo, pessoaId, st, info, tsEvento) {
  if (!pessoaId || pessoaId === "undefined") return
  const sid = (tipo === "instagram" ? "ig:" : "fb:") + pessoaId
  let rec
  try { rec = app.findFirstRecordByFilter("contatos", "empresa = {:e} && (social_id = {:s} || aliases ~ {:a})", { e: canal.getString("empresa"), s: sid, a: " " + sid + " " }) } catch (e) { return }
  const d = W.lerDados(rec), msgs = d.msgs || []
  let corte = parseInt(info.watermark, 10) || 0
  const mids = [].concat(info.mid ? [info.mid] : [], info.mids || [])
  mids.forEach((id) => { const m = msgs.find((x) => x.wa === id); corte = Math.max(corte, m ? m.ts || 0 : Date.now()) })
  if (!corte) corte = Date.now()
  let mudou = false
  msgs.forEach((m) => {
    if (m.de === "cli" || m.de === "sis" || m.erro || (m.ts || 0) > corte) return
    if ((NIVEL[m.st] || 0) < NIVEL[st]) {
      m.st = st; mudou = true
      // horário real em que a Meta avisou (em ms)
      const t = parseInt(tsEvento, 10) || 0
      if (t) { if (st === "read") { m.lidoTs = t; if (!m.entregueTs) m.entregueTs = t } else if (st === "delivered") m.entregueTs = t }
    }
  })
  if (!mudou) return
  rec.set("dados", d)
  app.save(rec)
}

// Reação do cliente a uma mensagem (webhook messaging_reactions): guarda o emoji na mensagem, sem criar mensagem nova.
function marcaReacao(app, canal, tipo, pessoaId, reacao) {
  if (!pessoaId || !reacao || !reacao.mid) return
  const sid = (tipo === "instagram" ? "ig:" : "fb:") + pessoaId
  let rec
  try { rec = app.findFirstRecordByFilter("contatos", "empresa = {:e} && (social_id = {:s} || aliases ~ {:a})", { e: canal.getString("empresa"), s: sid, a: " " + sid + " " }) } catch (e) { return }
  const d = W.lerDados(rec)
  const m = (d.msgs || []).find((x) => x.wa === reacao.mid)
  if (!m) return
  if (reacao.action === "unreact") delete m.reacaoCli
  else m.reacaoCli = String(reacao.emoji || "❤").slice(0, 8)
  rec.set("dados", d)
  app.save(rec)
}

// Ações do remetente: marcar como vista e reagir com coração (ou tirar). Instagram e Messenger.
function acaoSocial(app, canal, pessoaId, acao, extra) {
  return graphPost(app, canal.getString("page_id") + "/messages", canal.getString("access_token"),
    Object.assign({ recipient: { id: pessoaId }, sender_action: acao }, extra || {}))
}

// Acha o contato, a identidade (ig/fb) e o canal para uma ação social (reagir, marcar como visto).
function alvoSocial(app, e, b) {
  const empresaId = e.auth.getString("empresa")
  const localId = parseInt(b.contato, 10)
  if (!localId) throw new BadRequestError("Contato inválido.")
  let rec
  try { rec = app.findFirstRecordByFilter("contatos", "empresa = {:e} && local_id = {:l}", { e: empresaId, l: localId }) }
  catch (err) { throw new NotFoundError("Contato não encontrado no servidor.") }
  const todos = [rec.getString("social_id")].concat((rec.getString("aliases") || "").split(" ")).filter(Boolean)
  const pref = b.via === "fb" ? "fb:" : b.via === "ig" ? "ig:" : null
  const sid = todos.find((x) => pref ? x.indexOf(pref) === 0 : (x.indexOf("ig:") === 0 || x.indexOf("fb:") === 0)) || ""
  const tipo = sid.indexOf("ig:") === 0 ? "instagram" : sid.indexOf("fb:") === 0 ? "messenger" : null
  if (!tipo) throw new BadRequestError("Este contato não veio do Instagram nem do Messenger.")
  const canal = canalDaEmpresaTipo(app, empresaId, tipo)
  if (!canal) throw new BadRequestError("O canal desta empresa não está conectado.")
  return { rec: rec, canal: canal, pessoa: sid.slice(3) }
}

// Processa o webhook (object = "page" ou "instagram"). Retorna quantas mensagens foram gravadas.
function processaWebhook(app, corpo) {
  const tipo = corpo.object === "instagram" ? "instagram" : corpo.object === "page" ? "messenger" : null
  if (!tipo) return 0
  let n = 0
  ;(corpo.entry || []).forEach((entry) => {
    const canal = canalSocial(app, tipo, String(entry.id))
    if (!canal) { app.logger().warn("meta: conta sem canal", "tipo", tipo, "id", entry.id); return }
    // comentários em posts (automação "comentou, recebeu DM")
    ;(entry.changes || []).forEach((ch) => {
      if (tipo !== "instagram" || ch.field !== "comments" || !ch.value) return
      try { if (comentario(app, canal, String(entry.id), ch.value)) n++ } catch (e) { app.logger().error("automação: erro no comentário", "erro", String(e)) }
    })
    ;(entry.messaging || []).concat(entry.standby || []).forEach((ev) => {
      if (ev.reaction) { if (String(ev.sender && ev.sender.id) !== String(entry.id)) { try { marcaReacao(app, canal, tipo, String(ev.sender && ev.sender.id), ev.reaction) } catch (e) {} } return }
      if (ev.read || ev.delivery) { try { marcaStatus(app, canal, tipo, String(ev.sender && ev.sender.id), ev.read ? "read" : "delivered", ev.read || ev.delivery, ev.timestamp) } catch (e) {} return }
      const msg = ev.message
      if (!msg || !msg.mid) return
      const eco = !!msg.is_echo
      const pessoa = String(eco ? ev.recipient.id : ev.sender.id)
      if (pessoa === String(entry.id)) return
      const txt = textoMensagem(msg)
      if (txt === null) return
      const rec = contatoSocial(app, canal, tipo, pessoa)
      const d = W.lerDados(rec)
      // contato criado pela nossa 1ª mensagem fica sem nome até a pessoa responder; aí o perfil libera nome e @
      if (!eco && !d.usuario) {
        const p = nomePerfil(app, canal, tipo, pessoa)
        if (p.usuario) d.usuario = p.usuario
        if (p.nome && /^(Instagram|Facebook) \d{4}$/.test(d.nome || "")) { d.nome = p.nome; rec.set("nome", p.nome) }
      }
      if (eco && ecoNosso(app, msg.mid, txt, d)) return
      const ultimo = (d.msgs || []).reduce((x, y) => Math.max(x, y.ts || 0), 0)
      const ts = Math.max(parseInt(ev.timestamp, 10) || Date.now(), Math.min(ultimo + 1, Date.now()))
      // eco = mensagem que saiu da conta da empresa (pelo AbertoCore ou direto no app do Instagram/Facebook)
      const nova = { de: eco ? "eq" : "cli", txt: txt, ts: ts, wa: msg.mid }
      const an = (msg.attachments || [])[0]
      if (an && an.type === "audio" && an.payload && an.payload.url) nova.audio = { url: String(an.payload.url) }
      const antes = (d.msgs || []).length
      d.msgs = W.unirMsgs(d.msgs, [nova])
      if (d.msgs.length === antes) return // repetida, ou eco de algo que o AbertoCore já gravou
      if (eco) {
        // abordagem nossa (prospecção): a pessoa ainda não escreveu nada. A IA pode continuar quando ela responder.
        const clienteJaFalou = (d.msgs || []).some((m) => m.de === "cli")
        if (!clienteJaFalou) { d.prospeccao = true; d.tipo = d.tipo || "Lead" }
        // em lead de prospecção a IA volta 30 min depois da resposta manual (para seguir esquentando); nos demais, 12 h
        else d.bot = Object.assign({}, d.bot || {}, { modo: "humano", ate: Date.now() + (d.prospeccao ? 30 * 60000 : 12 * 3600000) })
        // sem resposta ainda, o contato fica na aba Prospecção; a Entrada é só de quem respondeu
        d.status = clienteJaFalou ? "esperando" : "prospeccao"
        // DM mandada direto no app do Instagram para um lead da Prospecção: agenda o próximo retorno (3, 7 e 14 dias desde a abertura), como o AbertoCore faz
        if (!clienteJaFalou && d.lead && !d.optout) {
          const hojeD = new Date(Date.now() - 3 * 3600000)
          const hojeIso = hojeD.toISOString().slice(0, 10)
          if (!d.followup || d.followup < hojeIso) {
            const nEq = (d.msgs || []).filter((m) => m.de === "eq" && !m.erro).length
            const soma = nEq === 1 ? 3 : nEq === 2 ? 4 : nEq === 3 ? 7 : 0
            if (soma) {
              const t = new Date(hojeD.getTime()); let falta = soma
              while (falta > 0) { t.setUTCDate(t.getUTCDate() + 1); const w = t.getUTCDay(); if (w !== 0 && w !== 6) falta-- }
              d.followup = t.toISOString().slice(0, 10)
            } else d.followup = null
          }
        }
      } else {
        d.naoLidas = (d.naoLidas || 0) + 1
        // a pessoa passou um WhatsApp: guarda no contato, e a conversa do WhatsApp cai neste mesmo contato
        const telMsg = !d.tel && telefoneNoTexto(txt)
        if (telMsg) {
          d.tel = telMsg; rec.set("telefone", telMsg)
          d.msgs.push({ de: "sis", txt: "WhatsApp informado na conversa: " + telMsg + ". Ficou salvo no contato.", ts: ts + 1 })
        }
        if (d.status === "finalizado" || d.status === "esperando" || d.status === "prospeccao") d.status = "entrada"
      }
      d.social = d.social || rec.getString("social_id")
      rec.set("dados", d)
      app.save(rec)
      if (eco) return
      // contato novo (ou ainda sem foto): busca a foto do perfil já, sem esperar a rotina de 10 minutos
      try { if (!rec.getString("foto")) require(`${__hooks}/fotos.js`).atualiza(app, app.findRecordById("contatos", rec.id)) } catch (e) { app.logger().warn("foto de perfil: erro", "erro", String(e)) }
      n++
      try { if (automacaoDM(app, canal, tipo, app.findRecordById("contatos", rec.id), msg, txt)) return } catch (e) { app.logger().error("automação: erro na DM", "erro", String(e)) }
      try { iaSocial(app, canal, tipo, app.findRecordById("contatos", rec.id)) } catch (e) { app.logger().error("meta: erro na IA", "erro", String(e)) }
    })
  })
  return n
}

// ---------- envio ----------
function enviaSocial(app, canal, pessoaId, texto) {
  try { app.store().set("meta_saindo:" + texto, Date.now()) } catch (e) {}
  // Messenger: se a conversa estiver com a Caixa de Entrada da Meta, o AbertoCore assume antes de responder
  if (canal.getString("tipo") === "messenger") {
    try { graphPost(app, canal.getString("page_id") + "/take_thread_control", canal.getString("access_token"), { recipient: { id: pessoaId }, metadata: "abertocore" }) } catch (e) {}
  }
  const j = graphPost(app, canal.getString("page_id") + "/messages", canal.getString("access_token"), {
    recipient: { id: pessoaId }, messaging_type: "RESPONSE", message: { text: texto },
  })
  if (!j.message_id) throw new Error("A Meta não confirmou o envio.")
  // marca o que saiu pelo AbertoCore: o eco que a Meta devolve no webhook é ignorado
  try { app.store().set("meta_out:" + j.message_id, Date.now()) } catch (e) {}
  return j.message_id
}

// anexo por link (tipo: "image" | "video" | "audio" | "file")
function enviaAnexoSocial(app, canal, pessoaId, link, tipo) {
  if (canal.getString("tipo") === "messenger") {
    try { graphPost(app, canal.getString("page_id") + "/take_thread_control", canal.getString("access_token"), { recipient: { id: pessoaId }, metadata: "abertocore" }) } catch (e) {}
  }
  const j = graphPost(app, canal.getString("page_id") + "/messages", canal.getString("access_token"), {
    recipient: { id: pessoaId }, messaging_type: "RESPONSE",
    message: { attachment: { type: tipo, payload: { url: link, is_reusable: true } } },
  })
  if (!j.message_id) throw new Error("A Meta não confirmou o envio do anexo.")
  try { app.store().set("meta_out:" + j.message_id, Date.now()) } catch (e) {}
  return j.message_id
}

// eco de algo que o próprio AbertoCore enviou (IA, menu ou equipe pela central)?
function ecoNosso(app, mid, txt, d) {
  try { if (app.store().has("meta_out:" + mid)) { app.store().remove("meta_out:" + mid); return true } } catch (e) {}
  // o eco pode chegar antes de a resposta do envio voltar: compara com o texto saindo agora
  try {
    const k = "meta_saindo:" + txt
    const t = app.store().get(k)
    if (t && Date.now() - t < 120000) { app.store().remove(k); return true }
  } catch (e) {}
  const agora = Date.now()
  return (d.msgs || []).some((m) => (m.de === "ia" || m.de === "bot" || m.de === "eq") && m.txt === txt && agora - (m.ts || 0) < 120000)
}

// ---------- automações (estilo ManyChat) ----------
function vezRecente(app, chave, ms) {
  try { const t = app.store().get(chave); if (t && Date.now() - t < ms) return true; app.store().set(chave, Date.now()) } catch (e) {}
  return false
}
function gravaAuto(app, rec, a, msgsNovas, extra) {
  const atual = app.findRecordById("contatos", rec.id), d = W.lerDados(atual)
  d.msgs = W.unirMsgs(d.msgs, msgsNovas)
  d.tipo = d.tipo || "Lead"
  d.automacao = a.getString("nome")
  const et = a.getString("etiqueta")
  if (et) { d.etiquetas = Array.from(new Set([].concat(d.etiquetas || [], [et]))); if (d.etiqFora) d.etiqFora = d.etiqFora.filter((x) => x !== et) }
  if (!d.origem || /^(Instagram|Facebook)$/.test(d.origem)) d.origem = "Automação: " + a.getString("nome")
  Object.assign(d, extra || {})
  atual.set("dados", d)
  app.save(atual)
}
function enviaAuto(app, canal, recipient, message) {
  const corpo = { recipient: recipient, message: message }
  if (!recipient.comment_id) corpo.messaging_type = "RESPONSE"
  try { app.store().set("meta_saindo:" + message.text, Date.now()) } catch (e) {}
  let j
  try { j = graphPost(app, canal.getString("page_id") + "/messages", canal.getString("access_token"), corpo) }
  catch (e) {
    if (!message.quick_replies) throw e
    // alguns tipos de conversa não aceitam botões: manda só o texto
    j = graphPost(app, canal.getString("page_id") + "/messages", canal.getString("access_token"), Object.assign({}, corpo, { message: { text: message.text } }))
  }
  if (j.message_id) try { app.store().set("meta_out:" + j.message_id, Date.now()) } catch (e) {}
  return j.message_id || ""
}

// Alguém comentou num post: responde no comentário (opcional) e manda a DM privada.
function comentario(app, canal, igId, v) {
  const A = require(`${__hooks}/automacoes.js`)
  const de = v.from || {}
  if (!v.id || !de.id || String(de.id) === igId || v.parent_id) return false
  if (vezRecente(app, "auto_cm:" + v.id, 7 * 86400000)) return false
  const a = A.acha(app, canal.getString("empresa"), "comentario", v.text || "", v.media && v.media.id)
  if (!a) return false
  const tok = canal.getString("access_token")
  const pub = A.respostaPublica(a)
  if (pub) try { graphPost(app, v.id + "/replies", tok, { message: pub }) } catch (e) { app.logger().warn("automação: resposta pública falhou", "erro", String(e)) }
  let mid = "", erro = ""
  try { mid = enviaAuto(app, canal, { comment_id: v.id }, A.mensagem(a)) } catch (e) { erro = String(e.message || e) }
  const rec = contatoSocial(app, canal, "instagram", String(de.id))
  if (!rec.id || (rec.isNew && rec.isNew())) app.save(rec)
  const agora = Date.now()
  const novas = [{ de: "cli", txt: "💬 Comentou no post: “" + String(v.text || "").slice(0, 300) + "”", ts: agora, wa: "cm:" + v.id }]
  if (mid) novas.push({ de: "bot", auto: a.getString("nome"), txt: a.getString("mensagem"), ts: agora + 1, wa: mid, st: "sent" })
  else novas.push({ de: "sis", txt: "A automação “" + a.getString("nome") + "” não conseguiu mandar a DM: " + erro.slice(0, 160), ts: agora + 1 })
  const extra = { status: mid ? "esperando" : "entrada" }
  if (de.username) extra.usuario = de.username
  const nomeAtual = rec.getString("nome")
  if (de.username && /^Instagram \d{4}$/.test(nomeAtual)) { const r2 = app.findRecordById("contatos", rec.id); r2.set("nome", "@" + de.username); app.save(r2) }
  gravaAuto(app, rec, a, novas, extra)
  if (mid) A.conta(app, a)
  else app.logger().warn("automação: DM do comentário falhou", "erro", erro)
  return true
}

// DM recebida: botão tocado, resposta/menção de story ou palavra-chave. true = automação respondeu (a IA fica quieta).
function automacaoDM(app, canal, tipo, rec, msg, txt) {
  const A = require(`${__hooks}/automacoes.js`)
  const d = W.lerDados(rec)
  if (d.ignorado) return false
  const pessoa = rec.getString("social_id").slice(3) || String((d.social || "").slice(3))
  let a = null, texto = "", msgMeta = null
  const qr = msg.quick_reply && msg.quick_reply.payload
  const b = qr ? A.botao(app, qr) : null
  if (b && b.a.getString("empresa") === canal.getString("empresa")) { a = b.a; texto = b.texto; msgMeta = { text: texto } }
  else {
    const story = tipo === "instagram" && ((msg.reply_to && msg.reply_to.story) || (msg.attachments || []).some((x) => x.type === "story_mention"))
    if (story) {
      a = A.acha(app, canal.getString("empresa"), "story", txt)
      if (a && vezRecente(app, "auto_st:" + a.id + ":" + pessoa, 24 * 3600000)) a = null
    }
    if (!a && msg.text) a = A.acha(app, canal.getString("empresa"), "dm", msg.text)
    if (a && a.getString("gatilho") === "dm" && !String(a.getString("palavras")).trim()) a = null // DM sem palavra-chave não dispara
    if (a) { texto = a.getString("mensagem"); msgMeta = A.mensagem(a) }
  }
  if (!a || !texto) return false
  let mid = "", erro = ""
  try { mid = enviaAuto(app, canal, { id: pessoa }, msgMeta) } catch (e) { erro = String(e.message || e) }
  gravaAuto(app, rec, a, [mid ? { de: "bot", auto: a.getString("nome"), txt: texto, ts: Date.now(), wa: mid, st: "sent" }
    : { de: "sis", txt: "A automação “" + a.getString("nome") + "” não conseguiu responder: " + erro.slice(0, 160), ts: Date.now() }], { status: mid ? "esperando" : "entrada" })
  if (mid) A.conta(app, a)
  return !!mid
}

function iaSocial(app, canal, tipo, rec, semEspera) {
  const A = require(`${__hooks}/atende.js`)
  // agrupa mensagens seguidas: só a chamada da última mensagem responde
  if (!semEspera) { rec = A.aguardaRajada(app, canal.getString("empresa"), rec); if (!rec) return false }
  const r = A.decide(app, canal.getString("empresa"), rec, ROTULO[tipo] === "Facebook" ? "Messenger" : "Instagram")
  if (!r) return false
  const pessoa = rec.getString("social_id").slice(3)
  let mid = null, erro = null
  try { mid = enviaSocial(app, canal, pessoa, r.texto) } catch (e) { erro = String(e.message || e) }
  A.registra(app, rec, r, mid ? { wa: mid, st: "sent" } : { erro: erro })
  if (erro) app.logger().error("meta: IA não conseguiu enviar", "erro", erro)
  return true
}

// ---------- conexão pelo app ----------
function trocaCodigo(app, codigo) {
  const m = W.metaApp(app)
  if (!m || !m.getString("app_secret")) throw new Error("O app da Meta ainda não está configurado no servidor.")
  const q = "client_id=" + encodeURIComponent(m.getString("app_id")) + "&client_secret=" + encodeURIComponent(m.getString("app_secret")) + "&code=" + encodeURIComponent(codigo)
  const res = $http.send({ url: url(app, "oauth/access_token") + "?" + q, method: "GET", timeout: 20 })
  const j = res.json || {}
  if (res.statusCode >= 300 || !j.access_token) throw new Error(erroGraph(res))
  return j.access_token
}

function salvaCanal(app, empresaId, filtro, params, valores) {
  let rec = null
  try { rec = app.findFirstRecordByFilter("canais", filtro, params) } catch (e) {}
  if (rec && rec.getString("empresa") !== empresaId) {
    // Conta desligada na outra empresa pode ser religada aqui (ex.: conta de teste da revisão da Meta).
    if (rec.getBool("ativo")) throw new Error("Esta conta ainda está ligada e ativa em outra empresa do AbertoCore. Desligue-a lá (Configurações, Canais) e conecte de novo aqui.")
    rec.set("empresa", empresaId)
  }
  if (!rec) { rec = new Record(app.findCollectionByNameOrId("canais")); rec.set("empresa", empresaId) }
  Object.keys(valores).forEach((k) => rec.set(k, valores[k]))
  rec.set("ativo", true)
  app.save(rec)
  return rec
}

// Liga a Página (Messenger) e, se tiver, o Instagram profissional ligado a ela.
function assinaPagina(app, pageId, tok) {
  graphPost(app, pageId + "/subscribed_apps?subscribed_fields=messages,message_echoes,messaging_postbacks,standby,message_reads,message_deliveries,message_reactions", tok, {})
}

function ligaPagina(app, empresaId, pagina) {
  const tok = pagina.access_token
  assinaPagina(app, pagina.id, tok)
  const ligados = []
  salvaCanal(app, empresaId, "tipo = 'messenger' && page_id = {:p}", { p: pagina.id },
    { tipo: "messenger", page_id: pagina.id, nome: pagina.name || "", conta: pagina.name || "", access_token: tok })
  ligados.push("Facebook Messenger (" + (pagina.name || pagina.id) + ")")
  const ig = pagina.instagram_business_account
  if (ig && ig.id) {
    salvaCanal(app, empresaId, "tipo = 'instagram' && ig_id = {:i}", { i: ig.id },
      { tipo: "instagram", page_id: pagina.id, ig_id: ig.id, nome: ig.username ? "@" + ig.username : (pagina.name || ""), conta: ig.username || "", access_token: tok })
    ligados.push("Instagram (@" + (ig.username || ig.id) + ")")
  }
  return ligados
}

function paginasDoToken(app, token) {
  const j = graphGet(app, "me/accounts", token, { fields: "id,name,access_token,instagram_business_account{id,username},connected_instagram_account{id,username}", limit: "50" })
  // O Instagram ligado pelas configurações da Página vem em connected_instagram_account.
  return (j.data || []).filter((p) => p.access_token).map((p) => { if (!p.instagram_business_account && p.connected_instagram_account) p.instagram_business_account = p.connected_instagram_account; return p })
}

// Cadastro incorporado do WhatsApp (com coexistência: o número continua no app WhatsApp Business)
function ligaWhatsApp(app, empresaId, codigo, wabaId, phoneId) {
  if (!/^\d{5,25}$/.test(String(wabaId || "")) || !/^\d{5,25}$/.test(String(phoneId || ""))) throw new Error("A Meta não devolveu a conta do WhatsApp. Tente de novo.")
  return ligaWhatsAppComToken(app, empresaId, trocaCodigo(app, codigo), wabaId, phoneId)
}

// Liga um número já autorizado por token (ex.: número de teste da Meta, usado na revisão do app)
function ligaWhatsAppComToken(app, empresaId, tok, wabaId, phoneId) {
  if (!/^\d{5,25}$/.test(String(wabaId || "")) || !/^\d{5,25}$/.test(String(phoneId || ""))) throw new Error("Confira os IDs: só números.")
  graphPost(app, wabaId + "/subscribed_apps", tok, {})
  let numero = "", nome = ""
  try {
    const p = graphGet(app, phoneId, tok, { fields: "display_phone_number,verified_name" })
    numero = p.display_phone_number || ""; nome = p.verified_name || ""
  } catch (e) {}
  salvaCanal(app, empresaId, "phone_number_id = {:p}", { p: phoneId },
    { tipo: "whatsapp", phone_number_id: phoneId, waba_id: wabaId, numero: numero, nome: nome, conta: numero, access_token: tok })
  return "WhatsApp " + (numero || phoneId)
}

module.exports = { alvoSocial, acaoSocial, graphDelete, comentario, iaSocial, contatoSocial, graphPost, assinaPagina, processaWebhook, enviaSocial, enviaAnexoSocial, canalSocial, canaisDaEmpresa, canalDaEmpresaTipo, trocaCodigo, paginasDoToken, ligaPagina, ligaWhatsApp, ligaWhatsAppComToken, graphGet, ROTULO }
